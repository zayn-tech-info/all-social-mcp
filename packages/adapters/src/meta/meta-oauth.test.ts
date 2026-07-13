import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  exchangeOAuthCodeForShortLivedToken,
  exchangeShortLivedForLongLivedToken,
  refreshLongLivedToken
} from "./meta-oauth.js";

describe("meta-oauth", () => {
  let fetchMock: any;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe("exchangeOAuthCodeForShortLivedToken", () => {
    it("should successfully return access token and user id on status 200", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "short_123", user_id: 998877 })
      });

      const result = await exchangeOAuthCodeForShortLivedToken({
        clientId: "client_id_abc",
        clientSecret: "secret_xyz",
        redirectUri: "http://localhost:3333/callback",
        code: "auth_code_1122"
      });

      expect(result.access_token).toBe("short_123");
      expect(result.user_id).toBe("998877");
      expect(fetchMock).toHaveBeenCalledWith(
        "https://graph.threads.net/oauth/access_token",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining("code=auth_code_1122")
        })
      );
    });

    it("includes code_verifier when provided", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "short_123", user_id: "1" })
      });

      await exchangeOAuthCodeForShortLivedToken({
        clientId: "client_id_abc",
        clientSecret: "secret_xyz",
        redirectUri: "http://localhost:3333/callback",
        code: "auth_code_1122",
        codeVerifier: "pkce_verifier_value"
      });

      expect(fetchMock.mock.calls[0]?.[1]?.body).toContain("code_verifier=pkce_verifier_value");
    });

    it("should throw error on non-ok status responses", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => "Bad request"
      });

      await expect(
        exchangeOAuthCodeForShortLivedToken({
          clientId: "client_id_abc",
          clientSecret: "secret_xyz",
          redirectUri: "http://localhost:3333/callback",
          code: "auth_code_1122"
        })
      ).rejects.toThrow("Threads short-lived token exchange failed: 400 - Bad request");
    });
  });

  describe("exchangeShortLivedForLongLivedToken", () => {
    it("should successfully return long-lived token on status 200", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "long_999", token_type: "bearer", expires_in: 5184000 })
      });

      const result = await exchangeShortLivedForLongLivedToken({
        clientSecret: "secret_xyz",
        accessToken: "short_123"
      });

      expect(result.access_token).toBe("long_999");
      expect(result.expires_in).toBe(5184000);
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("https://graph.threads.net/access_token?grant_type=th_exchange_token"),
        expect.objectContaining({ method: "GET" })
      );
    });
  });

  describe("refreshLongLivedToken", () => {
    it("should successfully refresh long-lived token on status 200", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "long_refreshed_999", token_type: "bearer", expires_in: 5184000 })
      });

      const result = await refreshLongLivedToken({
        accessToken: "long_999"
      });

      expect(result.access_token).toBe("long_refreshed_999");
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("https://graph.threads.net/access_token?grant_type=th_refresh_token"),
        expect.objectContaining({ method: "GET" })
      );
    });
  });
});
