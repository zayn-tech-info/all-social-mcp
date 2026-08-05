# Scope: SocialMCP (execution layer)

Official platform MCP tools, adapters, OAuth callbacks, worker, and local BYOA storage. Developers and a separate private SaaS product call this layer. The hosted product (login, orchestration, UI, channels, billing, memory) lives in another private repository and is not built here. This monorepo is what we intend to open source later.

**Build approach:** Tracer Bullet (prove one real path through every layer before widening scope).
**Weight profile:** multi tenant and Instagram were `full`; new platform adapters are `full`; schema tidy ups are `lean`.

**Repo split:** SaaS product scope lives in the private product repo. Features below marked `dropped` were moved there so this file only tracks MCP work.

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| 1 | SocialMCP core layer | Foundation | existing |
| 2 | MCP reliability and platform safety fixes | Foundation | existing |
| 3 | Multi tenant identity and data isolation | Foundation | done |
| 4 | Product database for hosted SaaS | Foundation | dropped |
| 5 | Orchestration backend skeleton | Slice 1 | dropped |
| 6 | Thin web OAuth and account connect | Slice 1 | dropped |
| 7 | Instagram publish adapter | Slice 1 | done |
| 8 | Review mode publish loop | Slice 1 | dropped |
| 9 | Subscription tier model | Slice 2 | dropped |
| 10 | Setup agent and business profile | Slice 2 | dropped |
| 11 | WhatsApp channel for agent chat | Slice 2 | dropped |
| 12 | Telegram channel for agent chat | Slice 2 | dropped |
| 13 | Web product UI | Slice 2 | dropped |
| 14 | Structured memory and correction loop | Slice 3 | dropped |
| 15 | Autonomous mode and trust threshold | Slice 3 | dropped |
| 16 | Platform webhooks ingestion | Foundation | existing |
| 17 | Video and image generation pipeline | Deferred | dropped |
| 18 | Facebook Pages adapter | Deferred | planned |
| 19 | Analytics and trend detection | Deferred | planned |
| 20 | Selective open source release | Deferred | planned |
| 21 | Management tool schema generalization | Deferred | planned |

## Foundation (shipped)

### 1. SocialMCP core layer · existing

MCP server, platform adapters, OAuth callback API, CLI, worker, shared packages. Developers can plug agents into social tools today in local BYOA mode.
**Done when:** already shipped for Threads (full Meta API) and LinkedIn Personal (self serve publish + engage).
code in `apps/mcp-server/`, `apps/worker/`, `apps/api/`, `packages/adapters/`

### 2. MCP reliability and platform safety fixes · existing

Per platform text composition, publish preview, worker retry backoff, adapter registry, publishability guards, account resolution, and related regression tests.
**Done when:** BUG_FIX_PLAN items 1, 2, 3, 5, 6 complete; code review fixes verified by tests.
code in `apps/mcp-server/src/tools/`, `packages/adapters/src/registry.ts`, `apps/worker/src/`

### 3. Multi tenant identity and data isolation · full · done

Real per user context on every tool call, OAuth session, post, schedule, and publish log. Product callers use a signed JWT (`sub` = user id). Local BYOA uses `SOCIALMCP_USER_ID` or `user_local_default`.
**Done when:** every data row and tool handler resolves `userId` from authenticated context; two users cannot read or publish to each other's accounts; local BYOA still works.
**Spec:** [0005](../specs/0005-multi-tenant-identity.md)
**Code:** `apps/mcp-server/src/lib/context.ts`, `packages/database/src/schema.ts`, `packages/oauth/`, `apps/api/`, `apps/worker/`
- [x] Design it (spec): `/architect multi tenant identity and data isolation`
- [x] Build it: /develop multi tenant identity and data isolation
  - [x] Migration: users.status + oauth_sessions.userId (AC-1, AC-3)
  - [x] ToolContext userId + JWT helpers + local env identity (AC-1, AC-6)
  - [x] Scope MCP/OAuth/worker queries by userId (AC-2, AC-3, AC-4)
  - [x] Two user isolation tests + BYOA regression (AC-5)
- [x] Verify it: /check verify multi tenant identity and data isolation
- [x] Test it: /test multi tenant identity and data isolation

### 7. Instagram publish adapter · full · done

Instagram Graph via Facebook Login for business or creator accounts: IMAGE / VIDEO / REELS / CAROUSEL / STORIES publish, media+comment management, insights, limits, and webhooks.
**Done when:** MCP publish and management tools work for a connected Instagram account; capability flags match Graph surface (excluding DMs/shopping/Pages).
**Specs:** [0001](../specs/0001-instagram-publish-adapter.md) (v1 image), [0004](../specs/0004-instagram-full-graph.md) (full Graph)
**Code:** `packages/adapters/src/meta/instagram*.ts`, `apps/api/src/routes/oauth.ts`, `apps/api/src/routes/webhooks-instagram.ts`, `apps/mcp-server/src/lib/platforms.ts`, `apps/worker/src/process-due.ts`
- [x] Design it (spec): `/architect Instagram publish adapter` + full Graph expansion
- [x] Build it: image Tracer Bullet + VIDEO/REELS/carousel/Stories + management MCP + webhooks
- [x] Verify/test: unit + MCP mocked Graph routing

### 16. Platform webhooks ingestion · existing

Threads and Instagram webhook verify + store redacted events. Autonomous reply and operator chat triggers belong in the SaaS repo.
**Done when:** subscription verify and signed POST ingest work for Threads and Instagram; events land in `platform_webhook_events`.
code in `apps/api/src/routes/webhooks-threads.ts`, `apps/api/src/routes/webhooks-instagram.ts`

## Moved to private SaaS repo (dropped here)

These stay in the table for history. Do not design or build them in this monorepo.

| # | Feature | Why dropped here |
|---|---------|------------------|
| 4 | Product database for hosted SaaS | Product Postgres / profiles / tiers live in the SaaS repo |
| 5 | Orchestration backend skeleton | LLM + tool loop is SaaS |
| 6 | Thin web OAuth and account connect | Product UI starts connect; MCP still owns token storage + callbacks |
| 8 | Review mode publish loop | SaaS approval UX calling MCP publish tools |
| 9 | Subscription tier model | SaaS |
| 10 | Setup agent and business profile | SaaS |
| 11 | WhatsApp channel for agent chat | SaaS |
| 12 | Telegram channel for agent chat | SaaS |
| 13 | Web product UI | SaaS |
| 14 | Structured memory and correction loop | SaaS |
| 15 | Autonomous mode and trust threshold | SaaS |
| 17 | Video and image generation pipeline | SaaS job queue + storage |

## Deferred (MCP still owns)

### 18. Facebook Pages adapter · needs a decision · full

Official Pages publish and management after Instagram and multi tenant stay stable.
**Done when:** a connected Facebook Page can publish through MCP tools with the same safety and account scoping as other platforms.
- [ ] Design it (spec): `/architect Facebook Pages adapter`

### 19. Analytics and trend detection · needs a decision · medium

MCP side insights and snapshots once posting volume justifies it. Product dashboards stay in SaaS.
**Done when:** documented analytics tools exist for supported platforms without leaking cross tenant data.
- [ ] Design it (spec): `/architect analytics and trend detection`

### 20. Selective open source release · needs a decision · medium

Publish this execution layer for others to use while the SaaS product stays private.
**Done when:** license, package surface, and secret free defaults are documented; no product app code ships in the OSS cut.
- [ ] Design it (spec): `/architect selective open source release`

### 21. Management tool schema generalization · lean

BUG_FIX_PLAN item 4; fold into platform expansion rather than a standalone product feature.
**Done when:** shared management schemas reduce per platform duplication without breaking existing tools.
- [ ] Build it: `/develop management tool schema generalization`

## Legend

**The decision box.** Every feature that needs a decision carries one sub task whose label ends with `(spec)`. `/architect` owns that step.

**Feature lifecycle**

| State | Set by | The feature shows |
|---|---|---|
| `planned` · needs a decision | `/scope` | one box: `Design it (spec): /architect <feature>` |
| `in-progress` (designed) | `/architect` at spec capture | `Design it` ticked; spec linked; `Build it` milestones; `Verify it` + `Test it` |
| `done` | `/test`, then `/sync` | all boxes ticked |
| `existing` | `/scope` brownfield | shipped before this workflow; no task list |
| `dropped` | `/scope` replan | left for history; not active work in this repo |

**Next step** = the first unticked box on the lowest numbered active `planned` feature (skip `dropped`).

**Weight `full`** = fresh model `/check review` warranted before merge.

**Approach** = Tracer Bullet for the whole project unless a feature tag says otherwise.

## References

### Project sources

- `docs/MASTER_PLAN.md` (historical product vision; SaaS work continues in the private product repo)
- `docs/BUG_FIX_PLAN(1).md` (completed MCP fixes and deferred schema item)
- `README.md` (current SocialMCP core capabilities and BYOA model)
- `docs/specs/0005-multi-tenant-identity.md` (JWT / userId contract for product callers)

### Practices and standards

- This repo is execution only; product UI and orchestration stay private (basis: OSS MCP without shipping the SaaS)
- Foundations before new platforms: multi tenant before more adapters at scale (basis: MASTER_PLAN section 3)
- Tracer Bullet sequencing for each adapter: connect → validate → publish → status (basis: vertical slice ships real value early)
- Model decides, code executes lives in the SaaS caller; this layer validates and runs tools (basis: MASTER_PLAN section 2)
- SQLite for local MCP / BYOA; product Postgres belongs in the SaaS repo (basis: concurrency and OSS boundary)

### Links (web verified)

- [Instagram content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing) (Meta for Developers)
- [Model Context Protocol architecture](https://modelcontextprotocol.io/docs/learn/architecture) (modelcontextprotocol.io)
