import { INSTAGRAM_OAUTH_SCOPE_STRING } from "./instagram-scopes.js";
import { FACEBOOK_GRAPH_API_VERSION } from "./instagram-graph-version.js";

export interface FacebookTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
}

export interface InstagramBusinessAccount {
  igUserId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  facebookPageId: string;
  facebookPageName: string | null;
  pageAccessToken: string | null;
}

export { FACEBOOK_GRAPH_API_VERSION };

const PAGE_ACCOUNT_FIELDS =
  "id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}";

type RawPageRow = {
  id?: string;
  name?: string;
  access_token?: string;
  instagram_business_account?: {
    id?: string;
    username?: string;
    name?: string;
    profile_picture_url?: string;
  };
};

type PagedPageResponse = {
  data?: RawPageRow[];
  paging?: { next?: string };
};

export class InstagramOAuthError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "InstagramOAuthError";
    this.code = code;
  }
}

function mapPageRows(rows: RawPageRow[]): InstagramBusinessAccount[] {
  const accounts: InstagramBusinessAccount[] = [];

  for (const page of rows) {
    const ig = page.instagram_business_account;
    if (!ig?.id || !page.id || !page.access_token) {
      continue;
    }

    accounts.push({
      igUserId: String(ig.id),
      username: ig.username ?? null,
      displayName: ig.name ?? page.name ?? null,
      avatarUrl:
        typeof ig.profile_picture_url === "string" &&
        ig.profile_picture_url.startsWith("https://")
          ? ig.profile_picture_url
          : null,
      facebookPageId: String(page.id),
      facebookPageName: page.name ?? null,
      pageAccessToken: page.access_token
    });
  }

  return accounts;
}

async function fetchPageRows(
  path: "/me/accounts" | "/me/assigned_pages",
  accessToken: string
): Promise<RawPageRow[]> {
  const params = new URLSearchParams({
    fields: PAGE_ACCOUNT_FIELDS,
    access_token: accessToken
  });

  const rows: RawPageRow[] = [];
  let nextUrl: string | null =
    `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}${path}?${params.toString()}`;

  while (nextUrl) {
    const response = await fetch(nextUrl, { method: "GET" });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Facebook pages lookup failed (${path}): ${response.status} - ${errorText}`);
    }

    const body = (await response.json()) as PagedPageResponse;
    rows.push(...(body.data ?? []));
    nextUrl = body.paging?.next ?? null;
  }

  return rows;
}

export async function exchangeFacebookAuthCode(input: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
}): Promise<FacebookTokenResponse> {
  const params = new URLSearchParams({
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
    code: input.code
  });

  const response = await fetch(
    `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/oauth/access_token?${params.toString()}`,
    { method: "GET" }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Facebook short-lived token exchange failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as FacebookTokenResponse;
  if (!data.access_token) {
    throw new Error("Facebook short-lived token exchange returned an empty access token.");
  }

  return data;
}

export async function exchangeFacebookShortLivedForLongLived(input: {
  clientId: string;
  clientSecret: string;
  accessToken: string;
}): Promise<FacebookTokenResponse> {
  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: input.clientId,
    client_secret: input.clientSecret,
    fb_exchange_token: input.accessToken
  });

  const response = await fetch(
    `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/oauth/access_token?${params.toString()}`,
    { method: "GET" }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Facebook long-lived token exchange failed: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as FacebookTokenResponse;
  if (!data.access_token) {
    throw new Error("Facebook long-lived token exchange returned an empty access token.");
  }

  return data;
}

export async function fetchInstagramBusinessAccounts(accessToken: string): Promise<InstagramBusinessAccount[]> {
  const pages = await fetchPageRows("/me/accounts", accessToken);
  return mapPageRows(pages);
}

export async function fetchInstagramBusinessAccountsAssigned(
  accessToken: string
): Promise<InstagramBusinessAccount[]> {
  const pages = await fetchPageRows("/me/assigned_pages", accessToken);
  return mapPageRows(pages);
}

export async function resolveInstagramPageAccessToken(
  userAccessToken: string,
  facebookPageId: string
): Promise<string> {
  let accounts = await fetchInstagramBusinessAccounts(userAccessToken);
  let match = accounts.find((account) => account.facebookPageId === facebookPageId);

  if (!match) {
    accounts = await fetchInstagramBusinessAccountsAssigned(userAccessToken);
    match = accounts.find((account) => account.facebookPageId === facebookPageId);
  }

  if (!match?.pageAccessToken) {
    throw new Error(
      `No Page access token found for facebookPageId ${facebookPageId}. Reconnect the Instagram account.`
    );
  }

  return match.pageAccessToken;
}

export function pickInstagramConnectAccount(accounts: InstagramBusinessAccount[]): {
  selected: InstagramBusinessAccount;
  connectWarning: string | null;
} {
  if (accounts.length === 0) {
    throw new InstagramOAuthError(
      "INSTAGRAM_ACCOUNT_NOT_FOUND",
      "No Facebook Page with a linked instagram_business_account was found for this user."
    );
  }

  const selected = accounts[0]!;
  if (accounts.length === 1) {
    return { selected, connectWarning: null };
  }

  const skipped = accounts
    .slice(1)
    .map((account) => {
      const label = account.username ? `@${account.username}` : account.facebookPageName ?? account.igUserId;
      return label;
    })
    .join(", ");

  return {
    selected,
    connectWarning: `Additional Instagram accounts were not connected: ${skipped}`
  };
}

export function buildFacebookLoginAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  scope?: string;
}): string {
  const scope = input.scope ?? INSTAGRAM_OAUTH_SCOPE_STRING;
  return (
    `https://www.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/dialog/oauth` +
    `?client_id=${encodeURIComponent(input.clientId)}` +
    `&redirect_uri=${encodeURIComponent(input.redirectUri)}` +
    `&scope=${encodeURIComponent(scope)}` +
    `&response_type=code` +
    `&state=${encodeURIComponent(input.state)}`
  );
}
