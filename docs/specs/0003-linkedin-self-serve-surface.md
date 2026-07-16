# 0003. LinkedIn self-serve surface

**Date**: 2026-07-15
**Status**: Accepted

## Summary

Complete LinkedIn Personal coverage for everything LinkedIn makes available on the self-serve Share on LinkedIn + OpenID Connect products. Do not use partner-restricted or closed permissions (`r_member_social`, Community Management, Company Pages).

## Context

Phase 7 shipped connect, validate, text/ARTICLE/image/video publish, and worker schedule. LinkedIn permission `w_member_social` documents post, comment, and like on behalf of the member. List/read/live status require closed `r_member_social`. Agents only call MCP tools; this program exposes the remaining self-serve write surface.

## Requirements

**User stories**:
- As an agent, I want to publish with visibility and article/media title/description options.
- As an agent, I want to comment on and like LinkedIn posts/shares using the connected member token.
- As a product owner, I want capabilities docs to state clearly what LinkedIn cannot do without restricted APIs.

**Acceptance criteria**:
- **AC-1**: `validate_post` / `publish_now` / `schedule_post` accept `options.visibility` (`PUBLIC` | `CONNECTIONS`, default PUBLIC).
- **AC-2**: ARTICLE shares use `options.articleTitle` / `options.articleDescription` when provided; IMAGE/VIDEO use `options.mediaTitle` / `options.mediaDescription`.
- **AC-3**: `reply_to_comment` with `platform: "linkedin_personal"` comments via `POST /v2/socialActions/{urn}/comments` (confirm/dryRun gated).
- **AC-4**: `react_to_post` with `reaction: "like"` likes via `POST /v2/socialActions/{urn}/likes` (confirm/dryRun gated).
- **AC-5**: LinkedIn 403 on social actions maps to a clear product/restricted error code (no silent success).
- **AC-6**: Docs and capability notes list LinkedIn tools and explicit non-goals (no list/read/delete/insights/pages).

## Decision

Stay on OIDC + Share on LinkedIn only. Use existing `w_member_social`. No Community Management application in this program.

## Out of scope

- Live list/get posts, delete, insights, mentions, webhooks
- Company Pages / org scopes
- Marketing `/rest/posts` migration
- Document uploads, carousels, polls
