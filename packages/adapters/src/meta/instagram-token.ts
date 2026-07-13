import { decryptSecret, encryptSecret } from "@socialmcp/crypto";
import { exchangeFacebookShortLivedForLongLived } from "./instagram-oauth.js";

export const INSTAGRAM_TOKEN_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export class InstagramTokenError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "InstagramTokenError";
    this.code = code;
  }
}

export interface InstagramTokenAccount {
  id: string;
  status: string;
  accessTokenEncrypted: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  metadataJson: string | null;
}

export interface ResolveInstagramAccessTokenResult {
  token: string;
  refreshed: boolean;
  expiresAt: string | null;
}

// Facebook Login user tokens do not use Threads' minimum age before fb_exchange_token.

export function shouldRefreshInstagramToken(
  account: Pick<InstagramTokenAccount, "expiresAt" | "createdAt" | "updatedAt" | "metadataJson">,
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
  if (remaining > INSTAGRAM_TOKEN_REFRESH_WINDOW_MS) {
    return { refresh: false, reason: "ok" };
  }

  return { refresh: true, reason: "near_expiry" };
}

export async function resolveInstagramAccessToken(input: {
  account: InstagramTokenAccount;
  encryptionKey: Buffer;
  clientId: string;
  clientSecret: string;
  now?: number;
  persistRefreshedToken: (update: {
    accessTokenEncrypted: string;
    expiresAt: string;
    metadataJson: string;
  }) => Promise<void>;
  markReconnectRequired: () => Promise<void>;
}): Promise<ResolveInstagramAccessTokenResult> {
  const { account, encryptionKey, clientId, clientSecret } = input;
  const now = input.now ?? Date.now();

  if (account.status === "reconnect_required") {
    throw new InstagramTokenError(
      "RECONNECT_REQUIRED",
      "Instagram account requires re-authorization before publishing."
    );
  }

  if (!account.accessTokenEncrypted) {
    throw new InstagramTokenError("TOKEN_MISSING", "Connected Instagram account has no access token.");
  }

  const decision = shouldRefreshInstagramToken(account, now);

  if (decision.reason === "expired") {
    await input.markReconnectRequired();
    throw new InstagramTokenError("TOKEN_EXPIRED", "Instagram access token has expired. Reconnect the account.");
  }

  let token = decryptSecret(account.accessTokenEncrypted, encryptionKey);
  let expiresAt = account.expiresAt;
  let refreshed = false;

  if (decision.refresh) {
    try {
      const refreshedToken = await exchangeFacebookShortLivedForLongLived({
        clientId,
        clientSecret,
        accessToken: token
      });
      const accessTokenEncrypted = encryptSecret(refreshedToken.access_token, encryptionKey);
      const expiresIn = refreshedToken.expires_in ?? 60 * 24 * 60 * 60;
      expiresAt = new Date(now + expiresIn * 1000).toISOString();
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

      await input.persistRefreshedToken({
        accessTokenEncrypted,
        expiresAt,
        metadataJson: JSON.stringify(metadata)
      });

      token = refreshedToken.access_token;
      refreshed = true;
    } catch (error) {
      await input.markReconnectRequired();
      throw new InstagramTokenError(
        "TOKEN_REFRESH_FAILED",
        error instanceof Error ? error.message : "Instagram token refresh failed."
      );
    }
  }

  return { token, refreshed, expiresAt };
}
