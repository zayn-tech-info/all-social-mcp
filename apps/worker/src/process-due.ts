import { randomUUID } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import {
  connectedAccounts,
  postVariants,
  publishLogs,
  scheduledPosts,
  getValidLinkedInTokenForAccount,
  getValidThreadsTokenForAccount,
  getValidInstagramTokenForAccount,
  type SocialMcpDatabase
} from "@socialmcp/database";
import {
  isPublishablePlatform,
  InstagramTokenError,
  LinkedInTokenError,
  requireAdapter,
  ThreadsTokenError
} from "@socialmcp/adapters";
import type { Platform } from "@socialmcp/shared";
import {
  MAX_SCHEDULED_PUBLISH_ATTEMPTS,
  nextRetryPublishAt,
  shouldRetryScheduledPublish
} from "./publish-retry.js";

function parseVariantContent(contentJsonRaw: string | null): {
  link?: string | null;
  contentType?: string;
  mediaUrls: string[];
  options: Record<string, unknown>;
} {
  let contentJson: {
    link?: string | null;
    contentType?: string;
    mediaUrls?: string[];
    options?: Record<string, unknown>;
  } = {};
  try {
    contentJson = contentJsonRaw ? (JSON.parse(contentJsonRaw) as typeof contentJson) : {};
  } catch {
    contentJson = {};
  }
  const mediaUrls = Array.isArray(contentJson.mediaUrls) ? contentJson.mediaUrls : [];
  const options =
    contentJson.options && typeof contentJson.options === "object"
      ? { ...contentJson.options }
      : {};
  if (!Array.isArray(options.mediaUrls)) {
    options.mediaUrls = mediaUrls;
  }
  return {
    link: contentJson.link,
    contentType: contentJson.contentType,
    mediaUrls,
    options
  };
}

async function finalizeScheduledPublishFailure(
  database: SocialMcpDatabase,
  input: {
    scheduledPostId: string;
    attemptCount: number;
    errorCode: string | null;
    errorMessage: string;
    originalPublishAt: string;
    now: Date;
  }
): Promise<void> {
  const { scheduledPostId, attemptCount, errorCode, errorMessage, originalPublishAt, now } = input;

  if (shouldRetryScheduledPublish(attemptCount, errorCode)) {
    const retryAt = nextRetryPublishAt(attemptCount, now.getTime());
    if (retryAt) {
      await database.db
        .update(scheduledPosts)
        .set({
          status: "scheduled",
          attemptCount,
          lastError: `${errorMessage} (retry ${attemptCount}/${MAX_SCHEDULED_PUBLISH_ATTEMPTS} at ${retryAt})`,
          publishAt: retryAt,
          originalPublishAt,
          updatedAt: now.toISOString()
        })
        .where(eq(scheduledPosts.id, scheduledPostId));

      console.error(
        `[socialmcp:worker] scheduled post ${scheduledPostId} will retry at ${retryAt} (attempt ${attemptCount}/${MAX_SCHEDULED_PUBLISH_ATTEMPTS}, originally ${originalPublishAt}): ${errorMessage}`
      );
      return;
    }
  }

  await database.db
    .update(scheduledPosts)
    .set({
      status: "failed",
      attemptCount,
      lastError: errorMessage,
      originalPublishAt,
      updatedAt: now.toISOString()
    })
    .where(eq(scheduledPosts.id, scheduledPostId));

  console.error(`[socialmcp:worker] scheduled post ${scheduledPostId} permanently failed: ${errorMessage}`);
}

export async function processDueScheduledPosts(database: SocialMcpDatabase, now = new Date()): Promise<number> {
  const due = await database.db
    .select()
    .from(scheduledPosts)
    .where(and(eq(scheduledPosts.status, "scheduled"), lte(scheduledPosts.publishAt, now.toISOString())));

  let processed = 0;

  for (const row of due) {
    processed += 1;
    const attemptCount = (row.attemptCount ?? 0) + 1;
    const originalPublishAt = row.originalPublishAt ?? row.publishAt;

    try {
      if (!isPublishablePlatform(row.platform as Platform)) {
        await database.db
          .update(scheduledPosts)
          .set({
            status: "failed",
            attemptCount,
            lastError: `Publishing is not implemented for platform: ${row.platform}`,
            originalPublishAt,
            updatedAt: new Date().toISOString()
          })
          .where(eq(scheduledPosts.id, row.id));
        continue;
      }

      const [variant] = await database.db
        .select()
        .from(postVariants)
        .where(eq(postVariants.id, row.postVariantId))
        .limit(1);

      if (!variant) {
        throw new Error(`Missing post variant ${row.postVariantId}`);
      }

      const [account] = await database.db
        .select()
        .from(connectedAccounts)
        .where(eq(connectedAccounts.id, row.connectedAccountId))
        .limit(1);

      if (!account) {
        throw new Error(`Missing connected account ${row.connectedAccountId}`);
      }

      if (account.userId !== row.userId) {
        throw new Error(
          `Connected account ${row.connectedAccountId} does not belong to scheduled row user ${row.userId}`
        );
      }

      const content = parseVariantContent(variant.contentJson);
      const contentType = content.contentType as "text" | "link" | "image" | "carousel" | undefined;
      const adapter = requireAdapter(row.platform as Platform);
      const token =
        row.platform === "threads"
          ? (await getValidThreadsTokenForAccount(database, account)).token
          : row.platform === "instagram"
            ? (await getValidInstagramTokenForAccount(database, account)).token
            : (await getValidLinkedInTokenForAccount(database, account)).token;

      const publishResult = await adapter.publishPost(
        {
          platforms: [row.platform as Platform],
          text: variant.contentText ?? undefined,
          link: content.link ?? undefined,
          contentType,
          options: content.options
        },
        token,
        account.platformAccountId
      );

      await database.db.insert(publishLogs).values({
        id: randomUUID(),
        userId: row.userId,
        platform: row.platform,
        connectedAccountId: account.id,
        scheduledPostId: row.id,
        postVariantId: row.postVariantId,
        requestPayloadRedacted: publishResult.requestPayloadRedacted ?? null,
        responsePayloadRedacted: publishResult.responsePayloadRedacted ?? null,
        status: publishResult.ok ? "success" : "failed",
        platformPostId: publishResult.platformPostId ?? null,
        errorCode: publishResult.errorCode ?? null,
        errorMessage: publishResult.errorMessage ?? null
      });

      if (publishResult.ok) {
        await database.db
          .update(scheduledPosts)
          .set({
            status: "published",
            attemptCount,
            lastError: null,
            originalPublishAt,
            updatedAt: new Date().toISOString()
          })
          .where(eq(scheduledPosts.id, row.id));
      } else {
        if (publishResult.errorCode === "AUTH_ERROR") {
          await database.db
            .update(connectedAccounts)
            .set({ status: "reconnect_required", updatedAt: new Date().toISOString() })
            .where(eq(connectedAccounts.id, account.id));
        }

        await finalizeScheduledPublishFailure(database, {
          scheduledPostId: row.id,
          attemptCount,
          errorCode: publishResult.errorCode ?? null,
          errorMessage: publishResult.errorMessage ?? publishResult.errorCode ?? "publish failed",
          originalPublishAt,
          now
        });
      }
    } catch (error) {
      const errorCode =
        error instanceof ThreadsTokenError ||
        error instanceof LinkedInTokenError ||
        error instanceof InstagramTokenError
          ? error.code
          : null;
      const message =
        error instanceof ThreadsTokenError ||
        error instanceof LinkedInTokenError ||
        error instanceof InstagramTokenError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Unknown worker error";

      await finalizeScheduledPublishFailure(database, {
        scheduledPostId: row.id,
        attemptCount,
        errorCode,
        errorMessage: message,
        originalPublishAt,
        now
      });
    }
  }

  return processed;
}
