/** Scopes for Instagram content publishing via Facebook Login. */
export const INSTAGRAM_OAUTH_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
  "business_management"
] as const;

export type InstagramOAuthScope = (typeof INSTAGRAM_OAUTH_SCOPES)[number];

export const INSTAGRAM_OAUTH_SCOPE_STRING = INSTAGRAM_OAUTH_SCOPES.join(",");
