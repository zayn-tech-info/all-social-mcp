# Platform Capabilities

This document tracks planned platform support. Capability details must be verified from official docs before implementation.

## Build Order

| Order | Platform | Planned Scope | Status |
|---:|---|---|---|
| 1 | Threads | Validate, publish, schedule (local worker), status, **management** (list/replies/reply/hide/delete/insights/limits) | **Available** |
| 2 | LinkedIn Personal | Validate, publish text/link/image/video, schedule via worker, local status | **Available** (Phase 7 done — publish assistant; not management) |
| 3 | Instagram | Validate, publish single image + caption, schedule via worker, local status | **Available** (v1 image Tracer Bullet) |
| 4 | Facebook Pages | Page publishing and scheduling where officially supported | Planned later |
| 5 | Discord | Webhook/bot messages and scheduling | Planned later |
| 6 | TikTok | Content posting flow and media validation | Planned later |
| 7 | X | Posting with cost guard and URL warnings | Planned later |
| 8 | Reddit | Restricted BYOA posting with compliance guard | Planned later |

## Verification Rule

Before implementing any connector, verify:

```text
current OAuth flow
current scopes/permissions
current endpoint URLs
current API version
current media requirements
current rate limits
current publishing limits
current app review requirements
current pricing or commercial restrictions
```

Then update the platform setup guide with:

```text
Official docs URL
Last verified date
What changed from assumptions
Implementation notes
```

## Capability Model Direction

Every adapter should expose a capability map with fields such as:

```text
supportsText
supportsLinks
supportsImages
supportsCarousel
supportsShortVideo
supportsLongVideo
supportsSchedulingNatively
supportsAnalytics
supportsComments
supportsReplies
supportsDelete
requiresPublicMediaUrl
maxTextLength
maxMediaItems
notes
```

Exact values are connector-specific and must not be guessed before official docs verification.

### Threads (available)

```text
status: available
supportsText: true
supportsLinks: true (appended into text)
supportsImages/Carousel/ShortVideo/LongVideo: true (public HTTPS URLs required)
supportsSchedulingNatively: false (SocialMCP worker schedules)
supportsAnalytics: true (get_analytics — post and/or profile insights)
supportsComments: true (fetch_comments)
supportsReplies: true (reply_to_comment; confirm-gated)
supportsDelete: true (delete_post; confirm-gated)
maxTextLength: 500
maxMediaItems: 20
```

**Management MCP tools (live, not scaffold):** `list_posts`, `get_post`, `fetch_comments`, `reply_to_comment`, `hide_comment`, `delete_post`, `get_analytics`, `get_platform_limits`.

**Guards:** `reply_to_comment`, `hide_comment`, and `delete_post` require `dryRun: true` or `confirm: true`. Mutating calls write redacted rows to `publish_logs`.

**Scopes:** reconnect after scope changes so the token includes `threads_read_replies`, `threads_manage_replies`, `threads_manage_mentions`, `threads_manage_insights`, `threads_delete`. Mentions OAuth is requested; a dedicated `list_mentions` tool is not shipped yet.

### LinkedIn Personal (available)

```text
status: available
supportsText: true (ugcPosts text share)
supportsLinks: true (ARTICLE / URL share)
supportsImages: true (one HTTPS URL → registerUpload + IMAGE)
supportsShortVideo / LongVideo: true (one HTTPS URL → registerUpload + VIDEO)
supportsCarousel: false
supportsSchedulingNatively: false (SocialMCP worker)
supportsAnalytics / Comments / Replies / Delete: false (r_member_social restricted)
requiresPublicMediaUrl: true (for image/video)
maxTextLength: 3000
maxMediaItems: 1
```

**Publish MCP tools (live):** `connect_account`, `validate_post`, `publish_now`, `schedule_post`; `get_post_status` from local `publish_logs` only.

**Media:** caption text required with image/video; do not combine `link` + media.

**Not in MVP:** Threads-style management (`list_posts`, comments, replies, delete, insights). This connector is a **publish assistant**, not a full LinkedIn inbox/manager.

**MVP scopes** (`LINKEDIN_OAUTH_SCOPE_STRING`): `openid profile email w_member_social` (space-delimited).  
**Publish API:** `POST https://api.linkedin.com/v2/ugcPosts`. Details: [`docs/platform-setup/linkedin.md`](platform-setup/linkedin.md).

### Instagram (available)

```text
status: available
supportsText: false (caption only; media required)
supportsLinks: true (caption text only)
supportsImages: true (JPEG, public HTTPS URL)
supportsCarousel: false (planned after single image)
supportsShortVideo / LongVideo / Reels: false (planned after single image)
supportsSchedulingNatively: false (SocialMCP worker)
supportsAnalytics / Comments / Replies / Delete: false (deferred)
requiresPublicMediaUrl: true
maxTextLength: 2200 (caption)
maxMediaItems: 1 (v1; carousel up to 10 later)
publishingLimit: 100 posts / 24h per IG account (API; tool not wired yet)
```

**MCP tools (live):** `connect_account`, `validate_post`, `publish_now`, `schedule_post`; `get_post_status` from local `publish_logs` only.

**OAuth path:** Facebook Login on `graph.facebook.com` (Instagram Meta app via `META_CLIENT_ID` / `META_CLIENT_SECRET`; separate from Threads `THREADS_*`).  
**Scopes:** `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`.  
**Publish API:** `POST /{ig-id}/media` → poll `status_code` → `POST /{ig-id}/media_publish`.  
Details: [`docs/platform-setup/instagram.md`](platform-setup/instagram.md).
Spec: [`docs/specs/0001-instagram-publish-adapter.md`](specs/0001-instagram-publish-adapter.md).

## Special Guards

X:

- Treat as a metered/premium connector.
- Detect URLs.
- Require cost estimation.
- Block URL posts by default unless explicitly allowed.

Reddit:

- Official API only.
- No scraping.
- Personal/non-commercial BYOA by default.
- Commercial mode disabled by default.
- Require explicit confirmation before posting.

