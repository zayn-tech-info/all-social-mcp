import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyThreadsWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  appSecret: string
): boolean {
  if (!signatureHeader?.startsWith("sha256=") || !appSecret) {
    return false;
  }

  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const received = signatureHeader.slice("sha256=".length);

  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(received, "utf8"));
  } catch {
    return false;
  }
}

export interface ThreadsWebhookChange {
  field?: string;
  value?: Record<string, unknown>;
}

export interface ThreadsWebhookEntry {
  id?: string;
  time?: number;
  changes?: ThreadsWebhookChange[];
}

export interface ThreadsWebhookPayload {
  object?: string;
  entry?: ThreadsWebhookEntry[];
}

export function parseThreadsWebhookPayload(rawBody: string): ThreadsWebhookPayload | null {
  try {
    return JSON.parse(rawBody) as ThreadsWebhookPayload;
  } catch {
    return null;
  }
}

export function redactWebhookPayload(payload: ThreadsWebhookPayload): string {
  return JSON.stringify({
    object: payload.object ?? null,
    entry_count: payload.entry?.length ?? 0,
    fields: payload.entry?.flatMap((entry) => entry.changes?.map((change) => change.field) ?? []) ?? []
  });
}
