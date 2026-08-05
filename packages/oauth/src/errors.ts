export type OAuthErrorCode =
  | "OAUTH_STATE_REQUIRED"
  | "OAUTH_CODE_REQUIRED"
  | "OAUTH_PROVIDER_ERROR"
  | "OAUTH_SESSION_NOT_FOUND"
  | "OAUTH_SESSION_EXPIRED"
  | "OAUTH_SESSION_ALREADY_USED"
  | "OAUTH_SESSION_UNBOUND"
  | "OAUTH_USER_REQUIRED"
  | "OAUTH_PROVIDER_MISMATCH"
  | "OAUTH_REDIRECT_URI_INVALID"
  | "OAUTH_TOKEN_EXCHANGE_FAILED"
  | "OAUTH_INSTAGRAM_ACCOUNT_NOT_FOUND"
  | "OAUTH_ACCOUNT_OWNED_BY_ANOTHER_USER"
  | "USER_DISABLED";

export class OAuthError extends Error {
  constructor(
    public readonly code: OAuthErrorCode,
    message: string,
    public readonly status = 400
  ) {
    super(message);
    this.name = "OAuthError";
  }
}
