import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo, Server } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import express from "express";
import { eq, sql } from "drizzle-orm";
import type { Chat, ChatEvent, ChatRecap, ChatSummary, ChatTurn, Explanation } from "shared";
import type { ChatProvider, Question, ReplyRequest } from "./provider";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flute-chat-test-"));
process.env.DATABASE_FILE = path.join(dir, "test.db");
process.env.UPLOADS_DIR = path.join(dir, "uploads");
process.env.ENCRYPTION_KEY = "test";
// Never started, because the provider is replaced
process.env.CLAUDE_PATH = "claude";

// All tests together ask for more than one user may in a minute
const noLimit = (_req: unknown, _res: unknown, next: () => void) => next();
mock.module("../../middleware/rateLimit", () => ({ chatRateLimit: noLimit }));

const { closeDatabase, db } = await import("../../db");
const { chats, chatTurns, collections, explanations, languages, lessonProgress, lessons, users, wordReviews, words } =
  await import("../../schema");
const { createSession } = await import("../session");
const { ChatFailure, setProvider } = await import("./provider");
const { saveToken } = await import("./login");
const { failInterruptedTurns } = await import("./turns");
const { errorHandler } = await import("../../middleware/errorHandler");
const { default: routes } = await import("../../routes/chats");

/** Answers when the test says so */
class FakeProvider implements ChatProvider {
  requests: ReplyRequest[] = [];
  questions: Question<unknown>[] = [];
  closed: (string | undefined)[] = [];
  answers: unknown[] = [];
  #say: (text: string) => void = () => {};
  #end: { resolve: () => void; reject: (err: Error) => void } | null = null;
  auto: string | null = "Hoi! Hoe gaat het?";

  async reply(request: ReplyRequest, onText: (text: string) => void, signal: AbortSignal) {
    signal.throwIfAborted();
    this.requests.push(request);
    if (this.auto !== null) {
      onText(this.auto);
      return this.auto;
    }
    let text = "";
    this.#say = (part) => {
      text += part;
      onText(part);
    };
    await new Promise<void>((resolve, reject) => {
      this.#end = { resolve, reject };
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return text;
  }
  say = (text: string) => this.#say(text);
  end = () => this.#end!.resolve();
  fail = (err: Error) => this.#end!.reject(err);

  async ask<T>(question: Question<T>): Promise<T> {
    this.questions.push(question as Question<unknown>);
    const answer = this.answers.shift();
    if (answer === undefined) throw new ChatFailure("CLAUDE_FAILED", "No answer");
    return question.answer.parse(answer);
  }
  test = async () => {};
  usage = () => ({ fiveHour: { used: 0.25, resetsAt: null }, sevenDay: null });
  close(chatId?: string) {
    this.closed.push(chatId);
  }
}

let claude: FakeProvider;
let server: Server;
let base: string;
let userId: string;
let dutch: number;
let english: number;
const cookies: Record<string, string> = {};

beforeAll(async () => {
  const language = (code: string, name: string) =>
    db.insert(languages).values({ code, name }).returning().get().id;
  dutch = language("nl", "Dutch");
  english = language("en", "English");
  for (const username of ["chatter", "stranger"]) {
    const { id } = db
      .insert(users)
      .values({ username, studyLanguageId: dutch, nativeLanguageId: english })
      .returning()
      .get();
    if (username === "chatter") {
      userId = id;
      saveToken(id, "test");
    }
    cookies[username] = `flute_session=${createSession(id)}`;
  }
  const app = express().use(express.json({ limit: "10mb" })).use("/chats", routes).use(errorHandler);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/chats`;
});

afterAll(() => {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  claude = new FakeProvider();
  setProvider(claude);
  db.delete(chats).run();
  db.delete(words).where(eq(words.userId, userId)).run();
  db.update(users).set({ chatSettings: null }).run();
});

const request = (method: string, url: string, body?: unknown, username = "chatter") =>
  fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", cookie: cookies[username] },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await request(method, url, body);
  const json = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${json.error.message}`);
  return json.data;
}

const start = (body: object = {}) => call<Chat>("POST", "", body);
const read = (id: string) => call<Chat>("GET", `/${id}`);
const NO_MISTAKES = { corrected: "", notes: [] };

/** Reads the events of an answer one at a time */
async function open(chatId: string, body: object, signal?: AbortSignal) {
  const res = await fetch(`${base}/${chatId}/turns`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: cookies.chatter },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.json()).error.message}`);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  const next = async (): Promise<ChatEvent | null> => {
    while (!rest.includes("\n")) {
      const { value, done } = await reader.read();
      if (done) return null;
      rest += value;
    }
    const line = rest.slice(0, rest.indexOf("\n"));
    rest = rest.slice(line.length + 1);
    return line ? JSON.parse(line) : next();
  };
  const all = async () => {
    const events: ChatEvent[] = [];
    for (let e = await next(); e; e = await next()) events.push(e);
    return events;
  };
  return { next, all };
}
const id = () => crypto.randomUUID();
const send = async (chatId: string, text: string, turnId: string = id()) =>
  (await open(chatId, { id: turnId, text })).all();
const until = async (check: () => unknown) => {
  for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(5);
  expect(check()).toBeTruthy();
};

describe("access", () => {
  it("is only for users with a Claude token", async () => {
    const chat = await start();
    const status = async (username: string) =>
      (await (await request("GET", "/status", undefined, username)).json()).data.enabled;
    expect(await status("chatter")).toBe(true);
    expect(await status("stranger")).toBe(false);
    expect((await request("GET", `/${chat.id}`, undefined, "stranger")).status).toBe(404);
    expect((await fetch(`${base}/status`)).status).toBe(401);
  });

  it("doesn't reach the chats and lessons of others", async () => {
    const stranger = db.select().from(users).where(eq(users.username, "stranger")).get()!;
    const theirs = db
      .insert(chats)
      .values({
        userId: stranger.id,
        languageId: dutch,
        nativeLanguageId: english,
        title: "t",
        kind: "chat",
        settings: (await start()).settings,
      })
      .returning()
      .get();
    const collection = db
      .insert(collections)
      .values({ userId: stranger.id, title: "c", sourceLanguageId: dutch, targetLanguageId: english })
      .returning()
      .get();
    const lesson = db
      .insert(lessons)
      .values({ collectionId: collection.id, title: "l", textContent: "Geheim" })
      .returning()
      .get();
    for (const [method, url, body] of [
      ["GET", `/${theirs.id}`],
      ["PUT", `/${theirs.id}`, { title: "x" }],
      ["DELETE", `/${theirs.id}`],
      ["POST", `/${theirs.id}/turns`, { id: id(), text: "Hoi" }],
      ["POST", `/${theirs.id}/suggestions`],
      ["GET", `/${theirs.id}/pictures/x.jpg`],
    ] as const)
      expect((await request(method, url, body)).status).toBe(404);
    expect((await request("POST", "", { kind: "lesson", lessonId: lesson.id })).status).toBe(403);
    expect((await request("POST", "/explanations", { id: crypto.randomUUID(), lessonId: lesson.id, question: "?" })).status).toBe(403);
    const mine = await start();
    await send(mine.id, "Hoi");
    expect((await request("POST", `/${mine.id}/lesson`, { collectionId: collection.id })).status).toBe(403);
    expect(claude.questions).toHaveLength(1); // Only the check of "Hoi"
  });
});

describe("messages", () => {
  it("are answered, saved and used for the next answer", async () => {
    const chat = await start();
    const first = id();
    claude.answers = [{ corrected: "Hallo!", notes: [{ before: "Halo", after: "Hallo", why: "Two l's", kind: "mistake" }] }];
    const events = await send(chat.id, "Halo!", first);
    expect(events.map((e) => e.type).sort()).toEqual(["correction", "delta", "done", "start", "usage"]);
    expect(claude.requests[0]).toMatchObject({ previousTurnId: null });
    expect(claude.requests[0].text).toStartWith("Halo!\n\n<note-from-flute>");

    await send(chat.id, "Goed!");
    expect(claude.requests[1]).toMatchObject({ previousTurnId: first });
    expect(claude.requests[1].context().history).toEqual([
      { text: "Halo!", reply: "Hoi! Hoe gaat het?", picture: undefined },
    ]);
    const saved = await read(chat.id);
    expect(saved.title).toBe("Halo!");
    expect(saved.turns).toMatchObject([
      { text: "Halo!", state: "done", correction: { corrected: "Hallo!" } },
      // The check failed, but the reply is there
      { text: "Goed!", state: "done", correction: null, reply: "Hoi! Hoe gaat het?" },
    ]);
    expect(await call<ChatSummary[]>("GET", "")).toMatchObject([{ preview: "Hoi! Hoe gaat het?" }]);
  });

  it("can be sent twice", async () => {
    const chat = await start();
    const turn = id();
    claude.auto = null;
    const first = await open(chat.id, { id: turn, text: "Hoi" });
    await until(() => claude.requests.length);
    claude.say("Hal");
    const second = await open(chat.id, { id: turn, text: "Hoi" });
    expect(await second.next()).toMatchObject({ type: "start", turn: { reply: "Hal", state: "running" } });
    claude.say("lo");
    claude.end();
    expect((await first.all()).at(-1)).toMatchObject({ type: "done", turn: { reply: "Hallo" } });
    expect((await second.all()).at(-1)).toMatchObject({ type: "done", turn: { reply: "Hallo" } });
    expect(await send(chat.id, "Hoi", turn)).toMatchObject([{ type: "done", turn: { reply: "Hallo" } }]);
    expect(claude.requests).toHaveLength(1);
    expect((await read(chat.id)).turns).toHaveLength(1);
  });

  it("are answered when the browser is gone", async () => {
    const chat = await start();
    claude.auto = null;
    const browser = new AbortController();
    const stream = await open(chat.id, { id: id(), text: "Hoi" }, browser.signal);
    await stream.next();
    await until(() => claude.requests.length);
    browser.abort();
    await Bun.sleep(20);
    claude.say("Hallo");
    claude.end();
    await until(() => db.select().from(chatTurns).get()?.state === "done");
    expect((await read(chat.id)).turns[0].reply).toBe("Hallo");
  });

  it("wait for the last answer", async () => {
    const chat = await start();
    const other = await start();
    claude.auto = null;
    const stream = await open(chat.id, { id: id(), text: "Een" });
    await until(() => claude.requests.length === 1);
    expect(send(chat.id, "Twee")).rejects.toThrow("409");

    // In another chat, they are answered after this one
    const later = await open(other.id, { id: id(), text: "Drie" });
    await Bun.sleep(20);
    expect(claude.requests).toHaveLength(1);
    claude.say("1");
    claude.end();
    expect((await stream.all()).at(-1)).toMatchObject({ turn: { text: "Een", reply: "1" } });
    await until(() => claude.requests.length === 2);
    claude.say("3");
    claude.end();
    expect((await later.all()).at(-1)).toMatchObject({ turn: { text: "Drie", reply: "3" } });
  });

  it("can be stopped, also while they wait", async () => {
    const chat = await start();
    const other = await start();
    const [turn, waiting] = [id(), id()];
    claude.auto = null;
    const stream = await open(chat.id, { id: turn, text: "Hoi" });
    await until(() => claude.requests.length);
    const later = await open(other.id, { id: waiting, text: "Hoi" });
    await call("POST", `/${other.id}/turns/${waiting}/stop`);
    expect((await later.all()).at(-1)).toMatchObject({ turn: { state: "stopped", reply: "" } });

    claude.say("Hallo, ik");
    await call("POST", `/${chat.id}/turns/${turn}/stop`);
    expect((await stream.all()).at(-1)).toMatchObject({ turn: { state: "stopped", reply: "Hallo, ik" } });
    claude.auto = "Oké.";
    await send(chat.id, "Wacht");
    expect(claude.requests.at(-1)!.context().history).toMatchObject([{ reply: "Hallo, ik" }]);
  });

  it("can be sent again after a limit", async () => {
    const chat = await start();
    const turn = id();
    claude.auto = null;
    const resetsAt = new Date("2026-01-01T18:00:00Z");
    const stream = await open(chat.id, { id: turn, text: "Hoi" });
    await until(() => claude.requests.length);
    claude.fail(new ChatFailure("PLAN_LIMIT", "Used up", resetsAt));
    expect((await stream.all()).at(-1)).toMatchObject({
      turn: { state: "failed", error: { code: "PLAN_LIMIT", resetsAt: resetsAt.toISOString() } },
    });
    claude.auto = "Hallo";
    expect((await send(chat.id, "Hoi", turn)).at(-1)).toMatchObject({ type: expect.anything() });
    expect((await read(chat.id)).turns).toMatchObject([{ state: "done", reply: "Hallo", error: null }]);
  });

  it("are marked as unanswered after a restart", async () => {
    const chat = await start();
    db.insert(chatTurns).values({ chatId: chat.id, id: id(), position: 0, text: "Hoi", state: "running" }).run();
    failInterruptedTurns();
    const [turn] = (await read(chat.id)).turns;
    expect(turn).toMatchObject({ state: "failed", error: { code: "INTERRUPTED" } });
    await send(chat.id, "Hoi", turn.id);
    expect((await read(chat.id)).turns).toMatchObject([{ state: "done" }]);
  });

  it("are gone with their chat, and so is the answer", async () => {
    const chat = await start();
    claude.auto = null;
    const stream = await open(chat.id, { id: id(), text: "Hoi" });
    await until(() => claude.requests.length);
    await call("DELETE", `/${chat.id}`);
    await stream.all();
    expect(claude.closed).toContain(chat.id);
    expect(db.select().from(chatTurns).all()).toEqual([]);
  });

  it("need to be valid", async () => {
    const chat = await start();
    expect(open(chat.id, { id: "../x", text: "Hoi" })).rejects.toThrow("400");
    expect(open(chat.id, { id: id(), text: "x".repeat(4001) })).rejects.toThrow("400");
    // Claude can start, but only once
    await send(chat.id, "");
    expect(claude.requests[0].text).toContain("<note-from-flute>");
    expect(claude.questions).toEqual([]);
    expect(send(chat.id, " ")).rejects.toThrow("400");
  });
});

describe("pictures", () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20, 1)]);

  it("are sent to Claude, kept, and deleted with the chat", async () => {
    const chat = await start();
    await (await open(chat.id, { id: id(), text: "", picture: jpeg.toString("base64") })).all();
    expect(claude.requests[0].picture).toEqual({ type: "image/jpeg", data: jpeg });
    const [{ imageUrl }] = (await read(chat.id)).turns;
    const url = imageUrl!.replace("/api/chats", "");
    const res = await request("GET", url);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(jpeg);
    expect((await request("GET", url, undefined, "stranger")).status).toBe(404);
    expect((await request("GET", `/${chat.id}/pictures/..%2F..%2Fx`)).status).toBe(404);

    await send(chat.id, "Mooi!");
    expect(claude.requests[1].context().history).toMatchObject([{ picture: { data: jpeg } }]);
    const { UPLOADS_DIR } = process.env;
    expect(fs.existsSync(path.join(UPLOADS_DIR!, "chat", chat.id))).toBe(true);
    await call("DELETE", `/${chat.id}`);
    expect(fs.existsSync(path.join(UPLOADS_DIR!, "chat", chat.id))).toBe(false);
  });

  it("have to be pictures", async () => {
    const chat = await start();
    const picture = Buffer.from("<svg onload=alert(1)>").toString("base64");
    expect(open(chat.id, { id: id(), picture })).rejects.toThrow("400");
    expect((await read(chat.id)).turns).toEqual([]);
  });
});

describe("words", () => {
  const addWord = (term: string, status: number, review: object = {}) => {
    const word = db
      .insert(words)
      .values({ userId, languageId: dutch, term, status, translation: `${term}-en` })
      .returning()
      .get();
    db.insert(wordReviews).values({ wordId: word.id, ...review }).run();
  };

  it("that are new are limited in what Claude writes", async () => {
    for (let i = 0; i < 300; i++) addWord(`w${"o".repeat(i)}`, 5);
    // 22 known words, and 3 of 25 (12%) that are new
    const known = "w wo woo ".repeat(8).split(" ").slice(0, 22).join(" ");
    const talk = async (settings: object, newWords: string[]) => {
      const chat = await start();
      await call("PUT", `/${chat.id}`, { settings: { corrections: "off", ...settings } });
      newWords.forEach((word, position) => {
        const reply = `${known} ${word} ${word} ${word}`;
        const turn = { chatId: chat.id, id: id(), position, text: "Hoi", reply };
        db.insert(chatTurns).values({ ...turn, state: "done" }).run();
      });
      await send(chat.id, "Hoi");
      return claude.requests.at(-1)!.text;
    };
    const NOTE = "may be new to the learner";
    expect(await talk({ newWords: 100 }, ["mist", "dauw", "wind"])).not.toContain(NOTE);
    expect(await talk({ level: "b2" }, ["zee", "duin", "strand"])).not.toContain(NOTE);
    expect(await talk({}, ["onweer", "bliksem", "hagel"])).toContain("such as onweer, bliksem, hagel.");
    // Claude used them before
    expect(await talk({}, ["mist", "onweer", "hagel"])).not.toContain(NOTE);
  });

  it("are only given to Claude when practising them", async () => {
    addWord("fiets", 1);
    addWord("molen", 5, { reps: 5 });
    addWord("gelezen", 5); // Only marked as known by finishing a page
    const reviews = db.select().from(wordReviews).all();

    const chat = await start();
    expect(chat.words).toEqual([]);
    await send(chat.id, "Hoi");
    const off = claude.requests[0].context();
    expect(off.instructions).not.toContain("fiets");
    expect(off.instructions).toContain("molen");
    expect(off.instructions).not.toContain("gelezen");
    expect(off.tools).toEqual([]);

    const { words: chosen } = await call<Chat>("PUT", `/${chat.id}`, { settings: { practise: true } });
    expect(chosen).toEqual([{ term: "fiets", translation: "fiets-en" }]);
    await send(chat.id, "Hoi");
    expect(claude.requests[1].key).not.toBe(claude.requests[0].key);
    const on = claude.requests[1].context();
    expect(on.instructions).toContain("- fiets (fiets-en)");
    expect(on.tools.map((t) => t.name)).toEqual(["find_words"]);
    expect(JSON.parse(on.tools[0].run({ containing: "FIE" }))).toMatchObject([{ term: "fiets" }]);

    // Chatting doesn't count as reviewing
    expect(db.select().from(wordReviews).all()).toEqual(reviews);
  });

  it("to practise start a chat with those", async () => {
    expect(start({ kind: "words" })).rejects.toThrow("400");
    const tomorrow = new Date(Date.now() + 86_400_000);
    for (let i = 0; i < 20; i++) addWord(`later${i}`, 2, { due: tomorrow });
    addWord("vandaag", 2, { due: new Date(0) });
    const chat = await start({ kind: "words" });
    expect(chat.settings.practise).toBe(true);
    expect(chat.words).toHaveLength(15);
    expect(chat.words[0].term).toBe("vandaag");
  });
});

describe("settings", () => {
  it("are the defaults for new chats", async () => {
    const before = await start();
    await call("PUT", "/settings", { corrections: "off", model: "haiku", level: "b1", newWords: 5 });
    expect((await start()).settings).toEqual({
      practise: false,
      corrections: "off",
      level: "b1",
      newWords: 5,
      model: "haiku",
    });
    expect((await read(before.id)).settings.corrections).toBe("always");
  });

  it("have a level for each language", async () => {
    const study = (languageId: number) =>
      db.update(users).set({ studyLanguageId: languageId }).where(eq(users.id, userId)).run();
    await call("PUT", "/settings", { level: "b1", newWords: 5 });
    study(english);
    expect((await start()).settings).toMatchObject({ level: "auto", newWords: 5 });
    await call("PUT", "/settings", { level: "c1" });
    study(dutch);
    expect((await start()).settings.level).toBe("b1");
  });

  it("can be chosen when a chat is started", async () => {
    await call("PUT", "/settings", { level: "b1", corrections: "off" });
    const chat = await start({ settings: { level: "a2", newWords: 20, model: "?" } });
    expect(chat.settings).toMatchObject({ level: "a2", newWords: 20, model: "sonnet", corrections: "off" });
    // The defaults stay as they are
    expect((await start()).settings.level).toBe("b1");
  });

  it("remind Claude of the level in each message", async () => {
    const chat = await start();
    // As it was saved before there were levels
    db.run(sql`UPDATE chats SET settings = '{"difficulty":"hard","model":"opus"}'`);
    expect((await read(chat.id)).settings).toMatchObject({ level: "auto", model: "opus" });
    await call("PUT", `/${chat.id}`, { settings: { level: "a2", corrections: "off" } });
    await send(chat.id, "Hoi");
    await send(chat.id, "Goed");
    for (const { text } of claude.requests) expect(text).toContain("CEFR level A2");
    expect(claude.requests[0].context().instructions).toContain("CEFR level A2");
  });

  it("decide when messages are checked", async () => {
    const chat = await start();
    await call("PUT", `/${chat.id}`, { settings: { corrections: "ask" } });
    await send(chat.id, "Hoi");
    expect(claude.questions).toEqual([]);
    claude.answers = [NO_MISTAKES];
    const [turn] = (await read(chat.id)).turns;
    const check = () => call("POST", `/${chat.id}/turns/${turn.id}/check`);
    expect(await check()).toEqual({ corrected: "Hoi", notes: [] });
    await check();
    expect(claude.questions).toHaveLength(1);
  });
});

describe("lessons", () => {
  const addLesson = (textContent: string) => {
    const collection = db
      .insert(collections)
      .values({ userId, title: "Boek", sourceLanguageId: dutch, targetLanguageId: english })
      .returning()
      .get();
    return db.insert(lessons).values({ collectionId: collection.id, title: "Les 1", textContent }).returning().get();
  };

  it("can be talked about, from the place where the user is", async () => {
    const lesson = addLesson("A".repeat(10_000) + "HIER" + "B".repeat(10_000));
    db.insert(lessonProgress).values({ userId, lessonId: lesson.id, position: 10_000 }).run();
    const chat = await start({ kind: "lesson", lessonId: lesson.id });
    expect(chat).toMatchObject({ title: "Les 1", lesson: { id: lesson.id } });
    await send(chat.id, "");
    const { instructions, tools } = claude.requests[0].context();
    expect(instructions).toContain("HIER");
    expect(tools.map((t) => t.name)).toEqual(["read_lesson"]);
    expect(tools[0].run({ part: 99 })).toStartWith("Part 4 of 4:\nB");

    // It outlives the lesson
    db.delete(lessons).where(eq(lessons.id, lesson.id)).run();
    expect((await read(chat.id)).lesson).toBeNull();
    await send(chat.id, "Hoi");
    expect(claude.requests[1].context().tools).toEqual([]);
  });

  it("can be explained, and asked more about", async () => {
    const lesson = addLesson("Het regent pijpenstelen vandaag.");
    const list = () => call<Explanation[]>("GET", `/explanations?lessonId=${lesson.id}`);
    const explain = (body: object) =>
      call<Explanation>("POST", "/explanations", { id: crypto.randomUUID(), lessonId: lesson.id, ...body });
    expect(await list()).toEqual([]);

    const selection = "regent pijpenstelen";
    claude.answers = [{ explanation: "It's pouring." }];
    const first = await explain({ selection, position: 4 });
    expect(first).toMatchObject({
      selection,
      position: 4,
      exchanges: [{ question: "", explanation: "It's pouring." }],
    });
    expect(claude.questions[0].text).toContain(`<selected>${selection}</selected>`);
    expect(explain({})).rejects.toThrow("400");

    const more = (question: string) =>
      call<Explanation>("POST", `/explanations/${first.id}/questions`, { question });
    claude.answers = [{ explanation: "The stems of clay pipes." }];
    expect((await more("What are pijpenstelen?")).exchanges[1]).toEqual({
      question: "What are pijpenstelen?",
      explanation: "The stems of clay pipes.",
    });
    const { text } = claude.questions[1];
    expect(text).toContain(`<selected>${selection}</selected>`);
    expect(text).toContain("You explained: It's pouring.");
    expect(text).toContain("<question>What are pijpenstelen?</question>");
    expect(more("")).rejects.toThrow("400");

    // Claude isn't asked for the same again
    expect((await explain({ selection })).id).toBe(first.id);
    expect((await explain({ id: first.id, question: "Anything" })).exchanges).toHaveLength(2);
    expect(claude.questions).toHaveLength(2);

    claude.answers = [{ explanation: "Today." }];
    const second = await explain({ question: "When?" });
    expect((await list()).map((e) => e.id)).toEqual([second.id, first.id]);
  });

  it("only keep explanations that Claude gave, of the user's own lessons", async () => {
    const lesson = addLesson("Het regent.");
    const id = crypto.randomUUID();
    const body = { id, lessonId: lesson.id, selection: "regent" };
    claude.answers = [];
    expect(call("POST", "/explanations", body)).rejects.toThrow("500");
    expect(await call<object[]>("GET", `/explanations?lessonId=${lesson.id}`)).toEqual([]);

    claude.answers = [{ explanation: "It rains." }];
    await call("POST", "/explanations", body);
    db.update(collections)
      .set({ userId: db.select().from(users).where(eq(users.username, "stranger")).get()!.id })
      .where(eq(collections.id, lesson.collectionId))
      .run();
    expect((await request("GET", `/explanations?lessonId=${lesson.id}`)).status).toBe(403);
    expect((await request("DELETE", `/explanations/${id}`)).status).toBe(404);
    expect((await request("POST", `/explanations/${id}/restore`)).status).toBe(404);
    expect((await request("POST", `/explanations/${id}/questions`, { question: "?" })).status).toBe(404);
  });

  it("can have explanations deleted, which can be undone", async () => {
    const lesson = addLesson("Het regent.");
    const id = crypto.randomUUID();
    const body = { id, lessonId: lesson.id, selection: "regent" };
    const list = () => call<Explanation[]>("GET", `/explanations?lessonId=${lesson.id}`);
    claude.answers = [{ explanation: "It rains." }];
    const saved = await call<Explanation>("POST", "/explanations", body);

    await call("DELETE", `/explanations/${id}`);
    expect(await list()).toEqual([]);
    await call("POST", `/explanations/${id}/restore`);
    expect(await list()).toEqual([saved]);

    // A deleted one isn't used again
    await call("DELETE", `/explanations/${id}`);
    claude.answers = [{ explanation: "It's raining." }];
    const again = await call<Explanation>("POST", "/explanations", { ...body, id: crypto.randomUUID() });
    expect(again.exchanges[0].explanation).toBe("It's raining.");

    // Gone after a day
    const rows = () => db.select().from(explanations).where(eq(explanations.lessonId, lesson.id)).all();
    expect(rows()).toHaveLength(2);
    db.update(explanations)
      .set({ deletedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(eq(explanations.id, id))
      .run();
    await list();
    expect(rows()).toHaveLength(1);
    db.delete(lessons).where(eq(lessons.id, lesson.id)).run();
    expect(rows()).toEqual([]);
  });

  it("can be made of a chat, with corrected messages", async () => {
    const lesson = addLesson("x");
    const chat = await start();
    claude.answers = [
      { corrected: "Ik ben moe.", notes: [{ before: "heb", after: "ben", why: "w", kind: "mistake" }] },
    ];
    await send(chat.id, "Ik heb moe.");
    const saved = await call<{ id: string; title: string }>("POST", `/${chat.id}/lesson`, {
      collectionId: lesson.collectionId,
      title: "Moe",
    });
    expect(db.select().from(lessons).where(eq(lessons.id, saved.id)).get()).toMatchObject({
      title: "Moe",
      position: 1,
      textContent: "– Ik ben moe.\n\n– Hoi! Hoe gaat het?",
    });
  });
});

describe("explanations in a chat", () => {
  it("are about one of its messages", async () => {
    const chat = await start();
    claude.auto = "Dat is een eitje!";
    await send(chat.id, "Is het moeilijk?");
    await send(chat.id, "Echt?");
    claude.auto = "Wat eet je?";
    await send(chat.id, "Dag");
    const [first, second] = (await read(chat.id)).turns;
    const list = () => call<Explanation[]>("GET", `/explanations?chatId=${chat.id}`);
    const explain = (body: object) =>
      call<Explanation>("POST", "/explanations", { id: id(), chatId: chat.id, ...body });
    expect(await list()).toEqual([]);

    const selection = "een eitje";
    claude.questions = [];
    claude.answers = [{ explanation: "Very easy." }];
    const saved = await explain({ turnId: first.id, selection, position: 7 });
    expect(saved).toMatchObject({
      selection,
      turnId: first.id,
      position: 7,
      exchanges: [{ question: "", explanation: "Very easy." }],
    });
    const { text, instructions } = claude.questions[0];
    expect(text).toContain("Learner: Is het moeilijk?\nPartner: Dat is een eitje!");
    // Not what came after it
    expect(text).not.toContain("Echt?");
    expect(text).toContain(`<selected>${selection}</selected>`);
    expect(instructions).toContain("Dutch");
    // The conversation doesn't get to know
    expect(claude.requests).toHaveLength(3);

    // Only the same text in the same message was explained before
    expect((await explain({ turnId: first.id, selection })).id).toBe(saved.id);
    claude.answers = [{ explanation: "Again: easy." }];
    const other = await explain({ turnId: second.id, selection });
    expect(other.id).not.toBe(saved.id);

    claude.answers = [{ explanation: "Little egg." }];
    const more = await call<Explanation>("POST", `/explanations/${saved.id}/questions`, {
      question: "Literally?",
    });
    expect(more.exchanges).toHaveLength(2);
    expect(claude.questions.at(-1)!.text).toContain("You explained: Very easy.");
    expect((await list()).map((e) => e.id)).toEqual([other.id, saved.id]);

    await call("DELETE", `/explanations/${other.id}`);
    expect((await list()).map((e) => e.id)).toEqual([saved.id]);

    await call("DELETE", `/${chat.id}`);
    expect(db.select().from(explanations).where(eq(explanations.chatId, chat.id)).all()).toEqual([]);
  });

  it("need a message, of the user's own chat", async () => {
    const chat = await start();
    await send(chat.id, "Hoi");
    const [turn] = (await read(chat.id)).turns;
    const body = { id: id(), chatId: chat.id, turnId: turn.id, selection: "Hoi" };
    expect((await request("POST", "/explanations", { ...body, turnId: undefined })).status).toBe(400);
    expect((await request("POST", "/explanations", { ...body, turnId: id() })).status).toBe(404);

    claude.answers = [{ explanation: "Hi." }];
    await call("POST", "/explanations", body);
    const stranger = db.select().from(users).where(eq(users.username, "stranger")).get()!;
    db.update(chats).set({ userId: stranger.id }).where(eq(chats.id, chat.id)).run();
    expect((await request("GET", `/explanations?chatId=${chat.id}`)).status).toBe(404);
    expect((await request("POST", "/explanations", { ...body, id: id() })).status).toBe(404);
    expect((await request("POST", `/explanations/${body.id}/questions`, { question: "?" })).status).toBe(404);
    expect((await request("DELETE", `/explanations/${body.id}`)).status).toBe(404);
  });
});

describe("the end of a chat", () => {
  it("sums up what was learned", async () => {
    db.insert(words)
      .values({ userId, languageId: dutch, term: "eerder", status: 1, createdAt: new Date(0) })
      .run();
    const chat = await start({ kind: "words" });
    claude.auto = "Eerder was er een lief konijn.";
    claude.answers = [
      { corrected: "Een konijn!", notes: [{ before: "konein", after: "konijn", why: "w", kind: "mistake" }] },
    ];
    await send(chat.id, "Een konein!");
    db.insert(words).values({ userId, languageId: dutch, term: "konijn", translation: "rabbit", status: 1 }).run();
    db.insert(words).values({ userId, languageId: dutch, term: "elders", status: 1 }).run();

    const recap = await call<ChatRecap>("POST", `/${chat.id}/finish`);
    expect(recap).toMatchObject({
      saved: [{ term: "konijn", translation: "rabbit" }],
      practised: [{ term: "eerder" }],
      corrections: [{ before: "konein" }],
      messages: 1,
    });
    expect((await read(chat.id)).finished).toBe(true);
    await send(chat.id, "Nog iets");
    expect((await read(chat.id)).finished).toBe(false);
  });
});

describe("help", () => {
  it("suggests replies and simpler versions", async () => {
    const chat = await start();
    expect(call("POST", `/${chat.id}/suggestions`)).rejects.toThrow("400");
    await send(chat.id, "Hoi");
    const reply = { text: "Goed!", translation: "Good!" };
    claude.answers = [{ replies: [reply, reply, reply] }, { text: "Hoi. Alles goed?" }];
    expect(await call<object[]>("POST", `/${chat.id}/suggestions`)).toEqual([reply, reply]);
    const [turn] = (await read(chat.id)).turns;
    const simpler = () => call<{ text: string }>("POST", `/${chat.id}/turns/${turn.id}/simpler`);
    expect(await simpler()).toEqual({ text: "Hoi. Alles goed?" });
    // It's kept
    expect(await simpler()).toEqual({ text: "Hoi. Alles goed?" });
    // It isn't part of the conversation
    expect(claude.requests).toHaveLength(1);
    expect((await read(chat.id)).turns).toHaveLength(1);
  });
});
