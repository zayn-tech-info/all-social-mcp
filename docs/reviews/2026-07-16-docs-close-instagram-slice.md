# Review, docs/close-instagram-slice, 2026-07-16

**Reviewed by**: Claude Opus 4.8 (author model unknown)
**Scope**: ~68 files, branch vs `main` (merge-base `0f7e5b52`)
**Verdict**: Blocked

## Summary

This branch closes the Instagram slice and lands the multi-tenant identity feature (spec 0005): JWT auth helpers, per-user query scoping, OAuth session ownership, Instagram/Threads webhooks, and a large Instagram Graph adapter. The identity work is mostly solid and consistently applied — worker ownership checks, OAuth callback user binding, and most tool queries scope by `userId`. However, one registered MCP tool (`get_post_status`) was missed during query scoping and leaks another tenant's data *and* triggers publishing-API calls with another tenant's decrypted token. That is a direct violation of spec 0005 AC-2 (the headline feature of this branch) and blocks merge.

## Blockers

### 🔴 `get_post_status` is not scoped by `userId` — cross-tenant read + token misuse, `apps/mcp-server/src/tools/service.ts:738`
**Problem**: `getPostStatusTool` never calls `requireUser` and queries `posts`, `scheduledPosts`, `postVariants`, and `publishLogs` by id only, with no `userId` filter (lines 743–780). It then loads the `connectedAccount` for each log by `connectedAccountId` alone (line 792) and calls `getValidThreadsTokenForAccount` / `getValidTokenForPlatform` to decrypt that account's token and hit the live Threads/Instagram API (lines 802–821). Every other list/get/cancel path in this file scopes by `context.userId` (e.g. `getScheduledPostsTool:670`, `cancelScheduledPostTool:706`, `listConnectedAccountsTool:245`), so this is an omission, not a design choice. It is a registered tool (`get_post_status`, `register.ts:156`).
**Why it matters**: Spec 0005 AC-2 requires every get path to filter by `userId` and return a not-found-style error for cross-user ids "with no existence leak," and AC-7 requires disabled users to fail. For a product backend serving multiple customers over JWT, customer A can pass customer B's `postId`/`scheduledPostId` (or a disabled user can call it) to (1) read B's post title/status, schedule, and publish logs including `platformPostId` and error messages, and (2) cause B's stored token to be decrypted and used against Meta's API. This is a hard-isolation break and cross-tenant action-on-behalf, exactly what this feature exists to prevent. The build plan marks query scoping (step 4) as done, so this contradicts the shipped spec.
**Suggested fix**: Resolve and require the user at the top of the tool (`await requireUser(context)`), and add `eq(posts.userId, context.userId)` / `eq(scheduledPosts.userId, context.userId)` / `eq(publishLogs.userId, context.userId)` to every query in this handler (including the variant and `or(...)` fallback branches). Treat cross-user ids as not found (same error as a missing id). Add an isolation test mirroring the `cancel_scheduled_post` cross-user test.

## Major

### 🟠 No isolation test for `get_post_status`, `apps/mcp-server/src/tools/service.test.ts`
**Problem**: With `TESTS = configured`, the isolation suite covers `list_connected_accounts` (`:879`) and `cancel_scheduled_post` (`:914`), but there is no cross-user test for `get_post_status`, despite it being a security-relevant read path over the same tables. The existing same-user tests (`:122`, `:516`) pass and hide the leak.
**Why it matters**: The missing test is precisely why the Blocker above shipped. AC-5 asks for tests proving two users cannot read each other's data; this path is uncovered.
**Suggested fix**: After scoping the tool, add a test that seeds user B's post + schedule + publish log and asserts user A's `get_post_status` returns the not-found style result and never returns B's rows or `platformStatuses`.

## Minor

### 🟡 OAuth session `consume` is not atomic, `packages/oauth/src/session-service.ts:98-115`
**Problem**: `consume` reads the session, checks `status === "consumed"`, then later updates status to `consumed` in a separate statement. Two concurrent callbacks for the same state can both read `pending` and both proceed before either writes.
**Why it matters**: Local single-user use is fine, but the product-backend path this feature enables could double-consume a session under a race. Low likelihood (random state) but real.
**Suggested fix**: Make the transition a conditional update (e.g. `UPDATE ... SET status='consumed' WHERE id=? AND status='pending'`) and treat "0 rows affected" as already-used.

### 🟡 Missing `JWT_SECRET` surfaces as 401, not a server error, `packages/shared/src/jwt.ts:41` / `apps/api/src/routes/auth.ts:60`
**Problem**: `requireJwtSecret` throws `JwtError("JWT_SECRET_MISSING")` inside `verifyUserJwt`'s try block; it is re-thrown as a `JwtError`, and `/auth/me` maps any `JwtError` to HTTP 401.
**Why it matters**: A server misconfiguration (no secret) is reported to callers as "unauthorized," which is misleading for operators debugging deploys.
**Suggested fix**: Distinguish config errors (`JWT_SECRET_MISSING`) from token errors and return 500 for the former.

## Nits
- ⚪ `apps/api/src/routes/webhooks-instagram.ts:50` / `webhooks-threads.ts:50`, `hub.verify_token` is compared with `===` (non-constant-time); low-risk but the POST path already uses `timingSafeEqual`, so it's inconsistent.
- ⚪ `packages/adapters/src/meta/instagram-webhook.ts:3` and `threads-webhook.ts:3`, the signature-verify + parse + redact helpers are duplicated verbatim across the two files; consider a shared Meta webhook helper.
- ⚪ `apps/worker/src/process-webhooks.ts:1`, `isNull` and `eq` imported but the handler only marks `processedAt`; it's a tracer stub — fine, but leaves webhook events effectively unprocessed (worth a TODO note).

## Strengths
- Constant-time HMAC comparison (`timingSafeEqual`) with proper `sha256=` prefix handling and length-mismatch guard in both webhook verifiers.
- `userId` scoping is applied consistently across the great majority of tools, account resolution (`platforms.ts:80`), and the worker, plus an explicit ownership guard in `process-due.ts:157` (`account.userId !== row.userId`).
- OAuth callback correctly binds `session.userId`, refuses unbound sessions (`OAUTH_SESSION_UNBOUND`), and rejects disabled users on all three providers.
- Instagram adapter cleanly separates container creation / polling / publish, bounds polling retries, and correctly downgrades carousel REELS children to VIDEO.
- Good cross-user regression tests for `list_connected_accounts` and `cancel_scheduled_post`.

## Test coverage
Identity/isolation is well tested for `list_connected_accounts` and `cancel_scheduled_post`, BYOA default-user paths, OAuth binding, and worker publish. Instagram adapter publish/management and webhook signature verification have unit coverage. The notable gap is `get_post_status`, which has happy-path tests but no cross-user isolation test — and is in fact unscoped (see Blocker). One security-relevant read path being both untested for isolation and buggy is the headline coverage issue on this branch.
