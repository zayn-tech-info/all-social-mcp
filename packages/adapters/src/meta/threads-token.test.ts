import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  shouldRefreshThreadsToken,
  resolveThreadsAccessToken,
  ThreadsTokenError,
  THREADS_TOKEN_REFRESH_WINDOW_MS,
  THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS
} from "./threads-token.js";
import { encryptSecret } from "@socialmcp/crypto";

describe("threads-token", () => {
  const key = Buffer.alloc(32, 7);

  it("does not refresh when expiry is far away", () => {
    const now = Date.now();
    const decision = shouldRefreshThreadsToken(
      {
        expiresAt: new Date(now + THREADS_TOKEN_REFRESH_WINDOW_MS * 2).toISOString(),
        createdAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
        updatedAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
        metadataJson: null
      },
      now
    );
    expect(decision).toEqual({ refresh: false, reason: "ok" });
  });

  it("skips refresh when token is too new even if near expiry", () => {
    const now = Date.now();
    const decision = shouldRefreshThreadsToken(
      {
        expiresAt: new Date(now + 60_000).toISOString(),
        createdAt: new Date(now - 60_000).toISOString(),
        updatedAt: new Date(now - 60_000).toISOString(),
        metadataJson: JSON.stringify({ tokenIssuedAt: new Date(now - 60_000).toISOString() })
      },
      now
    );
    expect(decision).toEqual({ refresh: false, reason: "too_new" });
  });

  it("marks expired tokens as expired", () => {
    const now = Date.now();
    const decision = shouldRefreshThreadsToken(
      {
        expiresAt: new Date(now - 1000).toISOString(),
        createdAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
        updatedAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
        metadataJson: null
      },
      now
    );
    expect(decision).toEqual({ refresh: false, reason: "expired" });
  });

  it("refreshes near-expiry tokens that are old enough", async () => {
    const now = Date.now();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "refreshed-token", token_type: "bearer", expires_in: 5184000 })
    } as Response);

    const persist = vi.fn(async () => undefined);
    const reconnect = vi.fn(async () => undefined);

    const result = await resolveThreadsAccessToken({
      account: {
        id: "acct_1",
        status: "active",
        accessTokenEncrypted: encryptSecret("old-token", key),
        expiresAt: new Date(now + 60_000).toISOString(),
        createdAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
        updatedAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
        metadataJson: JSON.stringify({
          tokenIssuedAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString()
        })
      },
      encryptionKey: key,
      now,
      persistRefreshedToken: persist,
      markReconnectRequired: reconnect
    });

    expect(result.refreshed).toBe(true);
    expect(result.token).toBe("refreshed-token");
    expect(persist).toHaveBeenCalledOnce();
    expect(reconnect).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("marks reconnect required when token is expired", async () => {
    const now = Date.now();
    const reconnect = vi.fn(async () => undefined);

    await expect(
      resolveThreadsAccessToken({
        account: {
          id: "acct_1",
          status: "active",
          accessTokenEncrypted: encryptSecret("old-token", key),
          expiresAt: new Date(now - 1000).toISOString(),
          createdAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
          updatedAt: new Date(now - THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS * 2).toISOString(),
          metadataJson: null
        },
        encryptionKey: key,
        now,
        persistRefreshedToken: async () => undefined,
        markReconnectRequired: reconnect
      })
    ).rejects.toBeInstanceOf(ThreadsTokenError);

    expect(reconnect).toHaveBeenCalledOnce();
  });
});
