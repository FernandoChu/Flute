/**
 * Copy everything from the Postgres database that Flute used to have:
 *   npm run import-postgres -w server -- <postgres url>
 * The URL defaults to DATABASE_URL. Postgres is only read, and the import is
 * refused if the SQLite database already has users.
 */
import pg from "pg";
import { prisma } from "../db.js";

// Parents before children
const TABLES = [
  ["languages", "language"],
  ["users", "user"],
  ["api_keys", "apiKey"],
  ["api_usage", "apiUsage"],
  ["collections", "collection"],
  ["lessons", "lesson"],
  ["lesson_progress", "lessonProgress"],
  ["words", "word"],
  ["word_reviews", "wordReview"],
  ["dictionary_urls", "dictionaryUrl"],
  ["translation_cache", "translationCache"],
] as const;

const BATCH = 500;

// Prisma stores UTC in columns without a time zone; pg would read local time
pg.types.setTypeParser(1114, (value) => new Date(value.replace(" ", "T") + "Z"));

const toCamelCase = (s: string) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url?.startsWith("postgres")) {
  console.error("Usage: npm run import-postgres -w server -- <postgres url>");
  process.exit(1);
}
if ((await prisma.user.count()) > 0) {
  console.error("The SQLite database already has users. Nothing was imported.");
  process.exit(1);
}

const source = new pg.Client({ connectionString: url.replace(/\?schema=\w+$/, "") });
await source.connect();
// One consistent view of the data, and no way to change it
await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

try {
  await prisma.$transaction(
    async (tx) => {
      // Seeded with other ids than the ones the imported rows refer to
      await tx.language.deleteMany();

      for (const [table, model] of TABLES) {
        const { rows: found } = await source.query("SELECT to_regclass($1) AS name", [table]);
        if (!found[0].name) {
          // Added after this database was last used
          console.log(`${table}: not in Postgres, skipped`);
          continue;
        }

        const { rows } = await source.query(`SELECT * FROM ${table}`);
        const data = rows.map((row) =>
          Object.fromEntries(Object.entries(row).map(([k, v]) => [toCamelCase(k), v])),
        );
        // The models have different types, but the same methods
        const target = tx[model] as unknown as {
          createMany(args: { data: object[] }): Promise<unknown>;
          count(): Promise<number>;
        };
        for (let i = 0; i < data.length; i += BATCH) {
          await target.createMany({ data: data.slice(i, i + BATCH) });
        }

        const count = await target.count();
        if (count !== rows.length) {
          throw new Error(`${table}: expected ${rows.length} rows, got ${count}`);
        }
        console.log(`${table}: ${count}`);
      }
    },
    { timeout: 10 * 60_000 },
  );
} catch (err) {
  console.error("Import failed, nothing was saved:", err);
  process.exit(1);
}

const users = await prisma.user.findMany({ orderBy: { username: "asc" } });
console.log("Done. Set a password for each user with `npm run user -w server -- <username>`:");
for (const user of users) console.log(`  ${user.username}`);
await source.end();
await prisma.$disconnect();
