# 0002. Threads full Meta API coverage

**Date**: 2026-07-15
**Status**: Accepted

## Summary

Complete Threads coverage so every Meta-documented Threads API capability for connected user accounts is available to SaaS agents via MCP tools, plus durable webhook ingestion for realtime events. Builds on Phase 6.5 management and existing publish/schedule paths.

## Context

Threads is the most complete SocialMCP connector. Phase 6.5 shipped list/reply/hide/delete/insights. OAuth already requests `threads_manage_mentions` but no `list_mentions` tool exists. Meta also documents publish extras (topic tags, reply controls, text attachments, reply approvals), profile discovery, keyword search, webhooks, oEmbed, and web intents.

SaaS users connect Threads; agents call MCP tools only. This spec closes all remaining Meta API gaps before expanding Instagram, Facebook Pages, or LinkedIn.

## Requirements

**User stories**:
- As an agent, I want to publish Threads posts with topic tags, reply controls, long-form text attachments, and reply approvals so I can use the full Meta publish surface.
- As an agent, I want to list mentions, moderate pending replies, search public posts, and look up public profiles for account management and research.
- As the hosted product, I want Threads webhooks stored durably so an operator agent can react to replies and mentions in realtime.

**Acceptance criteria by slice**:

### Slice 1 — Publish completeness
- **AC-1**: `validate_post` accepts `options.topicTag`, `options.replyControl`, `options.enableReplyApprovals`, `options.supplementalText` (≤10,000 chars) and rejects invalid `replyControl` values.
- **AC-2**: `publish_now` and worker `schedule_post` pass `topic_tag`, `reply_control`, `enable_reply_approvals`, and `text_attachment` to Meta container creation.
- **AC-3**: `reply_to_comment` supports reply carousels (2–20 HTTPS media URLs).

### Slice 2 — Mentions
- **AC-4**: `list_mentions` calls `GET /me/mentions` and returns paginated results for the connected account.

### Slice 3 — Reply moderation
- **AC-5**: `fetch_pending_replies` calls `GET /{media-id}/pending_replies`.
- **AC-6**: `moderate_reply` with `action: approve|ignore` calls `POST /{reply-id}/manage_pending_reply` with confirm/dryRun gates.

### Slice 4 — Discovery and search
- **AC-7**: OAuth authorize includes `threads_profile_discovery` and `threads_keyword_search`; reconnect required after deploy.
- **AC-8**: `lookup_threads_profile`, `list_public_profile_posts`, and `search_threads` MCP tools call the corresponding Meta endpoints.

### Slice 5 — Insights
- **AC-9**: Default media insights include `shares`; default user insights include `reposts`, `quotes`, `clicks`, `follower_demographics`.

### Slice 6 — Webhooks
- **AC-10**: `GET/POST /webhooks/threads` verifies Meta subscription and HMAC signature; events persist in `platform_webhook_events`.
- **AC-11**: Worker marks unprocessed webhook rows on each poll cycle.

### Slice 7 — Utilities
- **AC-12**: `embed_threads_post` returns oEmbed payload for a public Threads URL.
- **AC-13**: `build_threads_compose_intent` returns a `threads.net/intent/post` URL with optional text, topic tag, and reply control.

## Decision

Implement in seven tracer-bullet slices: adapter method + unit tests + MCP tool(s) + smoke script per slice. Webhook ingest is API + DB + worker; no autonomous reply in this spec.

**Official docs**: [Threads API](https://developers.facebook.com/docs/threads), [Reply moderation](https://developers.facebook.com/docs/threads/reply-moderation), [Text attachments](https://developers.facebook.com/documentation/threads/create-posts/text-attachments), [Webhooks](https://developers.facebook.com/docs/threads/webhooks/), [Keyword search](https://developers.facebook.com/docs/threads/keyword-search/), [Profiles](https://developers.facebook.com/docs/threads/threads-profiles/).

## Out of scope

- Local media CDN (still requires public HTTPS URLs per Meta).
- Native Threads scheduling (SocialMCP worker continues to schedule).
- Autonomous webhook-driven replies (operator agent is a later product slice).
