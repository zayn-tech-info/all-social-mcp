# Instagram Setup

**Status:** Available (full Graph Content Publishing + management) — Specs [0001](../specs/0001-instagram-publish-adapter.md) (image Tracer Bullet), [0004](../specs/0004-instagram-full-graph.md) (full expansion) Accepted

**Last verified:** 2026-07-15 (unit/MCP mocked Graph; prior live connect/publish 2026-07-13)

Instagram is the third SocialMCP connector (after Threads and LinkedIn Personal). Agents can connect a Business/Creator account via **Facebook Login** (`META_*` — separate Meta app from Threads), then publish IMAGE / VIDEO / REELS / CAROUSEL / STORIES, manage comments, read insights/limits, and ingest webhooks.

### Product expectation

Publish and light management surface for SaaS agents (not DMs, shopping, or Facebook Pages as a publisher). **Instagram cannot publish text-only posts** — every post needs media. Stay on Facebook Login; do not mix `THREADS_*` credentials.

### What works today

- CLI: `bash ./scripts/with-node22.sh pnpm --filter @socialmcp/cli dev connect instagram`
- MCP publish: `connect_account`, `validate_post`, `publish_now`, `schedule_post`
- MCP manage: `list_posts`, `get_post`, `fetch_comments`, `reply_to_comment`, `hide_comment`, `delete_post`, `get_analytics`, `get_platform_limits` with `platform: "instagram"`
- `get_post_status` live Graph lookup when a platform media id exists
- Webhooks: `GET/POST /webhooks/instagram` → `platform_webhook_events` (`INSTAGRAM_WEBHOOK_VERIFY_TOKEN`)
- Worker: `pnpm dev:worker` publishes due rows and marks unprocessed webhook events
- Options: `mediaType` (`IMAGE`|`VIDEO`|`REELS`), `instagramProduct` (`FEED`|`STORIES`), `mediaUrls` (carousel ≤10)
- Verified historically against **@zayntechinfo** / Page **Zayn Tech** (see [Step 1 results](../plans/instagram_step1_results.md))

### Out of scope

- Instagram Messaging/DMs, Shopping/product tags, hashtag/public discovery
- Facebook Pages publisher (scope feature #18)
- Instagram Login / `instagram_business_*` scopes

---

## Official Docs Verified

- [Instagram Platform Content Publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing) (updated Jun 30, 2026)
- [IG User Media — creating containers](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media#creating)
- [IG User Media Publish](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media_publish)
- [Facebook Login for Business](https://developers.facebook.com/docs/facebook-login/facebook-login-for-business)
- [Long-lived access tokens (`fb_exchange_token`)](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived)

Verification status:

```text
Verified 2026-07-13 via Step 1 smoke + live SocialMCP connect/publish/worker (Graph API v21.0).
Full Graph expansion covered by unit tests (2026-07-15) per spec 0004.
Login path: Facebook Login on graph.facebook.com (Instagram Meta Developer app).
Threads uses a separate Meta Developer app (THREADS_* credentials).
```

---

## Required Environment Variables

Instagram and Threads use **separate Meta Developer apps**. Do not mix credentials.

```env
# Instagram (Facebook Login)
META_CLIENT_ID=your-instagram-meta-app-client-id
META_CLIENT_SECRET=your-instagram-meta-app-client-secret
INSTAGRAM_REDIRECT_URI=https://localhost:3333/oauth/instagram/callback
INSTAGRAM_GRAPH_API_VERSION=v21.0
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=your-verify-token
```

Notes:

- `INSTAGRAM_REDIRECT_URI` must match **Valid OAuth Redirect URIs** under Facebook Login in the **Instagram** Meta app dashboard exactly.
- Use **HTTPS** for the Instagram callback (`https://localhost:3333/...`), same local TLS pattern as LinkedIn.
- `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` must match the verify token configured in the Meta app Instagram webhook subscription. HMAC uses `META_CLIENT_SECRET`.
- Step 1 smoke-test-only vars (do not commit tokens): `INSTAGRAM_SMOKE_TEST_TOKEN`, `INSTAGRAM_PAGE_ID`, `INSTAGRAM_SMOKE_IMAGE_URL` — see [Smoke test](#smoke-test-step-1).

---

## 1. Meta Developer App Setup (Instagram app)

Create or use a Meta Developer app dedicated to Instagram / Facebook Login. **Do not reuse the Threads app credentials in `META_*`.**

1. Open [Meta for Developers](https://developers.facebook.com/) → your Instagram Meta app.
2. **Add product → Instagram** (Instagram Graph API).
3. **Add product → Facebook Login** (if not already present).
4. Under **Facebook Login → Settings**, add Valid OAuth Redirect URI:
   ```
   https://localhost:3333/oauth/instagram/callback
   ```
5. Under **App settings → Basic**, confirm App ID and App Secret match `META_CLIENT_ID` / `META_CLIENT_SECRET`.
6. Add yourself and dev testers under **App roles** (Administrator / Developer / Tester).
7. Under **App Review → Permissions and Features**, ensure development access to required scopes (see §2).
8. If Facebook Login shows **Feature Unavailable**, add app use cases: **Manage messaging & content on Instagram** and **Manage everything on your Page**.

---

## 2. Account Prerequisites

Before connect or smoke test:

| Requirement | Why |
|---------------|-----|
| Instagram **Professional** account (Business or Creator) | Personal accounts cannot use Content Publishing API |
| IG linked to a **Facebook Page** you admin | OAuth resolves `instagram_business_account` via Page |
| **Page Publishing Authorization (PPA)** complete if prompted | Publish fails until PPA is done in Meta Business Suite |
| Page role in Business Manager | `/me/accounts` may return empty without `business_management` scope |

Link IG to Page: Facebook → Page settings → **Linked accounts**, or Meta Business Suite.

---

## 3. OAuth Flow & Token Management

Instagram uses **Facebook Login for Business** on `graph.facebook.com` — **not** `threads.net` OAuth.

> **Not wired in SocialMCP yet** (Step 4). Documented here for implementers and App Review.

### A. Authorization URL (Step 1)

Redirect the user to Facebook Login:

- **Endpoint:** `GET https://www.facebook.com/v21.0/dialog/oauth`
- **Parameters:**
  - `client_id` — `META_CLIENT_ID`
  - `redirect_uri` — `INSTAGRAM_REDIRECT_URI`
  - `scope` — comma-separated (see §4):  
    `instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement,business_management`
  - `response_type` — `code`
  - `state` — CSRF/session state

### B. Short-Lived Access Token Exchange (Step 2)

Exchange the authorization code:

- **Endpoint:** `GET https://graph.facebook.com/v21.0/oauth/access_token`
- **Parameters:**
  - `client_id`, `client_secret`, `redirect_uri`, `code`

Draft helper: [`packages/adapters/src/meta/instagram-oauth.ts`](../../packages/adapters/src/meta/instagram-oauth.ts) → `exchangeFacebookAuthCode`.

### C. Long-Lived Token Exchange (Step 3)

Exchange short-lived for long-lived user token (~60 days):

- **Endpoint:** `GET https://graph.facebook.com/v21.0/oauth/access_token`
- **Parameters:**
  - `grant_type` — `fb_exchange_token`
  - `client_id`, `client_secret`
  - `fb_exchange_token` — short-lived token

Draft helper: `exchangeFacebookShortLivedForLongLived`.

### D. Token Refresh

Refresh an active long-lived token before expiry:

- **Endpoint:** `GET https://graph.facebook.com/v21.0/oauth/access_token`
- **Parameters:**
  - `grant_type` — `fb_exchange_token`
  - `client_id`, `client_secret`
  - `fb_exchange_token` — current long-lived token

Expired tokens require re-authorization.

---

## 4. API Scopes & Permissions

### Required (publish + management)

| Scope | Purpose |
|-------|---------|
| `instagram_basic` | IG account metadata |
| `instagram_content_publish` | Create containers and publish |
| `instagram_manage_comments` | List/reply/hide/delete comments |
| `instagram_manage_insights` | Media and account insights |
| `pages_show_list` | List Facebook Pages for the user |
| `pages_read_engagement` | Page access required for IG publish path |
| `business_management` | **Required** when Page is Business Manager–managed; without it `/me/accounts` often returns `{ "data": [] }` |

OAuth scope string (comma-separated; see `INSTAGRAM_OAUTH_SCOPE_STRING`):

```text
instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_insights,pages_show_list,pages_read_engagement,business_management
```

**Reconnect required** for accounts connected before comments/insights scopes were added.

### Still out of scope

- `instagram_manage_messages` (DMs)

For local dev, **Standard Access** plus app tester role is usually enough. SaaS serving many businesses needs **Advanced Access** and App Review.

---

## 5. Account Resolution & Token Strategy

After OAuth, resolve the IG business account and Page access token.

### Primary lookup

```http
GET /me/accounts?fields=id,name,access_token,instagram_business_account{id,username,name}
```

Store:

- `platformAccountId` → `instagram_business_account.id` (IG User ID)
- `facebookPageId` → Page `id`
- `username` → IG handle
- Page `access_token` → use for `media` and `media_publish` calls

### Fallbacks (if `/me/accounts` is empty)

1. `GET /me/assigned_pages?fields=id,name,access_token,instagram_business_account{id,username,name}`
2. `GET /{page-id}?fields=...` with known Page ID (`INSTAGRAM_PAGE_ID` in smoke script)

### Graph API Explorer: do not use Page Token dropdown

The **User or Page** dropdown in [Graph API Explorer](https://developers.facebook.com/tools/explorer/) often fails to stick on Page Token after account selection. **Stay on User Token** and request `access_token` in `/me/accounts` fields — the Page token is returned in the JSON response.

### Verified dev account (Step 1, 2026-07-13)

| Field | Value |
|-------|-------|
| Facebook Page ID | `1058689687320458` |
| Facebook Page name | Zayn Tech |
| IG User ID | `17841475019894723` |
| IG username | `@zayntechinfo` |
| Publish token source | `/me/accounts` `access_token` field |

Full results: [`docs/plans/instagram_step1_results.md`](../plans/instagram_step1_results.md).

---

## 6. Content & Media Specifications

### Text / caption

- **Caption:** up to **~2,200 characters** (re-verify in endpoint reference at adapter spec time).
- **Links:** caption text only — no separate link attachment.
- **Text-only posts:** **Not supported** — `validate_post` must reject posts without media.

### Image requirements

- **Format:** **JPEG only** for API image publish (extended JPEG variants not supported).
- **URL:** Public **HTTPS** URL; Meta servers fetch the file at publish time.
- **Min width:** ~320px (240px thumbnails fail with `error_subcode: 2207052`).
- **Max file size:** 8 MB.
- **Aspect ratio:** Supported range per Meta docs (verify at implementation).

### Video / Reels / carousel (phased after single-image MVP)

| Content | API | SocialMCP v1 plan |
|---------|-----|-------------------|
| Single image + caption | Yes | **First** |
| Single video (`media_type=VIDEO`) | Yes | After image |
| Reels (`media_type=REELS`) | Yes | After video |
| Carousel (≤10 items) | Yes | After single media |
| Stories | Yes | Deferred |

### Media hosting

Same constraint as Threads: pass **public HTTPS URLs** in `options.mediaUrls` or `mediaAssets.publicUrl`. Local file paths are rejected. SocialMCP does not host media.

---

## 7. Content Publishing Workflow (Container Model)

Publishing is asynchronous — Meta must download and process media before publish.

### Step 1: Create a media container

- **Endpoint:** `POST https://graph.facebook.com/v21.0/{ig-user-id}/media`
- **Parameters:**
  - `image_url` or `video_url` — public HTTPS media URL
  - `caption` — optional caption text
  - `media_type` — `VIDEO`, `REELS`, `CAROUSEL`, etc. when applicable
- **Token:** Page access token preferred (from `/me/accounts` `access_token` field)
- **Response:** `{ "id": "<container-id>" }`

### Step 2: Poll container status

- **Endpoint:** `GET https://graph.facebook.com/v21.0/{container-id}?fields=status_code`
- **SocialMCP smoke script default:** poll every **5 seconds** for up to **24 attempts** (~2 minutes).
- **Status values:**
  - `FINISHED` — ready to publish
  - `IN_PROGRESS` — keep polling
  - `ERROR` / `EXPIRED` — failed; check error payload

### Step 3: Publish the container

- **Endpoint:** `POST https://graph.facebook.com/v21.0/{ig-user-id}/media_publish`
- **Parameters:**
  - `creation_id` — container ID from Step 1
- **Response:** `{ "id": "<published-media-id>" }`

### Optional: publishing limit check

- **Endpoint:** `GET https://graph.facebook.com/v21.0/{ig-user-id}/content_publishing_limit`

---

## 8. Rate Limits & Quotas

| Limit | Official (Meta) | SocialMCP action |
|-------|-----------------|------------------|
| API-published posts | **100 per 24-hour rolling window** per IG account | Enforce in validation/scheduling; surface in `get_platform_limits` later |
| Media containers | Expire after **24 hours**; max **400 containers / 24h** | Worker must publish before expiry |
| Media URL | Public HTTPS required | Reuse existing media URL guards from Threads |

---

## 9. Smoke Test (Step 1)

Optional Graph debugging after OAuth is wired. Prefer the live SocialMCP path (`pnpm dev:api` + CLI `connect Instagram` + `publish_now`) for day-to-day checks.

### Graph API Explorer (Part A — manual, once per token)

1. Open [Graph API Explorer](https://developers.facebook.com/tools/explorer/)
2. Meta App: the Instagram app whose App ID is `META_CLIENT_ID`
3. **User Token** (not Page Token dropdown)
4. Generate Access Token with permissions:  
   `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`
5. Copy token → `.env` as `INSTAGRAM_SMOKE_TEST_TOKEN` or pass `--token`

### Automated (Parts B–D)

```bash
# Lookup only (no post to Instagram)
pnpm smoke:instagram-step1:lookup --token "<EXPLORER_USER_TOKEN>"

# Full test (lookup + publish one JPEG to IG)
pnpm smoke:instagram-step1 --token "<TOKEN>"

# Optional overrides
INSTAGRAM_PAGE_ID=1058689687320458 \
INSTAGRAM_SMOKE_IMAGE_URL=https://upload.wikimedia.org/wikipedia/commons/9/9a/Gull_portrait_ca_usa.jpg \
pnpm smoke:instagram-step1 --token "<TOKEN>"
```

On success, results are written to [`docs/plans/instagram_step1_results.md`](../plans/instagram_step1_results.md).

**Step 1 done when:** results file shows **PASSED** with verified IG User ID and (optionally) a published media ID.

---

## 10. Planned SocialMCP Behavior (Steps 4–6 — not built)

Forward reference for implementers:

```text
connect_account for platform: "instagram" (Facebook Login)
list_connected_accounts
validate_post (require media; caption length; HTTPS JPEG URL)
publish_now dryRun + confirm: true → container → poll → media_publish
schedule_post via SocialMCP worker (pnpm dev:worker)
get_post_status from local publish_logs (live IG lookup optional later)
```

- Platform id in shared package: `instagram`
- Reuse encrypted token storage + `publish_logs` patterns from Threads
- OAuth callback route (planned): `GET /oauth/instagram/callback` in `apps/api`
- CLI (planned): `socialmcp connect instagram`

---

## 11. Test Checklist

Before marking Instagram **available** (Step 5+):

```text
[x] Official docs verified and linked (2026-07-13)
[x] Step 1 smoke test PASSED (lookup + publish)
[x] Platform setup guide written (this file)
[ ] OAuth connect flow wired (Step 4)
[ ] Adapter validatePost + publishPost unit tests (Step 5)
[ ] MCP publish_now / schedule_post E2E (Step 6)
[ ] Opt-in live publish via connect_account (not Explorer token)
```

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `/me/accounts` returns `{ "data": [] }` | Missing `business_management` or no Page admin role | Add scope; confirm Page role in Business Manager |
| Explorer Page Token won't stick | Explorer UI bug | Stay on User Token; request `access_token` in `/me/accounts` fields |
| `error_subcode: 2207052` / media URI failed | Image too small, wrong format, or Meta can't fetch URL | Use full-size direct JPEG (min ~320px); ensure public HTTPS |
| No `instagram_business_account` on Page | IG not Professional or not linked to Page | Complete account prerequisites (§2) |
| Publish fails with PPA error | Page Publishing Authorization incomplete | Finish in Meta Business Suite |
| `Feature Unavailable` on Facebook Login | Instagram/Page use cases not added to app | Add use cases in Meta app dashboard |
| Account switch popup (Dev Zayn vs Page) | Expected for User token in Explorer | Click **Continue** to authorize as the correct user |

---

## Out of Scope (v1)

- Text-only posts (API does not support)
- Stories, shopping tags, filters
- Comment management, insights, DMs
- Facebook Pages publishing (separate `facebook_pages` platform)
- Native Instagram scheduling (SocialMCP worker schedules instead)
- Local media upload / CDN hosting
