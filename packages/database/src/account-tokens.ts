import { eq } from "drizzle-orm";
import {
  LinkedInTokenError,
  InstagramTokenError,
  resolveLinkedInAccessToken,
  resolveInstagramAccessToken,
  resolveInstagramPageAccessToken,
  resolveThreadsAccessToken,
  type LinkedInTokenAccount,
  type InstagramTokenAccount,
  type ThreadsTokenAccount
} from "@socialmcp/adapters";
import { loadEncryptionKey } from "@socialmcp/crypto";
import { connectedAccounts } from "./schema.js";
import type { SocialMcpDatabase } from "./db.js";

export async function getValidThreadsTokenForAccount(
  database: SocialMcpDatabase,
  account: ThreadsTokenAccount & { platformAccountId: string; platformUsername?: string | null }
): Promise<{ token: string; refreshed: boolean; accountId: string; platformAccountId: string }> {
  const encryptionKey = loadEncryptionKey();

  const resolved = await resolveThreadsAccessToken({
    account,
    encryptionKey,
    persistRefreshedToken: async (update) => {
      await database.db
        .update(connectedAccounts)
        .set({
          accessTokenEncrypted: update.accessTokenEncrypted,
          expiresAt: update.expiresAt,
          metadataJson: update.metadataJson,
          status: "active",
          updatedAt: new Date().toISOString()
        })
        .where(eq(connectedAccounts.id, account.id));
    },
    markReconnectRequired: async () => {
      await database.db
        .update(connectedAccounts)
        .set({
          status: "reconnect_required",
          updatedAt: new Date().toISOString()
        })
        .where(eq(connectedAccounts.id, account.id));
    }
  });

  return {
    token: resolved.token,
    refreshed: resolved.refreshed,
    accountId: account.id,
    platformAccountId: account.platformAccountId
  };
}

export async function getValidLinkedInTokenForAccount(
  database: SocialMcpDatabase,
  account: LinkedInTokenAccount & { platformAccountId: string; platformUsername?: string | null }
): Promise<{ token: string; refreshed: boolean; accountId: string; platformAccountId: string }> {
  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new LinkedInTokenError(
      "LINKEDIN_CREDENTIALS_MISSING",
      "LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET are required to refresh LinkedIn tokens."
    );
  }

  const encryptionKey = loadEncryptionKey();

  const resolved = await resolveLinkedInAccessToken({
    account,
    encryptionKey,
    clientId,
    clientSecret,
    persistRefreshedToken: async (update) => {
      await database.db
        .update(connectedAccounts)
        .set({
          accessTokenEncrypted: update.accessTokenEncrypted,
          refreshTokenEncrypted: update.refreshTokenEncrypted,
          expiresAt: update.expiresAt,
          metadataJson: update.metadataJson,
          status: "active",
          updatedAt: new Date().toISOString()
        })
        .where(eq(connectedAccounts.id, account.id));
    },
    markReconnectRequired: async () => {
      await database.db
        .update(connectedAccounts)
        .set({
          status: "reconnect_required",
          updatedAt: new Date().toISOString()
        })
        .where(eq(connectedAccounts.id, account.id));
    }
  });

  return {
    token: resolved.token,
    refreshed: resolved.refreshed,
    accountId: account.id,
    platformAccountId: account.platformAccountId
  };
}

function parseInstagramMetadata(metadataJson: string | null): { facebookPageId?: string } {
  if (!metadataJson) {
    return {};
  }

  try {
    return JSON.parse(metadataJson) as { facebookPageId?: string };
  } catch {
    return {};
  }
}

export async function getValidInstagramTokenForAccount(
  database: SocialMcpDatabase,
  account: InstagramTokenAccount & { platformAccountId: string; platformUsername?: string | null }
): Promise<{ token: string; refreshed: boolean; accountId: string; platformAccountId: string }> {
  const clientId = process.env.META_CLIENT_ID;
  const clientSecret = process.env.META_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new InstagramTokenError(
      "META_CREDENTIALS_MISSING",
      "META_CLIENT_ID and META_CLIENT_SECRET are required for Instagram token resolution."
    );
  }

  const encryptionKey = loadEncryptionKey();

  const userResolved = await resolveInstagramAccessToken({
    account,
    encryptionKey,
    clientId,
    clientSecret,
    persistRefreshedToken: async (update) => {
      await database.db
        .update(connectedAccounts)
        .set({
          accessTokenEncrypted: update.accessTokenEncrypted,
          expiresAt: update.expiresAt,
          metadataJson: update.metadataJson,
          status: "active",
          updatedAt: new Date().toISOString()
        })
        .where(eq(connectedAccounts.id, account.id));
    },
    markReconnectRequired: async () => {
      await database.db
        .update(connectedAccounts)
        .set({
          status: "reconnect_required",
          updatedAt: new Date().toISOString()
        })
        .where(eq(connectedAccounts.id, account.id));
    }
  });

  const metadata = parseInstagramMetadata(account.metadataJson);
  const facebookPageId = metadata.facebookPageId;
  if (!facebookPageId) {
    throw new InstagramTokenError(
      "INSTAGRAM_METADATA_MISSING",
      "Connected Instagram account is missing facebookPageId in metadata. Reconnect the account."
    );
  }

  try {
    const pageToken = await resolveInstagramPageAccessToken(userResolved.token, facebookPageId);
    return {
      token: pageToken,
      refreshed: userResolved.refreshed,
      accountId: account.id,
      platformAccountId: account.platformAccountId
    };
  } catch (error) {
    throw new InstagramTokenError(
      "PAGE_TOKEN_RESOLUTION_FAILED",
      error instanceof Error ? error.message : "Failed to resolve Instagram Page access token."
    );
  }
}
