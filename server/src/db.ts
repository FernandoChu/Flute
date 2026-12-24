import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../prisma/generated/prisma/client/client.js";
import { BunSqliteAdapter } from "./bun-sqlite-adapter.js";
import { DATABASE_FILE } from "./db-path.js";

fs.mkdirSync(path.dirname(DATABASE_FILE), { recursive: true });

export const prisma = new PrismaClient({
  adapter: new BunSqliteAdapter(DATABASE_FILE),
  // So that it can't end up in a response by accident
  omit: { user: { passwordHash: true } },
});
