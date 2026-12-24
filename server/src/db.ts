import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { DATABASE_FILE } from "./db-path.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

fs.mkdirSync(path.dirname(DATABASE_FILE), { recursive: true });
const sqlite = new Database(DATABASE_FILE, { create: true });

// Wait when another process is writing
sqlite.run("PRAGMA busy_timeout = 5000");
// Lets other processes, such as backups, read while the server writes
sqlite.run("PRAGMA journal_mode = WAL");
// Much faster writes. A power cut can lose the last changes, but can't damage
// the database
sqlite.run("PRAGMA synchronous = NORMAL");

/**
 * Queries run right away and don't return promises: end them with `.all()`,
 * `.get()` or `.run()`. Without one of those, a query does nothing.
 */
export const db = drizzle({ client: sqlite });

migrate(db, { migrationsFolder: path.join(__dirname, "../drizzle") });

// Off by default. Only turned on after the migrations: some replace a table,
// and deleting the old one would also delete the rows that refer to it.
sqlite.run("PRAGMA foreign_keys = ON");

/**
 * Save all changes that `run` makes, or none of them if it throws. Nothing else
 * can happen in between, so it is also the way to check something and then act
 * on it.
 *
 * `run` can't be async: the transaction would end at the first `await`. The
 * second parameter makes that a type error.
 */
export function transaction<T>(
  run: () => T,
  ..._notAsync: T extends PromiseLike<unknown> ? [never] : []
): T {
  return sqlite.transaction(run).immediate();
}

/** `column IN (values)`, without a limit on the number of values. */
export function isOneOf(column: SQLiteColumn, values: readonly string[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
}

export function closeDatabase(): void {
  sqlite.close();
}
