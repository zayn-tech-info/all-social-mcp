# 0005. Multi tenant identity and data isolation

**Date**: 2026-07-15
**Status**: Accepted

## Summary

SocialMCP today pretends every caller is one shared local user (`user_local_default`). This decision replaces that stub with a real per user identity on every tool call, OAuth connect session, post, schedule, and publish log, while keeping local BYOA (bring your own app) working through an explicit env user id. This repository is the MCP execution layer only. The product GUI and its main backend live in another repository. Two users must never see or publish with each other’s connected accounts. Product login UI, product Postgres, and org seats stay out of this feature and out of this repo.

## Context

A separate product backend will call into this MCP layer when a customer connects platforms or publishes. Without a stable `userId` on every SocialMCP row and handler, that product cannot safely serve more than one customer. The schema already stores `userId` on most tables, but MCP tools call `ensureLocalDefaultUser` and some list paths read all rows. Platform OAuth sessions are not bound to a user. Feature 4 (heavier storage for this execution layer) stays separate; product profile, billing, and app UI data live in the other repo’s database. This feature stays on SQLite + Drizzle here and makes tenant boundaries enforceable in the execution layer first.

**Confirmed Stage (a)**: one user equals one tenant; product callers use a signed JWT (`sub` = user id), local MCP uses `SOCIALMCP_USER_ID` or `user_local_default`, worker trusts `userId` on the row; hard isolation on owned tables; out of scope here: login UI, managed OAuth UI, Postgres cutover, billing seats, org invites.

## Requirements

**User stories**:
- As a local developer, I want MCP and CLI tools to run as an explicit user id (defaulting to the familiar local id) so BYOA keeps working.
- As the product backend in another repository, I want to call SocialMCP with a signed bearer token whose subject is my customer’s user id so publish and connect stay scoped to that customer.
- As a SaaS operator, I want hard isolation so one user cannot read or mutate another user’s accounts, posts, schedules, media, or publish logs.

**Acceptance criteria**:
- **AC-1**: `ToolContext` always carries a resolved `userId`. Local MCP uses `SOCIALMCP_USER_ID` when set, otherwise seeds and uses `user_local_default`. Callers from the product backend resolve `userId` from a verified JWT (`sub`). This repo does not implement product signup or login UI.
- **AC-2**: Every create/list/get/update/cancel path for connected accounts, posts, post variants (via parent post ownership), scheduled posts, media assets, and publish logs filters by that `userId`. Cross user resource ids return the same not found style error as a missing id (no existence leak).
- **AC-3**: New platform OAuth connect sessions store `userId`. Callback upsert of `connected_accounts` uses that same `userId`. A session without a user cannot complete connect.
- **AC-4**: Worker publish and webhook processing never invents a user. They use `userId` already on the scheduled row or the connected account linked to the event.
- **AC-5**: Automated tests prove two seeded users cannot list or publish through each other’s connected accounts; local single user BYOA path still passes existing tool tests.
- **AC-6**: No product signup UI, org membership, or product Postgres migration ships in this feature or this repository.
- **AC-7**: Users with `status=disabled` fail all tools and OAuth start with a clear auth error.

## Options considered

### Option 1: Strangler identity on the current SQLite schema

Add `userId` to `ToolContext`, bind OAuth sessions to a user, scope every query, keep `user_local_default` as the BYOA default when env is unset, verify JWTs issued by the product backend (shared `JWT_SECRET`), and keep only a local dev token helper for tests.

**Pros**:
- Matches existing `userId` columns and Tracer Bullet.
- Local CLI and MCP keep working with minimal ceremony.
- Lets the other repo own people, sessions, and GUI without duplicating auth here.

**Cons**:
- Both repos must agree on the same opaque user id string and shared JWT secret (or equivalent trust).
- Global unique on `(platform, platformAccountId)` still means one SocialMCP user can own a given platform account worldwide.

### Option 2: Org and membership from day one

Introduce `organizations` and `memberships`, put `orgId` on every row, and authorize through roles.

**Pros**:
- Fits future team seats and billing.

**Cons**:
- Scope “Done when” is per user; orgs duplicate work before multi tenant isolation exists.
- Larger migration and harder BYOA story.

### Option 3: Plumbing only (keep always seeding one local user)

Thread `userId` fields without real auth resolution until features 5 and 6.

**Pros**:
- Smallest code change.

**Cons**:
- Does not meet isolation tests or the scope Done when line.
- Leaves list endpoints leaking across users.

## Decision

**Chosen option**: Option 1: Strangler identity on the current SQLite schema

One user equals one tenant. Local BYOA resolves identity from env (or the default local user). The product backend in another repository issues (or forwards) a signed JWT; this layer verifies it and scopes all work to `sub`. The worker trusts `userId` already written on rows. Out of scope in this repo: login UI, managed OAuth product UI, product Postgres, billing seats, org invites.

**Implementation skills**: none (no community skills apply)

## Rationale

The schema already models ownership with `userId`. The failure mode is handlers ignoring it and OAuth sessions floating without an owner. Fixing resolution and query scope is the smallest change that makes a multi customer MCP layer safe for an external product backend. Org tenancy and moving product data into this repo would blur the split you want. Stateless JWT verification with a shared `JWT_SECRET` keeps signup and session UI in the product repo. Runner up was org membership; revisit only if that product needs team seats that must reach this layer.

**Cross repo contract (so the later backend does not fight this design)**:
1. Agree one opaque string as `userId` for a customer. **Product generates it**; SocialMCP upserts `users.id` to that same string when first seen (except local BYOA default).
2. Product backend calls SocialMCP with `Authorization: Bearer <JWT>` where `sub` is that id (or local MCP uses `SOCIALMCP_USER_ID`).
3. SocialMCP remains system of record for connected platform tokens, schedules, and publish logs for that id. Product stores profiles, billing, and chat in its own database keyed by the same id (or a stable map).
4. Do not invent a second ownership model for `connected_accounts` in the product DB.

## Feature design

**Data model sketch**:
- `users`: `id` (PK, opaque string from product; SocialMCP upserts on first JWT/`SOCIALMCP_USER_ID`; local BYOA may seed `user_local_default`), `status` (`active`|`disabled`, default `active`), timestamps. Existing `email` / `displayName` columns may remain unused by product callers (not authoritative).
- `oauth_sessions`: add required `userId` FK → `users.id` (cascade delete). Backfill existing rows to `user_local_default`, then not null.
- Already owned by user: `connected_accounts`, `posts`, `scheduled_posts`, `publish_logs`, `media_assets`, `analytics_snapshots`.
- Authorize `post_variants` and webhook events via parent post or `connected_accounts.userId`.
- Unknown JWT `sub`: auto upsert `users` with that id and `status=active`.
- No `organizations` or session store table in this feature.

**State transitions**:
- User `status`: `active` → `disabled` (disabled users fail identity resolve with auth error). Creation is always `active`.

**API surface**:

| Surface | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| MCP tools (all mutating/list) | tool | existing args | existing | context.userId | not found when cross user or missing; USER_DISABLED when disabled |
| OAuth start (connect_account) | tool / redirect | platform | authorize URL | context.userId baked into oauth_sessions | USER_DISABLED |
| OAuth callback | GET | state, code | upsert account | session.userId | SESSION_UNBOUND, ACCOUNT_CONFLICT |
| Local JWT issue (dev only) | POST `/auth/dev-token` | optional `userId` | `{ token, userId }` | `SOCIALMCP_MODE=local` only | 403 when not local |
| Product Bearer resolve (helper) | verify only | `Authorization` | `userId` | JWT HS256 `sub` issued by product backend | 401 invalid/expired |

**Key invariants**:
- No tool writes a row with a `userId` other than `context.userId`.
- `connected_accounts` lookup for publish always requires `connected_accounts.userId = context.userId` (or scheduled row’s `userId` in the worker).
- Disabled users cannot start OAuth or publish.
- `(platform, platformAccountId)` uniqueness stays global for this feature (one platform account → one SocialMCP user).

**Security model**:
- Tenant = user. No roles beyond “the authenticated user owns their rows.”
- JWT: HS256 with `JWT_SECRET`, claims at least `sub` (user id) and `exp`. Short lived (recommend 1 hour for product; configurable).
- Local MCP: process env is trust boundary (same as today’s local SQLite file). Do not treat env identity as a network security control.
- PII: email on `users` is optional; logs must not print tokens or raw JWT.

**Configuration required**:
- `SOCIALMCP_USER_ID`: optional; local MCP/CLI user id when set; otherwise `user_local_default`
- `JWT_SECRET`: already in `.env.example`; required to verify/issue product JWTs
- `SOCIALMCP_MODE`: `local` enables `POST /auth/dev-token`; other modes refuse it

**Critical test scenarios**:
- Happy path: seed users A and B with separate Threads accounts; A’s `list_connected_accounts` and `publish_now` never see B’s rows, verifies **AC-2**, **AC-5**
- Local BYOA: unset `SOCIALMCP_USER_ID`; tools still seed `user_local_default` and pass schedule/publish unit tests, verifies **AC-1**, **AC-5**
- OAuth bind: connect session created for user A stores `userId=A`; callback writes `connected_accounts.userId=A`, verifies **AC-3**
- Cross user id: user A passes user B’s `connectedAccountId` → not found (same as missing), verifies **AC-2**
- Disabled user: tools and OAuth start fail auth, verifies **AC-7**
- Worker: due row for user A publishes only with A’s token material, verifies **AC-4**
- Dev token: non local mode returns 403 for `/auth/dev-token`, verifies **AC-6** boundary

## Build plan

Ordered for Tracer Bullet: thin end to end identity first, then tighten every surface.

1. **Migration**: add `users.status` (default `active`); add `oauth_sessions.user_id` (backfill to `user_local_default`, then not null + FK + index). Tags **AC-1**, **AC-3**. — [x]
2. **Identity helpers**: resolve `userId` onto `ToolContext` (env / JWT verify + auto upsert); replace `ensureLocalDefaultUser` call sites. Tags **AC-1**. — [x]
3. **JWT verify helpers** (`jose` + `JWT_SECRET`); local only `POST /auth/dev-token` for tests. Product repo issues real JWTs. Tags **AC-1**, **AC-6**. — [x]
4. **Query scoping**: filter list/get/update by `userId` across accounts, posts, schedules, media, publish logs, account resolution. Tags **AC-2**, **AC-5**. — [x]
5. **OAuth ownership**: write `userId` on oauth sessions; callback uses session user for upsert. Tags **AC-3**. — [x]
6. **Worker and webhooks**: trust row/`connected_accounts.userId` only; no inventing local default on publish. Tags **AC-4**. — [x]
7. **Tests**: two user isolation + BYOA regression. Tags **AC-2**, **AC-5**. — [x]

## Migration plan

**Strategy**: strangler

**Phases**:
1. Ship schema columns with backfill so old OAuth rows remain consumable.
2. Deploy identity resolution and scoped queries together so lists stop leaking.
3. Remove reliance on `ensureLocalDefaultUser` name; keep the id string `user_local_default` as the BYOA default only.

**Rollback**: revert app code; JWT helper unused by UI is safe to leave.

**Risks**: forgotten list query without `userId` filter; OAuth sessions created before deploy without `userId` if migration order is wrong; tests that insert accounts without matching users.

## Consequences

**Positive**:
- Multi customer MCP usage is safe for a product backend in another repo.
- Local developers keep a zero config path.
- Product owns people and sessions; this repo owns platform tokens and publish state.

**Negative**:
- Product must issue JWTs with matching `sub` and share `JWT_SECRET`.
- Global platform account uniqueness may block two SocialMCP users sharing one Meta page later.

**Neutral**:
- `jose` becomes a new dependency for JWT.
- Org tenancy remains a follow up after seats.

## Follow-up

- Product repo: signup, session UI, and issuing JWTs whose `sub` matches SocialMCP `users.id`.
- Feature 4 (this repo): only if the MCP execution store itself outgrows SQLite; product profile DB stays in the other repo.
- Thin connect UX may live in the product repo while OAuth callbacks still hit this API.
- Feature 9 style seats/orgs only if the product needs team workspaces that reach this layer.
- Revisit `(platform, platformAccountId)` uniqueness if account transfer between users is required.
