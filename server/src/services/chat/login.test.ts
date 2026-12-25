import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo, Server } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import express from "express";
import type { ChatStatus } from "shared";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flute-login-test-"));
process.env.DATABASE_FILE = path.join(dir, "test.db");
process.env.CLAUDE_PATH = "claude";
process.env.ENCRYPTION_KEY = "test";
delete process.env.ENCRYPTION_KEY_FILE;

const { closeDatabase, db } = await import("../../db");
const { apiKeys, users } = await import("../../schema");
const { createSession } = await import("../session");
const { findLogin } = await import("./login");
const { ChatFailure, setProvider } = await import("./provider");
const { errorHandler } = await import("../../middleware/errorHandler");
const { default: routes } = await import("../../routes/chats");

const tested: string[] = [];
setProvider({
  reply: () => Promise.reject(new Error("Not in this test")),
  ask: () => Promise.reject(new Error("Not in this test")),
  usage: () => null,
  close() {},
  async test(token) {
    tested.push(token);
    if (token === "limited") throw new ChatFailure("PLAN_LIMIT", "Used up");
    if (token !== "good") throw new ChatFailure("CLAUDE_LOGIN", "Not accepted");
  },
});

let server: Server;
let base: string;
const ids: Record<string, string> = {};
const cookies: Record<string, string> = {};

beforeAll(async () => {
  for (const username of ["chatter", "stranger"]) {
    const { id } = db.insert(users).values({ username }).returning().get();
    ids[username] = id;
    cookies[username] = `flute_session=${createSession(id)}`;
  }
  const app = express().use(express.json()).use("/chats", routes).use(errorHandler);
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

describe("the Claude token", () => {
  const status = () => call<ChatStatus>("GET", "/status");
  const login = async () => (await status()).login;
  const token = (username = "chatter") => findLogin(ids[username])?.token;
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    db.delete(apiKeys).run();
  });

  it("is saved encrypted, and never sent back", async () => {
    const saved = await call<unknown>("PUT", "/token", { token: " sk-ant-oat01-abc\n  def \n" });
    expect(saved).toEqual({ from: "settings", savedAt: expect.any(String) });
    expect(await login()).toEqual(saved as ChatStatus["login"]);
    // Terminals break it into lines
    expect(token()).toBe("sk-ant-oat01-abcdef");
    expect(db.select().from(apiKeys).get()?.apiKeyEncrypted).not.toContain("abc");

    await call("PUT", "/token", { token: "another" });
    expect(token()).toBe("another");
    expect(db.select().from(apiKeys).all()).toHaveLength(1);
  });

  it("is each user's own, and needed to chat", async () => {
    expect(await status()).toMatchObject({ available: true, enabled: false, login: null });
    await call("PUT", "/token", { token: "mine" });
    expect(await status()).toMatchObject({ enabled: true, login: { from: "settings" } });
    expect(token("stranger")).toBeUndefined();

    await request("PUT", "/token", { token: "theirs" }, "stranger");
    expect([token(), token("stranger")]).toEqual(["mine", "theirs"]);
    expect(await call<unknown>("DELETE", "/token")).toBeNull();
    expect([token(), token("stranger")]).toEqual([undefined, "theirs"]);
  });

  it("isn't needed while developing", async () => {
    process.env.NODE_ENV = "development";
    expect(await login()).toEqual({ from: "computer", savedAt: null });
    await call("PUT", "/token", { token: "abc" });
    expect((await login())?.from).toBe("settings");
  });

  it("doesn't break the page when it can't be read", async () => {
    await call("PUT", "/token", { token: "abc" });
    process.env.ENCRYPTION_KEY = "other";
    expect(await login()).toBeNull();
  });

  it("is of no use without Claude Code", async () => {
    delete process.env.CLAUDE_PATH;
    process.env.PATH = dir;
    expect(await status()).toMatchObject({ available: false, enabled: false });
    expect((await request("PUT", "/token", { token: "abc" })).status).toBe(404);
  });

  it("can be tested without saving it", async () => {
    expect(await call<unknown>("POST", "/token/test", { token: "good" })).toEqual({ valid: true });
    expect(await call<unknown>("POST", "/token/test", { token: "limited" })).toEqual({ valid: true });
    await expect(call("POST", "/token/test", { token: "bad" })).rejects.toThrow("Not accepted");
    expect(tested).toEqual(["good", "limited", "bad"]);
    expect(db.select().from(apiKeys).all()).toHaveLength(0);
  });

  it("has to look like one", async () => {
    for (const token of [undefined, " ", 5, "sk-ant-api03-abc", "é", "a".repeat(1001)])
      expect((await request("PUT", "/token", { token })).status).toBe(400);
    expect(db.select().from(apiKeys).all()).toHaveLength(0);
  });
});
