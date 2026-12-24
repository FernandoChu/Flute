import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../prisma/generated/prisma/client/client.js";
import { DATABASE_FILE } from "./db-path.js";

type Connection = Awaited<ReturnType<PrismaBetterSqlite3["connect"]>>;

/**
 * Make other queries wait while a transaction is open. Everything shares one
 * connection, so without this a query from another request would run inside the
 * transaction, and be undone with it if it rolls back.
 *
 * For the same reason, only use `tx` inside `prisma.$transaction(async (tx) => …)`:
 * a query on `prisma` itself would wait for the transaction that is waiting for it.
 */
function isolateTransactions(db: Connection): Connection {
  let open = 0;
  let allClosed = Promise.resolve();
  let markAllClosed = () => {};

  const queryRaw = db.queryRaw.bind(db);
  const executeRaw = db.executeRaw.bind(db);
  const startTransaction = db.startTransaction.bind(db);

  db.queryRaw = async (query) => {
    while (open > 0) await allClosed;
    return queryRaw(query);
  };
  db.executeRaw = async (query) => {
    while (open > 0) await allClosed;
    return executeRaw(query);
  };
  db.startTransaction = async (isolationLevel) => {
    if (open++ === 0) {
      allClosed = new Promise((resolve) => (markAllClosed = resolve));
    }
    const close = () => {
      if (--open === 0) markAllClosed();
    };

    try {
      const tx = await startTransaction(isolationLevel);
      const commit = tx.commit.bind(tx);
      const rollback = tx.rollback.bind(tx);
      tx.commit = () => commit().finally(close);
      tx.rollback = () => rollback().finally(close);
      return tx;
    } catch (err) {
      close();
      throw err;
    }
  };
  return db;
}

class SqliteAdapter extends PrismaBetterSqlite3 {
  async connect() {
    const db = await super.connect();
    // Lets other processes, such as backups, read while the server writes
    await db.executeScript("PRAGMA journal_mode = WAL");
    return isolateTransactions(db);
  }
}

fs.mkdirSync(path.dirname(DATABASE_FILE), { recursive: true });

export const prisma = new PrismaClient({
  adapter: new SqliteAdapter({ url: `file:${DATABASE_FILE}` }),
  // So that it can't end up in a response by accident
  omit: { user: { passwordHash: true } },
});
