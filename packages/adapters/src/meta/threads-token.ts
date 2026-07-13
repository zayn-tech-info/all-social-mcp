import { decryptSecret, encryptSecret } from "@socialmcp/crypto";
import { refreshLongLivedToken } from "./meta-oauth.js";

/** Refresh when fewer than this many ms remain before expiry. */
export const THREADS_TOKEN_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Meta only allows refreshing long-lived tokens that are at least 24h old. */
export const THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS = 24 * 60 * 60 * 1000;

export class ThreadsTokenError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ThreadsTokenError";
    this.code = code;
  }
}

export interface ThreadsTokenAccount {
  id: string;
  status: string;
  accessTokenEncrypted: string | null;
  expiresAt: string | null;
  /** Approximate issue time; falls back to updatedAt/createdAt when metadata lacks issuedAt. */
  createdAt: string;
  updatedAt: string;
  metadataJson: string | null;
}

export interface ResolveThreadsAccessTokenResult {
  token: string;
  refreshed: boolean;
  expiresAt: string | null;
}

function parseIssuedAt(account: Pick<ThreadsTokenAccount, "createdAt" | "updatedAt" | "metadataJson">): number {
  if (account.metadataJson) {
    try {
      const metadata = JSON.parse(account.metadataJson) as { tokenIssuedAt?: string };
      if (metadata.tokenIssuedAt) {
        const parsed = Date.parse(metadata.tokenIssuedAt);
        if (!Number.isNaN(parsed)) {
          return parsed;
        }
      }
    } catch {
      // ignore malformed metadata
    }
  }

  const updated = Date.parse(account.updatedAt);
  if (!Number.isNaN(updated)) {
    return updated;
  }

  return Date.parse(account.createdAt);
}

export function shouldRefreshThreadsToken(
  account: Pick<ThreadsTokenAccount, "expiresAt" | "createdAt" | "updatedAt" | "metadataJson">,
  now = Date.now()
): { refresh: boolean; reason: "ok" | "expired" | "near_expiry" | "too_new" | "missing_expiry" } {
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
  if (remaining > THREADS_TOKEN_REFRESH_WINDOW_MS) {
    return { refresh: false, reason: "ok" };
  }

  const age = now - parseIssuedAt(account);
  if (age < THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS) {
    return { refresh: false, reason: "too_new" };
  }

  return { refresh: true, reason: "near_expiry" };
}

export async function resolveThreadsAccessToken(input: {
  account: ThreadsTokenAccount;
  encryptionKey: Buffer;
  now?: number;
  persistRefreshedToken: (update: {
    accessTokenEncrypted: string;
    expiresAt: string;
    metadataJson: string;
  }) => Promise<void>;
  markReconnectRequired: () => Promise<void>;
}): Promise<ResolveThreadsAccessTokenResult> {
  const { account, encryptionKey } = input;
  const now = input.now ?? Date.now();

  if (account.status === "reconnect_required") {
    throw new ThreadsTokenError(
      "RECONNECT_REQUIRED",
      "Threads account requires re-authorization before publishing."
    );
  }

  if (!account.accessTokenEncrypted) {
    throw new ThreadsTokenError("TOKEN_MISSING", "Connected Threads account has no access token.");
  }

  const decision = shouldRefreshThreadsToken(account, now);

  if (decision.reason === "expired") {
    await input.markReconnectRequired();
    throw new ThreadsTokenError(
      "TOKEN_EXPIRED",
      "Threads access token has expired. Reconnect the account."
    );
  }

  let token = decryptSecret(account.accessTokenEncrypted, encryptionKey);
  let expiresAt = account.expiresAt;
  let refreshed = false;

  if (decision.refresh) {
    try {
      const refreshedToken = await refreshLongLivedToken({ accessToken: token });
      const accessTokenEncrypted = encryptSecret(refreshedToken.access_token, encryptionKey);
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

      await input.persistRefreshedToken({
        accessTokenEncrypted,
        expiresAt,
        metadataJson: JSON.stringify(metadata)
      });

      token = refreshedToken.access_token;
      refreshed = true;
    } catch (error) {
      await input.markReconnectRequired();
      throw new ThreadsTokenError(
        "TOKEN_REFRESH_FAILED",
        error instanceof Error ? error.message : "Threads token refresh failed."
      );
    }
  }

  return { token, refreshed, expiresAt };
}

export async function markThreadsAccountReconnectRequired(input: {
  markReconnectRequired: () => Promise<void>;
}): Promise<void> {
  await input.markReconnectRequired();
}
