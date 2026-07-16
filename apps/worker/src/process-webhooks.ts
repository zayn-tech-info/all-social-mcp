import { eq, isNull } from "drizzle-orm";
import { platformWebhookEvents, type SocialMcpDatabase } from "@socialmcp/database";

export async function processUnprocessedWebhookEvents(database: SocialMcpDatabase): Promise<number> {
  const now = new Date().toISOString();
  const pending = await database.db
    .select({ id: platformWebhookEvents.id })
    .from(platformWebhookEvents)
    .where(isNull(platformWebhookEvents.processedAt))
    .limit(100);

  if (pending.length === 0) {
    return 0;
  }

  for (const row of pending) {
    await database.db
      .update(platformWebhookEvents)
      .set({ processedAt: now })
      .where(eq(platformWebhookEvents.id, row.id));
  }

  return pending.length;
}
