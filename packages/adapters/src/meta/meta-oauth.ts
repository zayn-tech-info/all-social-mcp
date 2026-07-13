export interface ThreadsShortLivedTokenResponse {
  access_token: string;
  user_id: string;
}

export interface ThreadsLongLivedTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export async function exchangeOAuthCodeForShortLivedToken(input: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier?: string;
}): Promise<ThreadsShortLivedTokenResponse> {
  const body = new URLSearchParams({
    client_id: input.clientId,
    client_secret: input.clientSecret,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
    code: input.code
  });

  if (input.codeVerifier) {
    body.set("code_verifier", input.codeVerifier);
  }

  const response = await fetch("https://graph.threads.net/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Threads short-lived token exchange failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as ThreadsShortLivedTokenResponse;
  
  if (!data.access_token) {
    throw new Error("Threads short-lived token exchange returned an empty access token.");
  }

  // Ensure user_id is converted to string to be safe
  if (data.user_id) {
    data.user_id = String(data.user_id);
  }

  return data;
}

export async function exchangeShortLivedForLongLivedToken(input: {
  clientSecret: string;
  accessToken: string;
}): Promise<ThreadsLongLivedTokenResponse> {
  const params = new URLSearchParams({
    grant_type: "th_exchange_token",
    client_secret: input.clientSecret,
    access_token: input.accessToken
  });

  const response = await fetch(`https://graph.threads.net/access_token?${params.toString()}`, {
    method: "GET"
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Threads long-lived token exchange failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as ThreadsLongLivedTokenResponse;
  
  if (!data.access_token) {
    throw new Error("Threads long-lived token exchange returned an empty access token.");
  }

  return data;
}

export async function refreshLongLivedToken(input: {
  accessToken: string;
}): Promise<ThreadsLongLivedTokenResponse> {
  const params = new URLSearchParams({
    grant_type: "th_refresh_token",
    access_token: input.accessToken
  });

  const response = await fetch(`https://graph.threads.net/access_token?${params.toString()}`, {
    method: "GET"
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Threads long-lived token refresh failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as ThreadsLongLivedTokenResponse;

  if (!data.access_token) {
    throw new Error("Threads long-lived token refresh returned an empty access token.");
  }

  return data;
}
