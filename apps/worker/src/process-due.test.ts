import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  connectedAccounts,
  createDb,
  postVariants,
  posts,
  scheduledPosts,
  users,
  type SocialMcpDatabase
} from "@socialmcp/database";
import { encryptSecret } from "@socialmcp/crypto";
import { processDueScheduledPosts } from "./process-due.js";

let database: SocialMcpDatabase;

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32).toString("base64");
  database = createDb(":memory:");
  applyMigrations(database.sqlite);
});

afterEach(() => {
  database.close();
  vi.restoreAllMocks();
});

describe("processDueScheduledPosts", () => {
  it("publishes due Threads scheduled posts", async () => {
    const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");
    await database.db.insert(users).values({ id: "user_1", displayName: "Dev" });
    await database.db.insert(connectedAccounts).values({
      id: "acct_threads",
      userId: "user_1",
      platform: "threads",
      platformAccountId: "threads_1",
      platformUsername: "dev",
      accessTokenEncrypted: encryptSecret("token", key),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      metadataJson: JSON.stringify({ tokenIssuedAt: new Date().toISOString() })
    });
    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_1",
      baseContent: "{}",
      status: "scheduled"
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "threads",
      connectedAccountId: "acct_threads",
      contentText: "Scheduled hello",
      contentJson: JSON.stringify({ mediaUrls: [] })
    });
    await database.db.insert(scheduledPosts).values({
      id: "sched_1",
      postVariantId: "variant_1",
      userId: "user_1",
      platform: "threads",
      connectedAccountId: "acct_threads",
      publishAt: new Date(Date.now() - 60_000).toISOString(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "test-idempotency-key"
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me?")) {
        return { ok: true, json: async () => ({ id: "threads_1" }) } as Response;
      }
      if (url.includes("/threads_publish")) {
        return { ok: true, json: async () => ({ id: "post_123" }) } as Response;
      }
      if (url.includes("/threads")) {
        return { ok: true, json: async () => ({ id: "container_1" }) } as Response;
      }
      if (url.includes("fields=status")) {
        return { ok: true, json: async () => ({ status: "FINISHED" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const processed = await processDueScheduledPosts(database);
    const [row] = await database.db.select().from(scheduledPosts);

    expect(processed).toBe(1);
    expect(row?.status).toBe("published");
  });

  it("publishes due Instagram scheduled posts", async () => {
    process.env.META_CLIENT_ID = "test-meta-client";
    process.env.META_CLIENT_SECRET = "test-meta-secret";
    const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");
    await database.db.insert(users).values({ id: "user_1", displayName: "Dev" });
    await database.db.insert(connectedAccounts).values({
      id: "acct_instagram",
      userId: "user_1",
      platform: "instagram",
      platformAccountId: "ig_user_1",
      platformUsername: "dev",
      accessTokenEncrypted: encryptSecret("user-token", key),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      metadataJson: JSON.stringify({
        facebookPageId: "page_1",
        igUserId: "ig_user_1",
        tokenIssuedAt: new Date().toISOString()
      })
    });
    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_1",
      baseContent: "{}",
      status: "scheduled"
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "instagram",
      connectedAccountId: "acct_instagram",
      contentText: "Scheduled Instagram hello",
      contentJson: JSON.stringify({
        mediaUrls: ["https://example.com/photo.jpg"]
      })
    });
    await database.db.insert(scheduledPosts).values({
      id: "sched_ig",
      postVariantId: "variant_1",
      userId: "user_1",
      platform: "instagram",
      connectedAccountId: "acct_instagram",
      publishAt: new Date(Date.now() - 60_000).toISOString(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "test-instagram-idempotency-key"
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me/accounts") || url.includes("/me/assigned_pages")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: "page_1",
                access_token: "page-token",
                instagram_business_account: { id: "ig_user_1", username: "dev" }
              }
            ]
          })
        } as Response;
      }
      if (url.includes("/media_publish")) {
        return { ok: true, json: async () => ({ id: "ig_post_123" }) } as Response;
      }
      if (url.includes("fields=status_code")) {
        return { ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response;
      }
      if (url.includes("/ig_user_1/media")) {
        return { ok: true, json: async () => ({ id: "container_1" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const processed = await processDueScheduledPosts(database);
    const [row] = await database.db.select().from(scheduledPosts);

    expect(processed).toBe(1);
    expect(row?.status).toBe("published");
  });

  it("publishes due LinkedIn scheduled posts", async () => {
    process.env.LINKEDIN_CLIENT_ID = "test-li-client";
    process.env.LINKEDIN_CLIENT_SECRET = "test-li-secret";
    const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");
    await database.db.insert(users).values({ id: "user_1", displayName: "Dev" });
    await database.db.insert(connectedAccounts).values({
      id: "acct_linkedin_personal",
      userId: "user_1",
      platform: "linkedin_personal",
      platformAccountId: "li_member_1",
      platformUsername: "dev",
      accessTokenEncrypted: encryptSecret("token", key),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      metadataJson: JSON.stringify({ tokenIssuedAt: new Date().toISOString() })
    });
    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_1",
      baseContent: "{}",
      status: "scheduled"
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "linkedin_personal",
      connectedAccountId: "acct_linkedin_personal",
      contentText: "Scheduled LinkedIn hello",
      contentJson: JSON.stringify({ link: null })
    });
    await database.db.insert(scheduledPosts).values({
      id: "sched_1",
      postVariantId: "variant_1",
      userId: "user_1",
      platform: "linkedin_personal",
      connectedAccountId: "acct_linkedin_personal",
      publishAt: new Date(Date.now() - 60_000).toISOString(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "test-linkedin-idempotency-key"
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v2/ugcPosts")) {
        return {
          ok: true,
          status: 201,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === "x-restli-id" ? "urn:li:share:sched_1" : null
          },
          text: async () => ""
        } as unknown as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const processed = await processDueScheduledPosts(database);
    const [row] = await database.db.select().from(scheduledPosts);

    expect(processed).toBe(1);
    expect(row?.status).toBe("published");
  });

  it("retries retryable publish failures before marking scheduled post failed", async () => {
    const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");
    await database.db.insert(users).values({ id: "user_1", displayName: "Dev" });
    await database.db.insert(connectedAccounts).values({
      id: "acct_threads",
      userId: "user_1",
      platform: "threads",
      platformAccountId: "threads_1",
      platformUsername: "dev",
      accessTokenEncrypted: encryptSecret("token", key),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      metadataJson: JSON.stringify({ tokenIssuedAt: new Date().toISOString() })
    });
    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_1",
      baseContent: "{}",
      status: "scheduled"
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "threads",
      connectedAccountId: "acct_threads",
      contentText: "Retry me",
      contentJson: JSON.stringify({ mediaUrls: [] })
    });
    const now = new Date("2026-06-01T10:00:00.000Z");
    await database.db.insert(scheduledPosts).values({
      id: "sched_retry",
      postVariantId: "variant_1",
      userId: "user_1",
      platform: "threads",
      connectedAccountId: "acct_threads",
      publishAt: new Date("2026-06-01T09:59:00.000Z").toISOString(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "retry-idempotency-key"
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me?")) {
        return { ok: true, json: async () => ({ id: "threads_1" }) } as Response;
      }
      if (url.includes("/threads_publish")) {
        return { ok: false, status: 429, text: async () => "rate limited" } as Response;
      }
      if (url.includes("/threads")) {
        return { ok: true, json: async () => ({ id: "container_1" }) } as Response;
      }
      if (url.includes("fields=status")) {
        return { ok: true, json: async () => ({ status: "FINISHED" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    await processDueScheduledPosts(database, now);
    const [row] = await database.db.select().from(scheduledPosts);

    expect(row?.status).toBe("scheduled");
    expect(row?.attemptCount).toBe(1);
    expect(row?.publishAt).toBe("2026-06-01T10:05:00.000Z");
    expect(row?.lastError).toContain("retry 1/3");
  });

  // covers: AC-4
  it("fails permanently when connected account belongs to another user", async () => {
    const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");
    await database.db.insert(users).values([
      { id: "user_1", displayName: "Owner" },
      { id: "user_2", displayName: "Other" }
    ]);
    await database.db.insert(connectedAccounts).values({
      id: "acct_other",
      userId: "user_2",
      platform: "threads",
      platformAccountId: "threads_2",
      platformUsername: "other",
      accessTokenEncrypted: encryptSecret("token", key),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      metadataJson: JSON.stringify({ tokenIssuedAt: new Date().toISOString() })
    });
    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_1",
      baseContent: "{}",
      status: "scheduled"
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "threads",
      connectedAccountId: "acct_other",
      contentText: "Mismatch",
      contentJson: JSON.stringify({ mediaUrls: [] })
    });
    await database.db.insert(scheduledPosts).values({
      id: "sched_mismatch",
      postVariantId: "variant_1",
      userId: "user_1",
      platform: "threads",
      connectedAccountId: "acct_other",
      publishAt: new Date(Date.now() - 60_000).toISOString(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "ownership-mismatch-key"
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await processDueScheduledPosts(database);
    const [row] = await database.db.select().from(scheduledPosts);

    expect(row?.status).toBe("failed");
    expect(row?.lastError).toContain("does not belong");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("marks auth failures as permanently failed without retry", async () => {
    const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");
    await database.db.insert(users).values({ id: "user_1", displayName: "Dev" });
    await database.db.insert(connectedAccounts).values({
      id: "acct_threads",
      userId: "user_1",
      platform: "threads",
      platformAccountId: "threads_1",
      platformUsername: "dev",
      accessTokenEncrypted: encryptSecret("token", key),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      status: "active",
      metadataJson: JSON.stringify({ tokenIssuedAt: new Date().toISOString() })
    });
    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_1",
      baseContent: "{}",
      status: "scheduled"
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "threads",
      connectedAccountId: "acct_threads",
      contentText: "Auth fail",
      contentJson: JSON.stringify({ mediaUrls: [] })
    });
    await database.db.insert(scheduledPosts).values({
      id: "sched_auth",
      postVariantId: "variant_1",
      userId: "user_1",
      platform: "threads",
      connectedAccountId: "acct_threads",
      publishAt: new Date(Date.now() - 60_000).toISOString(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "auth-fail-idempotency-key"
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me?")) {
        return { ok: true, json: async () => ({ id: "threads_1" }) } as Response;
      }
      if (url.includes("/threads_publish")) {
        return { ok: false, status: 401, text: async () => "unauthorized" } as Response;
      }
      if (url.includes("/threads")) {
        return { ok: true, json: async () => ({ id: "container_1" }) } as Response;
      }
      if (url.includes("fields=status")) {
        return { ok: true, json: async () => ({ status: "FINISHED" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    await processDueScheduledPosts(database);
    const [row] = await database.db.select().from(scheduledPosts);

    expect(row?.status).toBe("failed");
    expect(row?.attemptCount).toBe(1);
  });
});

function applyMigrations(sqlite: { exec: (sql: string) => void }): void {
  for (const migration of [
    "../../../packages/database/drizzle/0000_opposite_doctor_doom.sql",
    "../../../packages/database/drizzle/0001_past_meggan.sql",
    "../../../packages/database/drizzle/0002_scheduled_original_publish.sql",
    "../../../packages/database/drizzle/0003_crazy_caretaker.sql",
    "../../../packages/database/drizzle/0004_multi_tenant_identity.sql"
  ]) {
    const sql = readFileSync(new URL(migration, import.meta.url), "utf8");
    sqlite.exec(sql);
  }
}
