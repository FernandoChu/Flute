/**
 * Changes made while reading: to words, and to the place in a lesson. They are
 * shown right away, kept on this device, and sent to the server as soon as that
 * works. Online that takes no time, so this is the only way they are made.
 */
import { useSyncExternalStore } from "react";
import {
  previewChange,
  termsOf,
  type Change,
  type ChangeContent,
  type Word,
  type WordChange,
} from "shared";
import { apiFetch } from "../api";
import { getLoggedInUser, setLoggedInUser } from "../current-user";
import { isOffline } from "./connection";
import { OfflineDatabase, type UnsentChange } from "./database";

/** How many changes to send at once */
const BATCH = 100;
/** Long enough for a slow connection: giving up means sending it all again */
const SEND_TIMEOUT = 20_000;
/** Browsers refuse larger requests that may outlive the page */
const MAX_KEEPALIVE = 15_000;

interface Session {
  username: string;
  /** Null if the browser doesn't allow it. Then there is no offline reading. */
  database: Promise<OfflineDatabase | null>;
  unsent: UnsentChange[];
  /** Until this is done, changes from an earlier visit are missing in `unsent` */
  loaded: Promise<void>;
  /** All changes of this visit, also after sending them */
  made: UnsentChange[];
  sending: Promise<boolean> | null;
}

let session: Session | null = null;
let lastOrder = 0;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** What belongs to the user who is logged in */
export function getSession(): Session | null {
  const username = getLoggedInUser();
  if (session?.username === username) return session;
  session?.database.then((db) => db?.close());
  if (!username) return (session = null);

  const database = OfflineDatabase.open(username).catch((err) => {
    console.warn("Can't keep anything on this device:", err);
    return null;
  });
  const opened: Session = {
    username,
    database,
    unsent: [],
    loaded: database
      .then(async (db) => {
        const kept = await db?.read(["changes"], ({ changes }) => changes.all());
        const known = new Set(opened.unsent.map((c) => c.id));
        opened.unsent.unshift(...(kept ?? []).filter((c) => !known.has(c.id)));
        lastOrder = Math.max(lastOrder, ...opened.unsent.map((c) => c.order));
        notify();
      })
      .catch((err) => console.warn("Couldn't load unsent changes:", err)),
    made: [],
    sending: null,
  };
  return (session = opened);
}

/** Save something on this device, if that's possible */
function save(run: (db: OfflineDatabase) => Promise<unknown>) {
  getSession()
    ?.database.then((db) => db && run(db))
    .catch((err) => console.warn("Couldn't save on this device:", err));
}

export interface WordUpdate {
  /** Null for words that no longer exist */
  words: Map<string, Word | null>;
  languageId: number;
}

type WordListener = (update: WordUpdate) => void;
const wordListeners = new Set<WordListener>();

/** Listen to the words that the server returns after changes */
export function subscribeToSavedWords(listener: WordListener): () => void {
  wordListeners.add(listener);
  return () => {
    wordListeners.delete(listener);
  };
}

export const wordKey = (languageId: number, term: string) => `${languageId} ${term}`;

/** The words that have unsent changes */
export function getUnsentWords(): Set<string> {
  const keys = new Set<string>();
  for (const { change } of getSession()?.unsent ?? [])
    if (change.type !== "progress")
      for (const term of termsOf(change)) keys.add(wordKey(change.languageId, term));
  return keys;
}

/** Make a change. This never fails: it is sent now, or later. */
export function makeChange(content: ChangeContent) {
  const session = getSession();
  if (!session) return;
  const at = Date.now();
  // Several can be made in the same millisecond
  lastOrder = Math.max(at, lastOrder + 0.001);
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const change: Change = { id, at, ...content };
  const entry: UnsentChange = { order: lastOrder, id, change };

  // Only the last place in a lesson matters
  const replaced = session.unsent.filter(
    (c) =>
      c.change.type === "progress" &&
      change.type === "progress" &&
      c.change.lessonId === change.lessonId,
  );
  session.unsent = session.unsent.filter((c) => !replaced.includes(c));
  session.unsent.push(entry);
  if (change.type !== "progress") session.made.push(entry);

  save((db) =>
    db.write(["changes", "words", "progress"], async ({ changes, words, progress }) => {
      changes.put(entry);
      for (const { order, id } of replaced) changes.delete([order, id]);
      if (change.type === "progress") {
        const { lessonId, currentPage, position } = change;
        const openedAt = new Date(at).toISOString();
        progress.put({ lessonId, currentPage, position, openedAt });
        return;
      }
      const { languageId } = change;
      const current = new Map<string, Word>();
      for (const term of termsOf(change)) {
        const word = await words.get([languageId, term]);
        if (word) current.set(term, word);
      }
      for (const [term, word] of previewChange(change, (t) => current.get(t)))
        if (word) words.put(word);
        else words.delete([languageId, term]);
    }),
  );
  notify();
  void sendChanges();
}

/**
 * Words as they are after the changes that were made since `order`. For words
 * that were requested before those changes.
 */
export function withChangesSince(words: Word[], languageId: number, order: number): Word[] {
  const changes = (getSession()?.made ?? [])
    .filter((c) => c.order > order)
    .map((c) => c.change)
    .filter((c): c is Change & WordChange => c.type !== "progress" && c.languageId === languageId);
  if (changes.length === 0) return words;
  const byTerm = new Map(words.map((w) => [w.term, w]));
  for (const change of changes)
    for (const [term, word] of previewChange(change, (t) => byTerm.get(t)))
      if (word) byTerm.set(term, word);
      else byTerm.delete(term);
  return [...byTerm.values()];
}

export const getLastOrder = () => lastOrder;

/** Send all changes. Returns whether the server has them all now. */
export function sendChanges(): Promise<boolean> {
  const session = getSession();
  if (!session) return Promise.resolve(false);
  session.sending ??= send(session);
  return session.sending;
}

async function send(session: Session): Promise<boolean> {
  try {
    await session.loaded;
    while (session.unsent.length > 0) {
      const batch = session.unsent.slice(0, BATCH);
      const body = JSON.stringify({
        sentAt: Date.now(),
        changes: batch.map((c) => c.change),
      });
      const { data } = await apiFetch<{
        data: { words: Word[]; missing: { languageId: number; term: string }[] };
      }>("/offline/changes", {
        method: "POST",
        body,
        signal: AbortSignal.timeout(SEND_TIMEOUT),
        // Also when the app is being closed
        keepalive: body.length < MAX_KEEPALIVE,
      });
      const sent = new Set(batch.map((c) => c.id));
      session.unsent = session.unsent.filter((c) => !sent.has(c.id));
      // Someone else logged in
      if (session !== getSession()) return false;
      notify();

      // Words that were changed again in the meantime are ahead of these
      const newer = getUnsentWords();
      const updates = new Map<number, WordUpdate>();
      const add = (languageId: number, term: string, word: Word | null) => {
        if (newer.has(wordKey(languageId, term))) return;
        const update = updates.get(languageId) ?? { languageId, words: new Map() };
        updates.set(languageId, update);
        update.words.set(term, word);
      };
      for (const word of data.words) add(word.languageId, word.term, word);
      for (const { languageId, term } of data.missing) add(languageId, term, null);
      for (const update of updates.values()) wordListeners.forEach((l) => l(update));
      save((db) =>
        db.write(["changes", "words"], ({ changes, words }) => {
          for (const { order, id } of batch) changes.delete([order, id]);
          for (const { languageId, words: updated } of updates.values())
            for (const [term, word] of updated)
              if (word) words.put(word);
              else words.delete([languageId, term]);
        }),
      );
    }
    return true;
  } catch (err) {
    // They are sent later. `keepInSync` tries again.
    if (!isOffline()) console.warn("Couldn't send changes:", err);
    return false;
  } finally {
    session.sending = null;
  }
}

/**
 * Log out, and remove everything from this device. Throws if there are changes
 * that can't be sent.
 */
export async function endSession(logOut: () => Promise<unknown>) {
  const ending = getSession();
  if (!ending) return;
  if (!(await sendChanges())) throw new Error("Some changes weren't sent yet");
  await logOut();
  setLoggedInUser(null);
  getSession(); // Closes the database
  await OfflineDatabase.remove(ending.username).catch((err) => console.warn(err));
}

export function subscribeToUnsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useUnsentCount = () =>
  useSyncExternalStore(subscribeToUnsent, () => getSession()?.unsent.length ?? 0);
