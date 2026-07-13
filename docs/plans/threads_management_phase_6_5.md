# Phase 6.5: Threads Management — Implementation Plan

**Status:** Done (2026-07-10) — Phase 6.5 complete; Phase 7 (LinkedIn Personal) also complete  
**Last verified:** 2026-07-10 (live smoke on tester account)  
**Gate:** Passed — Phase 7 may start with LinkedIn docs verification.

---

## Research verdict

**Yes — Meta officially supports the management goals.**

SocialMCP can expand beyond publish/schedule into a management-capable MCP (list posts, read/reply to comments, delete, insights) using official Threads Graph API endpoints. Findings are also recorded in [`docs/platform-setup/threads.md`](../platform-setup/threads.md) §2b.

| Capability | Supported | Permission(s) | Primary endpoint(s) | Rate notes |
|------------|-----------|---------------|---------------------|------------|
| List own posts | Yes | `threads_basic` | `GET /me/threads` | App call limits |
| Get single post | Yes | `threads_basic` | `GET /{threads-media-id}` | — |
| Read replies / conversation | Yes | `threads_basic`, `threads_read_replies` | `GET /{media-id}/replies`, `GET /{media-id}/conversation` | — |
| Reply to post/comment | Yes | `threads_basic`, `threads_content_publish`, `threads_manage_replies` | Container with `reply_to_id` → `threads_publish` | **1000 replies / 24h** |
| Hide / unhide reply | Yes | `threads_manage_replies` | `POST /{reply-id}/manage_reply` | — |
| Delete own post | Yes | `threads_basic`, `threads_delete` | `DELETE /{threads-media-id}` | **100 deletes / 24h** |
| Post insights | Yes | `threads_basic`, `threads_manage_insights` | `GET /{media-id}/insights?metric=...` | Nested reply metrics excluded |
| Profile insights | Yes | `threads_basic`, `threads_manage_insights` | `GET /{user-id}/threads_insights` | Demographics need ≥100 followers |
| Quota check | Yes | varies | `GET /{user-id}/threads_publishing_limit` | posts / replies / deletes |

### Official Meta docs used
- [Get Started / permissions](https://developers.facebook.com/docs/threads/get-started/) (updated Jun 30, 2026)
- [Retrieve posts](https://developers.facebook.com/docs/threads/retrieve-and-discover-posts/retrieve-posts)
- [Reply management](https://developers.facebook.com/docs/threads/reference/reply-management/)
- [Publishing / `reply_to_id`](https://developers.facebook.com/documentation/threads/reference/publishing)
- [Delete posts](https://developers.facebook.com/documentation/threads/posts/delete-posts) (updated Jul 22, 2025)
- [Insights](https://developers.facebook.com/documentation/threads/insights) (updated Jan 30, 2026)
- [Overview / rate limits](https://developers.facebook.com/docs/threads/overview/)

### Product framing
SocialMCP stays a **developer-first MCP**. These tools are the same surface third-party apps *and* your future SaaS/agent will call. No GUI in this repo.

### Deferred (not Phase 6.5)
- Webhooks (`replies`, `delete`)
- Mentions / keyword search / profile discovery
- Local media CDN
- Ghost posts
- LinkedIn / other platforms

---

## Chronological steps (follow in order)

### Step 0 — Meta App Dashboard (human)

1. Enable Threads permissions for testing:
   - `threads_read_replies`
   - `threads_manage_replies`
   - `threads_manage_mentions`
   - `threads_manage_insights`
   - `threads_delete`
2. Confirm Threads Tester invite is accepted.
3. After Step 1 ships in code, **reconnect** the account so the token includes new scopes.

### Step 1 — Expand OAuth scopes in SocialMCP

**Status:** Done (2026-07-10); mentions scope added 2026-07-10

**Touch:** `packages/adapters/src/meta/threads-scopes.ts`, `apps/mcp-server/src/tools/service.ts`, `apps/api/src/routes/oauth.ts`, docs

- Authorize URL `scope` uses shared `THREADS_OAUTH_SCOPE_STRING`:
  `threads_basic,threads_content_publish,threads_read_replies,threads_manage_replies,threads_manage_mentions,threads_manage_insights,threads_delete`
- Same string persisted on `connected_accounts.scopes` (insert + upsert)
- **Action for you:** reconnect Threads so the live token includes the new grants

### Step 2 — Threads adapter management methods

**Status:** Done (2026-07-10)

**Touch:** `packages/adapters/src/meta/threads.adapter.ts` + unit tests

Implemented (normalized errors: `AUTH_ERROR`, `RATE_LIMITED`, etc.):

1. `listPosts`
2. `getPost`
3. `listReplies` / `listConversation`
4. `replyToPost` (`reply_to_id` + publish)
5. `hideReply`
6. `deletePost`
7. `getMediaInsights` / `getUserInsights`
8. `getPublishingLimit`

Capability flags: comments, replies, delete, analytics → available.

### Step 3 — MCP tools

**Status:** Done (2026-07-10)

**Touch:** `schemas.ts`, `register.ts`, `service.ts`

| Tool | Impact | Behavior |
|------|--------|----------|
| `list_posts` | low | Own posts |
| `get_post` | low | By media id |
| `fetch_comments` | low | Replies / conversation |
| `reply_to_comment` | **high** | `dryRun` or `confirm: true` + audit |
| `hide_comment` | **high** | confirm-gated |
| `delete_post` | **high** | confirm-gated + audit |
| `get_analytics` | low | Post and/or profile metrics |
| `get_platform_limits` | low | Quotas |

Reuse existing Threads token helper. Log high-impact actions (redacted) to `publish_logs`.

### Step 4 — Docs & shared capabilities

**Status:** Done (2026-07-10)

**Touch:** `packages/shared`, `docs/platform-capabilities.md`, `docs/platform-setup/threads.md`

- Mark management capabilities available (`supportsComments` / `supportsReplies` / `supportsDelete` / `supportsAnalytics`)
- Live test checklist in `docs/platform-setup/threads.md`
- Tool descriptions accurate (no “scaffold only” for management tools)
- `list_platforms` returns updated `threadsCapability` from `@socialmcp/shared`

### Step 5 — Automated tests

**Status:** Done with Steps 2–3 (2026-07-10)

- Adapter mocks: success paths + 401/429 coverage for management methods
- MCP: confirm gates for reply/delete; dry-run does not call Meta
- Suites green under Node 22

### Step 6 — Live smoke (tester account)

**Status:** Done (2026-07-10)

1. Reconnect with new scopes — done  
2. `list_posts` — `ok: true`  
3. `fetch_comments` — `ok: true` (saw smoke reply)  
4. `reply_to_comment` dry-run → confirm — `ok: true` (`platformPostId` `18108578356794689`)  
5. `get_analytics` (post + profile) — `ok: true`  
6. `delete_post` dry-run → confirm on smoke reply — `ok: true` / `deleted_id`  
7. `get_platform_limits` — `ok: true` (posts 22/250, replies 1/1000, deletes 0→1/100)

### Step 7 — Phase gate

**Status:** Done (2026-07-10)

- Phase 6.5 marked complete  
- **Phase 7: LinkedIn Personal** — complete; plan: [`docs/plans/linkedin_personal_phase_7.md`](./linkedin_personal_phase_7.md); setup: [`docs/platform-setup/linkedin.md`](../platform-setup/linkedin.md)

---

## Acceptance criteria

- [x] Meta feasibility researched and documented  
- [x] Expanded scopes + reconnect works  
- [x] Adapter + MCP management tools implemented  
- [x] High-impact tools never hit Meta without `confirm: true`  
- [x] Automated tests green under Node 22  
- [x] Live smoke done (Step 6)  
- [x] Docs + shared capability map synced (Step 4)  
- [x] Phase gate passed — LinkedIn may start (docs verification first)
