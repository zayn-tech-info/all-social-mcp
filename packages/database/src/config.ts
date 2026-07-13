import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = path.resolve(packageRoot, "../..");

export const defaultDatabaseUrl = "file:./socialmcp.db";

export function getDatabaseUrl() {
  return process.env.DATABASE_URL ?? defaultDatabaseUrl;
}

export function getDatabasePath(databaseUrl = getDatabaseUrl()) {
  if (!databaseUrl.startsWith("file:")) {
    throw new Error("Only file: SQLite DATABASE_URL values are supported in local MVP mode.");
  }

  const rawPath = databaseUrl.slice("file:".length);

  if (rawPath.length === 0) {
    throw new Error("DATABASE_URL must include a SQLite file path.");
  }

  if (rawPath === ":memory:") {
    return rawPath;
  }

  if (path.isAbsolute(rawPath)) {
    return rawPath;
  }

  const baseDir = process.env.SOCIALMCP_ROOT ?? process.env.INIT_CWD ?? workspaceRoot;
  return path.resolve(baseDir, rawPath);
}

