import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  exchangeLinkedInAuthCode,
  fetchLinkedInUserInfo,
  refreshLinkedInAccessToken
} from "./linkedin-oauth.js";

describe("linkedin-oauth", () => {
  let fetchMock: any;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it("exchanges auth code for access token", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        access_token: "li_access",
        expires_in: 5184000,
        refresh_token: "li_refresh",
        refresh_token_expires_in: 31536000,
        scope: "openid,profile,email,w_member_social"
      })
    });

    const result = await exchangeLinkedInAuthCode({
      clientId: "cid",
      clientSecret: "secret",
      redirectUri: "https://localhost:3333/oauth/linkedin/callback",
      code: "auth_code"
    });

    expect(result.access_token).toBe("li_access");
    expect(result.refresh_token).toBe("li_refresh");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://www.linkedin.com/oauth/v2/accessToken",
      expect.objectContaining({ method: "POST" })
    );
    expect(String(fetchMock.mock.calls[0]?.[1]?.body)).toContain("grant_type=authorization_code");
  });

  it("throws on failed token exchange", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => "bad code"
    });

    await expect(
      exchangeLinkedInAuthCode({
        clientId: "cid",
        clientSecret: "secret",
        redirectUri: "https://localhost:3333/oauth/linkedin/callback",
        code: "bad"
      })
    ).rejects.toThrow("LinkedIn token exchange failed: 400");
  });

  it("fetches userinfo sub", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ sub: "abc123", name: "Ada Lovelace", email: "ada@example.com" })
    });

    const result = await fetchLinkedInUserInfo("li_access");
    expect(result.sub).toBe("abc123");
    expect(result.name).toBe("Ada Lovelace");
  });

  it("refreshes access token when refresh_token is available", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        access_token: "li_access_new",
        expires_in: 5184000,
        refresh_token: "li_refresh"
      })
    });

    const result = await refreshLinkedInAccessToken({
      clientId: "cid",
      clientSecret: "secret",
      refreshToken: "li_refresh"
    });

    expect(result.access_token).toBe("li_access_new");
    expect(String(fetchMock.mock.calls[0]?.[1]?.body)).toContain("grant_type=refresh_token");
  });
});
