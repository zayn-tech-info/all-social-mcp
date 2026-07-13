import { describe, expect, it } from "vitest";
import { LINKEDIN_OAUTH_SCOPES, LINKEDIN_OAUTH_SCOPE_STRING } from "./linkedin-scopes.js";

describe("LINKEDIN_OAUTH_SCOPE_STRING", () => {
  it("joins scopes with spaces (LinkedIn authorize format)", () => {
    expect(LINKEDIN_OAUTH_SCOPE_STRING).toBe("openid profile email w_member_social");
    expect(LINKEDIN_OAUTH_SCOPE_STRING).not.toContain(",");
    expect(LINKEDIN_OAUTH_SCOPES).toEqual(["openid", "profile", "email", "w_member_social"]);
  });
});
