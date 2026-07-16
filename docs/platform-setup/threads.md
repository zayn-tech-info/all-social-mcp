# Threads Setup

**Status:** Implemented (local BYOA) — full Meta Threads API for connected accounts

**Last verified:** 2026-07-15 (spec 0002 — publish extras, mentions, moderation, discovery, webhooks)

Threads is the most complete SocialMCP connector. OAuth connect, token encryption, publish/schedule, management, mentions, reply approvals, profile discovery, keyword search, webhook ingest, and utility MCP tools are implemented for local/self-hosted and future SaaS agent use.

### What works today
- `connect_account` / CLI `socialmcp connect threads` (PKCE + HTTPS localhost callback)
- Encrypted token storage + near-expiry refresh (≥24h old, within 7 days of expiry)
- `validate_post`, `publish_now` (live), `schedule_post` + `pnpm dev:worker`
- Publish options: `topicTag`, `replyControl`, `enableReplyApprovals`, `supplementalText` / `textAttachment`
- `get_post_status` (local rows + live Threads lookup when `platformPostId` exists)
- Media via **public HTTPS URLs only** (`options.mediaUrls` or `mediaAssets.publicUrl`)
- Management: `list_posts`, `get_post`, `fetch_comments`, `reply_to_comment`, `hide_comment`, `delete_post`, `get_analytics`, `get_platform_limits`
- Mentions and moderation: `list_mentions`, `fetch_pending_replies`, `moderate_reply`
- Discovery/search: `lookup_threads_profile`, `list_public_profile_posts`, `search_threads`
- Utilities: `embed_threads_post`, `build_threads_compose_intent`
- Webhooks: `GET/POST /webhooks/threads` → `platform_webhook_events` (worker marks processed)

### Not in this pass
- Local media upload/CDN hosting
- Native Threads scheduling (SocialMCP worker schedules instead)
- Ghost posts
- Autonomous webhook-driven replies (operator agent is a later product slice)

## Official Docs Verified

- **Threads API Documentation Home:** [https://developers.facebook.com/docs/threads/](https://developers.facebook.com/docs/threads/)
- **Threads Content Publishing Guide:** [https://developers.facebook.com/docs/threads/publish-threads/](https://developers.facebook.com/docs/threads/publish-threads/)
- **Threads Media Container Status:** [https://developers.facebook.com/docs/threads/media-container-status/](https://developers.facebook.com/docs/threads/media-container-status/)
- **Threads OAuth Token Flows:** [https://developers.facebook.com/docs/threads/token-exchange-and-refresh/](https://developers.facebook.com/docs/threads/token-exchange-and-refresh/)

---

## Required Environment Variables

SocialMCP expects the developer's Threads app credentials to be configured in `.env`:

```env
THREADS_CLIENT_ID=your-threads-app-client-id
THREADS_CLIENT_SECRET=your-threads-app-client-secret
THREADS_REDIRECT_URI=https://localhost:3333/oauth/meta/callback
THREADS_WEBHOOK_VERIFY_TOKEN=optional-shared-secret-for-webhook-subscribe
SSL_KEY_PATH=./localhost-key.pem
SSL_CERT_PATH=./localhost.pem
TOKEN_ENCRYPTION_KEY=base64-encoded-32-byte-key
```

*Note: Prefer `THREADS_*` credentials (separate Meta Developer app from Instagram). Legacy fallback: `META_CLIENT_ID` / `META_CLIENT_SECRET` / `META_REDIRECT_URI`. The redirect URI must match the Meta App Dashboard exactly (`https://` required even for localhost). Webhook callback: `https://localhost:3333/webhooks/threads` (or your public HTTPS URL in production).*

---

## 1. OAuth Flow & Token Management

Threads uses the standard Meta OAuth 2.0 flow to authorize users and retrieve app-scoped user access tokens.

### A. Authorization URL (Step 1)
Redirect the user to the Threads authorization page:
- **Endpoint:** `https://threads.net/oauth/authorize`
- **Parameters:**
  - `client_id`: Your Meta App ID (stored in `META_CLIENT_ID`)
  - `redirect_uri`: Target callback route (`META_REDIRECT_URI`)
  - `scope`: `threads_basic,threads_content_publish,threads_read_replies,threads_manage_replies,threads_manage_mentions,threads_manage_insights,threads_delete,threads_profile_discovery,threads_keyword_search`
    (SocialMCP constant `THREADS_OAUTH_SCOPE_STRING`)
  - `response_type`: `code`
  - `state`: CSRF/session state
  - `code_challenge` / `code_challenge_method=S256`: PKCE (SocialMCP always sends these)

**Reconnect required:** Accounts connected before management scopes were added only have publish scopes. After upgrading SocialMCP, run `connect_account` / `socialmcp connect threads` again so the stored token and `connected_accounts.scopes` include replies, mentions, insights, and delete.

### B. Short-Lived Access Token Exchange (Step 2)
Exchange the returned authorization code for a short-lived token (valid for 1 hour):
- **Endpoint:** `POST https://graph.threads.net/oauth/access_token`
- **Parameters (JSON / URL-encoded body):**
  - `client_id`: App ID
  - `client_secret`: App Secret
  - `grant_type`: `authorization_code`
  - `redirect_uri`: Same redirect URI used in Step 1
  - `code`: The authorization code received in the redirect callback

### C. Long-Lived Token Exchange (Step 3)
Exchange the short-lived token for a long-lived user access token (valid for 60 days):
- **Endpoint:** `GET https://graph.threads.net/access_token`
- **Parameters:**
  - `grant_type`: `th_exchange_token`
  - `client_secret`: App Secret
  - `access_token`: The short-lived token

### D. Token Refresh
Refresh an active long-lived token (extends its validity by 60 days):
- **Endpoint:** `GET https://graph.threads.net/access_token`
- **Parameters:**
  - `grant_type`: `th_refresh_token`
  - `access_token`: The current long-lived token
- **Condition:** The token must be refreshed at least 24 hours after it was issued, and it must not have expired. Expired tokens cannot be refreshed; the user must re-authorize.

---

## 2. API Scope & Permissions

### Currently used by SocialMCP (publish path)
*   **`threads_basic`**: Required for all Threads endpoints (profile, list posts, etc.).
*   **`threads_content_publish`**: Required for creating media containers and publishing them.

### Required for Threads management (implemented)

*   **`threads_read_replies`**: Read replies / conversations on the user’s posts.
*   **`threads_manage_replies`**: Create replies (`reply_to_id`), hide/unhide replies, reply approvals.
*   **`threads_manage_mentions`**: List posts where the user is tagged (`GET /me/mentions` via `list_mentions` MCP tool).
*   **`threads_manage_insights`**: Media + user insights (likes, replies, views, followers, etc.).
*   **`threads_delete`**: Delete the authenticated user’s own posts.
*   **`threads_profile_discovery`**: Public profile lookup (`lookup_threads_profile`, `list_public_profile_posts`).
*   **`threads_keyword_search`**: Keyword / topic tag search (`search_threads`).

*Note: Testers can grant these in Development Mode. Non-tester users require Meta App Review + Advanced Access for each permission. Discovery/search without Advanced Access is limited (official Meta accounts for lookup; own posts for keyword search). Webhooks also require business verification.*

### App Review / MCP tool permission matrix

| MCP tool / feature | Permissions |
|---|---|
| `publish_now` / `schedule_post` / `validate_post` | `threads_basic`, `threads_content_publish` |
| `list_posts` / `get_post` | `threads_basic` |
| `fetch_comments` | `threads_basic`, `threads_read_replies` |
| `reply_to_comment` | `threads_basic`, `threads_content_publish`, `threads_manage_replies` |
| `hide_comment` / `fetch_pending_replies` / `moderate_reply` | `threads_manage_replies` |
| `list_mentions` | `threads_basic`, `threads_manage_mentions` |
| `delete_post` | `threads_basic`, `threads_delete` |
| `get_analytics` | `threads_basic`, `threads_manage_insights` |
| `get_platform_limits` | `threads_basic` (+ publish/reply/delete as applicable) |
| `lookup_threads_profile` / `list_public_profile_posts` | `threads_basic`, `threads_profile_discovery` |
| `search_threads` | `threads_basic`, `threads_keyword_search` |
| `embed_threads_post` / `build_threads_compose_intent` | none (tokenless / URL builder) |
| Webhooks (`/webhooks/threads`) | matching field scopes + Advanced Access + business verification |

**Reconnect required:** After SocialMCP adds scopes, run `connect_account` / `socialmcp connect threads` again so the stored token includes them.

---

## 2b. Management API feasibility (verified)

**Verdict: Yes — Meta officially supports the management goals** (list posts, read/reply to comments, delete, insights). SocialMCP exposes these as live MCP tools (Phase 6.5 Steps 2–4).

| Goal | Officially supported? | Permission(s) | Primary endpoint(s) | Rate notes |
|------|----------------------|---------------|---------------------|------------|
| List own posts | Yes | `threads_basic` | `GET /{user-id}/threads` or `GET /me/threads` | App call limits apply |
| Get single post | Yes | `threads_basic` | `GET /{threads-media-id}` | — |
| Read replies / conversation | Yes | `threads_basic`, `threads_read_replies` | `GET /{media-id}/replies`, `GET /{media-id}/conversation` | — |
| Reply to a post/comment | Yes | `threads_basic`, `threads_content_publish`, `threads_manage_replies` | Create container with `reply_to_id` → `threads_publish` | **1000 replies / 24h** |
| List / reply to mentions | Yes | `threads_basic`, `threads_manage_mentions` (+ publish/reply scopes to respond) | `GET /{user-id}/mentions`; reply via `reply_to_id` | — |
| Hide / unhide reply | Yes | `threads_manage_replies` | `POST /{reply-id}/manage_reply` (`hide=true\|false`) | — |
| Delete own post | Yes | `threads_basic`, `threads_delete` | `DELETE /{threads-media-id}` | **100 deletes / 24h** |
| Post insights (stats) | Yes | `threads_basic`, `threads_manage_insights` | `GET /{media-id}/insights?metric=...` | Nested reply metrics not included |
| Profile insights | Yes | `threads_basic`, `threads_manage_insights` | `GET /{user-id}/threads_insights?metric=...` | `follower_demographics` needs ≥100 followers |
| Quota check | Yes | varies by field | `GET /{user-id}/threads_publishing_limit` | posts / replies / deletes |

### Official docs (management)
- [Get Started / permissions](https://developers.facebook.com/docs/threads/get-started/) (updated Jun 30, 2026)
- [Retrieve posts](https://developers.facebook.com/docs/threads/retrieve-and-discover-posts/retrieve-posts)
- [Reply management reference](https://developers.facebook.com/docs/threads/reference/reply-management/)
- [Publishing / `reply_to_id`](https://developers.facebook.com/documentation/threads/reference/publishing)
- [Delete posts](https://developers.facebook.com/documentation/threads/posts/delete-posts) (updated Jul 22, 2025)
- [Insights](https://developers.facebook.com/documentation/threads/insights) (updated Jan 30, 2026)
- [Overview / rate limits](https://developers.facebook.com/docs/threads/overview/)
- [Webhooks](https://developers.facebook.com/docs/threads/webhooks/) (`replies`, `mentions`, `publish`, `delete` — wired at `POST /webhooks/threads`)
- [Keyword search](https://developers.facebook.com/docs/threads/keyword-search/)
- [Profile discovery](https://developers.facebook.com/docs/threads/threads-profiles/)
- [Text attachments](https://developers.facebook.com/documentation/threads/create-posts/text-attachments)

### Shipped beyond Phase 6.5 (spec 0002)

- Mentions (`list_mentions`), reply approvals (`fetch_pending_replies`, `moderate_reply`)
- Publish extras: `topic_tag`, `reply_control`, `enable_reply_approvals`, `text_attachment`, reply carousels
- Profile discovery and keyword search MCP tools (new OAuth scopes; reconnect required)
- Webhook ingest + worker processing
- oEmbed and web intent URL builder utilities

### Still deferred (not Meta API gaps)

- Ghost posts — niche; not wired
- Local media CDN — product infrastructure; Meta still requires public HTTPS URLs

### Media insights metrics (post-level)
`views`, `likes`, `replies`, `reposts`, `quotes`, `shares` (some marked in-development by Meta)

### User insights metrics (profile-level)
`views`, `likes`, `replies`, `reposts`, `quotes`, `clicks`, `followers_count`, `follower_demographics`

---

## 3. Content & Media Specifications

### Text Limits
- **Main post text:** Maximum **500 characters** per post.
  - *UTF-8 Character Counting:* Emojis and special characters count toward this limit based on their byte length.
- **Supplemental text attachments:** Support up to **10,000 characters** (appended as long-form attachments, not counting toward the 500 main post limit).

### Image Requirements
- **Formats:** JPEG, PNG.
- **Max File Size:** 8 MB.
- **Aspect Ratio:** Supported from 10:1 to 1:10 (4:5 aspect ratio is recommended).
- **Dimensions:** Min width 320px, Max width 1440px.

### Video Requirements
- **Formats:** MP4, MOV.
- **Max Duration:** 5 minutes.
- **Max File Size:** Recommended up to 100 MB.
- **Video Codec:** HEVC or H264 (progressive scan, closed GOP, 4:2:0 chroma subsampling).
- **Audio Codec:** AAC (mono or stereo, max 48kHz).
- **Aspect Ratio:** 9:16 vertical aspect ratio is recommended.

### Carousel limits
- Up to **20 media items** (mix of images and videos) in a single carousel.

### Publishing Quotas
- **Moving Rate Limit:** Max **250 API-published posts** per 24-hour moving window per profile. (Carousels count as one post).

---

## 4. Content Publishing Workflow (Container Model)

Because media files must be fetched and processed by Meta asynchronously, publishing requires a two-step process using containers.

### Step 1: Create a Media Container
Create a container for the post content.
- **Endpoint:** `POST https://graph.threads.net/v1.0/{threads-user-id}/threads`
- **Parameters:**
  - `media_type`: `TEXT`, `IMAGE`, `VIDEO`, or `CAROUSEL`
  - `text`: Text content (max 500 chars)
  - `image_url` / `video_url`: Fully accessible public URL of the media (Meta server will download the media from here)
  - `children`: (For carousels only) Array of children container IDs
- **Response:** JSON containing a single `id` (this is the container ID).

### Step 2: Poll Container Status
Wait and check the status of the container before publishing it.
- **Endpoint:** `GET https://graph.threads.net/v1.0/{threads-container-id}?fields=status,error_message&access_token={token}`
- **SocialMCP default:** poll every **5 seconds** for up to **12 attempts** (~60s). Meta docs often suggest slower polling for large media; override via adapter options if needed.
- **Status Values:**
  - `FINISHED`: Ready to publish.
  - `IN_PROGRESS`: Processing (continue polling).
  - `PUBLISHED`: Already published.
  - `ERROR`: Failed. Check `error_message` for details (e.g. `FAILED_DOWNLOADING_VIDEO`, `INVALID_ASPEC_RATIO`).
  - `EXPIRED`: Not published within 24 hours.

### Step 3: Publish the Container
Once status is `FINISHED`, perform the publish request.
- **Endpoint:** `POST https://graph.threads.net/v1.0/{threads-user-id}/threads_publish`
- **Parameters:**
  - `creation_id`: The verified container ID
- **Response:** JSON containing the final platform `id` (the published Threads post ID).

---

## 5. Developer App Setup & Testing Rules

### Setup Checklist
1. Create a Meta Developer App select the "Threads" product integration.
2. Configure OAuth settings under basic settings. Add `https://localhost:3333/oauth/meta/callback` to the redirect URI whitelist (plus uninstall/delete placeholders if Meta requires them).
3. Add **Threads Tester** accounts in Meta App Roles (**App Roles > Roles > Add People > Threads Tester**).
4. The tester **must log in** to their Threads account on a browser/mobile device, go to **Settings > Website Permissions > Pending Invites**, and accept the invitation.

---

## Implemented Behavior

1. **`connect_account` / `socialmcp connect threads`:** Creates an OAuth session with PKCE (`code_challenge` + `code_verifier`), returns `https://threads.net/oauth/authorize`, and stores the encrypted long-lived token after callback.
2. **`list_connected_accounts`:** Lists Threads profiles (no encrypted token fields).
3. **`validate_post`:** Validates composed text length (max 500, link appended to text), HTTPS media URLs, and carousel size (≤20). Does not download remote media to check bytes.
4. **`publish_now` / `schedule_post`:** Dry-run returns a publish preview (target account, text plan, media plan, risks). Live publish requires `confirm: true`, refreshes near-expiry tokens, creates containers, polls to `FINISHED`, publishes, and writes `publish_logs`.
5. **Worker:** `pnpm dev:worker` polls due `scheduled_posts` and publishes Threads items.
6. **Media:** Pass `options.mediaUrls` as public HTTPS URLs. Local file paths are rejected.
7. **Management tools:** `list_posts` / `get_post` / `fetch_comments` / `get_analytics` / `get_platform_limits` call Meta with the connected account token. `reply_to_comment`, `hide_comment`, and `delete_post` require `dryRun: true` or `confirm: true` and write redacted `publish_logs` on live runs.

### Live management smoke checklist (tester account)

No long `PATH=...` needed — root scripts pin Node 22.

**1. Meta app + reconnect**

Enable management permissions (including `threads_manage_mentions`), then:

```bash
# terminal 1
pnpm dev:api

# terminal 2
pnpm dev:cli -- connect threads
```

**2. Unit tests (optional)**

```bash
pnpm test
```

**3. Live smoke (after reconnect)**

```bash
pnpm smoke:list-posts

# copy a media id from the output, then:
SMOKE_POST_ID=... pnpm smoke:get-post
SMOKE_POST_ID=... pnpm smoke:fetch-comments
SMOKE_POST_ID=... pnpm smoke:reply              # dry-run
SMOKE_POST_ID=... SMOKE_CONFIRM=1 pnpm smoke:reply   # live reply
SMOKE_POST_ID=... pnpm smoke:analytics
pnpm smoke:limits

# delete ONLY a test post you created for this:
SMOKE_POST_ID=... pnpm smoke:delete             # dry-run
SMOKE_POST_ID=... SMOKE_CONFIRM=1 pnpm smoke:delete
```

Expect `ok: true` (not `AUTH_ERROR` / reconnect). Dry-runs must not mutate Meta; confirmed reply/delete write `publish_logs`.

### Opt-in live media test
Host an image on a public HTTPS URL, then:

```bash
# with connected Threads account (Node 22 via wrapper)
bash ./scripts/with-node22.sh node --import tsx --env-file=.env --input-type=module -e '
import { createToolContext } from "./apps/mcp-server/src/lib/context.ts";
import { publishNowTool } from "./apps/mcp-server/src/tools/service.ts";
const context = createToolContext();
try {
  console.log(await publishNowTool(context, {
    platforms: ["threads"],
    text: "Media live test",
    options: { mediaUrls: ["https://YOUR_PUBLIC_HTTPS_IMAGE.jpg"] },
    confirm: true
  }));
} finally { context.close(); }
'
```
