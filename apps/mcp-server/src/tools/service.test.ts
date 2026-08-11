import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { connectedAccounts, createDb, posts, postVariants, scheduledPosts } from "@socialmcp/database";
import { encryptSecret } from "@socialmcp/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureCurrentUser, ensureLocalDefaultUser, localDefaultUserId, type ToolContext } from "../lib/context.js";
import { ToolSafetyError } from "../lib/safety.js";
import {
  cancelScheduledPostTool,
  rescheduleScheduledPostTool,
  updateScheduledPostContentTool,
  createDraftTool,
  deletePostTool,
  getPlatformLimitsTool,
  getPostStatusTool,
  getScheduledPostsTool,
  listConnectedAccountsTool,
  listPostsTool,
  publishNowTool,
  reactToPostTool,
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
    userId: localDefaultUserId,
    close: () => database.close()
  };
});

afterEach(() => {
  context.close();
  delete process.env.PUBLISH_IDEMPOTENCY_STALE_MS;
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
    expect(result.errors.join(" ")).toMatch(/instagram.*media/i);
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

  it("get_scheduled_posts returns caption text from the post variant", async () => {
    const accountId = await seedConnectedAccount("threads");
    await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Caption for the calendar list",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });

    const listed = await getScheduledPostsTool(context, { status: "scheduled" });
    expect(listed.ok).toBe(true);
    expect(listed.scheduled).toHaveLength(1);
    expect(listed.scheduled[0]).toMatchObject({
      contentText: "Caption for the calendar list",
      captionPreview: "Caption for the calendar list",
      connectedAccountId: accountId
    });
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
        idempotencyKey: "pub_test_threads_missing_account_0001",
        confirm: true
      })
    ).rejects.toMatchObject({ code: "ACCOUNT_REQUIRED" });
  });

  it("publish_now requires an idempotency key before a live provider call", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    await expect(
      publishNowTool(context, {
        platforms: ["threads"],
        text: "No key",
        confirm: true
      })
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
    expect(fetchMock).not.toHaveBeenCalled();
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
      idempotencyKey: "pub_test_threads_live_0001",
      confirm: true
    });

    expect(result.ok).toBe(true);
    expect(result.results?.threads).toMatchObject({
      ok: true,
      platformPostId: "post_live_1"
    });
    const callsAfterPublish = vi.mocked(globalThis.fetch).mock.calls.length;
    await context.database.db.delete(connectedAccounts);
    const replay = await publishNowTool(context, {
      platforms: ["threads"],
      text: "This changed text must not execute",
      idempotencyKey: "pub_test_threads_live_0001",
      confirm: true
    });
    expect(replay).toMatchObject({
      ok: true,
      replayed: true,
      state: "succeeded",
      platformPostId: "post_live_1"
    });
    expect(vi.mocked(globalThis.fetch).mock.calls).toHaveLength(callsAfterPublish);
    expect(await context.database.db.select().from(publishLogs)).toHaveLength(1);
  });

  it("publish_now replays an active reservation without a provider call", async () => {
    const accountId = await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    const userId = await ensureLocalDefaultUser(context);
    await context.database.db.insert(publishLogs).values({
      id: randomUUID(),
      userId,
      platform: "threads",
      connectedAccountId: accountId,
      status: "active",
      executionState: "publishing",
      idempotencyKey: "pub_test_threads_active_0001"
    });
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const result = await publishNowTool(context, {
      platforms: ["threads"],
      text: "Do not repeat",
      connectedAccountId: accountId,
      idempotencyKey: "pub_test_threads_active_0001",
      confirm: true
    });
    expect(result).toMatchObject({ ok: false, replayed: true, state: "publishing" });
    expect(fetchMock).not.toHaveBeenCalled();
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
      idempotencyKey: "pub_test_instagram_live_0001",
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
      idempotencyKey: "pub_test_linkedin_live_0001",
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

  it("get_post_status for Instagram live-looks up media when platformPostId exists", async () => {
    process.env.META_CLIENT_ID = "test-meta-client";
    process.env.META_CLIENT_SECRET = "test-meta-secret";
    const accountId = await seedConnectedAccount("instagram", {
      withRealEncryptedToken: true,
      id: "acct_instagram_status",
      platformAccountId: "ig_user_status",
      metadataJson: {
        facebookPageId: "page_status",
        igUserId: "ig_user_status",
        tokenIssuedAt: new Date().toISOString()
      }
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

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me/accounts") || url.includes("/me/assigned_pages")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: "page_status",
                access_token: "page-token",
                instagram_business_account: { id: "ig_user_status", username: "dev" }
              }
            ]
          })
        } as Response;
      }
      if (url.includes("ig_local_post_1")) {
        return {
          ok: true,
          json: async () => ({ id: "ig_local_post_1", media_type: "IMAGE" })
        } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const result = await getPostStatusTool(context, { scheduledPostId });

    expect(result.publishLogs).toHaveLength(1);
    expect(result.publishLogs[0]?.platformPostId).toBe("ig_local_post_1");
    expect(result.platformStatuses).toEqual([
      expect.objectContaining({
        platform: "instagram",
        platformPostId: "ig_local_post_1",
        status: "published"
      })
    ]);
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

  it("list_connected_accounts returns cached metadata avatarUrl without platform fetch", async () => {
    await seedConnectedAccount("threads", {
      metadataJson: {
        scaffoldOnly: false,
        avatarUrl: "https://cdn.example/cached-avatar.jpg"
      }
    });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await listConnectedAccountsTool(context, {});

    expect(result.accounts[0]?.avatarUrl).toBe("https://cdn.example/cached-avatar.jpg");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("list_connected_accounts lazily fetches and caches a Threads avatar", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          threads_profile_picture_url: "https://cdn.example/threads-avatar.jpg"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const first = await listConnectedAccountsTool(context, {});
    expect(first.accounts[0]?.avatarUrl).toBe("https://cdn.example/threads-avatar.jpg");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [row] = await context.database.db.select().from(connectedAccounts);
    expect(JSON.parse(row?.metadataJson ?? "{}")).toMatchObject({
      avatarUrl: "https://cdn.example/threads-avatar.jpg"
    });

    fetchMock.mockClear();
    const second = await listConnectedAccountsTool(context, {});
    expect(second.accounts[0]?.avatarUrl).toBe("https://cdn.example/threads-avatar.jpg");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("list_connected_accounts lazily fetches and caches a LinkedIn avatar from userinfo picture", async () => {
    process.env.LINKEDIN_CLIENT_ID = "test-li-client";
    process.env.LINKEDIN_CLIENT_SECRET = "test-li-secret";
    await seedConnectedAccount("linkedin_personal", { withRealEncryptedToken: true });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          sub: "li_sub_123",
          name: "Ada Lovelace",
          picture: "https://media.licdn.com/dms/image/avatar.jpg"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const first = await listConnectedAccountsTool(context, {});
    expect(first.accounts[0]?.avatarUrl).toBe("https://media.licdn.com/dms/image/avatar.jpg");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.linkedin.com/v2/userinfo",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer test-access-token"
        })
      })
    );

    const [row] = await context.database.db.select().from(connectedAccounts);
    expect(JSON.parse(row?.metadataJson ?? "{}")).toMatchObject({
      avatarUrl: "https://media.licdn.com/dms/image/avatar.jpg"
    });

    fetchMock.mockClear();
    const second = await listConnectedAccountsTool(context, {});
    expect(second.accounts[0]?.avatarUrl).toBe("https://media.licdn.com/dms/image/avatar.jpg");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("list_connected_accounts fails soft when LinkedIn userinfo returns DISABLED_APPLICATION", async () => {
    process.env.LINKEDIN_CLIENT_ID = "test-li-client";
    process.env.LINKEDIN_CLIENT_SECRET = "test-li-secret";
    await seedConnectedAccount("linkedin_personal", { withRealEncryptedToken: true });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 401,
          serviceErrorCode: 65606,
          code: "DISABLED_APPLICATION",
          message: "Application is disabled"
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await listConnectedAccountsTool(context, {});

    expect(result.ok).toBe(true);
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]?.avatarUrl).toBeNull();
  });

  it("list_connected_accounts fails soft when avatar fetch errors", async () => {
    await seedConnectedAccount("threads", { withRealEncryptedToken: true });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));

    const result = await listConnectedAccountsTool(context, {});

    expect(result.ok).toBe(true);
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]?.avatarUrl).toBeNull();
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

  it("reschedule_scheduled_post updates publishAt for scheduled rows", async () => {
    const accountId = await seedConnectedAccount("threads");
    const scheduled = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Reschedule me locally",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });
    if (!("scheduled" in scheduled)) {
      throw new Error("Expected schedule_post to create local scheduled rows.");
    }
    const scheduledPostId = scheduled.scheduled?.[0]?.id;
    if (!scheduledPostId) {
      throw new Error("Expected a scheduled post id.");
    }

    const nextPublishAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    await expect(
      rescheduleScheduledPostTool(context, {
        scheduledPostId,
        publishAt: nextPublishAt
      })
    ).rejects.toBeInstanceOf(ToolSafetyError);

    const dryRun = await rescheduleScheduledPostTool(context, {
      scheduledPostId,
      publishAt: nextPublishAt,
      dryRun: true
    });
    expect(dryRun).toMatchObject({
      ok: true,
      dryRun: true,
      wouldReschedule: { id: scheduledPostId, publishAt: nextPublishAt }
    });

    const result = await rescheduleScheduledPostTool(context, {
      scheduledPostId,
      publishAt: nextPublishAt,
      confirm: true
    });
    const rows = await context.database.db.select().from(scheduledPosts);

    expect(result).toMatchObject({
      ok: true,
      scheduled: { id: scheduledPostId, publishAt: nextPublishAt, status: "scheduled" }
    });
    expect(rows[0]?.publishAt).toBe(nextPublishAt);
  });

  it("reschedule_scheduled_post rejects missing and published rows; reactivates cancelled", async () => {
    const accountId = await seedConnectedAccount("threads");
    const scheduled = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Will cancel then reschedule",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });
    const scheduledPostId = "scheduled" in scheduled ? scheduled.scheduled?.[0]?.id : undefined;
    if (!scheduledPostId) {
      throw new Error("Expected a scheduled post id.");
    }

    await expect(
      rescheduleScheduledPostTool(context, {
        scheduledPostId: "missing_sched",
        publishAt: futureIso(),
        confirm: true
      })
    ).rejects.toMatchObject({ code: "SCHEDULED_POST_NOT_FOUND" });

    await cancelScheduledPostTool(context, { scheduledPostId, confirm: true });

    const nextPublishAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    const reactivated = await rescheduleScheduledPostTool(context, {
      scheduledPostId,
      publishAt: nextPublishAt,
      confirm: true
    });
    expect(reactivated).toMatchObject({
      ok: true,
      scheduled: { id: scheduledPostId, publishAt: nextPublishAt, status: "scheduled" }
    });

    await context.database.db
      .update(scheduledPosts)
      .set({ status: "published" })
      .where(eq(scheduledPosts.id, scheduledPostId));

    await expect(
      rescheduleScheduledPostTool(context, {
        scheduledPostId,
        publishAt: futureIso(),
        confirm: true
      })
    ).rejects.toMatchObject({ code: "SCHEDULED_POST_NOT_RESCHEDULABLE" });
  });

  it("update_scheduled_post_content updates text and media for scheduled rows", async () => {
    const accountId = await seedConnectedAccount("threads");
    const scheduled = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Original caption",
      options: { mediaUrls: ["https://cdn.example/original.jpg"] },
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });
    if (!("scheduled" in scheduled)) {
      throw new Error("Expected schedule_post to create local scheduled rows.");
    }
    const scheduledPostId = scheduled.scheduled?.[0]?.id;
    if (!scheduledPostId) {
      throw new Error("Expected a scheduled post id.");
    }

    await expect(
      updateScheduledPostContentTool(context, {
        scheduledPostId,
        text: "Updated caption"
      })
    ).rejects.toBeInstanceOf(ToolSafetyError);

    const dryRun = await updateScheduledPostContentTool(context, {
      scheduledPostId,
      text: "Updated caption",
      mediaUrls: ["https://cdn.example/next.jpg"],
      dryRun: true
    });
    expect(dryRun).toMatchObject({
      ok: true,
      dryRun: true,
      wouldUpdate: {
        id: scheduledPostId,
        text: "Updated caption",
        mediaUrls: ["https://cdn.example/next.jpg"]
      }
    });

    const result = await updateScheduledPostContentTool(context, {
      scheduledPostId,
      text: "Updated caption",
      mediaUrls: ["https://cdn.example/next.jpg"],
      confirm: true
    });
    expect(result).toMatchObject({
      ok: true,
      scheduled: {
        id: scheduledPostId,
        text: "Updated caption",
        mediaUrls: ["https://cdn.example/next.jpg"],
        status: "scheduled"
      }
    });

    const listed = await getScheduledPostsTool(context, {});
    const row = listed.scheduled.find((entry) => entry.id === scheduledPostId);
    expect(row?.contentText).toBe("Updated caption");
    expect(row?.mediaUrls).toEqual(["https://cdn.example/next.jpg"]);
  });

  it("update_scheduled_post_content rejects missing and non-scheduled rows", async () => {
    const accountId = await seedConnectedAccount("threads");
    const scheduled = await schedulePostTool(context, {
      platforms: ["threads"],
      text: "Will cancel then fail content update",
      scheduledAt: futureIso(),
      connectedAccountId: accountId,
      confirm: true
    });
    const scheduledPostId = "scheduled" in scheduled ? scheduled.scheduled?.[0]?.id : undefined;
    if (!scheduledPostId) {
      throw new Error("Expected a scheduled post id.");
    }

    await expect(
      updateScheduledPostContentTool(context, {
        scheduledPostId: "missing_sched",
        text: "Nope",
        confirm: true
      })
    ).rejects.toMatchObject({ code: "SCHEDULED_POST_NOT_FOUND" });

    await expect(
      updateScheduledPostContentTool(context, {
        scheduledPostId,
        confirm: true
      })
    ).rejects.toMatchObject({ code: "SCHEDULED_CONTENT_UPDATE_REQUIRED" });

    await cancelScheduledPostTool(context, { scheduledPostId, confirm: true });

    await expect(
      updateScheduledPostContentTool(context, {
        scheduledPostId,
        text: "Nope",
        confirm: true
      })
    ).rejects.toMatchObject({ code: "SCHEDULED_POST_NOT_EDITABLE" });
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

  it("list_posts and get_platform_limits route to Instagram", async () => {
    process.env.META_CLIENT_ID = "test-meta-client";
    process.env.META_CLIENT_SECRET = "test-meta-secret";
    await seedConnectedAccount("instagram", {
      withRealEncryptedToken: true,
      id: "acct_ig_mgmt",
      platformAccountId: "ig_user_mgmt",
      metadataJson: {
        facebookPageId: "page_mgmt",
        igUserId: "ig_user_mgmt",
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
                id: "page_mgmt",
                access_token: "page-token",
                instagram_business_account: { id: "ig_user_mgmt", username: "dev" }
              }
            ]
          })
        } as Response;
      }
      if (url.includes("content_publishing_limit")) {
        return { ok: true, json: async () => ({ data: [{ quota_usage: 2 }] }) } as Response;
      }
      if (url.includes("/ig_user_mgmt/media")) {
        return { ok: true, json: async () => ({ data: [{ id: "ig_media_1" }] }) } as Response;
      }
      return { ok: false, status: 500, text: async () => "unexpected" } as Response;
    });

    const posts = await listPostsTool(context, { platform: "instagram", limit: 5 });
    const limits = await getPlatformLimitsTool(context, { platform: "instagram" });

    expect(posts.ok).toBe(true);
    expect(posts.platform).toBe("instagram");
    expect(posts.data?.data).toHaveLength(1);
    expect(limits.ok).toBe(true);
    expect(limits.platform).toBe("instagram");
  });

  it("instagram reply_to_comment dry run does not call Meta", async () => {
    await seedConnectedAccount("instagram", { withRealEncryptedToken: true });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await replyToCommentTool(context, {
      platform: "instagram",
      platformPostId: "comment_1",
      text: "Thanks",
      dryRun: true
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.platform).toBe("instagram");
    expect(fetchMock).not.toHaveBeenCalled();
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

  it("linkedin reply_to_comment and react_to_post dry runs do not call LinkedIn", async () => {
    await seedConnectedAccount("linkedin_personal", { withRealEncryptedToken: true });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const comment = await replyToCommentTool(context, {
      platform: "linkedin_personal",
      platformPostId: "urn:li:share:1",
      text: "Nice",
      dryRun: true
    });
    const react = await reactToPostTool(context, {
      platform: "linkedin_personal",
      platformPostId: "urn:li:share:1",
      dryRun: true
    });

    expect(comment.dryRun).toBe(true);
    expect(react.dryRun).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("linkedin reply_to_comment with confirm writes publish_logs", async () => {
    await seedConnectedAccount("linkedin_personal", {
      withRealEncryptedToken: true,
      platformAccountId: "member_1"
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 201,
      headers: {
        get: (name: string) => (name.toLowerCase() === "x-restli-id" ? "urn:li:comment:1" : null)
      },
      text: async () => ""
    } as Response);

    const result = await replyToCommentTool(context, {
      platform: "linkedin_personal",
      platformPostId: "urn:li:share:99",
      text: "Thanks",
      confirm: true
    });
    const logs = await context.database.db.select().from(publishLogs);

    expect(result.ok).toBe(true);
    expect(logs).toHaveLength(1);
    expect(logs[0]?.platform).toBe("linkedin_personal");
  });

  // covers: AC-2, AC-5
  it("list_connected_accounts isolates users", async () => {
    await seedConnectedAccount("threads", { id: "acct_user_a", platformAccountId: "threads_a" });

    const ctxB: ToolContext = {
      database: context.database,
      callbackBaseUrl: context.callbackBaseUrl,
      userId: "user_b",
      close: () => undefined
    };
    await ensureCurrentUser(ctxB);

    await context.database.db.insert(connectedAccounts).values({
      id: "acct_user_b",
      userId: "user_b",
      platform: "threads",
      platformAccountId: "threads_b",
      platformUsername: "other",
      displayName: "Other",
      scopes: null,
      accessTokenEncrypted: "x",
      refreshTokenEncrypted: null,
      tokenType: null,
      expiresAt: null,
      status: "active",
      metadataJson: "{}"
    });

    const forA = await listConnectedAccountsTool(context, { platform: "threads" });
    const forB = await listConnectedAccountsTool(ctxB, { platform: "threads" });

    expect(forA.accounts.map((a) => a.id)).toEqual(["acct_user_a"]);
    expect(forB.accounts.map((a) => a.id)).toEqual(["acct_user_b"]);
  });

  // covers: AC-2
  it("cancel_scheduled_post returns not found for another user schedule", async () => {
    await ensureLocalDefaultUser(context);
    const ctxB: ToolContext = {
      database: context.database,
      callbackBaseUrl: context.callbackBaseUrl,
      userId: "user_b",
      close: () => undefined
    };
    await ensureCurrentUser(ctxB);

    await context.database.db.insert(connectedAccounts).values({
      id: "acct_b_cancel",
      userId: "user_b",
      platform: "threads",
      platformAccountId: "threads_b_cancel",
      platformUsername: "other",
      displayName: "Other",
      scopes: null,
      accessTokenEncrypted: "x",
      refreshTokenEncrypted: null,
      tokenType: null,
      expiresAt: null,
      status: "active",
      metadataJson: "{}"
    });
    await context.database.db.insert(posts).values({
      id: "post_b",
      userId: "user_b",
      baseContent: "{}",
      status: "scheduled"
    });
    await context.database.db.insert(postVariants).values({
      id: "variant_b",
      postId: "post_b",
      platform: "threads",
      connectedAccountId: "acct_b_cancel",
      contentText: "owned by B",
      contentJson: "{}"
    });
    await context.database.db.insert(scheduledPosts).values({
      id: "sched_b",
      postVariantId: "variant_b",
      userId: "user_b",
      platform: "threads",
      connectedAccountId: "acct_b_cancel",
      publishAt: futureIso(),
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "sched-b-key"
    });

    await expect(
      cancelScheduledPostTool(context, { scheduledPostId: "sched_b", confirm: true })
    ).rejects.toMatchObject({ code: "SCHEDULED_POST_NOT_FOUND" });
  });

  // covers: AC-2, AC-5
  it("get_post_status hides another user's post, schedule, and publish logs", async () => {
    await ensureLocalDefaultUser(context);
    const ctxB: ToolContext = {
      database: context.database,
      callbackBaseUrl: context.callbackBaseUrl,
      userId: "user_b",
      close: () => undefined
    };
    await ensureCurrentUser(ctxB);

    await context.database.db.insert(connectedAccounts).values({
      id: "acct_b_status",
      userId: "user_b",
      platform: "threads",
      platformAccountId: "threads_b_status",
      platformUsername: "other",
      displayName: "Other",
      scopes: null,
      accessTokenEncrypted: "x",
      refreshTokenEncrypted: null,
      tokenType: null,
      expiresAt: null,
      status: "active",
      metadataJson: "{}"
    });
    await context.database.db.insert(posts).values({
      id: "post_b_status",
      userId: "user_b",
      title: "secret title",
      baseContent: "{}",
      status: "published"
    });
    await context.database.db.insert(postVariants).values({
      id: "variant_b_status",
      postId: "post_b_status",
      platform: "threads",
      connectedAccountId: "acct_b_status",
      contentText: "owned by B",
      contentJson: "{}"
    });
    await context.database.db.insert(scheduledPosts).values({
      id: "sched_b_status",
      postVariantId: "variant_b_status",
      userId: "user_b",
      platform: "threads",
      connectedAccountId: "acct_b_status",
      publishAt: futureIso(),
      status: "published",
      attemptCount: 1,
      idempotencyKey: "sched-b-status-key"
    });
    await context.database.db.insert(publishLogs).values({
      id: "log_b_status",
      userId: "user_b",
      platform: "threads",
      connectedAccountId: "acct_b_status",
      postVariantId: "variant_b_status",
      scheduledPostId: "sched_b_status",
      status: "success",
      platformPostId: "threads_post_b_secret"
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const byPost = await getPostStatusTool(context, { postId: "post_b_status" });
    const bySchedule = await getPostStatusTool(context, { scheduledPostId: "sched_b_status" });

    expect(byPost).toMatchObject({
      ok: true,
      post: null,
      scheduled: [],
      publishLogs: [],
      platformStatuses: []
    });
    expect(bySchedule).toMatchObject({
      ok: true,
      post: null,
      scheduled: [],
      publishLogs: [],
      platformStatuses: []
    });
    expect(fetchSpy).not.toHaveBeenCalled();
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

const migrationFiles = [
  "../../../../packages/database/drizzle/0000_opposite_doctor_doom.sql",
  "../../../../packages/database/drizzle/0001_past_meggan.sql",
  "../../../../packages/database/drizzle/0002_scheduled_original_publish.sql",
  "../../../../packages/database/drizzle/0003_crazy_caretaker.sql",
  "../../../../packages/database/drizzle/0004_multi_tenant_identity.sql",
  "../../../../packages/database/drizzle/0005_even_hellion.sql"
] as const;

function applyMigrationFiles(sqlite: { exec: (sql: string) => void }, files: readonly string[]): void {
  for (const migration of files) {
    const sql = readFileSync(new URL(migration, import.meta.url), "utf8");
    sqlite.exec(sql);
  }
}

function applyMigrations(sqlite: { exec: (sql: string) => void }): void {
  applyMigrationFiles(sqlite, migrationFiles);
}

describe("migration 0004 multi tenant identity", () => {
  it("adds users.status and backfills oauth_sessions.user_id for existing rows", () => {
    const database = createDb(":memory:");
    try {
      applyMigrationFiles(database.sqlite, migrationFiles.slice(0, 4));
      database.sqlite
        .prepare(
          `INSERT INTO oauth_sessions (
            id, provider, platform, state_hash, redirect_uri, status, expires_at
          ) VALUES (?, 'mock', 'threads', ?, 'http://localhost:3333/oauth/mock/callback', 'pending', ?)`
        )
        .run("oauth_pre_existing", "state_hash_pre", new Date(Date.now() + 60_000).toISOString());

      applyMigrationFiles(database.sqlite, migrationFiles.slice(4));

      const userCols = database.sqlite.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
      const oauthCols = database.sqlite
        .prepare("PRAGMA table_info(oauth_sessions)")
        .all() as Array<{ name: string }>;
      const [row] = database.sqlite
        .prepare("SELECT user_id FROM oauth_sessions WHERE id = ?")
        .all("oauth_pre_existing") as Array<{ user_id: string }>;

      expect(userCols.map((c) => c.name)).toContain("status");
      expect(oauthCols.map((c) => c.name)).toContain("user_id");
      expect(row?.user_id).toBe("user_local_default");
    } finally {
      database.close();
    }
  });
});

function futureIso(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}
