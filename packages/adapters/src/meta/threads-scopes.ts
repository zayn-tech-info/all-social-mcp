/** Scopes requested on Threads OAuth authorize and stored on connected_accounts. */
export const THREADS_OAUTH_SCOPES = [
  "threads_basic",
  "threads_content_publish",
  "threads_read_replies",
  "threads_manage_replies",
  "threads_manage_mentions",
  "threads_manage_insights",
  "threads_delete",
  "threads_profile_discovery",
  "threads_keyword_search"
] as const;

export type ThreadsOAuthScope = (typeof THREADS_OAUTH_SCOPES)[number];

/** Comma-separated scope string for authorize URLs and DB persistence. */
export const THREADS_OAUTH_SCOPE_STRING = THREADS_OAUTH_SCOPES.join(",");
