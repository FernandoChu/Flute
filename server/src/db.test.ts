import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

// Needs the generated Prisma client (`npx prisma generate`)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flute-test-"));
process.env.DATABASE_FILE = path.join(dir, "test.db");
process.env.MONTHLY_TRANSLATION_CHARS_PER_USER = "100";
process.env.MONTHLY_TRANSLATION_CHARS_TOTAL = "150";

const migrations = path.join(__dirname, "../prisma/migrations");
const sqlite = await new PrismaBetterSqlite3({ url: process.env.DATABASE_FILE }).connect();
for (const name of fs.readdirSync(migrations).sort()) {
  const file = path.join(migrations, name, "migration.sql");
  if (fs.existsSync(file)) await sqlite.executeScript(fs.readFileSync(file, "utf-8"));
}
await sqlite.dispose();

const { prisma } = await import("./db");
const { withUsageLimit } = await import("./services/usage/usage.service");
const { createWord, markNewWordsKnown, batchUpdateStatus } = await import("./services/word.service");
const { createSession, findSession, deleteSession, SESSION_LIFETIME } = await import("./services/session");

let userId: string;
let otherId: string;
let languageId: number;

beforeAll(async () => {
  userId = (await prisma.user.create({ data: { username: "a", passwordHash: "secret" } })).id;
  otherId = (await prisma.user.create({ data: { username: "b" } })).id;
  languageId = (await prisma.language.create({ data: { code: "nl", name: "Dutch" } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("transactions", () => {
  it("don't undo another request's changes when they roll back", async () => {
    let markOpen = () => {};
    const isOpen = new Promise<void>((resolve) => (markOpen = resolve));
    const tx = prisma.$transaction(async (tx) => {
      await tx.language.create({ data: { code: "x1", name: "in transaction" } });
      markOpen();
      await sleep(100);
      throw new Error("roll back");
    });
    await isOpen;
    // Prisma only runs a query once something waits for it
    const other = Promise.all([
      prisma.language.create({ data: { code: "x2", name: "other request" } }),
    ]);
    await expect(tx).rejects.toThrow("roll back");
    await other;

    const found = await prisma.language.findMany({ where: { code: { in: ["x1", "x2"] } } });
    expect(found.map((l) => l.code)).toEqual(["x2"]);
  });

  it("run one after another without hanging", async () => {
    const codes = Array.from({ length: 20 }, (_, i) => `t${i}`);
    await Promise.all(
      codes.flatMap((code) => [
        prisma.$transaction(async (tx) => {
          await tx.language.create({ data: { code, name: code } });
          await tx.language.update({ where: { code }, data: { name: "done" } });
        }),
        prisma.language.count(),
      ]),
    );
    expect(await prisma.language.count({ where: { name: "done" } })).toBe(20);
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
  it("can be saved many times at once", async () => {
    const saved = await Promise.all(
      Array.from({ length: 10 }, () => createWord({ userId, languageId, term: "hond", status: 1 })),
    );
    expect(new Set(saved.map((w) => w.id)).size).toBe(1);
    expect(saved[0].review).not.toBeNull();
  });

  it("keep their review when their status changes", async () => {
    const word = await createWord({ userId, languageId, term: "kat", status: 1 });
    await prisma.wordReview.update({ where: { wordId: word.id }, data: { reps: 7 } });
    await batchUpdateStatus(userId, [word.id], 2);
    await createWord({ userId, languageId, term: "kat", status: 3 });
    expect((await prisma.wordReview.findUnique({ where: { wordId: word.id } }))?.reps).toBe(7);
  });

  it("are only marked known if they are new", async () => {
    await createWord({ userId, languageId, term: "leer", status: 2 });
    await createWord({ userId, languageId, term: "nieuw", status: 0, translation: "new" });
    const before = Date.now();
    const saved = await markNewWordsKnown(userId, languageId, [
      { term: "leer" },
      { term: "nieuw" },
      { term: "zo'n", contextSentence: 'Zo’n "dag".' },
    ]);
    const byTerm = Object.fromEntries(saved.map((w) => [w.term, w]));
    expect(byTerm["leer"].status).toBe(2);
    expect(byTerm["nieuw"]).toMatchObject({ status: 5, translation: "new" });
    expect(byTerm["zo'n"]).toMatchObject({ status: 5, contextSentence: 'Zo’n "dag".' });
    // Raw SQL has to store dates the way Prisma does
    expect(byTerm["zo'n"].createdAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(
      await prisma.word.count({ where: { term: "zo'n", createdAt: { gte: new Date(before) } } }),
    ).toBe(1);
  });
});

describe("sessions", () => {
  it("belong to a user until they are deleted", async () => {
    const token = await createSession(userId);
    const session = await findSession(token);
    expect(session?.user.id).toBe(userId);
    expect(session?.renewed).toBe(false);
    expect(session?.user).not.toHaveProperty("passwordHash");
    expect((await prisma.session.findMany()).some((s) => s.id === token)).toBe(false);

    await deleteSession(token);
    expect(await findSession(token)).toBeNull();
    expect(await findSession("made-up")).toBeNull();
  });

  it("are extended while in use, and expire", async () => {
    const token = await createSession(userId);
    const in2Days = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    await prisma.session.updateMany({ data: { expiresAt: in2Days } });
    expect((await findSession(token))?.renewed).toBe(true);
    const { expiresAt } = await prisma.session.findFirstOrThrow();
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + SESSION_LIFETIME - 60_000);

    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    expect(await findSession(token)).toBeNull();
  });
});
