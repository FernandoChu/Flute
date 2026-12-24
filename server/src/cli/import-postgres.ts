/**
 * Copy everything from the Postgres database that Flute used to have:
 *   bun run import-postgres <postgres url>
 * The URL defaults to DATABASE_URL. Postgres is only read, and the import is
 * refused if the SQLite database already has users.
 */
import { asc, count, getTableName } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import pg from "pg";
import { closeDatabase, db, transaction } from "../db.js";
import {
  apiKeys,
  apiUsage,
  collections,
  dictionaryUrls,
  languages,
  lessonProgress,
  lessons,
  translationCache,
  users,
  wordReviews,
  words,
} from "../schema.js";

// Parents before children
const TABLES: SQLiteTable[] = [
  languages,
  users,
  apiKeys,
  apiUsage,
  collections,
  lessons,
  lessonProgress,
  words,
  wordReviews,
  dictionaryUrls,
  translationCache,
];

// Dates were stored in UTC without a time zone; pg would read local time
pg.types.setTypeParser(1114, (value) => new Date(value.replace(" ", "T") + "Z"));

const toCamelCase = (s: string) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url?.startsWith("postgres")) {
  console.error("Usage: bun run import-postgres <postgres url>");
  process.exit(1);
}
if (db.select({ n: count() }).from(users).get()!.n > 0) {
  console.error("The SQLite database already has users. Nothing was imported.");
  process.exit(1);
}

/** The rows of a table, or null if this database is older than the table. */
async function readTable(source: pg.Client, name: string) {
  const { rows: found } = await source.query("SELECT to_regclass($1) AS name", [name]);
  if (!found[0].name) return null;
  const { rows } = await source.query(`SELECT * FROM ${name}`);
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [toCamelCase(k), v])),
  );
}

try {
  const source = new pg.Client({ connectionString: url.replace(/\?schema=\w+$/, "") });
  await source.connect();
  // One consistent view of the data, and no way to change it
  await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const data: { table: SQLiteTable; rows: Record<string, unknown>[] | null }[] = [];
  for (const table of TABLES) {
    data.push({ table, rows: await readTable(source, getTableName(table)) });
  }
  await source.end();

  transaction(() => {
    // Seeded with other ids than the ones the imported rows refer to
    db.delete(languages).run();

    for (const { table, rows } of data) {
      const name = getTableName(table);
      if (!rows) {
        console.log(`${name}: not in Postgres, skipped`);
        continue;
      }
      for (const row of rows) db.insert(table).values(row).run();

      const { n } = db.select({ n: count() }).from(table).get()!;
      if (n !== rows.length) {
        throw new Error(`${name}: expected ${rows.length} rows, got ${n}`);
      }
      console.log(`${name}: ${n}`);
    }
  });
} catch (err) {
  console.error("Import failed, nothing was saved:", err);
  process.exit(1);
}

console.log("Done. Set a password for each user with `bun run user <username>`:");
for (const { username } of db
  .select({ username: users.username })
  .from(users)
  .orderBy(asc(users.username))
  .all()) {
  console.log(`  ${username}`);
}
closeDatabase();
