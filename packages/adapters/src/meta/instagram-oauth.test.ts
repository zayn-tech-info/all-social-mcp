import { describe, expect, it, vi, afterEach } from "vitest";
import {
  fetchInstagramBusinessAccounts,
  InstagramOAuthError,
  pickInstagramConnectAccount
} from "./instagram-oauth.js";

describe("pickInstagramConnectAccount", () => {
  it("returns the only account without warning", () => {
    const result = pickInstagramConnectAccount([
      {
        igUserId: "ig1",
        username: "one",
        displayName: "One",
        avatarUrl: null,
        facebookPageId: "page1",
        facebookPageName: "Page One",
        pageAccessToken: "token1"
      }
    ]);

    expect(result.selected.igUserId).toBe("ig1");
    expect(result.connectWarning).toBeNull();
  });

  it("picks the first account and warns about others", () => {
    const result = pickInstagramConnectAccount([
      {
        igUserId: "ig1",
        username: "first",
        displayName: null,
        avatarUrl: null,
        facebookPageId: "page1",
        facebookPageName: "First Page",
        pageAccessToken: "token1"
      },
      {
        igUserId: "ig2",
        username: "second",
        displayName: null,
        avatarUrl: null,
        facebookPageId: "page2",
        facebookPageName: "Second Page",
        pageAccessToken: "token2"
      }
    ]);

    expect(result.selected.igUserId).toBe("ig1");
    expect(result.connectWarning).toMatch(/@second/);
  });

  it("throws InstagramOAuthError when no eligible accounts exist", () => {
    expect(() => pickInstagramConnectAccount([])).toThrow(InstagramOAuthError);
  });
});

describe("fetchInstagramBusinessAccounts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("follows Graph API pagination on /me/accounts", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "page1",
              name: "Page One",
              access_token: "token1",
              instagram_business_account: { id: "ig1", username: "one" }
            }
          ],
          paging: { next: "https://graph.facebook.com/v21.0/me/accounts?after=cursor1" }
        })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "page2",
              name: "Page Two",
              access_token: "token2",
              instagram_business_account: { id: "ig2", username: "two" }
            }
          ]
        })
      } as Response);

    const accounts = await fetchInstagramBusinessAccounts("user-token");

    expect(accounts).toHaveLength(2);
    expect(accounts.map((account) => account.igUserId)).toEqual(["ig1", "ig2"]);
  });

  it("skips Pages without a Page access token", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [
          {
            id: "page-no-token",
            name: "No Token Page",
            instagram_business_account: { id: "ig-skip", username: "skip" }
          },
          {
            id: "page1",
            name: "Usable Page",
            access_token: "token1",
            instagram_business_account: { id: "ig1", username: "one" }
          }
        ]
      })
    } as Response);

    const accounts = await fetchInstagramBusinessAccounts("user-token");

    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.igUserId).toBe("ig1");
  });
});
