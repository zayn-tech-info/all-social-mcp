import { createDb } from "@socialmcp/database";
import { loadEncryptionKey } from "@socialmcp/crypto";
import { processDueScheduledPosts } from "./process-due.js";
import { processUnprocessedWebhookEvents } from "./process-webhooks.js";

const POLL_INTERVAL_MS = Number.parseInt(process.env.SOCIALMCP_WORKER_POLL_MS ?? "15000", 10);

async function main() {
  loadEncryptionKey();
  const database = createDb();
  console.error(`[socialmcp:worker] started (poll every ${POLL_INTERVAL_MS}ms)`);

  const tick = async () => {
    try {
      const processed = await processDueScheduledPosts(database);
      if (processed > 0) {
        console.error(`[socialmcp:worker] processed ${processed} due scheduled post(s)`);
      }

      const webhookProcessed = await processUnprocessedWebhookEvents(database);
      if (webhookProcessed > 0) {
        console.error(`[socialmcp:worker] marked ${webhookProcessed} webhook event(s) processed`);
      }
    } catch (error) {
      console.error("[socialmcp:worker] poll failed", error);
    }
  };

  await tick();
  const timer = setInterval(() => {
    void tick();
  }, POLL_INTERVAL_MS);

  const shutdown = () => {
    clearInterval(timer);
    database.close();
    console.error("[socialmcp:worker] shutting down");
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error("[socialmcp:worker] failed to start", error);
  process.exitCode = 1;
});
