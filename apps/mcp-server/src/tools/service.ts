import { createHash, randomUUID } from "node:crypto";
import { connectedAccounts, posts, postVariants, scheduledPosts, publishLogs, mediaAssets, getValidThreadsTokenForAccount } from "@socialmcp/database";
import { createOAuthSessionService, getInstagramRedirectUri, getMetaOAuthCredentials, getThreadsOAuthCredentials, getThreadsRedirectUri } from "@socialmcp/oauth";
import { platformCapabilities, platforms, type Platform } from "@socialmcp/shared";
import {
  LINKEDIN_MAX_TEXT_LENGTH,
  composeThreadsText,
  THREADS_OAUTH_SCOPE_STRING,
  LINKEDIN_OAUTH_SCOPE_STRING,
  INSTAGRAM_OAUTH_SCOPE_STRING,
  FACEBOOK_GRAPH_API_VERSION,
  buildFacebookLoginAuthorizeUrl,
  fetchLinkedInUserInfo,
  isPublishablePlatform,
  requireAdapter,
  ThreadsAdapter,
  LinkedInAdapter,
  InstagramAdapter,
  parseThreadsPublishExtras
} from "@socialmcp/adapters";
import { and, eq, inArray, or } from "drizzle-orm";
import { ensureCurrentUser, IdentityError, type ToolContext } from "../lib/context.js";
import { collectOptionMediaUrls, assertHttpsMediaUrls } from "../lib/media.js";
import {
  assertPublishablePlatforms,
  getValidTokenForPlatform,
  inferContentTypeForPlatform,
  isTokenResolutionError,
  parseConnectedAccountIds,
  resolveAccountsForPlatforms,
  unavailablePlatformErrors,
  validateWithAdapters
} from "../lib/platforms.js";
import { requireDryRunOrConfirmation, ToolSafetyError } from "../lib/safety.js";
import type {
  BuildThreadsComposeIntentInput,
  DeletePostInput,
  EmbedThreadsPostInput,
  FetchCommentsInput,
  FetchPendingRepliesInput,
  GetAnalyticsInput,
  GetPlatformLimitsInput,
  GetPostInput,
  HideCommentInput,
  ListMentionsInput,
  ListPostsInput,
  ListPublicProfilePostsInput,
  LookupThreadsProfileInput,
  ModerateReplyInput,
  ReactToPostInput,
  ReplyToCommentInput,
  SchedulePostInput,
  SearchThreadsInput,
  UnifiedPostInput
} from "./schemas.js";

interface ConnectedAccountPublic {
  id: string;
  userId: string;
  platform: string;
  platformAccountId: string;
  platformUsername: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  scopes: string | null;
  tokenType: string | null;
  expiresAt: string | null;
  status: string;
  metadataJson: string | null;
  createdAt: string;
  updatedAt: string;
}

function getThreadsAdapter(): ThreadsAdapter {
  return requireAdapter("threads") as ThreadsAdapter;
}

function getLinkedInAdapter(): LinkedInAdapter {
  return requireAdapter("linkedin_personal") as LinkedInAdapter;
}

function getInstagramAdapter(): InstagramAdapter {
  return requireAdapter("instagram") as InstagramAdapter;
}

async function requireUser(context: ToolContext): Promise<string> {
  try {
    return await ensureCurrentUser(context);
  } catch (error) {
    if (error instanceof IdentityError) {
      throw new ToolSafetyError(error.code, error.message);
    }
    throw error;
  }
}

export async function listPlatformsTool() {
  return {
    ok: true,
    platforms,
    capabilities: platformCapabilities
  };
}

function oauthProviderForPlatform(platform: Platform): string {
  if (platform === "threads") {
    return "meta";
  }
  if (platform === "linkedin_personal") {
    return "linkedin";
  }
  if (platform === "instagram") {
    return "instagram";
  }
  return platform;
}

function redirectUriForPlatform(context: ToolContext, platform: Platform): string {
  if (platform === "threads") {
    return getThreadsRedirectUri() || `${context.callbackBaseUrl}/oauth/meta/callback`;
  }
  if (platform === "linkedin_personal") {
    return (
      process.env.LINKEDIN_REDIRECT_URI?.trim() || `${context.callbackBaseUrl}/oauth/linkedin/callback`
    );
  }
  if (platform === "instagram") {
    return getInstagramRedirectUri() || `${context.callbackBaseUrl}/oauth/instagram/callback`;
  }
  return `${context.callbackBaseUrl}/oauth/${platform}/callback`;
}

export async function connectAccountTool(context: ToolContext, input: { platform: Platform }) {
  const userId = await requireUser(context);
  const oauthProvider = oauthProviderForPlatform(input.platform);
  const redirectUri = redirectUriForPlatform(context, input.platform);
  const liveConnect = isPublishablePlatform(input.platform);
  const session = await createOAuthSessionService(context.database).create({
    provider: oauthProvider,
    platform: input.platform,
    redirectUri,
    userId,
    metadata: { scaffoldOnly: !liveConnect, source: "mcp.connect_account" }
  });

  if (input.platform === "threads") {
    const credentials = getThreadsOAuthCredentials();
    if (!credentials) {
      throw new ToolSafetyError(
        "THREADS_CREDENTIALS_MISSING",
        "THREADS_CLIENT_ID is not configured in .env"
      );
    }

    const authorizeUrl =
      `https://threads.net/oauth/authorize?client_id=${credentials.clientId}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&scope=${encodeURIComponent(THREADS_OAUTH_SCOPE_STRING)}` +
      `&response_type=code` +
      `&state=${encodeURIComponent(session.state)}` +
      `&code_challenge=${encodeURIComponent(session.pkceChallenge)}` +
      `&code_challenge_method=S256`;

    return {
      ok: true,
      provider: oauthProvider,
      platform: input.platform,
      sessionId: session.id,
      redirectUri: session.redirectUri,
      authorizeUrl,
      expiresAt: session.expiresAt
    };
  }

  if (input.platform === "linkedin_personal") {
    const clientId = process.env.LINKEDIN_CLIENT_ID;
    if (!clientId) {
      throw new ToolSafetyError(
        "LINKEDIN_CREDENTIALS_MISSING",
        "LINKEDIN_CLIENT_ID is not configured in .env"
      );
    }

    const authorizeUrl =
      `https://www.linkedin.com/oauth/v2/authorization?response_type=code` +
      `&client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(session.state)}` +
      `&scope=${encodeURIComponent(LINKEDIN_OAUTH_SCOPE_STRING)}`;

    return {
      ok: true,
      provider: oauthProvider,
      platform: input.platform,
      sessionId: session.id,
      redirectUri: session.redirectUri,
      authorizeUrl,
      expiresAt: session.expiresAt
    };
  }

  if (input.platform === "instagram") {
    const credentials = getMetaOAuthCredentials();
    if (!credentials) {
      throw new ToolSafetyError("META_CREDENTIALS_MISSING", "META_CLIENT_ID is not configured in .env");
    }

    const authorizeUrl = buildFacebookLoginAuthorizeUrl({
      clientId: credentials.clientId,
      redirectUri,
      state: session.state,
      scope: INSTAGRAM_OAUTH_SCOPE_STRING
    });

    return {
      ok: true,
      provider: oauthProvider,
      platform: input.platform,
      sessionId: session.id,
      redirectUri: session.redirectUri,
      authorizeUrl,
      expiresAt: session.expiresAt
    };
  }

  const placeholderAuthorizeUrl = `${context.callbackBaseUrl}/oauth/${oauthProvider}/authorize-placeholder?state=${encodeURIComponent(
    session.state
  )}`;

  return {
    ok: true,
    scaffoldOnly: true,
    message: "Created a local OAuth session scaffold. Real provider authorization is not implemented yet.",
    provider: oauthProvider,
    platform: input.platform,
    sessionId: session.id,
    redirectUri: session.redirectUri,
    placeholderAuthorizeUrl,
    expiresAt: session.expiresAt
  };
}

export async function listConnectedAccountsTool(context: ToolContext, input: { platform?: Platform }) {
  await requireUser(context);
  const rows = await context.database.db
    .select()
    .from(connectedAccounts)
    .where(eq(connectedAccounts.userId, context.userId));
  const filtered = rows.filter(
    (account) => !input.platform || account.platform === input.platform
  );
  const accounts = await Promise.all(
    filtered.map(async (account) => {
      const enriched = await ensureCachedAvatarUrl(context, account);
      if (!enriched) {
        return toPublicConnectedAccount(account);
      }
      return toPublicConnectedAccount({
        ...account,
        metadataJson: enriched.metadataJson
      });
    })
  );

  return {
    ok: true,
    accounts
  };
}

export async function validatePostTool(context: ToolContext, input: UnifiedPostInput) {
  const errors = validateUnifiedPostContent(input);
  const warnings: string[] = [];

  let mediaUrls: string[] = [];
  try {
    mediaUrls = await resolveMediaUrls(context, input);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "Failed to resolve media URLs.");
  }

  errors.push(...unavailablePlatformErrors(input.platforms));

  if (errors.length === 0) {
    const adapterValidation = await validateWithAdapters(input, mediaUrls);
    errors.push(...adapterValidation.errors);
    warnings.push(...adapterValidation.warnings);
  }

  const textPlanByPlatform = buildTextPlanByPlatform(input);

  return {
    ok: errors.length === 0,
    valid: errors.length === 0,
    errors,
    warnings,
    normalized: {
      platforms: input.platforms,
      contentType: input.contentType ?? inferContentType(input),
      hasText: Boolean(input.text?.trim()),
      hasLink: Boolean(input.link),
      mediaAssetCount: input.mediaAssetIds?.length ?? 0,
      mediaUrlCount: mediaUrls.length,
      textPlanByPlatform,
      composedTextLength:
        input.platforms.length === 1
          ? (textPlanByPlatform[input.platforms[0]!]?.length ?? 0)
          : undefined
    }
  };
}

export async function createDraftTool(context: ToolContext, input: UnifiedPostInput) {
  assertValidPostInput(input);
  const userId = await requireUser(context);
  const postId = randomUUID();
  const baseContent = buildBaseContent(input);

  await context.database.db.insert(posts).values({
    id: postId,
    userId,
    title: input.title ?? null,
    baseContent,
    status: "draft",
    metadataJson: JSON.stringify({ options: input.options ?? null })
  });

  const variants = input.platforms.map((platform) => ({
    id: randomUUID(),
    postId,
    platform,
    connectedAccountId: null as string | null,
    contentText: input.text ?? null,
    contentJson: JSON.stringify({
      link: input.link ?? null,
      contentType: inferContentTypeForPlatform(platform, input)
    }),
    mediaAssetIdsJson: JSON.stringify(input.mediaAssetIds ?? []),
    validationStatus: "draft",
    validationErrorsJson: JSON.stringify([])
  }));

  for (const variant of variants) {
    await context.database.db.insert(postVariants).values(variant);
  }

  return {
    ok: true,
    postId,
    variantIds: variants.map((variant) => variant.id)
  };
}

interface PlatformTextPlan {
  composedText: string;
  length: number;
  maxLength: number;
}

function composePlatformText(platform: Platform, input: Pick<UnifiedPostInput, "text" | "link">): string {
  if (platform === "threads") {
    return composeThreadsText(input);
  }
  return input.text?.trim() ?? "";
}

function platformMaxTextLength(platform: Platform): number {
  if (platform === "threads") {
    return 500;
  }
  if (platform === "linkedin_personal") {
    return LINKEDIN_MAX_TEXT_LENGTH;
  }
  return 0;
}

function buildTextPlanByPlatform(input: Pick<UnifiedPostInput, "platforms" | "text" | "link">): Record<string, PlatformTextPlan> {
  const plans: Record<string, PlatformTextPlan> = {};
  for (const platform of input.platforms) {
    const composedText = composePlatformText(platform, input);
    plans[platform] = {
      composedText,
      length: composedText.length,
      maxLength: platformMaxTextLength(platform)
    };
  }
  return plans;
}

function buildPublishPreview(
  input: UnifiedPostInput,
  accounts: Map<Platform, { id: string; platform: string; platformUsername?: string | null }>,
  mediaUrls: string[]
) {
  const textPlanByPlatform = buildTextPlanByPlatform(input);
  const risks: string[] = [];

  if (input.platforms.includes("threads")) {
    const threadsPlan = textPlanByPlatform.threads;
    if (threadsPlan && threadsPlan.length > 450) {
      risks.push(`Text is near the 500-character Threads limit (${threadsPlan.length}/500).`);
    }
    if (mediaUrls.length > 0) {
      risks.push("Media URLs must remain publicly reachable over HTTPS when Meta fetches them.");
    }
    if (input.link) {
      risks.push("Link will be appended to post text for Threads.");
    }
  }

  if (input.platforms.includes("linkedin_personal")) {
    const linkedInPlan = textPlanByPlatform.linkedin_personal;
    if (linkedInPlan && linkedInPlan.length > 2700) {
      risks.push(
        `Text is near the ${LINKEDIN_MAX_TEXT_LENGTH}-character LinkedIn limit (${linkedInPlan.length}/${LINKEDIN_MAX_TEXT_LENGTH}).`
      );
    }
    if (input.link && mediaUrls.length === 0) {
      risks.push("Link will be published as an ARTICLE share on LinkedIn (originalUrl).");
    }
    if (mediaUrls.length > 0 || (input.mediaAssetIds && input.mediaAssetIds.length > 0)) {
      risks.push(
        "LinkedIn will fetch the HTTPS media URL, upload via registerUpload, and publish as IMAGE or VIDEO with the caption."
      );
      if (input.link) {
        risks.push("Link + media cannot be combined on LinkedIn; validation will fail.");
      }
    }
  }

  const solePlatform = input.platforms.length === 1 ? input.platforms[0] : undefined;
  const textPlan = solePlatform ? textPlanByPlatform[solePlatform] : undefined;

  return {
    targetAccounts: input.platforms.map((platform) => ({
      platform,
      connectedAccountId: accounts.get(platform)?.id ?? null,
      username: accounts.get(platform)?.platformUsername ?? null
    })),
    textPlanByPlatform,
    textPlan,
    mediaPlan: {
      count: mediaUrls.length,
      urls: mediaUrls
    },
    risks
  };
}

export async function schedulePostTool(context: ToolContext, input: SchedulePostInput) {
  assertValidPostInput(input);
  assertFutureSchedule(input.scheduledAt);
  assertPublishablePlatforms(input.platforms);
  requireDryRunOrConfirmation(input, "schedule_post");

  const mediaUrls = await resolveMediaUrls(context, input);
  const connectedAccountIds = parseConnectedAccountIds(input);
  const accountByPlatform = await resolveAccountsForPlatforms(
    context,
    input.platforms,
    input.connectedAccountId,
    connectedAccountIds
  );

  const adapterValidation = await validateWithAdapters(input, mediaUrls);
  if (adapterValidation.errors.length > 0) {
    throw new ToolSafetyError("VALIDATION_FAILED", adapterValidation.errors.join(" "), {
      errors: adapterValidation.errors
    });
  }

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      preview: buildPublishPreview(input, accountByPlatform, mediaUrls),
      wouldSchedule: input.platforms.map((platform) => ({
        platform,
        publishAt: new Date(input.scheduledAt).toISOString(),
        connectedAccountId: accountByPlatform.get(platform)?.id ?? null
      }))
    };
  }

  const userId = await requireUser(context);
  const postId = randomUUID();
  const publishAt = new Date(input.scheduledAt).toISOString();

  await context.database.db.insert(posts).values({
    id: postId,
    userId,
    title: input.title ?? null,
    baseContent: buildBaseContent(input),
    status: "scheduled",
    metadataJson: JSON.stringify({ options: input.options ?? null, mediaUrls })
  });

  const scheduled = [];

  for (const platform of input.platforms) {
    const variantId = randomUUID();
    const account = accountByPlatform.get(platform);

    if (!account) {
      throw new ToolSafetyError("ACCOUNT_REQUIRED", `No connected account is available for ${platform}.`, { platform });
    }

    await context.database.db.insert(postVariants).values({
      id: variantId,
      postId,
      platform,
      connectedAccountId: account.id,
      contentText: input.text ?? null,
      contentJson: JSON.stringify({
        link: input.link ?? null,
        contentType: inferContentTypeForPlatform(platform, input),
        mediaUrls,
        options: {
          ...(input.options ?? {}),
          mediaUrls
        }
      }),
      mediaAssetIdsJson: JSON.stringify(input.mediaAssetIds ?? []),
      validationStatus: "valid",
      validationErrorsJson: JSON.stringify([])
    });

    const scheduledPostId = randomUUID();
    const idempotencyKey = buildIdempotencyKey(input.idempotencyKey, platform, account.id, publishAt, variantId);

    await context.database.db.insert(scheduledPosts).values({
      id: scheduledPostId,
      postVariantId: variantId,
      userId,
      platform,
      connectedAccountId: account.id,
      publishAt,
      originalPublishAt: publishAt,
      timezone: input.timezone ?? null,
      status: "scheduled",
      idempotencyKey
    });

    scheduled.push({
      id: scheduledPostId,
      postVariantId: variantId,
      platform,
      connectedAccountId: account.id,
      publishAt,
      status: "scheduled"
    });
  }

  return {
    ok: true,
    postId,
    scheduled
  };
}

type SafePublishResult = {
  ok: boolean;
  replayed?: boolean;
  state?: "publishing" | "succeeded" | "failed" | "unknown";
  dryRun?: boolean;
  wouldPublishTo?: Platform[];
  preview?: ReturnType<typeof buildPublishPreview>;
  message?: string;
  platformPostId?: string;
  errorCode?: string;
  errorMessage?: string;
  results?: Record<string, unknown>;
};

function idempotencyStaleMs(): number {
  const value = Number(process.env.PUBLISH_IDEMPOTENCY_STALE_MS ?? "180000");
  return Number.isFinite(value) && value > 0 ? value : 180000;
}

function sqliteTime(value: string): number {
  return Date.parse(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
}

async function replayPublishReservation(
  context: ToolContext,
  userId: string,
  idempotencyKey: string
): Promise<SafePublishResult | null> {
  const [row] = await context.database.db
    .select()
    .from(publishLogs)
    .where(and(eq(publishLogs.userId, userId), eq(publishLogs.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (!row) return null;
  if (row.executionState === "publishing") {
    if (Date.now() - sqliteTime(row.createdAt) >= idempotencyStaleMs()) {
      const safe: SafePublishResult = {
        ok: false,
        replayed: true,
        state: "unknown",
        errorCode: "PUBLISH_STATUS_UNKNOWN",
        errorMessage: "The reserved publish has not reached a terminal state."
      };
      await context.database.db
        .update(publishLogs)
        .set({
          status: "unknown",
          executionState: "unknown",
          safeResultJson: JSON.stringify({ ...safe, replayed: false }),
          errorCode: safe.errorCode,
          errorMessage: safe.errorMessage,
          completedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        })
        .where(eq(publishLogs.id, row.id));
      return safe;
    }
    return { ok: false, replayed: true, state: "publishing" };
  }
  if (row.safeResultJson) {
    try {
      return { ...(JSON.parse(row.safeResultJson) as SafePublishResult), replayed: true };
    } catch {
      return {
        ok: row.executionState === "succeeded",
        replayed: true,
        state: (row.executionState as SafePublishResult["state"]) ?? "unknown",
        platformPostId: row.platformPostId ?? undefined,
        errorCode: row.errorCode ?? undefined,
        errorMessage: row.errorMessage ?? undefined
      };
    }
  }
  return {
    ok: row.executionState === "succeeded",
    replayed: true,
    state: (row.executionState as SafePublishResult["state"]) ?? "unknown"
  };
}

export async function publishNowTool(
  context: ToolContext,
  input: UnifiedPostInput
): Promise<SafePublishResult> {
  assertValidPostInput(input);
  assertPublishablePlatforms(input.platforms);
  requireDryRunOrConfirmation(input, "publish_now");

  if (input.dryRun) {
    const mediaUrls = await resolveMediaUrls(context, input);
    const connectedAccountIds = parseConnectedAccountIds(input);
    const accountByPlatform = await resolveAccountsForPlatforms(
      context,
      input.platforms,
      input.connectedAccountId,
      connectedAccountIds
    );
    return {
      ok: true,
      dryRun: true,
      wouldPublishTo: input.platforms,
      preview: buildPublishPreview(input, accountByPlatform, mediaUrls),
      message: "Dry run only. No external platform API call was made."
    };
  }

  if (!input.idempotencyKey) {
    throw new ToolSafetyError(
      "IDEMPOTENCY_KEY_REQUIRED",
      "Confirmed publish_now calls require an idempotencyKey."
    );
  }
  if (input.platforms.length !== 1) {
    throw new ToolSafetyError(
      "ONE_PLATFORM_PER_LIVE_CALL",
      "Confirmed idempotent publish_now calls require exactly one platform."
    );
  }

  const userId = await requireUser(context);
  const replay = await replayPublishReservation(context, userId, input.idempotencyKey);
  if (replay) return replay;

  const mediaUrls = await resolveMediaUrls(context, input);
  const connectedAccountIds = parseConnectedAccountIds(input);
  const accountByPlatform = await resolveAccountsForPlatforms(
    context,
    input.platforms,
    input.connectedAccountId,
    connectedAccountIds
  );
  const platform = input.platforms[0]!;
  const accountRef = accountByPlatform.get(platform);
  if (!accountRef) {
    throw new ToolSafetyError("ACCOUNT_REQUIRED", `No active connected account was found for ${platform}.`);
  }
  const [account] = await context.database.db
    .select()
    .from(connectedAccounts)
    .where(and(eq(connectedAccounts.id, accountRef.id), eq(connectedAccounts.userId, userId)))
    .limit(1);
  if (!account) {
    throw new ToolSafetyError("ACCOUNT_REQUIRED", `No active connected account was found for ${platform}.`);
  }

  const reservationId = randomUUID();
  try {
    await context.database.db.insert(publishLogs).values({
      id: reservationId,
      userId,
      platform,
      connectedAccountId: account.id,
      status: "active",
      executionState: "publishing",
      idempotencyKey: input.idempotencyKey,
      updatedAt: new Date().toISOString()
    });
  } catch {
    const concurrentReplay = await replayPublishReservation(context, userId, input.idempotencyKey);
    if (concurrentReplay) return concurrentReplay;
    throw new ToolSafetyError("IDEMPOTENCY_RESERVATION_FAILED", "The publish could not be reserved safely.");
  }

  let safe: SafePublishResult;
  try {
    const { token, refreshed } = await getValidTokenForPlatform(context.database, platform, account);
    const adapter = requireAdapter(platform);
    const publishResult = await adapter.publishPost(
      { ...input, options: { ...input.options, mediaUrls } },
      token,
      account.platformAccountId
    );
    if (!publishResult.ok && publishResult.errorCode === "AUTH_ERROR") {
      await context.database.db
        .update(connectedAccounts)
        .set({ status: "reconnect_required", updatedAt: new Date().toISOString() })
        .where(eq(connectedAccounts.id, account.id));
    }
    const platformResult = publishResult.ok
      ? { ok: true, platformPostId: publishResult.platformPostId ?? null, tokenRefreshed: refreshed }
      : {
          ok: false,
          errorCode: publishResult.errorCode ?? "PUBLISH_FAILED",
          errorMessage: "The platform could not complete this post."
        };
    safe = {
      ok: publishResult.ok,
      replayed: false,
      state: publishResult.ok ? "succeeded" : "failed",
      platformPostId: publishResult.platformPostId ?? undefined,
      errorCode: publishResult.errorCode ?? undefined,
      errorMessage: publishResult.ok ? undefined : "The platform could not complete this post.",
      results: { [platform]: platformResult }
    };
  } catch (error: unknown) {
    const failure = isTokenResolutionError(error)
      ? { code: error.code, message: error.message }
      : { code: "PUBLISHING_EXCEPTION", message: "Publishing failed." };
    safe = {
      ok: false,
      replayed: false,
      state: "failed",
      errorCode: failure.code,
      errorMessage: failure.message,
      results: {
        [platform]: { ok: false, errorCode: failure.code, errorMessage: failure.message }
      }
    };
  }

  await context.database.db
    .update(publishLogs)
    .set({
      status: safe.ok ? "success" : "failed",
      executionState: safe.state,
      safeResultJson: JSON.stringify(safe),
      platformPostId: safe.platformPostId ?? null,
      errorCode: safe.errorCode ?? null,
      errorMessage: safe.errorMessage ?? null,
      completedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    })
    .where(eq(publishLogs.id, reservationId));
  return safe;
}

export async function getScheduledPostsTool(context: ToolContext, input: { platform?: Platform; status?: string }) {
  await requireUser(context);
  const rows = await context.database.db
    .select({
      id: scheduledPosts.id,
      postVariantId: scheduledPosts.postVariantId,
      userId: scheduledPosts.userId,
      platform: scheduledPosts.platform,
      connectedAccountId: scheduledPosts.connectedAccountId,
      publishAt: scheduledPosts.publishAt,
      originalPublishAt: scheduledPosts.originalPublishAt,
      timezone: scheduledPosts.timezone,
      status: scheduledPosts.status,
      attemptCount: scheduledPosts.attemptCount,
      lastError: scheduledPosts.lastError,
      idempotencyKey: scheduledPosts.idempotencyKey,
      createdAt: scheduledPosts.createdAt,
      updatedAt: scheduledPosts.updatedAt,
      contentText: postVariants.contentText,
      contentJson: postVariants.contentJson
    })
    .from(scheduledPosts)
    .leftJoin(postVariants, eq(scheduledPosts.postVariantId, postVariants.id))
    .where(eq(scheduledPosts.userId, context.userId));
  const scheduled = rows
    .filter((row) => !input.platform || row.platform === input.platform)
    .filter((row) => !input.status || row.status === input.status)
    .map((row) => {
      const contentText = row.contentText?.trim() ? row.contentText : null;
      let mediaUrls: string[] = [];
      if (row.contentJson) {
        try {
          const parsed = JSON.parse(row.contentJson) as { mediaUrls?: unknown };
          if (Array.isArray(parsed.mediaUrls)) {
            mediaUrls = parsed.mediaUrls.filter(
              (url): url is string => typeof url === "string" && url.startsWith("https://")
            );
          }
        } catch {
          mediaUrls = [];
        }
      }
      return {
        id: row.id,
        postVariantId: row.postVariantId,
        userId: row.userId,
        platform: row.platform,
        connectedAccountId: row.connectedAccountId,
        publishAt: row.publishAt,
        originalPublishAt: row.originalPublishAt ?? row.publishAt,
        timezone: row.timezone,
        status: row.status,
        attemptCount: row.attemptCount,
        lastError: row.lastError,
        idempotencyKey: row.idempotencyKey,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        contentText,
        captionPreview: contentText ? contentText.slice(0, 80) : null,
        mediaUrls
      };
    });

  return {
    ok: true,
    scheduled
  };
}

export async function cancelScheduledPostTool(
  context: ToolContext,
  input: { scheduledPostId: string; dryRun?: boolean; confirm?: boolean }
) {
  requireDryRunOrConfirmation(input, "cancel_scheduled_post");
  await requireUser(context);
  const [existing] = await context.database.db
    .select()
    .from(scheduledPosts)
    .where(and(eq(scheduledPosts.id, input.scheduledPostId), eq(scheduledPosts.userId, context.userId)))
    .limit(1);

  if (!existing) {
    throw new ToolSafetyError("SCHEDULED_POST_NOT_FOUND", "Scheduled post was not found.", {
      scheduledPostId: input.scheduledPostId
    });
  }

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldCancel: {
        id: existing.id,
        status: existing.status
      }
    };
  }

  await context.database.db
    .update(scheduledPosts)
    .set({ status: "cancelled", updatedAt: new Date().toISOString() })
    .where(eq(scheduledPosts.id, input.scheduledPostId));

  return {
    ok: true,
    scheduledPostId: input.scheduledPostId,
    status: "cancelled"
  };
}

export async function rescheduleScheduledPostTool(
  context: ToolContext,
  input: { scheduledPostId: string; publishAt: string; dryRun?: boolean; confirm?: boolean }
) {
  requireDryRunOrConfirmation(input, "reschedule_scheduled_post");
  await requireUser(context);
  assertFutureSchedule(input.publishAt);

  const [existing] = await context.database.db
    .select()
    .from(scheduledPosts)
    .where(and(eq(scheduledPosts.id, input.scheduledPostId), eq(scheduledPosts.userId, context.userId)))
    .limit(1);

  if (!existing) {
    throw new ToolSafetyError("SCHEDULED_POST_NOT_FOUND", "Scheduled post was not found.", {
      scheduledPostId: input.scheduledPostId
    });
  }

  if (existing.status !== "scheduled" && existing.status !== "cancelled") {
    throw new ToolSafetyError(
      "SCHEDULED_POST_NOT_RESCHEDULABLE",
      `Only scheduled or cancelled posts can be rescheduled (current status: ${existing.status}).`,
      { scheduledPostId: input.scheduledPostId, status: existing.status }
    );
  }

  const publishAt = new Date(input.publishAt).toISOString();
  const nextStatus = "scheduled" as const;

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldReschedule: {
        id: existing.id,
        status: nextStatus,
        previousStatus: existing.status,
        publishAt,
        previousPublishAt: existing.publishAt
      }
    };
  }

  const updatedAt = new Date().toISOString();
  await context.database.db
    .update(scheduledPosts)
    .set({
      publishAt,
      status: nextStatus,
      lastError: null,
      attemptCount: 0,
      updatedAt
    })
    .where(eq(scheduledPosts.id, input.scheduledPostId));

  return {
    ok: true,
    scheduled: {
      id: existing.id,
      postVariantId: existing.postVariantId,
      userId: existing.userId,
      platform: existing.platform,
      connectedAccountId: existing.connectedAccountId,
      publishAt,
      originalPublishAt: existing.originalPublishAt ?? existing.publishAt,
      timezone: existing.timezone,
      status: nextStatus,
      attemptCount: 0,
      lastError: null,
      idempotencyKey: existing.idempotencyKey,
      createdAt: existing.createdAt,
      updatedAt
    }
  };
}

export async function updateScheduledPostContentTool(
  context: ToolContext,
  input: {
    scheduledPostId: string;
    text?: string;
    mediaUrls?: string[];
    dryRun?: boolean;
    confirm?: boolean;
  }
) {
  requireDryRunOrConfirmation(input, "update_scheduled_post_content");
  await requireUser(context);

  if (input.text === undefined && input.mediaUrls === undefined) {
    throw new ToolSafetyError(
      "SCHEDULED_CONTENT_UPDATE_REQUIRED",
      "Provide text and/or mediaUrls to update scheduled post content."
    );
  }

  const [existing] = await context.database.db
    .select()
    .from(scheduledPosts)
    .where(and(eq(scheduledPosts.id, input.scheduledPostId), eq(scheduledPosts.userId, context.userId)))
    .limit(1);

  if (!existing) {
    throw new ToolSafetyError("SCHEDULED_POST_NOT_FOUND", "Scheduled post was not found.", {
      scheduledPostId: input.scheduledPostId
    });
  }

  if (existing.status !== "scheduled" && existing.status !== "cancelled") {
    throw new ToolSafetyError(
      "SCHEDULED_POST_NOT_EDITABLE",
      `Only scheduled or cancelled posts can update content (current status: ${existing.status}).`,
      { scheduledPostId: input.scheduledPostId, status: existing.status }
    );
  }

  const [variant] = await context.database.db
    .select()
    .from(postVariants)
    .where(eq(postVariants.id, existing.postVariantId))
    .limit(1);

  if (!variant) {
    throw new ToolSafetyError("POST_VARIANT_NOT_FOUND", "Linked post variant was not found.", {
      postVariantId: existing.postVariantId
    });
  }

  let parsedJson: Record<string, unknown> = {};
  try {
    parsedJson = variant.contentJson ? (JSON.parse(variant.contentJson) as Record<string, unknown>) : {};
  } catch {
    parsedJson = {};
  }

  const nextText = input.text !== undefined ? input.text : (variant.contentText ?? "");
  const nextMediaUrls =
    input.mediaUrls !== undefined
      ? input.mediaUrls
      : Array.isArray(parsedJson.mediaUrls)
        ? (parsedJson.mediaUrls as string[])
        : [];

  const nextContentJson = {
    ...parsedJson,
    mediaUrls: nextMediaUrls,
    options: {
      ...((parsedJson.options as Record<string, unknown> | undefined) ?? {}),
      mediaUrls: nextMediaUrls
    }
  };

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldUpdate: {
        id: existing.id,
        text: nextText,
        mediaUrls: nextMediaUrls
      }
    };
  }

  const updatedAt = new Date().toISOString();
  await context.database.db
    .update(postVariants)
    .set({
      contentText: nextText,
      contentJson: JSON.stringify(nextContentJson),
      updatedAt
    })
    .where(eq(postVariants.id, variant.id));

  return {
    ok: true,
    scheduled: {
      id: existing.id,
      postVariantId: existing.postVariantId,
      platform: existing.platform,
      publishAt: existing.publishAt,
      status: existing.status,
      text: nextText,
      mediaUrls: nextMediaUrls,
      updatedAt
    }
  };
}

export async function getPostStatusTool(context: ToolContext, input: { postId?: string; scheduledPostId?: string }) {
  if (!input.postId && !input.scheduledPostId) {
    throw new ToolSafetyError("POST_STATUS_TARGET_REQUIRED", "Provide postId or scheduledPostId.");
  }

  await requireUser(context);

  const postRows = input.postId
    ? await context.database.db
        .select()
        .from(posts)
        .where(and(eq(posts.id, input.postId), eq(posts.userId, context.userId)))
        .limit(1)
    : [];

  const scheduledRows = input.scheduledPostId
    ? await context.database.db
        .select()
        .from(scheduledPosts)
        .where(and(eq(scheduledPosts.id, input.scheduledPostId), eq(scheduledPosts.userId, context.userId)))
        .limit(1)
    : input.postId && postRows[0]
      ? await getScheduledRowsForPost(context, input.postId)
      : [];

  let logRows =
    input.scheduledPostId && scheduledRows[0]
      ? await context.database.db
          .select()
          .from(publishLogs)
          .where(
            and(
              eq(publishLogs.scheduledPostId, input.scheduledPostId),
              eq(publishLogs.userId, context.userId)
            )
          )
      : [];

  if (logRows.length === 0 && input.postId && postRows[0]) {
    const variants = await context.database.db.select().from(postVariants).where(eq(postVariants.postId, input.postId));
    const variantIds = variants.map((variant) => variant.id);
    const scheduledForPost = await getScheduledRowsForPost(context, input.postId);
    const scheduledIds = scheduledForPost.map((row) => row.id);
    const conditions = [];

    if (variantIds.length > 0) {
      conditions.push(inArray(publishLogs.postVariantId, variantIds));
    }
    if (scheduledIds.length > 0) {
      conditions.push(inArray(publishLogs.scheduledPostId, scheduledIds));
    }

    const ownedLogs = eq(publishLogs.userId, context.userId);
    if (conditions.length === 1) {
      logRows = await context.database.db.select().from(publishLogs).where(and(conditions[0]!, ownedLogs));
    } else if (conditions.length > 1) {
      logRows = await context.database.db.select().from(publishLogs).where(and(or(...conditions), ownedLogs));
    }
  }

  const platformStatuses: Array<Record<string, unknown>> = [];

  for (const log of logRows) {
    if (!log.platformPostId || !log.connectedAccountId) {
      continue;
    }
    if (log.platform !== "threads" && log.platform !== "instagram") {
      continue;
    }

    const [account] = await context.database.db
      .select()
      .from(connectedAccounts)
      .where(
        and(eq(connectedAccounts.id, log.connectedAccountId), eq(connectedAccounts.userId, context.userId))
      )
      .limit(1);

    if (!account) {
      continue;
    }

    try {
      if (log.platform === "threads") {
        const { token } = await getValidThreadsTokenForAccount(context.database, account);
        const live = await getThreadsAdapter().getPostStatus?.(log.platformPostId, token);
        if (live) {
          platformStatuses.push({
            platform: "threads",
            platformPostId: log.platformPostId,
            ...live
          });
        }
      } else {
        const resolved = await getValidTokenForPlatform(context.database, "instagram", account);
        const live = await getInstagramAdapter().getPostStatus(log.platformPostId, resolved.token);
        platformStatuses.push({
          platform: "instagram",
          platformPostId: log.platformPostId,
          ...live
        });
      }
    } catch (error) {
      platformStatuses.push({
        platform: log.platform,
        platformPostId: log.platformPostId,
        status: "failed",
        lastError: error instanceof Error ? error.message : "Failed to fetch platform status"
      });
    }
  }

  return {
    ok: true,
    post: postRows[0]
      ? {
          id: postRows[0].id,
          status: postRows[0].status,
          title: postRows[0].title,
          createdAt: postRows[0].createdAt,
          updatedAt: postRows[0].updatedAt
        }
      : null,
    scheduled: scheduledRows.map((row) => ({
      id: row.id,
      platform: row.platform,
      publishAt: row.publishAt,
      originalPublishAt: row.originalPublishAt ?? row.publishAt,
      status: row.status,
      attemptCount: row.attemptCount,
      lastError: row.lastError
    })),
    publishLogs: logRows.map((row) => ({
      id: row.id,
      platform: row.platform,
      status: row.status,
      platformPostId: row.platformPostId,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt
    })),
    platformStatuses
  };
}

export async function listPostsTool(context: ToolContext, input: ListPostsInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );

  const result =
    platform === "instagram"
      ? await getInstagramAdapter().listMedia(account.platformAccountId, token, { limit: input.limit })
      : await getThreadsAdapter().listPosts(token, { limit: input.limit });
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function getPostTool(context: ToolContext, input: GetPostInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );

  const result =
    platform === "instagram"
      ? await getInstagramAdapter().getMedia(input.platformPostId, token)
      : await getThreadsAdapter().getPost(input.platformPostId, token);
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function fetchCommentsTool(context: ToolContext, input: FetchCommentsInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );
  const mode = input.mode ?? "replies";

  let result;
  if (platform === "instagram") {
    result = await getInstagramAdapter().listComments(input.platformPostId, token);
  } else {
    result =
      mode === "conversation"
        ? await getThreadsAdapter().listConversation(input.platformPostId, token)
        : await getThreadsAdapter().listReplies(input.platformPostId, token);
  }
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed,
    mode: platform === "instagram" ? "replies" : mode
  };
}

export async function replyToCommentTool(context: ToolContext, input: ReplyToCommentInput) {
  const platform = input.platform ?? "threads";
  if (platform !== "threads" && platform !== "linkedin_personal" && platform !== "instagram") {
    throw new ToolSafetyError(
      "PLATFORM_NOT_SUPPORTED",
      `reply_to_comment supports threads, linkedin_personal, and instagram (received: ${platform}).`
    );
  }
  requireDryRunOrConfirmation(input, "reply_to_comment");

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform,
      wouldReplyTo: input.platformPostId,
      preview: {
        text: input.text,
        mediaUrls: input.mediaUrls ?? [],
        textLength: input.text.length
      },
      message: "Dry run only. No external platform API call was made."
    };
  }

  if (platform === "linkedin_personal") {
    if (input.mediaUrls && input.mediaUrls.length > 0) {
      throw new ToolSafetyError(
        "VALIDATION_FAILED",
        "LinkedIn comments via self-serve Share on LinkedIn support text only (no mediaUrls)."
      );
    }

    const { account, token, refreshed } = await resolvePlatformAccountAndToken(
      context,
      "linkedin_personal",
      input.connectedAccountId
    );
    const userId = await requireUser(context);
    const result = await getLinkedInAdapter().commentOnShare(token, {
      shareUrn: input.platformPostId,
      text: input.text,
      actorPersonUrn: account.platformAccountId
    });

    if (!result.ok && result.errorCode === "AUTH_ERROR") {
      await context.database.db
        .update(connectedAccounts)
        .set({ status: "reconnect_required", updatedAt: new Date().toISOString() })
        .where(eq(connectedAccounts.id, account.id));
    }

    await context.database.db.insert(publishLogs).values({
      id: randomUUID(),
      userId,
      platform: "linkedin_personal",
      connectedAccountId: account.id,
      requestPayloadRedacted: result.requestPayloadRedacted ?? null,
      responsePayloadRedacted: result.responsePayloadRedacted ?? null,
      status: result.ok ? "success" : "failed",
      platformPostId: result.platformPostId ?? input.platformPostId,
      errorCode: result.errorCode ?? null,
      errorMessage: result.errorMessage ?? null
    });

    return {
      ...result,
      platform: "linkedin_personal" as const,
      connectedAccountId: account.id,
      tokenRefreshed: refreshed
    };
  }

  if (platform === "instagram") {
    if (input.mediaUrls && input.mediaUrls.length > 0) {
      throw new ToolSafetyError(
        "VALIDATION_FAILED",
        "Instagram comment replies support text only (no mediaUrls)."
      );
    }

    const { account, token, refreshed } = await resolvePlatformAccountAndToken(
      context,
      "instagram",
      input.connectedAccountId
    );
    const userId = await requireUser(context);
    const result = await getInstagramAdapter().replyToComment(input.platformPostId, input.text, token);
    await markReconnectIfAuthError(context, account.id, result);

    const platformPostId =
      result.ok && result.data && typeof result.data === "object" && "id" in result.data
        ? String((result.data as { id?: string }).id ?? input.platformPostId)
        : input.platformPostId;

    await context.database.db.insert(publishLogs).values({
      id: randomUUID(),
      userId,
      platform: "instagram",
      connectedAccountId: account.id,
      requestPayloadRedacted: result.requestPayloadRedacted ?? null,
      responsePayloadRedacted: result.responsePayloadRedacted ?? null,
      status: result.ok ? "success" : "failed",
      platformPostId,
      errorCode: result.errorCode ?? null,
      errorMessage: result.errorMessage ?? null
    });

    return {
      ...result,
      platform: "instagram" as const,
      platformPostId,
      connectedAccountId: account.id,
      tokenRefreshed: refreshed
    };
  }

  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const userId = await requireUser(context);
  const result = await getThreadsAdapter().replyToPost(
    {
      replyToId: input.platformPostId,
      text: input.text,
      mediaUrls: input.mediaUrls,
      publishExtras: parseThreadsPublishExtras(input.options)
    },
    token,
    account.platformAccountId
  );

  if (!result.ok && result.errorCode === "AUTH_ERROR") {
    await context.database.db
      .update(connectedAccounts)
      .set({ status: "reconnect_required", updatedAt: new Date().toISOString() })
      .where(eq(connectedAccounts.id, account.id));
  }

  await context.database.db.insert(publishLogs).values({
    id: randomUUID(),
    userId,
    platform: "threads",
    connectedAccountId: account.id,
    requestPayloadRedacted: result.requestPayloadRedacted ?? null,
    responsePayloadRedacted: result.responsePayloadRedacted ?? null,
    status: result.ok ? "success" : "failed",
    platformPostId: result.platformPostId ?? null,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null
  });

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function reactToPostTool(context: ToolContext, input: ReactToPostInput) {
  const platform = input.platform ?? "linkedin_personal";
  if (platform !== "linkedin_personal") {
    throw new ToolSafetyError(
      "PLATFORM_NOT_SUPPORTED",
      `react_to_post currently supports linkedin_personal only (received: ${platform}).`
    );
  }
  requireDryRunOrConfirmation(input, "react_to_post");

  const reaction = input.reaction ?? "like";
  if (reaction !== "like") {
    throw new ToolSafetyError("VALIDATION_FAILED", "LinkedIn self-serve reactions support like only.");
  }

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform: "linkedin_personal" as const,
      wouldReact: {
        platformPostId: input.platformPostId,
        reaction
      },
      message: "Dry run only. No external platform API call was made."
    };
  }

  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    "linkedin_personal",
    input.connectedAccountId
  );
  const userId = await requireUser(context);
  const result = await getLinkedInAdapter().likeShare(token, {
    shareUrn: input.platformPostId,
    actorPersonUrn: account.platformAccountId
  });

  if (!result.ok && result.errorCode === "AUTH_ERROR") {
    await context.database.db
      .update(connectedAccounts)
      .set({ status: "reconnect_required", updatedAt: new Date().toISOString() })
      .where(eq(connectedAccounts.id, account.id));
  }

  await context.database.db.insert(publishLogs).values({
    id: randomUUID(),
    userId,
    platform: "linkedin_personal",
    connectedAccountId: account.id,
    requestPayloadRedacted: result.requestPayloadRedacted ?? null,
    responsePayloadRedacted: result.responsePayloadRedacted ?? null,
    status: result.ok ? "success" : "failed",
    platformPostId: result.platformPostId ?? input.platformPostId,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null
  });

  return {
    ...result,
    platform: "linkedin_personal" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed,
    reaction
  };
}

export async function hideCommentTool(context: ToolContext, input: HideCommentInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  requireDryRunOrConfirmation(input, "hide_comment");

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform,
      wouldHide: {
        replyId: input.replyId,
        hide: input.hide
      },
      message: "Dry run only. No external platform API call was made."
    };
  }

  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );
  const userId = await requireUser(context);
  const result =
    platform === "instagram"
      ? await getInstagramAdapter().hideComment(input.replyId, input.hide, token)
      : await getThreadsAdapter().hideReply(input.replyId, input.hide, token);
  await markReconnectIfAuthError(context, account.id, result);

  await context.database.db.insert(publishLogs).values({
    id: randomUUID(),
    userId,
    platform,
    connectedAccountId: account.id,
    requestPayloadRedacted: result.requestPayloadRedacted ?? null,
    responsePayloadRedacted: result.responsePayloadRedacted ?? null,
    status: result.ok ? "success" : "failed",
    platformPostId: input.replyId,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null
  });

  return {
    ...result,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function deletePostTool(context: ToolContext, input: DeletePostInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  requireDryRunOrConfirmation(input, "delete_post");

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform,
      wouldDelete: input.platformPostId,
      message: "Dry run only. No external platform API call was made."
    };
  }

  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );
  const userId = await requireUser(context);
  const result =
    platform === "instagram"
      ? await getInstagramAdapter().deleteMedia(input.platformPostId, token)
      : await getThreadsAdapter().deletePost(input.platformPostId, token);
  await markReconnectIfAuthError(context, account.id, result);

  await context.database.db.insert(publishLogs).values({
    id: randomUUID(),
    userId,
    platform,
    connectedAccountId: account.id,
    requestPayloadRedacted: result.requestPayloadRedacted ?? null,
    responsePayloadRedacted: result.responsePayloadRedacted ?? null,
    status: result.ok ? "success" : "failed",
    platformPostId: input.platformPostId,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null
  });

  return {
    ...result,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function getAnalyticsTool(context: ToolContext, input: GetAnalyticsInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  const scope = input.scope ?? (input.platformPostId ? "post" : "profile");
  if ((scope === "post" || scope === "both") && !input.platformPostId) {
    throw new ToolSafetyError("PLATFORM_POST_ID_REQUIRED", "platformPostId is required for post analytics.");
  }

  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );
  const response: Record<string, unknown> = {
    ok: true,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed,
    scope
  };

  if (scope === "post" || scope === "both") {
    const postInsights =
      platform === "instagram"
        ? await getInstagramAdapter().getMediaInsights(input.platformPostId!, token, input.metrics)
        : await getThreadsAdapter().getMediaInsights(input.platformPostId!, token, input.metrics);
    await markReconnectIfAuthError(context, account.id, postInsights);
    response.post = postInsights;
    if (!postInsights.ok) {
      response.ok = false;
    }
  }

  if (scope === "profile" || scope === "both") {
    const profileInsights =
      platform === "instagram"
        ? await getInstagramAdapter().getAccountInsights(
            account.platformAccountId,
            token,
            input.metrics
          )
        : await getThreadsAdapter().getUserInsights(token, input.metrics);
    await markReconnectIfAuthError(context, account.id, profileInsights);
    response.profile = profileInsights;
    if (!profileInsights.ok) {
      response.ok = false;
    }
  }

  return response;
}

export async function getPlatformLimitsTool(context: ToolContext, input: GetPlatformLimitsInput) {
  const platform = assertThreadsOrInstagram(input.platform);
  const { account, token, refreshed } = await resolvePlatformAccountAndToken(
    context,
    platform,
    input.connectedAccountId
  );
  const result =
    platform === "instagram"
      ? await getInstagramAdapter().getPublishingLimit(account.platformAccountId, token)
      : await getThreadsAdapter().getPublishingLimit(token);
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function listMentionsTool(context: ToolContext, input: ListMentionsInput) {
  assertThreadsPlatform(input.platform);
  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const result = await getThreadsAdapter().listMentions(token, { limit: input.limit });
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function fetchPendingRepliesTool(
  context: ToolContext,
  input: FetchPendingRepliesInput
) {
  assertThreadsPlatform(input.platform);
  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const result = await getThreadsAdapter().listPendingReplies(input.platformPostId, token, {
    approvalStatus: input.approvalStatus,
    reverse: input.reverse
  });
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function moderateReplyTool(context: ToolContext, input: ModerateReplyInput) {
  assertThreadsPlatform(input.platform);
  requireDryRunOrConfirmation(input, "moderate_reply");

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform: "threads" as const,
      wouldModerate: {
        replyId: input.replyId,
        action: input.action
      },
      message: "Dry run only. No external platform API call was made."
    };
  }

  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const userId = await requireUser(context);
  const result = await getThreadsAdapter().managePendingReply(
    input.replyId,
    input.action === "approve",
    token
  );
  await markReconnectIfAuthError(context, account.id, result);

  await context.database.db.insert(publishLogs).values({
    id: randomUUID(),
    userId,
    platform: "threads",
    connectedAccountId: account.id,
    requestPayloadRedacted: result.requestPayloadRedacted ?? null,
    responsePayloadRedacted: result.responsePayloadRedacted ?? null,
    status: result.ok ? "success" : "failed",
    platformPostId: input.replyId,
    errorCode: result.errorCode ?? null,
    errorMessage: result.errorMessage ?? null
  });

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed,
    action: input.action
  };
}

export async function lookupThreadsProfileTool(
  context: ToolContext,
  input: LookupThreadsProfileInput
) {
  assertThreadsPlatform(input.platform);
  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const result = await getThreadsAdapter().lookupProfile(input.username, token);
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function listPublicProfilePostsTool(
  context: ToolContext,
  input: ListPublicProfilePostsInput
) {
  assertThreadsPlatform(input.platform);
  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const result = await getThreadsAdapter().listProfilePosts(input.username, token, { limit: input.limit });
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function searchThreadsTool(context: ToolContext, input: SearchThreadsInput) {
  assertThreadsPlatform(input.platform);
  const { account, token, refreshed } = await resolveThreadsAccountAndToken(context, input.connectedAccountId);
  const result = await getThreadsAdapter().searchThreads(token, {
    q: input.q,
    searchMode: input.searchMode,
    authorUsername: input.authorUsername,
    limit: input.limit
  });
  await markReconnectIfAuthError(context, account.id, result);

  return {
    ...result,
    platform: "threads" as const,
    connectedAccountId: account.id,
    tokenRefreshed: refreshed
  };
}

export async function embedThreadsPostTool(_context: ToolContext, input: EmbedThreadsPostInput) {
  assertThreadsPlatform(input.platform);
  const result = await getThreadsAdapter().getOEmbed(input.postUrl);
  return {
    ...result,
    platform: "threads" as const
  };
}

export async function buildThreadsComposeIntentTool(
  _context: ToolContext,
  input: BuildThreadsComposeIntentInput
) {
  assertThreadsPlatform(input.platform);
  const result = getThreadsAdapter().buildComposeIntentUrl({
    text: input.text,
    topicTag: input.topicTag,
    replyControl: input.replyControl,
    replyToUrl: input.replyToUrl
  });
  return {
    ok: true,
    platform: "threads" as const,
    ...result
  };
}

function assertThreadsPlatform(platform?: string): void {
  if (platform && platform !== "threads") {
    if (platform === "linkedin_personal") {
      throw new ToolSafetyError(
        "PLATFORM_NOT_SUPPORTED",
        "This tool is not available on LinkedIn self-serve (requires restricted or Community Management APIs). Use publish_now, schedule_post, reply_to_comment, or react_to_post instead."
      );
    }
    if (platform === "instagram") {
      throw new ToolSafetyError(
        "PLATFORM_NOT_SUPPORTED",
        "This Threads-only tool does not support Instagram. Use list_posts, get_post, fetch_comments, reply_to_comment, hide_comment, delete_post, get_analytics, or get_platform_limits with platform: \"instagram\"."
      );
    }
    throw new ToolSafetyError(
      "PLATFORM_NOT_SUPPORTED",
      `This management tool currently supports Threads only (received: ${platform}).`
    );
  }
}

function assertThreadsOrInstagram(platform?: string): "threads" | "instagram" {
  const resolved = platform ?? "threads";
  if (resolved === "threads" || resolved === "instagram") {
    return resolved;
  }
  if (resolved === "linkedin_personal") {
    throw new ToolSafetyError(
      "PLATFORM_NOT_SUPPORTED",
      "This tool is not available on LinkedIn self-serve (requires restricted or Community Management APIs)."
    );
  }
  throw new ToolSafetyError(
    "PLATFORM_NOT_SUPPORTED",
    `This management tool supports threads and instagram only (received: ${resolved}).`
  );
}

async function resolvePlatformAccountAndToken(
  context: ToolContext,
  platform: "threads" | "linkedin_personal" | "instagram",
  connectedAccountId?: string
) {
  const accountMap = await resolveAccountsForPlatforms(context, [platform], connectedAccountId);
  const accountRef = accountMap.get(platform);
  if (!accountRef) {
    throw new ToolSafetyError(
      "ACCOUNT_REQUIRED",
      `No active connected ${platform} account was found.`,
      { connectedAccountId: connectedAccountId ?? null }
    );
  }

  const [account] = await context.database.db
    .select()
    .from(connectedAccounts)
    .where(eq(connectedAccounts.id, accountRef.id))
    .limit(1);

  if (!account) {
    throw new ToolSafetyError(
      "ACCOUNT_REQUIRED",
      `No active connected ${platform} account was found.`,
      { connectedAccountId: connectedAccountId ?? null }
    );
  }

  try {
    const resolved = await getValidTokenForPlatform(context.database, platform, account);
    return { account, token: resolved.token, refreshed: resolved.refreshed };
  } catch (error) {
    if (isTokenResolutionError(error)) {
      throw new ToolSafetyError(error.code, error.message, { accountId: account.id });
    }
    throw error;
  }
}

async function resolveThreadsAccountAndToken(context: ToolContext, connectedAccountId?: string) {
  return resolvePlatformAccountAndToken(context, "threads", connectedAccountId);
}

async function markReconnectIfAuthError(
  context: ToolContext,
  accountId: string,
  result: { ok: boolean; errorCode?: string }
): Promise<void> {
  if (!result.ok && result.errorCode === "AUTH_ERROR") {
    await context.database.db
      .update(connectedAccounts)
      .set({ status: "reconnect_required", updatedAt: new Date().toISOString() })
      .where(eq(connectedAccounts.id, accountId));
  }
}

async function resolveMediaUrls(context: ToolContext, input: UnifiedPostInput): Promise<string[]> {
  const fromOptions = collectOptionMediaUrls(input.options);
  const urls: string[] = [...fromOptions];

  if (input.mediaAssetIds && input.mediaAssetIds.length > 0) {
    const assets = await context.database.db
      .select()
      .from(mediaAssets)
      .where(
        and(inArray(mediaAssets.id, input.mediaAssetIds), eq(mediaAssets.userId, context.userId))
      );

    for (const assetId of input.mediaAssetIds) {
      const asset = assets.find((row) => row.id === assetId);
      if (!asset) {
        throw new Error(`Media asset not found: ${assetId}`);
      }
      if (!asset.publicUrl) {
        throw new Error(
          `Media asset ${assetId} has no publicUrl. Publicly reachable HTTPS URLs are required (localPath is not supported).`
        );
      }
      urls.push(asset.publicUrl);
    }
  }

  return assertHttpsMediaUrls(urls);
}

function validateUnifiedPostContent(input: UnifiedPostInput): string[] {
  const hasText = Boolean(input.text?.trim());
  const hasLink = Boolean(input.link);
  const hasMedia = Boolean(input.mediaAssetIds?.length) || collectOptionMediaUrls(input.options).length > 0;

  return hasText || hasLink || hasMedia ? [] : ["At least one of text, link, mediaAssetIds, or options.mediaUrls is required."];
}

function assertValidPostInput(input: UnifiedPostInput): void {
  const errors = validateUnifiedPostContent(input);

  if (errors.length > 0) {
    throw new ToolSafetyError("POST_CONTENT_REQUIRED", "Post content is required.", { errors });
  }
}

function assertFutureSchedule(scheduledAt: string): void {
  const timestamp = Date.parse(scheduledAt);

  if (Number.isNaN(timestamp)) {
    throw new ToolSafetyError("INVALID_SCHEDULE_TIME", "scheduledAt must be a valid date/time string.");
  }

  if (timestamp <= Date.now()) {
    throw new ToolSafetyError("SCHEDULE_TIME_MUST_BE_FUTURE", "scheduledAt must be in the future.");
  }
}

function buildBaseContent(input: UnifiedPostInput): string {
  return JSON.stringify({
    text: input.text ?? null,
    link: input.link ?? null,
    mediaAssetIds: input.mediaAssetIds ?? [],
    contentType: input.contentType ?? inferContentType(input)
  });
}

function inferContentType(input: UnifiedPostInput): string {
  if (input.contentType) {
    return input.contentType;
  }

  const mediaCount = (input.mediaAssetIds?.length ?? 0) + collectOptionMediaUrls(input.options).length;
  if (mediaCount > 1) {
    return "carousel";
  }
  if (mediaCount === 1) {
    return "image";
  }

  if (input.link) {
    return "link";
  }

  return "text";
}

async function getScheduledRowsForPost(context: ToolContext, postId: string) {
  const variants = await context.database.db.select().from(postVariants).where(eq(postVariants.postId, postId));
  const rows = [];

  for (const variant of variants) {
    const variantScheduled = await context.database.db
      .select()
      .from(scheduledPosts)
      .where(
        and(eq(scheduledPosts.postVariantId, variant.id), eq(scheduledPosts.userId, context.userId))
      );
    rows.push(...variantScheduled);
  }

  return rows;
}

function buildIdempotencyKey(
  explicitKey: string | undefined,
  platform: string,
  accountId: string,
  publishAt: string,
  variantId: string
): string {
  const base = explicitKey ? `${explicitKey}:${platform}` : `${platform}:${accountId}:${publishAt}:${variantId}`;
  return createHash("sha256").update(base).digest("hex");
}

function avatarUrlFromMetadata(metadataJson: string | null): string | null {
  if (!metadataJson) return null;
  try {
    const metadata = JSON.parse(metadataJson) as { avatarUrl?: unknown };
    return typeof metadata.avatarUrl === "string" &&
      metadata.avatarUrl.startsWith("https://")
      ? metadata.avatarUrl
      : null;
  } catch {
    return null;
  }
}

function parseAccountMetadata(metadataJson: string | null): Record<string, unknown> {
  if (!metadataJson) return {};
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mergeAvatarIntoMetadataJson(
  metadataJson: string | null,
  avatarUrl: string
): string {
  return JSON.stringify({
    ...parseAccountMetadata(metadataJson),
    avatarUrl
  });
}

function isAvatarCapablePlatform(
  platform: string
): platform is "threads" | "linkedin_personal" | "instagram" {
  return (
    platform === "threads" ||
    platform === "linkedin_personal" ||
    platform === "instagram"
  );
}

function normalizeHttpsAvatarUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return null;
}

async function fetchAvatarFromPlatform(
  platform: "threads" | "linkedin_personal" | "instagram",
  token: string,
  platformAccountId: string
): Promise<string | null> {
  if (platform === "threads") {
    const response = await fetch(
      `https://graph.threads.net/v1.0/me?fields=threads_profile_picture_url&access_token=${encodeURIComponent(token)}`
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { threads_profile_picture_url?: string };
    return normalizeHttpsAvatarUrl(data.threads_profile_picture_url);
  }

  if (platform === "linkedin_personal") {
    // userinfo throws on non-OK; soft-fail like Threads/Instagram so list stays up.
    try {
      const info = await fetchLinkedInUserInfo(token);
      return normalizeHttpsAvatarUrl(info.picture);
    } catch (error) {
      console.error(
        "[socialmcp:avatar] LinkedIn userinfo avatar fetch failed:",
        error instanceof Error ? error.message : error
      );
      return null;
    }
  }

  const response = await fetch(
    `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/${encodeURIComponent(platformAccountId)}?fields=profile_picture_url&access_token=${encodeURIComponent(token)}`
  );
  if (!response.ok) return null;
  const data = (await response.json()) as { profile_picture_url?: string };
  return normalizeHttpsAvatarUrl(data.profile_picture_url);
}

async function ensureCachedAvatarUrl(
  context: ToolContext,
  account: typeof connectedAccounts.$inferSelect
): Promise<{ avatarUrl: string; metadataJson: string } | null> {
  const existing = avatarUrlFromMetadata(account.metadataJson);
  if (existing) {
    return {
      avatarUrl: existing,
      metadataJson: account.metadataJson ?? mergeAvatarIntoMetadataJson(null, existing)
    };
  }
  if (account.status !== "active" || !isAvatarCapablePlatform(account.platform)) {
    return null;
  }

  try {
    const { token } = await getValidTokenForPlatform(
      context.database,
      account.platform,
      account
    );

    const [fresh] = await context.database.db
      .select()
      .from(connectedAccounts)
      .where(eq(connectedAccounts.id, account.id))
      .limit(1);
    const row = fresh ?? account;
    const cachedAfterRefresh = avatarUrlFromMetadata(row.metadataJson);
    if (cachedAfterRefresh) {
      return {
        avatarUrl: cachedAfterRefresh,
        metadataJson:
          row.metadataJson ?? mergeAvatarIntoMetadataJson(null, cachedAfterRefresh)
      };
    }

    const avatarUrl = await fetchAvatarFromPlatform(
      account.platform,
      token,
      row.platformAccountId
    );
    if (!avatarUrl) return null;

    const metadataJson = mergeAvatarIntoMetadataJson(row.metadataJson, avatarUrl);
    await context.database.db
      .update(connectedAccounts)
      .set({
        metadataJson,
        updatedAt: new Date().toISOString()
      })
      .where(eq(connectedAccounts.id, row.id));

    return { avatarUrl, metadataJson };
  } catch (error) {
    console.error(
      `[socialmcp:avatar] failed for ${account.platform} ${account.id}:`,
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

function toPublicConnectedAccount(account: typeof connectedAccounts.$inferSelect): ConnectedAccountPublic {
  return {
    id: account.id,
    userId: account.userId,
    platform: account.platform,
    platformAccountId: account.platformAccountId,
    platformUsername: account.platformUsername,
    displayName: account.displayName,
    avatarUrl: avatarUrlFromMetadata(account.metadataJson),
    scopes: account.scopes,
    tokenType: account.tokenType,
    expiresAt: account.expiresAt,
    status: account.status,
    metadataJson: account.metadataJson,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt
  };
}
