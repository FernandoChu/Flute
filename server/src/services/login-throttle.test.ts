import { describe, it, expect } from "bun:test";
import { LoginThrottle } from "./login-throttle";

const attempts = (t: LoginThrottle, n: number, address: string, user: string, now = 0) =>
  Array.from({ length: n }, () => t.tryAttempt(address, user, now)).filter(Boolean).length;

describe("LoginThrottle", () => {
  it("allows 10 failures per address, for any user", () => {
    const t = new LoginThrottle();
    expect(attempts(t, 6, "a", "x")).toBe(6);
    expect(attempts(t, 6, "a", "y")).toBe(4);
    expect(attempts(t, 1, "b", "x")).toBe(1);
  });

  it("allows 100 failures per user, from any address", () => {
    const t = new LoginThrottle();
    let allowed = 0;
    for (let i = 0; i < 30; i++) allowed += attempts(t, 5, `address${i}`, "x");
    expect(allowed).toBe(100);
  });

  it("starts over after 15 minutes", () => {
    const t = new LoginThrottle();
    attempts(t, 10, "a", "x");
    expect(t.tryAttempt("a", "x", 14 * 60_000)).toBe(false);
    expect(t.tryAttempt("a", "x", 15 * 60_000)).toBe(true);
  });

  it("doesn't count valid logins, or let them erase failures", () => {
    const t = new LoginThrottle();
    attempts(t, 9, "a", "victim");
    for (let i = 0; i < 20; i++) {
      expect(t.tryAttempt("a", "me", 0)).toBe(true);
      t.succeeded("a", "me");
    }
    expect(attempts(t, 5, "a", "victim")).toBe(1);
  });
});
