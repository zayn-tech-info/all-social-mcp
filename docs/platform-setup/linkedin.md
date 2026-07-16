# LinkedIn Personal Setup

**Status:** Spec 0003 complete (2026-07-15) — self-serve publish + engage available

**Last verified:** 2026-07-15

LinkedIn Personal is SocialMCP’s second connector. **Shipped:** connect, validate, publish (text / ARTICLE / one image or video), schedule via worker, comment, and like — all on **self-serve** Sign In with LinkedIn (OIDC) + Share on LinkedIn (`w_member_social`). Capability status is **`available`**.

### Product expectation

This connector is a **publish + engage assistant**, not a full LinkedIn account manager. There is no list/read/live status/delete/insights (`r_member_social` is closed/restricted). Company Pages and Community Management are out of scope. Do not claim Threads-level management on LinkedIn.

### What works today
- `connect_account` / CLI connect `linkedin_personal`
- `validate_post`, `publish_now`, `schedule_post` + worker
- Publish options: `visibility` (`PUBLIC`|`CONNECTIONS`), `articleTitle`/`articleDescription`, `mediaTitle`/`mediaDescription`
- `reply_to_comment` (comment as member) and `react_to_post` (like)
- `get_post_status` from local `publish_logs` only

### Not available (restricted / partner)
- List or fetch own posts live
- Delete, insights, mentions, webhooks
- Company Page posting
- Marketing `/rest/posts` (Community Management)

### Quick start (Node 22 wrappers)

```bash
pnpm node:check
pnpm dev:api
pnpm dev:cli -- connect linkedin_personal
pnpm smoke:linkedin-publish-dry
pnpm smoke:linkedin-publish   # live text — uses unique timestamp by default
# optional media:
# SMOKE_MEDIA_URL=https://example.com/photo.jpg SMOKE_TEXT="Caption" pnpm smoke:linkedin-publish
pnpm dev:worker   # for due scheduled_posts
```

### Verification verdict

**Yes — personal posting is officially supported via self-serve products** (no Marketing Partner approval required for text/URL/image shares).

| Area | Verified finding |
|------|------------------|
| OAuth | 3-legged Authorization Code Flow |
| Self-serve products | **Share on LinkedIn** + **Sign In with LinkedIn using OpenID Connect** |
| Publish scope | `w_member_social` |
| Identity scopes | `openid` `profile` `email` (person id via userinfo) |
| Publish API (MVP) | `POST https://api.linkedin.com/v2/ugcPosts` |
| Read own posts | `r_member_social` is **restricted** — not in MVP |
| Company Pages | Separate product/scopes — **not** this connector |

---

## Official Docs Verified

- [Authorization Code Flow (3-legged OAuth)](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow) (updated 2025-11-17)
- [Getting Access to LinkedIn APIs](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access) (updated 2025-06-26)
- [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) (updated 2025-02-05)
- [Sign In with LinkedIn using OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) (updated 2025-02-05)
- [Programmatic Refresh Tokens](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens) (updated 2025-05-31) — **MDP partners**
- [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-05) (Marketing / Community Management; replaces ugcPosts for that surface)
- [LinkedIn Developer Portal](https://www.linkedin.com/developers/)

Verification status:

```text
Verified 2026-07-10 from official Microsoft Learn docs above.
MVP publish path: Share on LinkedIn (ugcPosts) + OpenID Connect.
Do not implement Company Pages or Marketing Posts API in Phase 7 MVP.
```

---

## Required Environment Variables

```env
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_REDIRECT_URI=https://localhost:3333/oauth/linkedin/callback
TOKEN_ENCRYPTION_KEY=base64-encoded-32-byte-key
SSL_KEY_PATH=./localhost-key.pem
SSL_CERT_PATH=./localhost.pem
```

Notes:

- LinkedIn docs require **absolute HTTPS** redirect URLs registered on the app (same local HTTPS pattern as Threads).
- `LINKEDIN_REDIRECT_URI` must match a Redirect URL on the app’s Auth tab exactly.

---

## 1. Developer App Setup

1. Create an app in the [LinkedIn Developer Portal](https://www.linkedin.com/developers/).
2. Under **Products**, request / enable:
   - **Sign In with LinkedIn using OpenID Connect** → scopes `openid`, `profile`, `email`
   - **Share on LinkedIn** → scope `w_member_social`
3. Under **Auth**, add redirect URL: `https://localhost:3333/oauth/linkedin/callback` (or your chosen HTTPS callback).
4. Copy **Client ID** and **Client Secret** into `.env`.
5. Confirm Auth tab lists the scopes above after products are approved (self-serve for these open permissions).

### Account requirements

```text
Eligible: any LinkedIn member who can authorize the app
Member auth: 3-legged OAuth consent for requested scopes
Production: open permissions above are self-serve (no special partner program)
Media: images/videos require registerUpload + binary upload before share (see §4)
Not in MVP: r_member_social (restricted), organization/page posting
```

---

## 2. OAuth Flow & Token Management

### A. Authorization URL

- **Endpoint:** `GET https://www.linkedin.com/oauth/v2/authorization`
- **Parameters:**
  - `response_type=code`
  - `client_id` — `LINKEDIN_CLIENT_ID`
  - `redirect_uri` — must match Auth tab
  - `state` — CSRF
  - `scope` — **space-delimited** (URL-encoded), e.g.  
    `openid profile email w_member_social`

Sample:

```text
https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id={CLIENT_ID}&redirect_uri={ENCODED_REDIRECT}&state={STATE}&scope=openid%20profile%20email%20w_member_social
```

Authorization codes expire in **30 minutes**.

### B. Access token exchange

- **Endpoint:** `POST https://www.linkedin.com/oauth/v2/accessToken`
- **Content-Type:** `application/x-www-form-urlencoded`
- **Body:** `grant_type=authorization_code&code=...&client_id=...&client_secret=...&redirect_uri=...`

Successful response includes:

| Field | Notes |
|-------|--------|
| `access_token` | ~500+ chars; plan for ≥1000 |
| `expires_in` | Access token TTL — docs: **60 days** typical |
| `refresh_token` | Present when app is eligible for programmatic refresh |
| `refresh_token_expires_in` | Often ~1 year when refresh is available |
| `scope` | Granted scopes |

### C. Refresh behavior

| Path | Who | Behavior |
|------|-----|----------|
| **Programmatic refresh** | Marketing Developer Platform (MDP) partners | `POST .../accessToken` with `grant_type=refresh_token` |
| **Re-authorization** | Default / consumer apps | Run authorize again; consent screen bypassed if member still logged in and token not expired |

**SocialMCP plan:** store `refresh_token` when returned; if refresh fails or is absent, mark `reconnect_required` and use `connect_account` again.

### D. Authenticated API calls

```http
Authorization: Bearer {access_token}
```

For Share on LinkedIn ugcPosts also send:

```http
X-Restli-Protocol-Version: 2.0.0
```

---

## 3. API Scopes (MVP)

| Scope | Product | Purpose |
|-------|---------|---------|
| `openid` | Sign In with LinkedIn (OIDC) | OIDC / id token |
| `profile` | Sign In with LinkedIn (OIDC) | Lite profile (name, picture, id) |
| `email` | Sign In with LinkedIn (OIDC) | Primary email (optional in userinfo) |
| `w_member_social` | Share on LinkedIn | Create posts / comments / likes as the member |

**Not for MVP (restricted / different product):**

| Scope | Why deferred |
|-------|----------------|
| `r_member_social` | Restricted; required to **list/retrieve** member posts via Posts API |
| `w_organization_social` / `r_organization_social` | Company Pages — separate connector |

---

## 4. Publishing (Share on LinkedIn / ugcPosts)

### Endpoint

```http
POST https://api.linkedin.com/v2/ugcPosts
X-Restli-Protocol-Version: 2.0.0
Authorization: Bearer {token}
Content-Type: application/json
```

Success: **201 Created**; post id in `X-RestLi-Id` header.

### Resolve author Person URN

1. `GET https://api.linkedin.com/v2/userinfo` with Bearer token  
2. Read `sub`  
3. Author = `urn:li:person:{sub}`

### Text share

```json
{
  "author": "urn:li:person:{sub}",
  "lifecycleState": "PUBLISHED",
  "specificContent": {
    "com.linkedin.ugc.ShareContent": {
      "shareCommentary": { "text": "Hello from SocialMCP" },
      "shareMediaCategory": "NONE"
    }
  },
  "visibility": {
    "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"
  }
}
```

Visibility: `PUBLIC` or `CONNECTIONS`.

### Article / URL share

- `shareMediaCategory`: `ARTICLE`
- `media[].originalUrl` (+ optional title/description)
- LinkedIn may use Open Graph for preview when title/description omitted (community reports; prefer setting title/description when known)

### Image / video share

1. `POST https://api.linkedin.com/v2/assets?action=registerUpload` with recipe `feedshare-image` or `feedshare-video` and `owner` = person URN  
2. Binary `PUT` to returned `uploadUrl` (with Bearer token)  
3. Create ugcPost with `shareMediaCategory` `IMAGE` or `VIDEO` and `media[].media` = asset URN  

**SocialMCP:** one public HTTPS `options.mediaUrls` item + caption `text`. LinkedInAdapter fetches the URL, uploads, then publishes. Do not combine `link` + media.

**SocialMCP adapter:** `LinkedInAdapter` — text (`NONE`), link (`ARTICLE`), image/video (`IMAGE`/`VIDEO`). Max commentary length: **3000**. Max media items: **1**.

**SocialMCP MCP:** `validate_post` / `publish_now` (dryRun + confirm) wired for `linkedin_personal`.

**SocialMCP worker:** Due `scheduled_posts` with `platform === linkedin_personal` publish via `LinkedInAdapter`.

### Rate limits (Share on LinkedIn docs)

| Throttle | Daily limit (UTC) |
|----------|-------------------|
| Member | **150** requests |
| Application | **100,000** requests |

OIDC userinfo docs separately list member **500**/day for that product surface.

---

## 5. Posts API vs ugcPosts (important)

| Surface | Base URL | Headers | Access |
|---------|----------|---------|--------|
| **Share on LinkedIn (MVP)** | `https://api.linkedin.com/v2/ugcPosts` | `X-Restli-Protocol-Version: 2.0.0` | Self-serve + `w_member_social` |
| **Posts API (Marketing)** | `https://api.linkedin.com/rest/posts` | + `Linkedin-Version: YYYYMM` | Community Management / partner; ugcPosts migration target |

Phase 7 MVP implements **ugcPosts** per the consumer Share on LinkedIn guide. Revisit Posts API only if product access expands.

---

## 6. Status / read support

| Capability | Officially available for self-serve MVP? |
|------------|------------------------------------------|
| Create post | Yes (`w_member_social`) |
| Get/list member posts | **No** without `r_member_social` (restricted) |
| Native schedule | Not part of Share on LinkedIn guide — use SocialMCP worker |
| Delete / insights | Not documented on Share on LinkedIn self-serve path |

**SocialMCP `get_post_status` for LinkedIn:** rely on local `publish_logs` / schedule rows unless/until restricted read scopes are approved.

---

## 7. MVP Behavior (implemented)

```text
connect_account for linkedin_personal (OIDC + w_member_social)
list_connected_accounts
validate_post (text / link / one HTTPS image or video + caption)
publish_now dryRun + confirm: true → ugcPosts
schedule_post via SocialMCP worker
get_post_status from local logs (no live post fetch in MVP)
```

Company Pages are **not** part of this connector.

---

## 8. Implementation notes for SocialMCP

- Platform id in shared package: `linkedin_personal`
- Reuse encrypted token storage + `publish_logs` patterns from Threads
- High-impact publish: `requireDryRunOrConfirmation`
- Prefer HTTPS localhost callback (already used for Meta)
- Scope string is **spaces**, not commas (unlike Threads)
- Do not request `r_member_social` until product access is confirmed

---

## Test Checklist

Before marking LinkedIn Personal done:

```text
[x] Official docs verified and linked
[x] Last verified date updated
[x] OAuth mocked integration test
[x] validatePost tests
[x] dryRun publish test
[x] confirm: true publish guard test
[x] auth failure test (401 → AUTH_ERROR)
[x] rate limit test (429 → RATE_LIMITED)
[x] image/video validate + mocked publish tests
[x] opt-in live text smoke (Step 7)
[x] smoke:linkedin-publish-dry / smoke:linkedin-publish scripts
```

### Opt-in live smoke

```bash
pnpm smoke:linkedin-publish-dry
pnpm smoke:linkedin-publish
# optional:
SMOKE_MEDIA_URL=https://example.com/photo.jpg SMOKE_TEXT="Caption" pnpm smoke:linkedin-publish
```

---

## Troubleshooting

| Symptom | Likely cause |
|---------|----------------|
| Redirect_uri doesn’t match | Auth tab URL ≠ `LINKEDIN_REDIRECT_URI` (must be absolute HTTPS) |
| Invalid scope | Product not enabled; scopes not on Auth tab |
| 403 ACCESS_DENIED | Missing `w_member_social` or member denied consent |
| No refresh_token | Expected for many consumer apps — use reconnect / silent re-auth |
| Cannot list posts | Need restricted `r_member_social` — out of MVP |
| 429 | Member daily throttle (150 Share requests) |

---

## Out of scope (Phase 7)

- LinkedIn Company Pages
- Marketing Posts API (`/rest/posts`) as primary path
- `r_member_social` read/list
- Webhooks
- Mentions / analytics products
