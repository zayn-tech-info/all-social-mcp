/** Scopes requested on LinkedIn OAuth authorize and stored on connected_accounts. */
export const LINKEDIN_OAUTH_SCOPES = [
  "openid",
  "profile",
  "email",
  "w_member_social"
] as const;

export type LinkedInOAuthScope = (typeof LINKEDIN_OAUTH_SCOPES)[number];

/** Space-separated scope string for LinkedIn authorize URLs (not comma-separated). */
export const LINKEDIN_OAUTH_SCOPE_STRING = LINKEDIN_OAUTH_SCOPES.join(" ");
