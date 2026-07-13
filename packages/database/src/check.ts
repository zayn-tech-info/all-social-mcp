import { createDb } from "./db.js";

const expectedTables = [
  "users",
  "connected_accounts",
  "oauth_sessions",
  "posts",
  "post_variants",
  "scheduled_posts",
  "publish_logs",
  "media_assets",
  "analytics_snapshots"
];

const { sqlite, close } = createDb();

try {
  const rows = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;

  const existingTables = new Set(rows.map((row) => row.name));
  const missingTables = expectedTables.filter((tableName) => !existingTables.has(tableName));

  if (missingTables.length > 0) {
    console.error(`[socialmcp:database] missing tables: ${missingTables.join(", ")}`);
    process.exitCode = 1;
  } else {
    console.log(`[socialmcp:database] ok: found ${expectedTables.length} expected tables`);
  }
} finally {
  close();
}
