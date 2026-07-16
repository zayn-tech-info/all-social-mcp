import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import {
  connectedAccounts,
  platformWebhookEvents,
  type SocialMcpDatabase
} from "@socialmcp/database";
import { safeEqual } from "@socialmcp/crypto";
import {
  parseInstagramWebhookPayload,
  redactInstagramWebhookPayload,
  verifyInstagramWebhookSignature
} from "@socialmcp/adapters";
import { requireMetaOAuthCredentials } from "@socialmcp/oauth";

function getVerifyToken(): string | undefined {
  const token = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim();
  return token || undefined;
}

async function resolveConnectedAccountId(
  database: SocialMcpDatabase,
  platformAccountId: string | undefined
): Promise<string | null> {
  if (!platformAccountId) {
    return null;
  }

  const [account] = await database.db
    .select({ id: connectedAccounts.id })
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.platform, "instagram"),
        eq(connectedAccounts.platformAccountId, platformAccountId)
      )
    )
    .limit(1);

  return account?.id ?? null;
}

export function registerInstagramWebhookRoutes(app: Hono, database: SocialMcpDatabase): void {
  app.get("/webhooks/instagram", (c) => {
    const mode = c.req.query("hub.mode");
    const token = c.req.query("hub.verify_token");
    const challenge = c.req.query("hub.challenge");
    const verifyToken = getVerifyToken();

    if (mode === "subscribe" && verifyToken && token && challenge && safeEqual(token, verifyToken)) {
      return c.text(challenge);
    }

    return c.text("Forbidden", 403);
  });

  app.post("/webhooks/instagram", async (c) => {
    const rawBody = await c.req.text();
    const signature = c.req.header("x-hub-signature-256");

    let appSecret: string;
    try {
      appSecret = requireMetaOAuthCredentials().clientSecret;
    } catch {
      return c.json({ ok: false, error: "META_APP_SECRET_MISSING" }, 500);
    }

    if (!verifyInstagramWebhookSignature(rawBody, signature, appSecret)) {
      return c.json({ ok: false, error: "INVALID_SIGNATURE" }, 403);
    }

    const payload = parseInstagramWebhookPayload(rawBody);
    if (!payload) {
      return c.json({ ok: false, error: "INVALID_PAYLOAD" }, 400);
    }

    const receivedAt = new Date().toISOString();
    const entries = payload.entry ?? [];

    for (const entry of entries) {
      const platformAccountId = entry.id ? String(entry.id) : undefined;
      const connectedAccountId = await resolveConnectedAccountId(database, platformAccountId);
      const changes = entry.changes ?? [];

      for (const change of changes) {
        await database.db.insert(platformWebhookEvents).values({
          id: randomUUID(),
          platform: "instagram",
          connectedAccountId,
          platformAccountId: platformAccountId ?? null,
          field: change.field ?? null,
          payloadRedacted: JSON.stringify({
            summary: redactInstagramWebhookPayload(payload),
            field: change.field ?? null,
            value_keys:
              change.value && typeof change.value === "object"
                ? Object.keys(change.value)
                : []
          }),
          receivedAt,
          processedAt: null
        });
      }
    }

    return c.json({
      ok: true,
      stored: entries.reduce((sum, entry) => sum + (entry.changes?.length ?? 0), 0)
    });
  });
}
