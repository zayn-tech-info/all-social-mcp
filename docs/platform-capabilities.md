# Platform Capabilities

This document tracks planned platform support. Capability details must be verified from official docs before implementation.

## Build Order

| Order | Platform | Planned Scope | Status |
|---:|---|---|---|
| 1 | Threads | Full Meta API: publish (incl. topic tags, reply controls, text attachments), schedule, management, mentions, moderation, discovery/search, webhooks, oEmbed/intent helpers | **Available** |
| 2 | LinkedIn Personal | Self-serve publish + engage (comment/like); schedule via worker; local status | **Available** (spec 0003 — no restricted/partner APIs) |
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

**Management MCP tools (live):** `list_posts`, `get_post`, `fetch_comments`, `reply_to_comment`, `hide_comment`, `delete_post`, `get_analytics`, `get_platform_limits`, `list_mentions`, `fetch_pending_replies`, `moderate_reply`, `lookup_threads_profile`, `list_public_profile_posts`, `search_threads`, `embed_threads_post`, `build_threads_compose_intent`.

**Publish options (Threads `options`):** `topicTag`, `replyControl`, `enableReplyApprovals`, `supplementalText` or `textAttachment` object (≤10,000 chars).

**Guards:** `reply_to_comment`, `hide_comment`, `delete_post`, and `moderate_reply` require `dryRun: true` or `confirm: true`. Mutating calls write redacted rows to `publish_logs`.

**Scopes:** `threads_basic`, `threads_content_publish`, `threads_read_replies`, `threads_manage_replies`, `threads_manage_mentions`, `threads_manage_insights`, `threads_delete`, `threads_profile_discovery`, `threads_keyword_search`. Reconnect after scope changes.

**Webhooks:** `GET/POST /webhooks/threads` on the API app; events stored in `platform_webhook_events`; worker marks them processed. Set `THREADS_WEBHOOK_VERIFY_TOKEN` and subscribe to `replies`, `mentions`, `publish`, `delete` in the Meta app dashboard.

**App Review:** discovery/search and webhooks for non-tester SaaS users require Meta Advanced Access and business verification.

### LinkedIn Personal (available)

```text
status: available
supportsText: true (ugcPosts text share)
supportsLinks: true (ARTICLE / URL share)
supportsImages: true (one HTTPS URL → registerUpload + IMAGE)
supportsShortVideo / LongVideo: true (one HTTPS URL → registerUpload + VIDEO)
supportsCarousel: false
supportsSchedulingNatively: false (SocialMCP worker)
supportsAnalytics: false (restricted)
supportsComments / Replies: true (socialActions comment; like via react_to_post)
supportsDelete: false (restricted / not self-serve)
requiresPublicMediaUrl: true (for image/video)
maxTextLength: 3000
maxMediaItems: 1
```

**Live MCP tools:** `connect_account`, `validate_post`, `publish_now`, `schedule_post`, `reply_to_comment`, `react_to_post`; `get_post_status` from local `publish_logs` only.

**Publish options:** `visibility` (`PUBLIC`|`CONNECTIONS`), `articleTitle`/`articleDescription`, `mediaTitle`/`mediaDescription`.

**Media:** caption text required with image/video; do not combine `link` + media.

**Not available on self-serve:** list/read own posts (`r_member_social` closed), delete, insights, mentions, webhooks, Company Pages / Community Management.

**Scopes** (`LINKEDIN_OAUTH_SCOPE_STRING`): `openid profile email w_member_social` (space-delimited).  
**Publish API:** `POST https://api.linkedin.com/v2/ugcPosts`. Engage: `/v2/socialActions/{urn}/comments` and `/likes`. Details: [`docs/platform-setup/linkedin.md`](platform-setup/linkedin.md), [`docs/specs/0003-linkedin-self-serve-surface.md`](specs/0003-linkedin-self-serve-surface.md).

### Instagram (available)

```text
status: available
supportsText: false (caption only; media required)
supportsLinks: true (caption text only)
supportsImages: true (public HTTPS JPEG/PNG)
supportsCarousel: true (≤10 child items)
supportsShortVideo / LongVideo / Reels: true (VIDEO / REELS containers)
supportsSchedulingNatively: false (SocialMCP worker)
supportsAnalytics / Comments / Replies / Delete: true
requiresPublicMediaUrl: true
maxTextLength: 2200 (caption)
maxMediaItems: 10
publishingLimit: 100 posts / 24h (get_platform_limits → content_publishing_limit)
stories: options.instagramProduct=STORIES
webhooks: GET/POST /webhooks/instagram
```

**MCP tools (live):** `connect_account`, `validate_post`, `publish_now`, `schedule_post`, `list_posts`, `get_post`, `fetch_comments`, `reply_to_comment`, `hide_comment`, `delete_post`, `get_analytics`, `get_platform_limits`; `get_post_status` live Graph lookup when media id exists.

**OAuth path:** Facebook Login on `graph.facebook.com` (Instagram Meta app via `META_CLIENT_ID` / `META_CLIENT_SECRET`; separate from Threads `THREADS_*`).  
**Scopes:** `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`.  
**Publish API:** `POST /{ig-id}/media` → poll `status_code` → `POST /{ig-id}/media_publish` (IMAGE / VIDEO / REELS / CAROUSEL / STORIES).  
Details: [`docs/platform-setup/instagram.md`](platform-setup/instagram.md).  
Specs: [`0001`](specs/0001-instagram-publish-adapter.md) (v1 image), [`0004`](specs/0004-instagram-full-graph.md) (full Graph).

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

