export interface OAuthClientCredentials {
  clientId: string;
  clientSecret: string;
}

function trimEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Threads uses threads.net OAuth (separate Meta Developer app from Instagram Facebook Login). */
export function getThreadsOAuthCredentials(
  env: NodeJS.ProcessEnv = process.env
): OAuthClientCredentials | null {
  const clientId = trimEnv(env.THREADS_CLIENT_ID) ?? trimEnv(env.META_CLIENT_ID);
  const clientSecret = trimEnv(env.THREADS_CLIENT_SECRET) ?? trimEnv(env.META_CLIENT_SECRET);

  if (!clientId || !clientSecret) {
    return null;
  }

  return { clientId, clientSecret };
}

export function requireThreadsOAuthCredentials(
  env: NodeJS.ProcessEnv = process.env
): OAuthClientCredentials {
  const credentials = getThreadsOAuthCredentials(env);
  if (!credentials) {
    throw new Error(
      "THREADS_CLIENT_ID and THREADS_CLIENT_SECRET are required in environment variables (legacy fallback: META_CLIENT_ID / META_CLIENT_SECRET)."
    );
  }

  return credentials;
}

/** Instagram uses Facebook Login on graph.facebook.com (Meta Developer app, not the Threads app). */
export function getMetaOAuthCredentials(env: NodeJS.ProcessEnv = process.env): OAuthClientCredentials | null {
  const clientId = trimEnv(env.META_CLIENT_ID);
  const clientSecret = trimEnv(env.META_CLIENT_SECRET);

  if (!clientId || !clientSecret) {
    return null;
  }

  return { clientId, clientSecret };
}

export function requireMetaOAuthCredentials(
  env: NodeJS.ProcessEnv = process.env
): OAuthClientCredentials {
  const credentials = getMetaOAuthCredentials(env);
  if (!credentials) {
    throw new Error("META_CLIENT_ID and META_CLIENT_SECRET are required in environment variables.");
  }

  return credentials;
}

export function getThreadsRedirectUri(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return trimEnv(env.THREADS_REDIRECT_URI) ?? trimEnv(env.META_REDIRECT_URI);
}

export function getInstagramRedirectUri(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return trimEnv(env.INSTAGRAM_REDIRECT_URI);
}
