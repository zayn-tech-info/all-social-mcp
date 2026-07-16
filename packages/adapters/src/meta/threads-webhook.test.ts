import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseThreadsWebhookPayload,
  redactWebhookPayload,
  verifyThreadsWebhookSignature
} from "./threads-webhook.js";

describe("threads-webhook", () => {
  it("verifies valid HMAC signatures", () => {
    const body = '{"object":"threads"}';
    const secret = "test-secret";
    const signature = `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

    expect(verifyThreadsWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyThreadsWebhookSignature(body, "sha256=bad", secret)).toBe(false);
  });

  it("parses and redacts webhook payloads", () => {
    const payload = parseThreadsWebhookPayload(
      JSON.stringify({
        object: "threads",
        entry: [{ id: "123", changes: [{ field: "mentions" }] }]
      })
    );

    expect(payload?.object).toBe("threads");
    expect(redactWebhookPayload(payload!)).toContain("mentions");
  });
});
