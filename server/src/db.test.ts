import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, count, eq, gte } from "drizzle-orm";
import { previewChange, type Change, type ChangeContent, type Word } from "shared";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flute-test-"));
process.env.DATABASE_FILE = path.join(dir, "test.db");
process.env.MONTHLY_TRANSLATION_CHARS_PER_USER = "100";
process.env.MONTHLY_TRANSLATION_CHARS_TOTAL = "150";

const { closeDatabase, db, transaction } = await import("./db");
const { collections, languages, lessonProgress, lessons, sessions, users, wordReviews, words } =
  await import("./schema");
const { withUsageLimit } = await import("./services/usage/usage.service");
const { createWord, markNewWordsKnown, unmarkKnown, updateWord, batchUpdateStatus } = await import("./services/word.service");
const { applyChanges } = await import("./services/change.service");
const { getOfflineCopy, getTexts } = await import("./services/offline.service");
const { rateReview, undoRating } = await import("./services/review.service");
const { createSession, findSession, deleteSession, SESSION_LIFETIME } = await import("./services/session");

let userId: string;
let otherId: string;
let languageId: number;

beforeAll(() => {
  userId = db.insert(users).values({ username: "a", passwordHash: "secret" }).returning().get().id;
  otherId = db.insert(users).values({ username: "b" }).returning().get().id;
  languageId = db.insert(languages).values({ code: "nl", name: "Dutch" }).returning().get().id;
});

afterAll(() => {
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});

const getWord = (term: string) =>
  db.select().from(words).where(and(eq(words.userId, userId), eq(words.term, term))).get();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("transactions", () => {
  const add = (code: string) => db.insert(languages).values({ code, name: code }).run();
  const codes = () => db.select().from(languages).all().map((l) => l.code);

  it("save everything or nothing", () => {
    expect(() =>
      transaction<void>(() => {
        add("x1");
        transaction(() => add("x2"));
        throw new Error("roll back");
      }),
    ).toThrow("roll back");
    expect(codes()).toEqual(["nl"]);

    transaction(() => {
      add("x1");
      add("x2");
    });
    expect(codes()).toEqual(["nl", "x1", "x2"]);
  });

  it("can't be async", () => {
    // @ts-expect-error it would end at the first `await`
    const run = () => transaction(async () => add("x3"));
    expect(run).toBeFunction();
  });
});

describe("foreign keys", () => {
  it("delete the lessons of a deleted collection", () => {
    const { id: collectionId } = db
      .insert(collections)
      .values({ userId, title: "c", sourceLanguageId: languageId, targetLanguageId: languageId })
      .returning()
      .get();
    db.insert(lessons).values({ collectionId, title: "l", textContent: "t" }).run();
    db.delete(collections).where(eq(collections.id, collectionId)).run();
    expect(db.select().from(lessons).all()).toEqual([]);
  });

  it("refuse unknown languages", () => {
    expect(() => createWord({ userId, languageId: 999, term: "x" })).toThrow();
  });
});

describe("usage limits", () => {
  const call = (user: string, text: string) =>
    withUsageLimit(user, "google", text, async () => sleep(5)).then(
      () => true,
      () => false,
    );

  it("hold for parallel requests, per user and in total", async () => {
    const own = await Promise.all(Array.from({ length: 30 }, () => call(userId, "x".repeat(10))));
    expect(own.filter(Boolean)).toHaveLength(10);
    const others = await Promise.all(Array.from({ length: 30 }, () => call(otherId, "x".repeat(10))));
    expect(others.filter(Boolean)).toHaveLength(5);
  });
});

describe("words", () => {
  it("are updated when they are saved again", () => {
    const first = createWord({ userId, languageId, term: "hond", status: 1, notes: "n" });
    const again = createWord({ userId, languageId, term: "hond", translation: "dog" });
    expect(first.review).not.toBeNull();
    expect(again).toMatchObject({ id: first.id, status: 1, notes: "n", translation: "dog" });
    expect(again.review).toEqual(first.review);
    // Nothing to change
    expect(createWord({ userId, languageId, term: "hond" }).translation).toBe("dog");
    expect(createWord({ userId, languageId, term: "hond", translation: null }).translation).toBeNull();
  });

  it("keep their review when their status changes", () => {
    const word = createWord({ userId, languageId, term: "kat", status: 1 });
    db.update(wordReviews).set({ reps: 7 }).where(eq(wordReviews.wordId, word.id)).run();
    batchUpdateStatus(userId, [word.id], 2);
    expect(createWord({ userId, languageId, term: "kat", status: 3 }).review?.reps).toBe(7);
  });

  it("only change for their own user", () => {
    const word = createWord({ userId, languageId, term: "vis", status: 1 });
    expect(batchUpdateStatus(otherId, [word.id], 5)).toEqual({ updated: 0 });
    expect(batchUpdateStatus(userId, [word.id], 5)).toEqual({ updated: 1 });
  });

  it("are only marked known if they are new", () => {
    createWord({ userId, languageId, term: "leer", status: 2 });
    createWord({ userId, languageId, term: "nieuw", status: 0, translation: "new" });
    const before = Date.now();
    markNewWordsKnown(userId, languageId, [
      { term: "leer" },
      { term: "nieuw" },
      { term: "zo'n", contextSentence: 'Zo’n "dag".' },
    ]);
    expect(getWord("leer")?.status).toBe(2);
    expect(getWord("nieuw")).toMatchObject({ status: 5, translation: "new" });
    expect(getWord("zo'n")).toMatchObject({ status: 5, contextSentence: 'Zo’n "dag".' });
    expect(getWord("zo'n")!.createdAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("can be unmarked as known", () => {
    createWord({ userId, languageId, term: "al bekend", status: 5 });
    createWord({ userId, languageId, term: "opgeslagen", status: 0, translation: "saved" });
    const terms = ["al bekend", "opgeslagen", "ongezien", "vertaald", "veranderd"];
    markNewWordsKnown(userId, languageId, terms.map((term) => ({ term })));
    updateWord(getWord("vertaald")!.id, { translation: "translated" });
    updateWord(getWord("veranderd")!.id, { status: 3 });
    const marked = { created: ["ongezien", "vertaald", "veranderd"], updated: ["opgeslagen"] };
    const statuses = () => terms.map((term) => getWord(term)?.status);

    // Someone else's words stay as they are
    unmarkKnown(otherId, languageId, marked);
    expect(statuses()).toEqual([5, 5, 5, 5, 3]);

    unmarkKnown(userId, languageId, marked);
    expect(statuses()).toEqual([5, 0, undefined, 0, 3]);
  });

  it("can be compared by date", () => {
    const { createdAt } = createWord({ userId, languageId, term: "datum" });
    const since = (date: Date) =>
      db
        .select({ n: count() })
        .from(words)
        .where(and(eq(words.term, "datum"), gte(words.createdAt, date)))
        .get()!.n;
    expect(since(createdAt)).toBe(1);
    expect(since(new Date(createdAt.getTime() + 1))).toBe(0);
  });
});

describe("changes made offline", () => {
  const MINUTE = 60_000;
  let ids = 0;
  const change = (content: ChangeContent, at = Date.now()): Change => ({
    id: `change-${++ids}`,
    at,
    ...content,
  });
  const setWord = (term: string, fields: object, at?: number) =>
    change({ type: "word", languageId, term, fields } as ChangeContent, at);
  const send = (...changes: Change[]) => applyChanges(userId, changes, Date.now());
  const addLesson = (owner = userId) => {
    const { id: collectionId } = db
      .insert(collections)
      .values({ userId: owner, title: "c", sourceLanguageId: languageId, targetLanguageId: languageId })
      .returning()
      .get();
    return db.insert(lessons).values({ collectionId, title: "l", textContent: "Tekst" }).returning().get();
  };
  const progressIn = (lessonId: string) =>
    db.select().from(lessonProgress).where(eq(lessonProgress.lessonId, lessonId)).get();

  it("are made in order, and return the words", () => {
    const { words: saved, missing } = send(
      setWord("Fiets", { status: { from: 0, to: 1 } }),
      setWord("fiets", { status: { from: 1, to: 2 }, translation: { from: null, to: "bike" } }),
      change({ type: "mark-known", languageId, words: [{ term: "fiets" }, { term: "Auto" }] }),
      change({ type: "mark-known", languageId, words: [{ term: "bus" }] }),
      change({ type: "unmark-known", languageId, created: ["bus"], updated: [] }),
    );
    expect(saved.map((w) => [w.term, w.status, w.translation]).sort()).toEqual([
      ["auto", 5, null],
      ["fiets", 2, "bike"],
    ]);
    expect(missing).toEqual([{ languageId, term: "bus" }]);
    // It can be reviewed
    expect(db.select().from(wordReviews).where(eq(wordReviews.wordId, getWord("fiets")!.id)).get()).toBeDefined();
  });

  it("are made only once, even if they are sent again", () => {
    const first = setWord("dubbel", { status: { from: 0, to: 2 } });
    send(first);
    // Another device puts it back
    updateWord(getWord("dubbel")!.id, { status: 0 });
    expect(send(first).words).toMatchObject([{ term: "dubbel", status: 0 }]);
    // Another user can't take the id
    applyChanges(otherId, [first], Date.now());
    expect(getWord("dubbel")?.status).toBe(0);
  });

  it("lose from later changes on another device, but only to the same field", () => {
    const id = createWord({ userId, languageId, term: "beide", status: 1 }).id;
    updateWord(id, { status: 4 });
    const old = Date.now() - 60 * MINUTE;
    send(
      setWord("beide", { status: { from: 1, to: 2 }, notes: { from: null, to: "n" } }, old),
      setWord("beide", { status: { from: 2, to: 3 }, translation: { from: null, to: "both" } }, old + 1),
    );
    expect(getWord("beide")).toMatchObject({ status: 4, notes: "n", translation: "both" });
  });

  it("win from earlier changes on another device", () => {
    const id = createWord({ userId, languageId, term: "later", status: 1 }).id;
    updateWord(id, { status: 4 });
    db.update(words).set({ updatedAt: new Date(Date.now() - 60 * MINUTE) }).where(eq(words.id, id)).run();
    const at = Date.now() - 30 * MINUTE;
    send(
      setWord("later", { notes: { from: null, to: "n" } }, at),
      setWord("later", { status: { from: 1, to: 2 } }, at + 1),
    );
    expect(getWord("later")).toMatchObject({ status: 2, notes: "n" });
  });

  it("allow for a wrong clock on the device", () => {
    const id = createWord({ userId, languageId, term: "klok", status: 1 }).id;
    updateWord(id, { status: 4 });
    db.update(words).set({ updatedAt: new Date(Date.now() - 60 * MINUTE) }).where(eq(words.id, id)).run();
    // Made 30 minutes ago, by a clock that is a day behind
    const phoneNow = Date.now() - 24 * 60 * MINUTE;
    applyChanges(userId, [setWord("klok", { status: { from: 1, to: 2 } }, phoneNow - 30 * MINUTE)], phoneNow);
    expect(getWord("klok")?.status).toBe(2);
  });

  it("only move the place in a lesson to where it was read last", () => {
    const { id: lessonId } = addLesson();
    const place = (position: number, at: number) =>
      change({ type: "progress", lessonId, currentPage: 0, position }, at);
    const now = Date.now();
    send(place(10, now - 1000), place(20, now - 500));
    expect(progressIn(lessonId)?.position).toBe(20);
    send(place(5, now - 60 * MINUTE));
    expect(progressIn(lessonId)?.position).toBe(20);
  });

  it("that aren't possible don't stop the others", () => {
    const { id: foreign } = addLesson(otherId);
    const bad = (content: object) => change(content as ChangeContent);
    const { words: saved } = send(
      bad({ type: "progress", lessonId: "gone", currentPage: 0, position: 0 }),
      bad({ type: "progress", lessonId: foreign, currentPage: 0, position: 0 }),
      bad({ type: "word", languageId: 999, term: "x", fields: {} }),
      bad({ type: "word", languageId, term: 5, fields: {} }),
      bad({ type: "word", languageId, term: "x", fields: { status: { from: 0, to: 9 } } }),
      bad({ type: "word", languageId, term: "x", fields: { userId: { from: "", to: otherId } } }),
      bad({ type: "word", languageId, term: "x" }),
      bad({ type: "mark-known", languageId, words: [null] }),
      bad({ type: "nonsense", languageId }),
      null as unknown as Change,
      setWord("verder", { status: { from: 0, to: 1 } }),
    );
    expect(saved.map((w) => w.term)).toEqual(["verder"]);
    expect(progressIn(foreign)).toBeUndefined();
    expect(getWord("x")).toBeUndefined();
  });

  it("have the result that the device shows", () => {
    // Repeatable random numbers
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const terms = ["r1", "r2", "r3", "r4", "r5"];
    const some = () => terms.filter(() => random(2) === 0);
    const shown = new Map<string, Word>();
    const statuses = new Set<unknown>();
    for (let i = 0; i < 400; i++) {
      const term = terms[random(5)];
      const now = shown.get(term);
      const made = [
        () => setWord(term, { status: { from: now?.status ?? 0, to: random(7) } }),
        () => setWord(term, { translation: { from: now?.translation ?? null, to: random(2) ? "t" : null } }),
        () => change({ type: "mark-known", languageId, words: some().map((term) => ({ term, contextSentence: "s" })) }),
        () => change({ type: "unmark-known", languageId, created: some(), updated: some() }),
      ][random(4)]();
      for (const [t, word] of previewChange(made as never, (t) => shown.get(t)))
        if (word) shown.set(t, word);
        else shown.delete(t);
      send(made);
      for (const t of terms) {
        const pick = (w?: { status: number; translation: string | null; contextSentence: string | null }) =>
          w && [w.status, w.translation, w.contextSentence];
        expect(pick(getWord(t))).toEqual(pick(shown.get(t)));
        statuses.add(getWord(t)?.status);
      }
    }
    expect(statuses.size).toBe(8);
  });
});

describe("the offline copy", () => {
  it("has only the user's own things, and the words changed since the last time", async () => {
    const first = getOfflineCopy(userId);
    expect(first.words).toHaveLength(first.wordCount);
    const owned = new Set(first.collections.map((c) => c.id));
    expect(first.lessons.length).toBeGreaterThan(0);
    expect(first.lessons.every((l) => owned.has(l.collectionId))).toBe(true);
    expect(getTexts(userId, [first.lessons[0].id])).toMatchObject([{ textContent: "Tekst" }]);
    expect(getTexts(otherId, [first.lessons[0].id])).toEqual([]);

    await sleep(5);
    createWord({ userId, languageId, term: "sindsdien" });
    const next = getOfflineCopy(userId, new Date(first.now.getTime() + 1));
    expect(next.words.map((w) => w.term)).toEqual(["sindsdien"]);
    expect(next.wordCount).toBe(first.wordCount + 1);
  });
});

describe("ratings", () => {
  it("can be undone, once", () => {
    const { id } = createWord({ userId, languageId, term: "kaart", status: 1 });
    const review = () => db.select().from(wordReviews).where(eq(wordReviews.wordId, id)).get()!;
    const fresh = review();

    const first = rateReview(fresh, 3);
    expect(first).toMatchObject({ reps: 1, id: fresh.id });
    expect(first.lastReview).toBeInstanceOf(Date);
    const second = rateReview(first, 4);
    expect(second.due.getTime()).toBeGreaterThan(first.due.getTime());

    // Exactly as it was, dates included
    expect(undoRating(second)).toEqual({ ...first, previous: null });
    expect(undoRating(review())).toBeNull();

    // The very first rating
    expect(undoRating(rateReview({ ...fresh }, 1))).toEqual(fresh);
  });
});

describe("sessions", () => {
  it("belong to a user until they are deleted", () => {
    const token = createSession(userId);
    const session = findSession(token);
    expect(session?.user.id).toBe(userId);
    expect(session?.renewed).toBe(false);
    expect(session?.user).not.toHaveProperty("passwordHash");
    expect(db.select().from(sessions).all().some((s) => s.id === token)).toBe(false);

    deleteSession(token);
    expect(findSession(token)).toBeNull();
    expect(findSession("made-up")).toBeNull();
  });

  it("are extended while in use, and expire", () => {
    const token = createSession(userId);
    const in2Days = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    db.update(sessions).set({ expiresAt: in2Days }).run();
    expect((findSession(token))?.renewed).toBe(true);
    const { expiresAt } = db.select().from(sessions).get()!;
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + SESSION_LIFETIME - 60_000);

    db.update(sessions).set({ expiresAt: new Date(Date.now() - 1) }).run();
    expect(findSession(token)).toBeNull();
  });
});
