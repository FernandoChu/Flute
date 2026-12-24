import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { and, count, eq, gte } from "drizzle-orm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flute-test-"));
process.env.DATABASE_FILE = path.join(dir, "test.db");
process.env.MONTHLY_TRANSLATION_CHARS_PER_USER = "100";
process.env.MONTHLY_TRANSLATION_CHARS_TOTAL = "150";

const { closeDatabase, db, transaction } = await import("./db");
const { collections, languages, lessons, sessions, users, wordReviews, words } =
  await import("./schema");
const { withUsageLimit } = await import("./services/usage/usage.service");
const { createWord, markNewWordsKnown, unmarkKnown, updateWord, batchUpdateStatus } = await import("./services/word.service");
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
    const { words: saved, changed } = markNewWordsKnown(userId, languageId, [
      { term: "leer" },
      { term: "nieuw" },
      { term: "zo'n", contextSentence: 'Zo’n "dag".' },
    ]);
    const byTerm = Object.fromEntries(saved.map((w) => [w.term, w]));
    expect(byTerm["leer"].status).toBe(2);
    expect(byTerm["nieuw"]).toMatchObject({ status: 5, translation: "new" });
    expect(byTerm["zo'n"]).toMatchObject({ status: 5, contextSentence: 'Zo’n "dag".' });
    expect(byTerm["zo'n"].createdAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(changed).toEqual({ created: [byTerm["zo'n"].id], updated: [byTerm["nieuw"].id] });
  });

  it("can be unmarked as known", () => {
    const statusOf = (term: string) =>
      db.select().from(words).where(and(eq(words.userId, userId), eq(words.term, term))).get()?.status;
    createWord({ userId, languageId, term: "al bekend", status: 5 });
    createWord({ userId, languageId, term: "opgeslagen", status: 0, translation: "saved" });
    const terms = ["al bekend", "opgeslagen", "ongezien", "vertaald", "veranderd"];
    const mark = () => markNewWordsKnown(userId, languageId, terms.map((term) => ({ term })));
    const { words: saved, changed } = mark();
    const id = (term: string) => saved.find((w) => w.term === term)!.id;
    updateWord(id("vertaald"), { translation: "translated" });
    updateWord(id("veranderd"), { status: 3 });

    // Someone else's words stay as they are
    expect(unmarkKnown(otherId, changed)).toEqual({ deleted: [], reset: [] });

    const { deleted, reset } = unmarkKnown(userId, changed);
    expect(deleted.map((w) => w.term)).toEqual(["ongezien"]);
    expect(reset.map((w) => w.term).sort()).toEqual(["opgeslagen", "vertaald"]);
    expect(terms.map(statusOf)).toEqual([5, 0, undefined, 0, 3]);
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
