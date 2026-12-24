import "dotenv/config";
import path from "node:path";
import { defineConfig } from "prisma/config";
import { DATABASE_FILE } from "./src/db-path";

export default defineConfig({
  schema: path.join(__dirname, "prisma", "schema.prisma"),
  migrations: {
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: `file:${DATABASE_FILE}`,
  },
});
