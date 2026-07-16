# 0004. Instagram full Graph API expansion

**Date**: 2026-07-15
**Status**: Accepted

## Summary

Expand Instagram from v1 single-JPEG publish to the full Instagram Graph surface available via Facebook Login for Business/Creator accounts: VIDEO, REELS, CAROUSEL, STORIES, media list/get, comments, insights, publishing limits, live media status, and webhooks. Supersedes the deferred follow-ups in spec 0001.

## Context

Spec 0001 shipped image-only Tracer Bullet on a separate Meta app (`META_*`). Agents need MCP tools for the rest of Meta’s documented Content Publishing and comment/insights APIs. Stay on Facebook Login (not Instagram Login). Exclude DMs, shopping, and Facebook Pages publishing.

## Requirements

**Acceptance criteria**:
- **AC-1**: Publish IMAGE, VIDEO, and REELS from HTTPS media URLs with caption ≤2200.
- **AC-2**: Publish CAROUSEL with 2–10 child media items; publish STORIES via `options.instagramProduct: "STORIES"`.
- **AC-3**: OAuth includes `instagram_manage_comments` and `instagram_manage_insights` (reconnect required).
- **AC-4**: MCP tools `list_posts`, `get_post`, `fetch_comments`, `reply_to_comment`, `hide_comment`, `get_analytics`, `get_platform_limits` work for `platform: "instagram"`.
- **AC-5**: `get_post_status` can live-lookup Instagram media when a platform post id exists.
- **AC-6**: `GET/POST /webhooks/instagram` verifies and stores events in `platform_webhook_events`.

## Out of scope

- Instagram Messaging/DMs, Shopping, hashtag/public discovery
- Facebook Pages publisher (feature #18)
- Migration to Instagram Login / `instagram_business_*` scopes
