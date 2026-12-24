import { describe, it, expect } from "bun:test";
import { hashPassword, verifyPassword } from "./password";

describe("passwords", () => {
  it("accepts only the right password", async () => {
    const hash = await hashPassword("correct horse é");
    expect(await verifyPassword("correct horse é", hash)).toBe(true);
    expect(await verifyPassword("correct horse e\u0301", hash)).toBe(true);
    expect(await verifyPassword("wrong horse", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("uses a new salt every time", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });

  it("refuses users without a password", async () => {
    expect(await verifyPassword("", null)).toBe(false);
    expect(await verifyPassword("anything", undefined)).toBe(false);
  });
});
