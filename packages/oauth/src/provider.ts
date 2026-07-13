export interface OAuthTokenResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  expiresAt?: string;
  scopes?: string[];
  providerAccountId?: string;
  providerUsername?: string;
  metadata?: Record<string, unknown>;
}

export interface OAuthProvider {
  provider: string;
  buildAuthorizationUrl(input: {
    state: string;
    redirectUri: string;
    pkceChallenge?: string;
    scopes?: string[];
  }): URL;
  exchangeCode(input: {
    code: string;
    redirectUri: string;
    pkceVerifier?: string;
  }): Promise<OAuthTokenResponse>;
}

