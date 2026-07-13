export interface LinkedInTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  scope?: string;
}

export interface LinkedInUserInfo {
  sub: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  picture?: string;
  locale?: string;
}

export async function exchangeLinkedInAuthCode(input: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
}): Promise<LinkedInTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri
  });

  const response = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LinkedIn token exchange failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as LinkedInTokenResponse;
  if (!data.access_token) {
    throw new Error("LinkedIn token exchange returned an empty access token.");
  }
  if (typeof data.expires_in !== "number") {
    throw new Error("LinkedIn token exchange returned no expires_in.");
  }

  return data;
}

export async function fetchLinkedInUserInfo(accessToken: string): Promise<LinkedInUserInfo> {
  const response = await fetch("https://api.linkedin.com/v2/userinfo", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LinkedIn userinfo failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as LinkedInUserInfo;
  if (!data.sub) {
    throw new Error("LinkedIn userinfo response was missing sub.");
  }

  return data;
}

export async function refreshLinkedInAccessToken(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<LinkedInTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    client_secret: input.clientSecret
  });

  const response = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LinkedIn token refresh failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as LinkedInTokenResponse;
  if (!data.access_token) {
    throw new Error("LinkedIn token refresh returned an empty access token.");
  }
  if (typeof data.expires_in !== "number") {
    throw new Error("LinkedIn token refresh returned no expires_in.");
  }

  return data;
}
