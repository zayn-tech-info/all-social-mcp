import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb, type SocialMcpDatabase } from "@socialmcp/database";
import { registerThreadsWebhookRoutes } from "./webhooks-threads.js";
import { registerInstagramWebhookRoutes } from "./webhooks-instagram.js";

describe("webhook subscription verify tokens", () => {
  const previousThreads = process.env.THREADS_WEBHOOK_VERIFY_TOKEN;
  const previousInstagram = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
  let database: SocialMcpDatabase;
  let app: Hono;

  beforeEach(() => {
    process.env.THREADS_WEBHOOK_VERIFY_TOKEN = "threads-verify-secret";
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = "instagram-verify-secret";
    database = createDb(":memory:");
    app = new Hono();
    registerThreadsWebhookRoutes(app, database);
    registerInstagramWebhookRoutes(app, database);
  });

  afterEach(() => {
    database.close();
    if (previousThreads === undefined) {
      delete process.env.THREADS_WEBHOOK_VERIFY_TOKEN;
    } else {
      process.env.THREADS_WEBHOOK_VERIFY_TOKEN = previousThreads;
    }
    if (previousInstagram === undefined) {
      delete process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
    } else {
      process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = previousInstagram;
    }
  });

  it("accepts a matching Threads verify token with constant-time compare", async () => {
    const response = await app.request(
      "/webhooks/threads?hub.mode=subscribe&hub.verify_token=threads-verify-secret&hub.challenge=abc123"
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("abc123");
  });

  it("rejects a mismatched Threads verify token", async () => {
    const response = await app.request(
      "/webhooks/threads?hub.mode=subscribe&hub.verify_token=wrong-secret&hub.challenge=abc123"
    );
    expect(response.status).toBe(403);
  });

  it("accepts a matching Instagram verify token with constant-time compare", async () => {
    const response = await app.request(
      "/webhooks/instagram?hub.mode=subscribe&hub.verify_token=instagram-verify-secret&hub.challenge=xyz"
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("xyz");
  });

  it("rejects a mismatched Instagram verify token", async () => {
    const response = await app.request(
      "/webhooks/instagram?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=xyz"
    );
    expect(response.status).toBe(403);
  });
});
