import { OAuthError } from "./errors.js";
import { getInstagramRedirectUri, getThreadsRedirectUri } from "./platform-env.js";

export function getCallbackBaseUrl(env: NodeJS.ProcessEnv = process.env) {
  return env.SOCIALMCP_CALLBACK_BASE_URL ?? "http://localhost:3333";
}

export function expectedCallbackUri(provider: string, env: NodeJS.ProcessEnv = process.env) {
  if (provider === "meta") {
    const threadsRedirect = getThreadsRedirectUri(env);
    if (threadsRedirect) {
      return threadsRedirect;
    }
  }

  if (provider === "instagram") {
    const instagramRedirect = getInstagramRedirectUri(env);
    if (instagramRedirect) {
      return instagramRedirect;
    }
  }

  if (provider === "linkedin" && env.LINKEDIN_REDIRECT_URI?.trim()) {
    return env.LINKEDIN_REDIRECT_URI.trim();
  }

  const base = getCallbackBaseUrl(env).replace(/\/+$/, "");
  return `${base}/oauth/${provider}/callback`;
}

export function validateRedirectUri(provider: string, redirectUri: string, env: NodeJS.ProcessEnv = process.env) {
  let actual: URL;
  let expected: URL;

  try {
    actual = new URL(redirectUri);
    expected = new URL(expectedCallbackUri(provider, env));
  } catch {
    throw new OAuthError("OAUTH_REDIRECT_URI_INVALID", "OAuth redirect URI is invalid.");
  }

  if (actual.toString() !== expected.toString()) {
    throw new OAuthError("OAUTH_REDIRECT_URI_INVALID", "OAuth redirect URI does not match configured callback URI.");
  }

  return actual.toString();
}

