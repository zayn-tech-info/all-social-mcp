import { redactSecrets } from "@socialmcp/crypto";
import { OAuthError } from "./errors.js";

export interface OAuthCallbackQuery {
  state?: string;
  code?: string;
  error?: string;
  error_description?: string;
}

export interface OAuthCallbackConsumer {
  consume(input: { provider: string; state: string }): Promise<{
    id: string;
    provider: string;
    platform: string;
    pkceVerifier: string | null;
    redirectUri: string;
    userId: string;
  }>;
}

export async function handleOAuthCallback(input: {
  provider: string;
  query: OAuthCallbackQuery;
  sessions: OAuthCallbackConsumer;
}) {
  if (input.query.error) {
    throw new OAuthError(
      "OAUTH_PROVIDER_ERROR",
      JSON.stringify(redactSecrets({ error: input.query.error, error_description: input.query.error_description }))
    );
  }

  if (!input.query.state) {
    throw new OAuthError("OAUTH_STATE_REQUIRED", "OAuth callback is missing state.");
  }

  if (!input.query.code) {
    throw new OAuthError("OAUTH_CODE_REQUIRED", "OAuth callback is missing authorization code.");
  }

  const session = await input.sessions.consume({
    provider: input.provider,
    state: input.query.state
  });

  return {
    status: "oauth_callback_received" as const,
    provider: input.provider,
    platform: session.platform,
    sessionId: session.id,
    pkceVerifier: session.pkceVerifier,
    redirectUri: session.redirectUri,
    userId: session.userId,
    code: input.query.code
  };
}

