/**
 * Create a user, or set the password of an existing one:
 *   bun run user <username>
 */
import { createInterface } from "node:readline";
import { eq } from "drizzle-orm";
import { closeDatabase, db, transaction } from "../db.js";
import { sessions, users } from "../schema.js";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../services/password.js";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Read two lines without showing them. Also works with piped input. */
async function readPasswords(): Promise<[string, string]> {
  const interactive = !!process.stdin.isTTY;
  const rl = createInterface({
    input: process.stdin,
    // With no output, nothing that is typed gets shown
    terminal: interactive,
  });
  rl.on("SIGINT", () => fail("\nCancelled."));
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (label: string) => {
    if (interactive) process.stdout.write(label);
    const { value } = await lines.next();
    if (interactive) process.stdout.write("\n");
    return (value as string | undefined) ?? "";
  };
  const first = await ask(`Password (at least ${MIN_PASSWORD_LENGTH} characters): `);
  const second = await ask("Repeat password: ");
  rl.close();
  return [first, second];
}

const username = process.argv[2]?.trim().toLowerCase() ?? "";
if (!/^[a-z0-9_-]{2,30}$/.test(username)) {
  fail(
    "Usage: bun run user <username>\n" +
      "Usernames have 2-30 letters, numbers, hyphens or underscores.",
  );
}

const existing = db.select({ id: users.id }).from(users).where(eq(users.username, username)).get();
console.log(existing ? `Setting the password for "${username}".` : `Creating "${username}".`);

const [password, repeated] = await readPasswords();
if (password.length < MIN_PASSWORD_LENGTH) {
  fail(`The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
}
if (password !== repeated) fail("The passwords don't match.");

const passwordHash = await hashPassword(password);
transaction(() => {
  const user = db
    .insert(users)
    .values({ username, passwordHash })
    .onConflictDoUpdate({ target: users.username, set: { passwordHash } })
    .returning({ id: users.id })
    .get();
  // Log out everywhere, in case the old password was known to someone else
  db.delete(sessions).where(eq(sessions.userId, user.id)).run();
});
console.log("Done.");
closeDatabase();
