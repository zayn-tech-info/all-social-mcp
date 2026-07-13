# Review, Instagram publish adapter (feature-scope), 2026-07-13

**Reviewed by**: claude-sonnet-5-thinking-high (author on Composer)
**Scope**: 25 files (17 implementation + 8 test), feature-scope review against spec 0001, no git diff available
**Verdict**: Approve with nits

## Summary

This lands the Tracer Bullet Instagram image-publish slice exactly as spec'd: Facebook Login OAuth on the shared Meta app, a user-token-plus-per-publish-Page-token resolution model, and a deliberately narrow adapter that rejects anything but a single HTTPS JPEG. The wiring through the registry, MCP tools, worker, and CLI mirrors the existing Threads/LinkedIn patterns closely and consistently threads `AUTH_ERROR` → `reconnect_required` through all three call sites. All 75 adapter tests, 34 mcp-server tests, and the worker's Instagram integration test pass, and `pnpm -r typecheck` is clean across the monorepo. The main gaps are a missed pagination case on the `/me/accounts` Page lookup, a few small inconsistencies with the sibling Threads adapter's error-code conventions, and two integration paths (`publish_now` live-publish and the `/oauth/instagram/callback` route) that are exercised only indirectly rather than by a dedicated test.

## Major

### 🟠 `/me/accounts` and `/me/assigned_pages` lookups ignore pagination, `packages/adapters/src/meta/instagram-oauth.ts:53-74`
**Problem**: `fetchPageRows` reads only `body.data` from the Graph API response and never follows `paging.next`. Facebook Graph list endpoints default to ~25 items per page.
**Why it matters**: For any Facebook user who manages more Pages than fit on one page (a Business Manager admin, an agency account — exactly the kind of account the spec calls out for `business_management` scope), the target Page/IG account can silently be missing from the first page. `pickInstagramConnectAccount` would then pick the wrong "first eligible" Page at connect time (AC-1/AC-9), and `resolveInstagramPageAccessToken` would throw "No Page access token found" at every publish for a Page that actually exists (AC-7) — with no signal to the user that pagination, not a real permissions problem, is the cause.
**Suggested fix**: Follow `paging.next` (or pass a larger `limit` and loop) in `fetchPageRows` until the response is exhausted, or explicitly document this as a known v1 limitation in the spec's Consequences section if it's an accepted tradeoff.

## Minor

### 🟡 Connect can store a Page with no Page access token, `packages/adapters/src/meta/instagram-oauth.ts:31-51`
**Problem**: `mapPageRows` only requires `instagram_business_account.id` and `page.id`; it does not require `page.access_token` to be present. `pickInstagramConnectAccount` can therefore select a Page as "eligible" even when `pageAccessToken` is `null`.
**Why it matters**: `connect_account` will report success, but the very first publish attempt fails with `PAGE_TOKEN_RESOLUTION_FAILED` and the account gets marked `reconnect_required` — a confusing loop for the developer, who has no indication at connect time that the selected Page can't actually be used.
**Suggested fix**: Treat a Page without `access_token` as ineligible in `mapPageRows`/`pickInstagramConnectAccount` (skip it, list it in `connectWarning`), so the invariant "the stored account is publishable" holds right after connect.

### 🟡 Dead `parseIssuedAt` helper, no age-gate on Instagram token refresh, `packages/adapters/src/meta/instagram-token.ts:32-53`
**Problem**: `parseIssuedAt` is copy-pasted verbatim from `threads-token.ts` but is never called anywhere in `instagram-token.ts`. In the Threads sibling, the equivalent function backs a `too_new` check (`THREADS_TOKEN_MIN_AGE_BEFORE_REFRESH_MS`) that `shouldRefreshInstagramToken` has no counterpart for.
**Why it matters**: Facebook's `fb_exchange_token` grant (used here) doesn't have the same documented 24h-minimum-age constraint as Threads' `th_refresh_token`, so omitting the gate may well be intentional and correct — but the unused, unexplained dead code makes that intent illegible to the next reader and looks like an incomplete port.
**Suggested fix**: Either remove `parseIssuedAt` if the age gate genuinely isn't needed for Facebook Login tokens, or add a short comment explaining why Instagram's refresh decision doesn't need it (unlike Threads).

### 🟡 "No linked IG account" is an untyped `Error`, breaks the route's structured error contract, `packages/adapters/src/meta/instagram-oauth.ts:174-178` (thrown), consumed at `apps/api/src/routes/oauth.ts:255-357`
**Problem**: `pickInstagramConnectAccount` throws a plain `Error` when no Page has a linked `instagram_business_account`. Every other expected failure in the `/oauth/:provider/callback` handler (missing code, missing credentials) throws a typed `OAuthError` with a specific `code` and HTTP status, which the `catch` block maps to 400/409/410.
**Why it matters**: This specific failure — explicitly called out in the spec's own API surface table as an expected error ("no IG account") — falls through to the generic `OAUTH_CALLBACK_FAILED` / 500 branch instead of a structured 4xx, which is worse for both the CLI's polling loop and any future UI trying to distinguish "connect failed because your account isn't eligible" from "connect failed because of a server bug".
**Suggested fix**: Wrap the "no Page with a linked IG account" case in an `OAuthError` (e.g. `INSTAGRAM_ACCOUNT_NOT_FOUND`, 400) so it surfaces the same way as the other documented callback errors.

### 🟡 `mapHttpError`'s catch-all conflates polling failures with publish failures, `packages/adapters/src/meta/instagram.adapter.ts:32-44`
**Problem**: Unlike `threads.adapter.ts`'s `mapHttpError` (which has distinct branches for `"container creation"`, `"publishing action"`, `"delete"`, and a catch-all `THREADS_API_ERROR`), the Instagram version's catch-all maps *any* action other than `"container creation"` — including `"container status polling"` — to `PUBLISH_EXECUTION_FAILED`.
**Why it matters**: A container that fails to reach `FINISHED` during polling and a container that fails during the actual `media_publish` call are different failure modes, but both surface with the same error code, making triage from `publish_logs.errorCode` harder than it needs to be, and it's an unnecessary deviation from the sibling adapter's established convention.
**Suggested fix**: Give `"container status polling"` its own code (e.g. `CONTAINER_STATUS_FAILED`) so the three Graph steps remain distinguishable, matching the granularity Threads already has.

### 🟡 `publish_now` has no direct Instagram integration test, `apps/mcp-server/src/tools/service.test.ts`
**Problem**: `service.test.ts` has dedicated `publishNowTool` tests for Threads (`:322`) and LinkedIn (`:395`) that mock the platform API end-to-end, but Instagram's `publishNowTool` path (as opposed to `schedule_post`, tested at `:435`) is only exercised indirectly — via the adapter's own unit test and the worker's scheduled-publish integration test.
**Why it matters**: `publishNowTool` has extra logic beyond what the worker path exercises (account lookup via `resolveAccountsForPlatforms`, the `AUTH_ERROR` → `reconnect_required` update, `publish_logs` insert with `tokenRefreshed`), and none of that is verified specifically for Instagram's token-resolution branch (`getValidInstagramTokenForAccount`) inside `publishNowTool` itself. AC-4's "happy path" scenario is nominally covered at the adapter level, but not through the actual tool a caller invokes.
**Suggested fix**: Add a `publish_now` test for Instagram mirroring the existing Threads/LinkedIn ones (seed a connected account, mock the Graph calls, assert the `publish_logs` row and `platformPostId`).

### 🟡 Instagram OAuth callback route has no dedicated test, `apps/api/src/routes/oauth.ts:255-357`
**Problem**: The ~100-line Instagram branch (code exchange → long-lived exchange → `fetchInstagramBusinessAccounts` → `pickInstagramConnectAccount` → upsert with `metadataJson`) has no test exercising the route itself; only the extracted pure helpers (`pickInstagramConnectAccount`, `mapPageRows` indirectly) are unit tested.
**Why it matters**: This is the code that actually implements AC-1 and AC-9 end-to-end (the upsert shape, `connectWarning` propagation into `metadataJson`, the `expiresAt`/`tokenIssuedAt` computation). That said, this mirrors the pre-existing convention for this app — `apps/api` has no test script and neither the Threads nor LinkedIn callback branches have route-level tests either, so this isn't a regression introduced by this change, just an existing gap the Instagram branch inherits.
**Suggested fix**: Optional / follow-up: if `apps/api` ever gets test infrastructure, prioritize the Instagram branch given its multi-account selection logic is the newest and least battle-tested of the three.

## Nits

- ⚪ `packages/adapters/src/meta/instagram-oauth.ts:62-65`, `:89-92`, `:119-122`: Facebook access tokens (including the client secret in the two token-exchange calls) travel as GET query-string parameters. This matches Facebook's documented API shape and mirrors the existing Threads/LinkedIn pattern in this codebase, but query strings are more likely to end up in proxy/access logs than POST bodies — worth a one-line note if this is ever revisited.
- ⚪ `packages/adapters/src/meta/instagram.adapter.ts:191-196`: `getPostStatus` is unreachable in the current wiring (`getPostStatusTool` only calls live lookup for `platform === "threads"`), so the "not enabled in v1" stub is effectively dead code today — fine per AC-10, but worth a comment noting it's pre-wired for a future slice rather than currently reachable.

## Strengths

- The container-poll/publish flow in `instagram.adapter.ts` is a faithful, minimally-adapted port of the proven Threads pattern, and the v1 scope limits (single image, reject >1 media URL, reject text-only) are enforced directly in `validatePost` rather than left to caller discipline.
- Token handling cleanly separates two different concerns — long-lived user token refresh (`resolveInstagramAccessToken`, gated by a clear 7-day window) and per-publish Page token resolution (`resolveInstagramPageAccessToken`, with an `/me/assigned_pages` fallback) — each independently unit tested with real encryption round-trips.
- `AUTH_ERROR` → `reconnect_required` is threaded consistently through `publishNowTool`, `getValidInstagramTokenForAccount`, and the worker's `process-due.ts`, matching the existing account lifecycle contract used by Threads and LinkedIn.
- `pickInstagramConnectAccount`'s multi-account warning logic (AC-9) is a small, pure, well-tested function, which makes the "first eligible account, warn about the rest" business rule easy to verify in isolation.
- Full test suite (75 adapter + 34 mcp-server + 9 worker tests) passes, and `pnpm -r typecheck` is clean across all 9 typechecked workspace packages.

## Test coverage

Well covered: validation rules (no media, >1 media, HTTPS-only, caption length) at both the adapter and MCP `validate_post` layers; the container-create → poll → publish happy path and an `AUTH_ERROR` mapping case; token near-expiry refresh via `fb_exchange_token` and expired-token → `reconnect_required`; multi-account picking and warning generation; registry/capability wiring (`isPublishablePlatform`, `getAdapter`); `schedule_post` writing scheduled rows for Instagram and the worker picking them up end-to-end with mocked Graph calls; `get_post_status` returning local-only data for Instagram (AC-10).

Gaps (all Minor, noted above): no test drives `publishNowTool` for Instagram directly (only `schedule_post` + the worker's scheduled path exercise the live-publish token/account flow); the `/oauth/instagram/callback` route itself is untested (only its extracted helpers are), consistent with the pre-existing lack of route tests for Threads/LinkedIn in `apps/api`; no test covers Graph API pagination on `/me/accounts`, since the implementation doesn't handle it (see Major finding).

