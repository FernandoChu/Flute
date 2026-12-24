const WINDOW = 15 * 60_000;
const MAX_PER_ADDRESS = 10;
// Higher, so that one person can't easily lock another out of their account
const MAX_PER_USER = 100;

interface Entry {
  count: number;
  resetAt: number;
}

/** Limits failed logins per address and per account. */
export class LoginThrottle {
  private entries = new Map<string, Entry>();

  /**
   * Count an attempt before checking its password, so that parallel guesses
   * are limited too. Returns false if there were too many.
   */
  tryAttempt(address: string, username: string, now = Date.now()): boolean {
    for (const [key, entry] of this.entries) {
      if (now >= entry.resetAt) this.entries.delete(key);
    }

    const byAddress = this.get(`address:${address}`, now);
    const byUser = this.get(`user:${username}`, now);
    if (byAddress.count >= MAX_PER_ADDRESS || byUser.count >= MAX_PER_USER) {
      return false;
    }
    byAddress.count++;
    byUser.count++;
    return true;
  }

  /** Take back an attempt that turned out to be a valid login. */
  succeeded(address: string, username: string): void {
    for (const key of [`address:${address}`, `user:${username}`]) {
      const entry = this.entries.get(key);
      if (entry) entry.count--;
    }
  }

  private get(key: string, now: number): Entry {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { count: 0, resetAt: now + WINDOW };
      this.entries.set(key, entry);
    }
    return entry;
  }
}
