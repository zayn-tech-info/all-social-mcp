import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseInstagramWebhookPayload,
  redactInstagramWebhookPayload,
  verifyInstagramWebhookSignature
} from "./instagram-webhook.js";

describe("instagram-webhook", () => {
  it("verifies valid HMAC signatures", () => {
    const body = '{"object":"instagram"}';
    const secret = "app-secret";
    const digest = createHmac("sha256", secret).update(body, "utf8").digest("hex");
    expect(verifyInstagramWebhookSignature(body, `sha256=${digest}`, secret)).toBe(true);
  });

  it("rejects invalid signatures", () => {
    expect(verifyInstagramWebhookSignature("{}", "sha256=deadbeef", "secret")).toBe(false);
    expect(verifyInstagramWebhookSignature("{}", undefined, "secret")).toBe(false);
  });

  it("parses and redacts payloads", () => {
    const payload = parseInstagramWebhookPayload(
      JSON.stringify({
        object: "instagram",
        entry: [{ id: "ig1", changes: [{ field: "comments", value: { text: "hi" } }] }]
      })
    );
    expect(payload?.object).toBe("instagram");
    const redacted = redactInstagramWebhookPayload(payload!);
    expect(redacted).toContain("comments");
    expect(redacted).not.toContain("hi");
  });
});
