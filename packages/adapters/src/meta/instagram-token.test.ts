import { describe, it, expect, vi, afterEach } from "vitest";
import {
  shouldRefreshInstagramToken,
  resolveInstagramAccessToken,
  InstagramTokenError,
  INSTAGRAM_TOKEN_REFRESH_WINDOW_MS
} from "./instagram-token.js";
import { encryptSecret } from "@socialmcp/crypto";

describe("instagram-token", () => {
  const key = Buffer.alloc(32, 9);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not refresh when expiry is far away", () => {
    const now = Date.now();
    const decision = shouldRefreshInstagramToken(
      {
        expiresAt: new Date(now + INSTAGRAM_TOKEN_REFRESH_WINDOW_MS * 2).toISOString(),
        createdAt: new Date(now - 86_400_000).toISOString(),
        updatedAt: new Date(now - 86_400_000).toISOString(),
        metadataJson: null
      },
      now
    );
    expect(decision).toEqual({ refresh: false, reason: "ok" });
  });

  it("refreshes near expiry tokens via fb_exchange_token", async () => {
    const now = Date.now();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "refreshed-user-token", expires_in: 5_184_000 })
    } as Response);

    const persist = vi.fn(async () => undefined);
    const reconnect = vi.fn(async () => undefined);

    const result = await resolveInstagramAccessToken({
      account: {
        id: "acct_instagram",
        status: "active",
        accessTokenEncrypted: encryptSecret("old-user-token", key),
        expiresAt: new Date(now + 60_000).toISOString(),
        createdAt: new Date(now - 86_400_000).toISOString(),
        updatedAt: new Date(now - 86_400_000).toISOString(),
        metadataJson: JSON.stringify({
          tokenIssuedAt: new Date(now - 86_400_000).toISOString(),
          facebookPageId: "page_1"
        })
      },
      encryptionKey: key,
      clientId: "meta-client",
      clientSecret: "meta-secret",
      now,
      persistRefreshedToken: persist,
      markReconnectRequired: reconnect
    });

    expect(result.refreshed).toBe(true);
    expect(result.token).toBe("refreshed-user-token");
    expect(persist).toHaveBeenCalledOnce();
    expect(reconnect).not.toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("fb_exchange_token");
  });

  it("marks reconnect required when token is expired", async () => {
    const now = Date.now();
    const reconnect = vi.fn(async () => undefined);

    await expect(
      resolveInstagramAccessToken({
        account: {
          id: "acct_instagram",
          status: "active",
          accessTokenEncrypted: encryptSecret("old-user-token", key),
          expiresAt: new Date(now - 1000).toISOString(),
          createdAt: new Date(now - 86_400_000).toISOString(),
          updatedAt: new Date(now - 86_400_000).toISOString(),
          metadataJson: null
        },
        encryptionKey: key,
        clientId: "meta-client",
        clientSecret: "meta-secret",
        now,
        persistRefreshedToken: async () => undefined,
        markReconnectRequired: reconnect
      })
    ).rejects.toBeInstanceOf(InstagramTokenError);

    expect(reconnect).toHaveBeenCalledOnce();
  });
});
