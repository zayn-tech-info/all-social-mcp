import { connectedAccounts, getValidLinkedInTokenForAccount, getValidThreadsTokenForAccount, getValidInstagramTokenForAccount, type SocialMcpDatabase } from "@socialmcp/database";
import { and, eq } from "drizzle-orm";
import {
  isPublishablePlatform,
  listUnavailablePlatforms,
  LinkedInTokenError,
  InstagramTokenError,
  requireAdapter,
  ThreadsTokenError,
  type PlatformAdapter
} from "@socialmcp/adapters";
import type { Platform } from "@socialmcp/shared";
import { ToolSafetyError } from "./safety.js";
import type { UnifiedPostInput } from "../tools/schemas.js";
import { collectOptionMediaUrls } from "./media.js";
import type { ToolContext } from "./context.js";

export function assertPublishablePlatforms(targetPlatforms: Platform[]): void {
  const unavailable = listUnavailablePlatforms(targetPlatforms);
  if (unavailable.length === 0) {
    return;
  }

  throw new ToolSafetyError(
    "PLATFORM_NOT_AVAILABLE",
    `Publishing is not available for: ${unavailable.join(", ")}.`,
    { platforms: unavailable }
  );
}

export function unavailablePlatformErrors(targetPlatforms: Platform[]): string[] {
  return listUnavailablePlatforms(targetPlatforms).map(
    (platform) => `[${platform}] Platform is not available for publishing yet.`
  );
}

export function parseConnectedAccountIds(input: UnifiedPostInput): Partial<Record<Platform, string>> {
  const raw = input.connectedAccountIds ?? input.options?.connectedAccountIds;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const parsed: Partial<Record<Platform, string>> = {};
  for (const [platform, accountId] of Object.entries(raw)) {
    if (typeof accountId === "string" && accountId.trim().length > 0) {
      parsed[platform as Platform] = accountId.trim();
    }
  }
  return parsed;
}

function sortAccounts<T extends { id: string; createdAt: string }>(accounts: T[]): T[] {
  return [...accounts].sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
}

function activeAccountsForPlatform(
  rows: Array<typeof connectedAccounts.$inferSelect>,
  platform: Platform
): Array<typeof connectedAccounts.$inferSelect> {
  return sortAccounts(rows.filter((row) => row.platform === platform && row.status === "active"));
}

export async function resolveAccountsForPlatforms(
  context: Pick<ToolContext, "database" | "userId">,
  targetPlatforms: Platform[],
  connectedAccountId?: string,
  connectedAccountIds: Partial<Record<Platform, string>> = {}
): Promise<Map<Platform, { id: string; platform: string; platformUsername?: string | null }>> {
  if (targetPlatforms.length > 1 && connectedAccountId) {
    throw new ToolSafetyError(
      "CONNECTED_ACCOUNT_ID_AMBIGUOUS",
      "connectedAccountId cannot be used for multi platform requests. Use connectedAccountIds per platform instead.",
      { platforms: targetPlatforms }
    );
  }

  const allActiveRows = await context.database.db
    .select()
    .from(connectedAccounts)
    .where(and(eq(connectedAccounts.status, "active"), eq(connectedAccounts.userId, context.userId)));

  const result = new Map<Platform, { id: string; platform: string; platformUsername?: string | null }>();

  for (const platform of targetPlatforms) {
    const explicitId = connectedAccountIds[platform] ?? (targetPlatforms.length === 1 ? connectedAccountId : undefined);

    if (explicitId) {
      const [account] = await context.database.db
        .select()
        .from(connectedAccounts)
        .where(
          and(
            eq(connectedAccounts.id, explicitId),
            eq(connectedAccounts.userId, context.userId)
          )
        )
        .limit(1);

      if (!account || account.platform !== platform || account.status !== "active") {
        throw new ToolSafetyError("ACCOUNT_REQUIRED", `No active connected account matches ${platform} for id ${explicitId}.`, {
          platform,
          connectedAccountId: explicitId
        });
      }

      result.set(platform, {
        id: account.id,
        platform: account.platform,
        platformUsername: account.platformUsername
      });
      continue;
    }

    const matches = activeAccountsForPlatform(allActiveRows, platform);
    if (matches.length === 0) {
      throw new ToolSafetyError("ACCOUNT_REQUIRED", `No active connected account is available for ${platform}.`, {
        platform
      });
    }

    if (matches.length > 1) {
      throw new ToolSafetyError(
        "ACCOUNT_AMBIGUOUS",
        `Multiple active ${platform} accounts are connected. Provide connectedAccountId or connectedAccountIds.${platform}.`,
        { platform, accountIds: matches.map((row) => row.id) }
      );
    }

    const account = matches[0]!;
    result.set(platform, {
      id: account.id,
      platform: account.platform,
      platformUsername: account.platformUsername
    });
  }

  return result;
}

export async function getValidTokenForPlatform(
  database: SocialMcpDatabase,
  platform: Platform,
  account: typeof connectedAccounts.$inferSelect
): Promise<{ token: string; refreshed: boolean }> {
  if (platform === "threads") {
    const resolved = await getValidThreadsTokenForAccount(database, account);
    return { token: resolved.token, refreshed: resolved.refreshed };
  }

  if (platform === "linkedin_personal") {
    const resolved = await getValidLinkedInTokenForAccount(database, account);
    return { token: resolved.token, refreshed: resolved.refreshed };
  }

  if (platform === "instagram") {
    const resolved = await getValidInstagramTokenForAccount(database, account);
    return { token: resolved.token, refreshed: resolved.refreshed };
  }

  throw new ToolSafetyError("PLATFORM_NOT_AVAILABLE", `No token resolver for platform: ${platform}.`);
}

export function inferContentTypeForPlatform(platform: Platform, input: UnifiedPostInput): string {
  if (input.contentType) {
    return input.contentType;
  }

  const mediaCount = (input.mediaAssetIds?.length ?? 0) + collectOptionMediaUrls(input.options).length;

  if (platform === "linkedin_personal") {
    if (mediaCount >= 1) {
      return input.contentType === "short_video" || input.contentType === "long_video" ? input.contentType : "image";
    }
    if (input.link) {
      return "link";
    }
    return "text";
  }

  if (platform === "instagram") {
    if (mediaCount > 1) {
      return "carousel";
    }
    if (mediaCount === 1) {
      const urls = collectOptionMediaUrls(input.options);
      const first = urls[0]?.toLowerCase() ?? "";
      if (/\.(mp4|mov|m4v)(\?|$)/.test(first) || input.contentType === "short_video") {
        return "short_video";
      }
      if (input.contentType === "long_video") {
        return "long_video";
      }
      return "image";
    }
    return "text";
  }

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

export async function validateWithAdapters(
  input: UnifiedPostInput,
  mediaUrls: string[]
): Promise<{ errors: string[]; warnings: string[] }> {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const platform of input.platforms) {
    if (!isPublishablePlatform(platform)) {
      continue;
    }

    const adapter: PlatformAdapter = requireAdapter(platform);
    const adapterResult = await adapter.validatePost({
      ...input,
      options: {
        ...input.options,
        mediaUrls
      }
    });

    if (!adapterResult.valid) {
      errors.push(...adapterResult.errors.map((entry) => `[${platform}] ${entry}`));
    }
    warnings.push(...adapterResult.warnings.map((entry) => `[${platform}] ${entry}`));
  }

  return { errors, warnings };
}

export function isTokenResolutionError(error: unknown): error is ThreadsTokenError | LinkedInTokenError | InstagramTokenError {
  return (
    error instanceof ThreadsTokenError ||
    error instanceof LinkedInTokenError ||
    error instanceof InstagramTokenError
  );
}
