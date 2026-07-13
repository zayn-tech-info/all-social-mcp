import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { connectedAccounts, createDb, posts, postVariants, scheduledPosts } from "@socialmcp/database";
import { encryptSecret } from "@socialmcp/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureLocalDefaultUser, type ToolContext } from "../lib/context.js";
import { ToolSafetyError } from "../lib/safety.js";
import {
  cancelScheduledPostTool,
  createDraftTool,
  deletePostTool,
  getPostStatusTool,
  listConnectedAccountsTool,
  listPostsTool,
  publishNowTool,
  replyToCommentTool,
  schedulePostTool,
  validatePostTool
} from "./service.js";
import { publishLogs } from "@socialmcp/database";

let context: ToolContext;

beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32).toString("base64");
  const database = createDb(":memory:");
  applyMigrations(database.sqlite);
  context = {
    database,
    callbackBaseUrl: "http://localhost:3333",
    close: () => database.close()
  };
});

afterEach(() => {
  context.close();
  vi.restoreAllMocks();
});

describe("MCP tool service", () => {
  it("rejects validate_post for planned platforms", async () => {
    const result = await validatePostTool(context, {
      platforms: ["tiktok"],
      text: "Hello TikTok"
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain("not available");
  });

  it("rejects validate_post for instagram without media", async () => {
    const result = await validatePostTool(context, {
      platforms: ["instagram"],
      text: "Caption only"
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/instagram.*image/i);
  });

  it("rejects validate_post for instagram with non HTTPS media", async () => {
    const result = await validatePostTool(context, {
      platforms: ["instagram"],
      text: "Caption",
      options: { mediaUrls: ["http://example.com/photo.jpg"] }
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/HTTPS/i);
  });

  it("validate_post accepts instagram HTTPS image and caption", async () => {
    const result = await validatePostTool(context, {
      platforms: ["instagram"],
      text: "Hello Instagram",
      options: { mediaUrls: ["https://example.com/photo.jpg"] }
    });

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects publish_now for mixed publishable and planned platforms", async () => {
    await seedConnectedAccount("threads");

    await expect(
      publishNowTool(context, {
        platforms: ["threads", "tiktok"],
        text: "Mixed platforms",
        confirm: true
      })
    ).rejects.toMatchObject({ code: "PLATFORM_NOT_AVAILABLE" });
  });

  it("rejects schedule_post for planned platforms", async () => {
    await expect(
      schedulePostTool(context, {
        platforms: ["tiktok"],
        text: "Future post",
        scheduledAt: futureIso(),
        confirm: true
      })
    ).rejects.toMatchObject({ code: "PLATFORM_NOT_AVAILABLE" });
  });

  it("requires explicit account when multiple active accounts exist for one platform", async () => {
    await seedConnectedAccount("threads", { id: "acct_threads_a" });
    await seedConnectedAccount("threads", { id: "acct_threads_b", platformAccountId: "threads_local_account_b" });

    await expect(
      publishNowTool(context, {
        platforms: ["threads"],
        text: "Which account?",
        dryRun: true
      })
    ).rejects.toMatchObject({ code: "ACCOUNT_AMBIGUOUS" });
  });

  it("get_post_status returns only logs linked to the post variants", async () => {
    const accountId = await seedConnectedAccount("threads");
    const userId = await ensureLocalDefaultUser(context);
    const postId = randomUUID();
    const variantId = randomUUID();

    await context.database.db.insert(posts).values({
      id: postId,
      userId,
      baseContent: "{}",
      status: "scheduled"
    });
    await context.database.db.insert(postVariants).values({
      id: variantId,
      postId,
      platform: "threads",
      connectedAccountId: accountId,
      contentText: "Status test",
      contentJson: JSON.stringify({ mediaUrls: [] })
    });
    await context.database.db.insert(publishLogs).values({
      id: randomUUID(),
      userId,
      platform: "threads",
      connectedAccountId: accountId,
      postVariantId: variantId,
      status: "success",
      platformPostId: "post_for_this_variant"
    });
    await context.database.db.insert(publishLogs).values({
      id: randomUUID(),
      userId,
      platform: "threads",
      connectedAccountId: accountId,
      status: "success",
      platformPostId: "unrelated_post"
    });

    const result = await getPostStatusTool(context, { postId });
    expect(result.publishLogs).toHaveLength(1);
    expect(result.publishLogs[0]?.platformPostId).toBe("post_for_this_variant");
  });

  it("validate_post uses LinkedIn text length when LinkedIn only (link not appended to body)", async () => {
    const result = await validatePostTool(context, {
      platforms: ["linkedin_personal"],
      text: "Short caption",
      link: "https://example.com/article"
    });

    expect(result.valid).toBe(true);
    expect(result.normalized.composedTextLength).toBe("Short caption".length);
    expect(result.normalized.textPlanByPlatform.linkedin_personal).toMatchObject({
      composedText: "Short caption",
      length: "Short caption".length,
      maxLength: 3000
    });
  });

  it("validate_post reports per platform text plans on cross post", async () => {
    const result = await validatePostTool(context, {
      platforms: ["threads", "linkedin_personal"],
      text: "Hello",
      link: "https://example.com/p"
    });

    expect(result.valid).toBe(true);
    expect(result.normalized.composedTextLength).toBeUndefined();
    expect(result.normalized.textPlanByPlatform.threads?.composedText).toContain("https://example.com/p");
    expect(result.normalized.textPlanByPlatform.linkedin_personal?.composedText).toBe("Hello");
  });

  it("publish_now dry run uses per platform preview text for cross post", async () => {
    await seedConnectedAccount("threads");
    await seedConnectedAccount("linkedin_personal");

    const result = await publishNowTool(context, {
      platforms: ["threads", "linkedin_personal"],
      text: "Cross post body",
      link: "https://example.com/x",
      dryRun: true
    });

    expect(result.preview?.textPlanByPlatform.threads?.composedText).toContain("https://example.com/x");
    expect(result.preview?.textPlanByPlatform.linkedin_personal?.composedText).toBe("Cross post body");
    expect(result.preview?.textPlan).toBeUndefined();
  });

  it("accepts valid unified post input", async () => {
    const result = await validatePostTool(context, {
      platforms: ["threads"],
      text: "Hello from local SocialMCP"
    });

    expect(result.valid).toBe(true);
  });

  it("rejects post input with no content", async () => {
    const result = await validatePostTool(context, {
      platforms: ["threads"]
    });

    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain("At least one of text, link");
  });

  it("rejects local/non-HTTPS media URLs", async () => {
    const result = await validatePostTool(context, {
      platforms: ["threads"],
      text: "bad media",
      options: { mediaUrls: ["http://example.com/a.jpg"] }
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain("HTTPS");
  });

  it("creates a draft post and platform variants", async () => {
    const result = await createDraftTool(context, {
      platforms: ["threads", "linkedin_personal"],
      text: "Draft locally first"
    });

    const postRows = await context.database.db.select().from(posts);
    const variantRows = await context.database.db.select().from(postVariants);

    expect(result.ok).toBe(true);
    expect(postRows).toHaveLength(1);
    expect(variantRows).toHaveLength(2);
  });

  it("does not write scheduled rows during schedule_post dry run", async () => {
    await seedConnectedAccount("threads");

    const result = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Schedule preview",
      scheduledAt: futureIso(),
      dryRun: true
    });

    const rows = await context.database.db.select().from(scheduledPosts);

    expect(result.dryRun).toBe(true);
    expect(result.preview?.textPlan?.length).toBeGreaterThan(0);
    expect(rows).toHaveLength(0);
  });

  it("blocks schedule_post without confirmation", async () => {
    await expect(
      schedulePostTool(context, {
        platforms: ["threads"],
        text: "Needs a deliberate action",
        scheduledAt: futureIso()
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
  });

  it("writes local schedule rows when confirmed and an account exists", async () => {
    const accountId = await seedConnectedAccount("threads");

    const result = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Confirmed local schedule",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });

    const rows = await context.database.db.select().from(scheduledPosts);

    expect(result.ok).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.connectedAccountId).toBe(accountId);
    expect(rows[0]?.status).toBe("scheduled");
  });

  it("publish_now dry run returns preview without calling Threads", async () => {
    await seedConnectedAccount("threads");
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await publishNowTool(context, {
      platforms: ["threads"],
      text: "Preview only",
      dryRun: true
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.preview?.targetAccounts[0]?.platform).toBe("threads");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("publish_now requires an account for live publish", async () => {
    await expect(
      publishNowTool(context, {
        platforms: ["threads"],
        text: "Do not publish yet",
        confirm: true
      })
    ).rejects.toMatchObject({ code: "ACCOUNT_REQUIRED" });
  });

  it("publish_now publishes to Threads with mocked API", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me?")) {
        return { ok: true, json: async () => ({ id: "threads_user_1" }) } as Response;
      }
      if (url.includes("/threads_publish")) {
        return { ok: true, json: async () => ({ id: "post_live_1" }) } as Response;
      }
      if (url.includes("/threads")) {
        return { ok: true, json: async () => ({ id: "container_1" }) } as Response;
      }
      if (url.includes("fields=status")) {
        return { ok: true, json: async () => ({ status: "FINISHED" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const result = await publishNowTool(context, {
      platforms: ["threads"],
      text: "Live mocked publish",
      confirm: true
    });

    expect(result.ok).toBe(true);
    expect(result.results?.threads).toMatchObject({
      ok: true,
      platformPostId: "post_live_1"
    });
  });

  it("validate_post accepts LinkedIn text and HTTPS image with caption", async () => {
    const okResult = await validatePostTool(context, {
      platforms: ["linkedin_personal"],
      text: "Hello LinkedIn"
    });
    expect(okResult.valid).toBe(true);

    const mediaResult = await validatePostTool(context, {
      platforms: ["linkedin_personal"],
      text: "With image",
      options: { mediaUrls: ["https://example.com/a.jpg"] }
    });
    expect(mediaResult.valid).toBe(true);
    expect(mediaResult.warnings.join(" ")).toContain("registerUpload");

    const noCaption = await validatePostTool(context, {
      platforms: ["linkedin_personal"],
      options: { mediaUrls: ["https://example.com/a.jpg"] }
    });
    expect(noCaption.valid).toBe(false);
    expect(noCaption.errors.join(" ")).toContain("caption");
  });

  it("publish_now publishes to Instagram with mocked Graph API", async () => {
    process.env.META_CLIENT_ID = "test-meta-client";
    process.env.META_CLIENT_SECRET = "test-meta-secret";
    await seedConnectedAccount("instagram", {
      withRealEncryptedToken: true,
      id: "acct_instagram_publish",
      platformAccountId: "ig_user_publish",
      metadataJson: {
        facebookPageId: "page_1",
        igUserId: "ig_user_publish",
        tokenIssuedAt: new Date().toISOString()
      }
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
                instagram_business_account: { id: "ig_user_publish", username: "dev" }
              }
            ]
          })
        } as Response;
      }
      if (url.includes("/media_publish")) {
        return { ok: true, json: async () => ({ id: "ig_post_live_1" }) } as Response;
      }
      if (url.includes("fields=status_code")) {
        return { ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response;
      }
      if (url.includes("/ig_user_publish/media")) {
        return { ok: true, json: async () => ({ id: "container_1" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const result = await publishNowTool(context, {
      platforms: ["instagram"],
      text: "Live mocked Instagram publish",
      options: { mediaUrls: ["https://example.com/photo.jpg"] },
      confirm: true
    });

    expect(result.ok).toBe(true);
    expect(result.results?.instagram).toMatchObject({
      ok: true,
      platformPostId: "ig_post_live_1"
    });
  });

  it("publish_now dry run returns LinkedIn preview without calling API", async () => {
    await seedConnectedAccount("linkedin_personal");
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await publishNowTool(context, {
      platforms: ["linkedin_personal"],
      text: "LinkedIn preview only",
      dryRun: true
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.preview?.targetAccounts[0]?.platform).toBe("linkedin_personal");
    expect(result.preview?.textPlan?.maxLength).toBe(3000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("publish_now publishes to LinkedIn with mocked ugcPosts", async () => {
    process.env.LINKEDIN_CLIENT_ID = "test-li-client";
    process.env.LINKEDIN_CLIENT_SECRET = "test-li-secret";
    await seedConnectedAccount("linkedin_personal", { withRealEncryptedToken: true });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v2/ugcPosts")) {
        return {
          ok: true,
          status: 201,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === "x-restli-id" ? "urn:li:share:li_post_1" : null
          },
          text: async () => ""
        } as unknown as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const result = await publishNowTool(context, {
      platforms: ["linkedin_personal"],
      text: "Live LinkedIn mocked publish",
      confirm: true
    });

    const logs = await context.database.db.select().from(publishLogs);

    expect(result.ok).toBe(true);
    expect(result.results?.linkedin_personal).toMatchObject({
      ok: true,
      platformPostId: "urn:li:share:li_post_1"
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.platform).toBe("linkedin_personal");
    expect(logs[0]?.status).toBe("success");
    expect(logs[0]?.platformPostId).toBe("urn:li:share:li_post_1");
  });

  it("schedule_post writes Instagram scheduled rows when confirmed", async () => {
    await seedConnectedAccount("instagram", {
      id: "acct_instagram",
      platformAccountId: "ig_user_1"
    });

    const result = await schedulePostTool(context, {
      platforms: ["instagram"],
      text: "Scheduled Instagram post",
      options: { mediaUrls: ["https://example.com/photo.jpg"] },
      scheduledAt: futureIso(),
      confirm: true
    });

    const rows = await context.database.db.select().from(scheduledPosts);

    expect(result.ok).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.platform).toBe("instagram");
    expect(rows[0]?.status).toBe("scheduled");
  });

  it("get_post_status for Instagram returns local logs without live platform lookup", async () => {
    const accountId = await seedConnectedAccount("instagram", {
      id: "acct_instagram_status",
      platformAccountId: "ig_user_status"
    });
    const userId = await ensureLocalDefaultUser(context);
    const postId = randomUUID();
    const variantId = randomUUID();
    const scheduledPostId = randomUUID();

    await context.database.db.insert(posts).values({
      id: postId,
      userId,
      baseContent: "{}",
      status: "scheduled"
    });
    await context.database.db.insert(postVariants).values({
      id: variantId,
      postId,
      platform: "instagram",
      connectedAccountId: accountId,
      contentText: "Status test",
      contentJson: JSON.stringify({ mediaUrls: ["https://example.com/photo.jpg"] })
    });
    await context.database.db.insert(scheduledPosts).values({
      id: scheduledPostId,
      postVariantId: variantId,
      userId,
      platform: "instagram",
      connectedAccountId: accountId,
      publishAt: futureIso(),
      status: "published",
      attemptCount: 1,
      idempotencyKey: "instagram-status-idempotency"
    });
    await context.database.db.insert(publishLogs).values({
      id: randomUUID(),
      userId,
      platform: "instagram",
      connectedAccountId: accountId,
      scheduledPostId,
      postVariantId: variantId,
      status: "success",
      platformPostId: "ig_local_post_1"
    });

    const result = await getPostStatusTool(context, { scheduledPostId });

    expect(result.publishLogs).toHaveLength(1);
    expect(result.publishLogs[0]?.platformPostId).toBe("ig_local_post_1");
    expect(result.platformStatuses).toEqual([]);
  });

  it("schedule_post writes LinkedIn scheduled rows when confirmed", async () => {
    const accountId = await seedConnectedAccount("linkedin_personal");

    const result = await schedulePostTool(context, {
      platforms: ["linkedin_personal"],
      text: "Scheduled LinkedIn post",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });

    const rows = await context.database.db.select().from(scheduledPosts);

    expect(result.ok).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.platform).toBe("linkedin_personal");
    expect(rows[0]?.connectedAccountId).toBe(accountId);
    expect(rows[0]?.status).toBe("scheduled");
  });

  it("list_connected_accounts excludes encrypted token columns", async () => {
    await seedConnectedAccount("threads");

    const result = await listConnectedAccountsTool(context, {});
    const serialized = JSON.stringify(result);

    expect(result.accounts).toHaveLength(1);
    expect(serialized).not.toContain("accessTokenEncrypted");
    expect(serialized).not.toContain("refreshTokenEncrypted");
    expect(serialized).not.toContain("encrypted-access-token");
    expect(serialized).not.toContain("encrypted-refresh-token");
  });

  it("cancel_scheduled_post requires confirmation and updates status", async () => {
    const accountId = await seedConnectedAccount("threads");
    const scheduled = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Cancel me locally",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });
    if (!("scheduled" in scheduled)) {
      throw new Error("Expected schedule_post to create local scheduled rows.");
    }
    const scheduledRows = scheduled.scheduled ?? [];
    const scheduledPostId = scheduledRows[0]?.id;

    if (!scheduledPostId) {
      throw new Error("Expected a scheduled post id.");
    }

    await expect(cancelScheduledPostTool(context, { scheduledPostId })).rejects.toBeInstanceOf(ToolSafetyError);

    const result = await cancelScheduledPostTool(context, {
      scheduledPostId,
      confirm: true
    });
    const rows = await context.database.db.select().from(scheduledPosts);

    expect(result.status).toBe("cancelled");
    expect(rows[0]?.status).toBe("cancelled");
  });

  it("reply_to_comment and delete_post require confirmation", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });

    await expect(
      replyToCommentTool(context, {
        platformPostId: "parent_1",
        text: "Needs confirm"
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });

    await expect(
      deletePostTool(context, {
        platformPostId: "media_1"
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
  });

  it("reply_to_comment dry run does not call Meta", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await replyToCommentTool(context, {
      platformPostId: "parent_1",
      text: "Preview reply",
      dryRun: true
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("delete_post dry run does not call Meta", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await deletePostTool(context, {
      platformPostId: "media_1",
      dryRun: true
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("list_posts calls Threads with mocked fetch", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: [{ id: "p1", text: "hello" }] })
    } as Response);

    const result = await listPostsTool(context, { limit: 10 });
    expect(result.ok).toBe(true);
    expect(result.data?.data).toHaveLength(1);
  });

  it("reply_to_comment with confirm writes publish_logs", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me?")) {
        return { ok: true, json: async () => ({ id: "threads_user_1" }) } as Response;
      }
      if (url.includes("/threads_publish")) {
        return { ok: true, json: async () => ({ id: "reply_1" }) } as Response;
      }
      if (url.includes("/threads")) {
        return { ok: true, json: async () => ({ id: "container_reply" }) } as Response;
      }
      if (url.includes("fields=status")) {
        return { ok: true, json: async () => ({ status: "FINISHED" }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const result = await replyToCommentTool(context, {
      platformPostId: "parent_1",
      text: "Live reply",
      confirm: true
    });
    const logs = await context.database.db.select().from(publishLogs);

    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ platformPostId: "reply_1" });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.status).toBe("success");
  });
});

async function seedConnectedAccount(
  platform: string,
  options?: {
    withRealEncryptedToken?: boolean;
    id?: string;
    platformAccountId?: string;
    metadataJson?: Record<string, unknown>;
  }
): Promise<string> {
  const userId = await ensureLocalDefaultUser(context);
  const accountId = options?.id ?? `acct_${platform}`;
  const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!, "base64");

  await context.database.db.insert(connectedAccounts).values({
    id: accountId,
    userId,
    platform,
    platformAccountId: options?.platformAccountId ?? `${platform}_local_account`,
    platformUsername: "local-dev",
    displayName: "Local Dev Account",
    scopes: null,
    accessTokenEncrypted: options?.withRealEncryptedToken
      ? encryptSecret("test-access-token", key)
      : "encrypted-access-token",
    refreshTokenEncrypted: "encrypted-refresh-token",
    tokenType: null,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    status: "active",
    metadataJson: JSON.stringify(
      options?.metadataJson ?? {
        scaffoldOnly: true,
        tokenIssuedAt: new Date().toISOString()
      }
    )
  });

  return accountId;
}

function applyMigrations(sqlite: { exec: (sql: string) => void }): void {
  for (const migration of [
    "../../../../packages/database/drizzle/0000_opposite_doctor_doom.sql",
    "../../../../packages/database/drizzle/0001_past_meggan.sql",
    "../../../../packages/database/drizzle/0002_scheduled_original_publish.sql"
  ]) {
    const sql = readFileSync(new URL(migration, import.meta.url), "utf8");
    sqlite.exec(sql);
  }
}

function futureIso(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}
