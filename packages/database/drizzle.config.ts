import path from "node:path";
import { defineConfig } from "drizzle-kit";

function getDatabasePath() {
  const databaseUrl = process.env.DATABASE_URL ?? "file:./socialmcp.db";

  if (!databaseUrl.startsWith("file:")) {
    throw new Error("Only file: SQLite DATABASE_URL values are supported in local MVP mode.");
  }

  const rawPath = databaseUrl.slice("file:".length);

  if (rawPath.length === 0) {
    throw new Error("DATABASE_URL must include a SQLite file path.");
  }

  if (rawPath === ":memory:" || path.isAbsolute(rawPath)) {
    return rawPath;
  }

  return path.resolve(process.env.SOCIALMCP_ROOT ?? process.env.INIT_CWD ?? "../..", rawPath);
}

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
  dbCredentials: {
    url: getDatabasePath()
  },
  verbose: true,
  strict: true
});
