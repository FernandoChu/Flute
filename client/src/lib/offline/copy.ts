/**
 * A copy of the user's lessons and words on this device, for when Flute can't
 * be reached.
 */
import { useSyncExternalStore } from "react";
import { countStatuses, previewText, type Word } from "shared";
import { apiFetch, isOfflineError, setServerChangeListener } from "../api";
import {
  getSession,
  getUnsentWords,
  sendChanges,
  wordKey,
} from "./changes";
import { isOffline, subscribeToConnection } from "./connection";
import {
  inLanguage,
  type Library,
  type OfflineDatabase,
  type SavedProgress,
  type SavedText,
} from "./database";

const MINUTE = 60_000;
/** How many texts to request at once */
const TEXTS_PER_REQUEST = 25;

/** How long to wait for the server when there is a copy to show, in ms */
const patience = () => (isOffline() ? 1_500 : 3_000);

// ----------------------------------------------------------------------------
// Reading from the copy

/**
 * Get something from the server or, when that can't be reached, from the copy.
 * `fromCopy` returns undefined if the copy doesn't have it.
 */
export async function fetchOrCopy<T>(
  path: string,
  fromCopy: (db: OfflineDatabase) => Promise<T | undefined>,
): Promise<{ data: T }> {
  const readCopy = async () => {
    const db = await getSession()?.database;
    if (!db) return undefined;
    const data = await fromCopy(db).catch(() => undefined);
    return data === undefined ? undefined : { data };
  };
  // Until the server has all changes, its answer would be out of date
  const tooLong = new Promise<false>((resolve) =>
    setTimeout(resolve, patience(), false),
  );
  if (!(await Promise.race([sendChanges(), tooLong]))) {
    const copy = await readCopy();
    if (copy) return copy;
  }
  try {
    return await apiFetch<{ data: T }>(path, {
      signal: AbortSignal.timeout(patience()),
    });
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    // Without a copy, there is nothing better to do than wait
    return (await readCopy()) ?? apiFetch<{ data: T }>(path);
  }
}

const getLibrary = (db: OfflineDatabase) =>
  db.read(["library"], ({ library }) => library.get("library"));

const getText = (db: OfflineDatabase, id: string) =>
  db.read(["texts"], ({ texts }) => texts.get(id)).then((t) => t?.textContent);

export const copiedCollections = async (db: OfflineDatabase) =>
  (await getLibrary(db))?.collections;

export const copiedDictionaries = async (db: OfflineDatabase) =>
  (await getLibrary(db))?.dictionaries;

export const copiedWords = (languageId: number) => async (db: OfflineDatabase) =>
  (await getLibrary(db)) &&
  db.read(["words"], ({ words }) => words.all(inLanguage(languageId)));

/** The lessons of a collection, with how well their words are known */
export const copiedLessons = (collectionId: string) => async (db: OfflineDatabase) => {
  const library = await getLibrary(db);
  const collection = library?.collections.find((c) => c.id === collectionId);
  if (!library || !collection) return undefined;
  const words = await db.read(["words"], ({ words }) =>
    words.all(inLanguage(collection.sourceLanguageId)),
  );
  const statuses = new Map(words.map((w) => [w.term, w.status]));
  return Promise.all(
    library.lessons
      .filter((l) => l.collectionId === collectionId)
      .map(async (lesson) => ({
        ...lesson,
        statusCounts: countStatuses((await getText(db, lesson.id)) ?? "", (term) =>
          statuses.get(term),
        ),
      })),
  );
};

export const copiedLesson = (id: string) => async (db: OfflineDatabase) => {
  const library = await getLibrary(db);
  const lesson = library?.lessons.find((l) => l.id === id);
  const collection = library?.collections.find((c) => c.id === lesson?.collectionId);
  const textContent = await getText(db, id);
  if (!library || !lesson || !collection || textContent === undefined) return undefined;
  return {
    ...lesson,
    textContent,
    collection: {
      ...collection,
      lessons: library.lessons.filter((l) => l.collectionId === collection.id),
    },
  };
};

export const copiedProgress = (lessonId: string) => async (db: OfflineDatabase) =>
  (await db.read(["progress"], ({ progress }) => progress.get(lessonId))) ?? null;

export const copiedRecent = async (db: OfflineDatabase) => {
  const progress = await db.read(["progress"], ({ progress }) => progress.all());
  progress.sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));
  for (const { lessonId, currentPage, openedAt } of progress) {
    const lesson = await copiedLesson(lessonId)(db);
    if (!lesson) continue;
    const { id, title, position, audioUrl, collection, textContent } = lesson;
    return {
      currentPage,
      openedAt,
      lesson: { id, title, position, audioUrl, preview: previewText(textContent), collection },
    };
  }
  return null;
};

// ----------------------------------------------------------------------------
// Updating the copy

interface CopyResponse extends Library {
  progress: SavedProgress[];
  words: Word[];
  wordCount: number;
}

/** For the settings page */
interface CopyStatus {
  /** Null if there is none yet */
  savedAt: number | null;
  lessons: number;
  updating: boolean;
}

/** Null while that isn't known */
let status: CopyStatus | null = null;
const listeners = new Set<() => void>();
function setStatus(next: CopyStatus | null) {
  status = next;
  listeners.forEach((l) => l());
}

export const useCopyStatus = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => status,
  );

let updating: Promise<void> | null = null;

/** Bring the copy up to date with the server. */
export function updateCopy(): Promise<void> {
  updating ??= update()
    .catch((err) => {
      if (!isOfflineError(err)) console.warn("Couldn't update the offline copy:", err);
    })
    .finally(() => {
      updating = null;
      if (status) setStatus({ ...status, updating: false });
    });
  return updating;
}

async function loadStatus() {
  const session = getSession();
  const db = await session?.database;
  const library = db && (await getLibrary(db));
  if (session !== getSession()) return;
  setStatus({
    savedAt: library ? Date.parse(library.now) : null,
    lessons: library?.lessons.length ?? 0,
    updating: updating !== null,
  });
}

async function update() {
  const session = getSession();
  const db = await session?.database;
  if (!session || !db) return;
  const before = await getLibrary(db);
  if (status) setStatus({ ...status, updating: true });
  if (!(await sendChanges())) return;

  const fetchCopy = async (since?: string) => {
    const query = since ? `?since=${encodeURIComponent(since)}` : "";
    const { data } = await apiFetch<{ data: CopyResponse }>(`/offline/copy${query}`, {
      signal: AbortSignal.timeout(MINUTE),
    });
    return data;
  };

  let copy = await fetchCopy(before?.now);
  await updateTexts(db, copy);
  if (session !== getSession()) return;
  if (!(await saveCopy(db, copy, !before))) {
    // Words were deleted on another device
    copy = await fetchCopy();
    await saveCopy(db, copy, true);
  }
  setStatus({
    savedAt: Date.now(),
    lessons: copy.lessons.length,
    updating: true,
  });
  // Ask the browser not to delete it when it needs space
  await navigator.storage?.persist?.();
}

/** Get the texts that are new or changed, and remove those of deleted lessons. */
async function updateTexts(db: OfflineDatabase, { lessons }: Library) {
  const saved = new Map(
    (await db.read(["texts"], ({ texts }) => texts.all())).map((t) => [t.id, t.updatedAt]),
  );
  const outdated = lessons.filter((l) => saved.get(l.id) !== l.updatedAt);
  for (let i = 0; i < outdated.length; i += TEXTS_PER_REQUEST) {
    const ids = outdated.slice(i, i + TEXTS_PER_REQUEST).map((l) => l.id);
    const { data } = await apiFetch<{ data: SavedText[] }>("/offline/texts", {
      method: "POST",
      body: JSON.stringify({ ids }),
      signal: AbortSignal.timeout(MINUTE),
    });
    await db.write(["texts"], ({ texts }) => data.forEach((t) => texts.put(t)));
  }
  const current = new Set(lessons.map((l) => l.id));
  await db.write(["texts"], ({ texts }) => {
    for (const id of saved.keys()) if (!current.has(id)) texts.delete(id);
  });
}

/**
 * Save everything but the texts. `copy` has all words, or only the ones that
 * changed. Returns false, and saves nothing, if that leaves too many words.
 */
async function saveCopy(db: OfflineDatabase, copy: CopyResponse, hasAllWords: boolean) {
  const { progress, words, wordCount, ...library } = copy;
  return db.write(["library", "progress", "words"], async (tables) => {
    const saved = new Map(
      (await tables.words.all()).map((w) => [wordKey(w.languageId, w.term), w]),
    );
    // Changes from while this was on its way are newer
    const unsent = getUnsentWords();
    const time = (word: Word) => Date.parse(String(word.updatedAt));
    const updated: Word[] = [];
    for (const word of words) {
      const key = wordKey(word.languageId, word.term);
      const current = saved.get(key);
      if (!unsent.has(key) && (!current || time(current) <= time(word))) {
        updated.push(word);
        saved.set(key, word);
      }
    }
    const deleted: Word[] = [];
    if (hasAllWords) {
      const existing = new Set(words.map((w) => wordKey(w.languageId, w.term)));
      for (const [key, word] of saved)
        if (!existing.has(key) && !unsent.has(key) && time(word) < Date.parse(copy.now))
          deleted.push(word);
    } else if (saved.size !== wordCount) return false;

    for (const word of updated) tables.words.put(word);
    for (const word of deleted) tables.words.delete([word.languageId, word.term]);
    const places = new Map((await tables.progress.all()).map((p) => [p.lessonId, p]));
    for (const place of progress) {
      const current = places.get(place.lessonId);
      if (!current || Date.parse(current.openedAt) <= Date.parse(place.openedAt))
        tables.progress.put(place);
    }
    tables.library.put(library, "library");
    return true;
  });
}

// ----------------------------------------------------------------------------

/**
 * Keep the copy and the server up to date with each other while Flute is open.
 * `onReconnect` is called when Flute can be reached again, and has all changes.
 */
export function keepInSync(onReconnect: () => void): () => void {
  let updatedAt = 0;
  let timer: number | undefined;
  const updateSoon = (delay: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      updatedAt = Date.now();
      void updateCopy();
    }, delay);
  };
  setStatus(null);
  loadStatus().catch((err) => console.warn("Couldn't read the offline copy:", err));
  // Not right away, so that the page that was opened comes first
  updateSoon(1_500);
  setServerChangeListener(() => updateSoon(3_000));

  const tryAgain = async () => {
    if (isOffline()) {
      const signal = AbortSignal.timeout(5_000);
      await apiFetch("/health", { signal }).catch(() => {});
    }
    if (!isOffline()) await sendChanges();
  };
  const retry = window.setInterval(() => {
    if (document.visibilityState === "visible") void tryAgain();
  }, 20_000);

  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    void tryAgain();
    if (Date.now() - updatedAt > 5 * MINUTE) updateSoon(500);
  };
  let wasOffline = isOffline();
  const unsubscribe = subscribeToConnection(async () => {
    if (isOffline() === wasOffline) return;
    wasOffline = isOffline();
    if (wasOffline || !(await sendChanges())) return;
    onReconnect();
    updateSoon(500);
  });
  window.addEventListener("online", tryAgain);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearTimeout(timer);
    window.clearInterval(retry);
    setServerChangeListener(() => {});
    unsubscribe();
    window.removeEventListener("online", tryAgain);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
