import Database from "better-sqlite3";
import type { Database as SqliteDatabase } from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { getDatabasePath } from "./config.js";
import { schema } from "./schema.js";

export interface SocialMcpDatabase {
  db: ReturnType<typeof drizzle<typeof schema>>;
  sqlite: SqliteDatabase;
  close: () => void;
}

export function createSqliteClient(databasePath = getDatabasePath()): SqliteDatabase {
  const client = new Database(databasePath);
  client.pragma("foreign_keys = ON");
  return client;
}

export function createDb(databasePath = getDatabasePath()): SocialMcpDatabase {
  const sqlite = createSqliteClient(databasePath);
  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    close: () => sqlite.close()
  };
}
