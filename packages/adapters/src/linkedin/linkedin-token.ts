import { decryptSecret, encryptSecret } from "@socialmcp/crypto";
import { refreshLinkedInAccessToken } from "./linkedin-oauth.js";

/** Refresh when fewer than this many ms remain before expiry. */
export const LINKEDIN_TOKEN_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export class LinkedInTokenError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LinkedInTokenError";
    this.code = code;
  }
}

export interface LinkedInTokenAccount {
  id: string;
  status: string;
  accessTokenEncrypted: string | null;
  refreshTokenEncrypted: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  metadataJson: string | null;
}

export interface ResolveLinkedInAccessTokenResult {
  token: string;
  refreshed: boolean;
  expiresAt: string | null;
}

export function shouldRefreshLinkedInToken(
  account: Pick<LinkedInTokenAccount, "expiresAt">,
  now = Date.now()
): { refresh: boolean; reason: "ok" | "expired" | "near_expiry" | "missing_expiry" } {
  if (!account.expiresAt) {
    return { refresh: false, reason: "missing_expiry" };
  }

  const expiresAtMs = Date.parse(account.expiresAt);
  if (Number.isNaN(expiresAtMs)) {
    return { refresh: false, reason: "missing_expiry" };
  }

  if (expiresAtMs <= now) {
    return { refresh: false, reason: "expired" };
  }

  const remaining = expiresAtMs - now;
  if (remaining > LINKEDIN_TOKEN_REFRESH_WINDOW_MS) {
    return { refresh: false, reason: "ok" };
  }

  return { refresh: true, reason: "near_expiry" };
}

export async function resolveLinkedInAccessToken(input: {
  account: LinkedInTokenAccount;
  encryptionKey: Buffer;
  clientId: string;
  clientSecret: string;
  now?: number;
  persistRefreshedToken: (update: {
    accessTokenEncrypted: string;
    refreshTokenEncrypted: string | null;
    expiresAt: string;
    metadataJson: string;
  }) => Promise<void>;
  markReconnectRequired: () => Promise<void>;
}): Promise<ResolveLinkedInAccessTokenResult> {
  const { account, encryptionKey, clientId, clientSecret } = input;
  const now = input.now ?? Date.now();

  if (account.status === "reconnect_required") {
    throw new LinkedInTokenError(
      "RECONNECT_REQUIRED",
      "LinkedIn account requires re-authorization before publishing."
    );
  }

  if (!account.accessTokenEncrypted) {
    throw new LinkedInTokenError("TOKEN_MISSING", "Connected LinkedIn account has no access token.");
  }

  const decision = shouldRefreshLinkedInToken(account, now);

  if (decision.reason === "expired") {
    if (!account.refreshTokenEncrypted) {
      await input.markReconnectRequired();
      throw new LinkedInTokenError(
        "TOKEN_EXPIRED",
        "LinkedIn access token has expired. Reconnect the account."
      );
    }
  }

  let token = decryptSecret(account.accessTokenEncrypted, encryptionKey);
  let expiresAt = account.expiresAt;
  let refreshed = false;

  const needsRefresh = decision.refresh || decision.reason === "expired";

  if (needsRefresh) {
    if (!account.refreshTokenEncrypted) {
      await input.markReconnectRequired();
      throw new LinkedInTokenError(
        "TOKEN_REFRESH_UNAVAILABLE",
        "LinkedIn access token is near expiry and no refresh token is available. Reconnect the account."
      );
    }

    try {
      const refreshToken = decryptSecret(account.refreshTokenEncrypted, encryptionKey);
      const refreshedToken = await refreshLinkedInAccessToken({
        clientId,
        clientSecret,
        refreshToken
      });
      const accessTokenEncrypted = encryptSecret(refreshedToken.access_token, encryptionKey);
      const refreshTokenEncrypted = refreshedToken.refresh_token
        ? encryptSecret(refreshedToken.refresh_token, encryptionKey)
        : account.refreshTokenEncrypted;
      expiresAt = new Date(now + refreshedToken.expires_in * 1000).toISOString();
      const issuedAt = new Date(now).toISOString();

      let metadata: Record<string, unknown> = {};
      if (account.metadataJson) {
        try {
          metadata = JSON.parse(account.metadataJson) as Record<string, unknown>;
        } catch {
          metadata = {};
        }
      }
      metadata.tokenIssuedAt = issuedAt;
      if (refreshedToken.refresh_token_expires_in != null) {
        metadata.refreshTokenExpiresAt = new Date(
          now + refreshedToken.refresh_token_expires_in * 1000
        ).toISOString();
      }

      await input.persistRefreshedToken({
        accessTokenEncrypted,
        refreshTokenEncrypted,
        expiresAt,
        metadataJson: JSON.stringify(metadata)
      });

      token = refreshedToken.access_token;
      refreshed = true;
    } catch (error) {
      await input.markReconnectRequired();
      throw new LinkedInTokenError(
        "TOKEN_REFRESH_FAILED",
        error instanceof Error ? error.message : "LinkedIn token refresh failed."
      );
    }
  }

  return { token, refreshed, expiresAt };
}
