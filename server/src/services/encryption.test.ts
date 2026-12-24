import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { decrypt, encrypt } from "./encryption";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("encryption", () => {
  it("needs a key", () => {
    delete process.env.ENCRYPTION_KEY;
    delete process.env.ENCRYPTION_KEY_FILE;
    expect(() => encrypt("x")).toThrow("ENCRYPTION_KEY");
  });

  it("uses the same key from a file as from the environment", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flute-test-"));
    const file = path.join(dir, "key");
    fs.writeFileSync(file, "secret\n");

    delete process.env.ENCRYPTION_KEY_FILE;
    process.env.ENCRYPTION_KEY = "secret";
    const encrypted = encrypt("my api key");
    expect(encrypted).not.toContain("my api key");

    delete process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY_FILE = file;
    expect(decrypt(encrypted)).toBe("my api key");
    fs.rmSync(dir, { recursive: true });
  });
});
