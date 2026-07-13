# 0001. Instagram publish adapter

**Date**: 2026-07-13
**Status**: Accepted

## Summary

SocialMCP will publish to Instagram through the official Graph API using Facebook Login on the same Meta app as Threads. Version one ships a thin end to end path: connect one business account, validate a single JPEG post with caption, publish now or on schedule through the existing worker. We store a long lived Facebook user token and resolve a fresh Page access token at publish time. Video, Reels, and carousel come in later slices after image publish is proven in production code.

## Context

Instagram is feature seven in Slice one of the product scope. Step one smoke test passed on Graph API v21.0 for account **@zayntechinfo** linked to Facebook Page **Zayn Tech**. Platform setup is documented in `docs/platform-setup/instagram.md`. Threads and LinkedIn Personal already prove the adapter registry, MCP publish tools, encrypted tokens, and worker scheduling patterns.

Draft code exists under `packages/adapters/src/meta/instagram*` but is not registered, exported, or wired to OAuth, MCP, or the worker. The draft adapter targets image, video, Reels, and carousel in one pass. Scope and build approach (Tracer Bullet) call for a thin vertical slice first.

Instagram requires a professional account linked to a Facebook Page, public HTTPS media, and cannot publish text only posts. Business Manager managed Pages need the `business_management` scope for `/me/accounts` to return data. Multi tenant identity (feature three) is still planned; this adapter must work in local BYOA mode with `user_local_default` like Threads today.

## Requirements

**User stories**:
- As a developer using SocialMCP locally, I want to connect my Instagram business account so the agent can publish on my behalf.
- As an agent caller, I want `validate_post` to reject invalid Instagram posts before publish.
- As an agent caller, I want `publish_now` and `schedule_post` to publish a single image with caption to Instagram using the same confirm and dry run guards as Threads.

**Acceptance criteria**:
- **AC-1**: `connect_account` for `platform: "instagram"` completes Facebook Login OAuth, resolves `instagram_business_account`, and upserts a `connected_accounts` row with `platform=instagram` and `platformAccountId` equal to the IG user id.
- **AC-2**: `validate_post` rejects posts with no media URLs and rejects non HTTPS media URLs for Instagram.
- **AC-3**: `validate_post` accepts one public HTTPS image URL and a caption up to 2200 characters.
- **AC-4**: `publish_now` with `confirm: true` creates a media container, polls until `FINISHED`, calls `media_publish`, and writes a success row to `publish_logs` with `platformPostId`.
- **AC-5**: `schedule_post` stores a due row and `pnpm dev:worker` publishes it when due using the same adapter path as `publish_now`.
- **AC-6**: When the stored Facebook user token is within seven days of expiry, publish or connect refresh exchanges it via `fb_exchange_token` and persists the new encrypted token and `expiresAt`.
- **AC-7**: At publish time the system resolves a Page access token by calling `/me/accounts` (or `/me/assigned_pages` fallback) with the stored user token and matching `facebookPageId` from metadata, then uses that Page token for `media` and `media_publish`.
- **AC-8**: `instagram` is registered in `packages/adapters/src/registry.ts` and `platformCapabilities` reports `status: "available"` with image publish and public media URL requirements.
- **AC-9**: If OAuth finds multiple Pages with linked IG accounts, connect stores the first eligible account and returns a warning listing other usernames or Page names skipped.
- **AC-10**: `get_post_status` for Instagram reads local `publish_logs` and scheduled rows only; live Graph lookup is not required in v1.

## Options considered

### Option 1: Tracer Bullet image only, wire existing patterns

Extend Threads and LinkedIn wiring with Facebook Login OAuth, user token storage, Page token resolution at publish, and an image only adapter slice. Defer video and carousel to follow up work.

**Pros**:
- Matches scope build approach and Step one proof.
- Smallest blast radius; reuses registry, worker, and MCP guards.
- Draft adapter can be trimmed rather than rewritten from scratch.

**Cons**:
- Draft adapter code for video and carousel is removed or gated until later.
- Page token fetch on every publish adds one Graph round trip.

### Option 2: Ship full draft adapter (image, video, Reels, carousel)

Register the existing `InstagramAdapter` as written and wire OAuth in one pass.

**Pros**:
- Faster feature parity on paper with capability flags already in the draft.

**Cons**:
- More failure modes before first production publish path is proven.
- Harder to test and debug; conflicts with Tracer Bullet scope intent.

### Option 3: Instagram Login separate from Threads Meta app

Use `graph.instagram.com` and Instagram Login scopes instead of Facebook Login.

**Pros**:
- Separate token domain from Threads.

**Cons**:
- New app product setup, new env vars, diverges from Step one and platform setup doc.
- Does not reuse `META_CLIENT_ID` and `META_CLIENT_SECRET`.

## Decision

**Chosen option**: Option 1: Tracer Bullet image only, wire existing patterns

Implement Instagram publish by mirroring Threads container polling on `graph.facebook.com`, Facebook Login OAuth on the shared Meta app, user token storage with Page token resolution at publish, and v1 media limited to a single JPEG image plus caption.

**Implementation skills**: none (no community skills in AGENTS.md for this monorepo)

## Rationale

Option 1 matches the confirmed Tracer Bullet approach in `docs/scope/scope.md` and the engineer's choices: first eligible account at connect, image only in v1, user token stored with Page token resolved at publish. Step one already proved lookup and publish with Page token from `/me/accounts` (basis: `docs/plans/instagram_step1_results.md`). Option 2 ships untested video and carousel paths before the core connect and publish loop is wired. Option 3 breaks the documented Facebook Login path and same Meta app decision.

The Page token per publish round trip is acceptable because Page tokens are short lived and tying publish to the stored `facebookPageId` avoids stale Page tokens in the database. Runner up Option 2 remains the follow up once image publish is green in unit tests and opt in live smoke.

## Feature design

**Data model sketch**:

No new tables. Reuse `connected_accounts`:

| Field | Value for Instagram |
|-------|---------------------|
| `platform` | `"instagram"` |
| `platformAccountId` | IG user id (`instagram_business_account.id`) |
| `accessTokenEncrypted` | Long lived **Facebook user** access token |
| `expiresAt` | User token expiry from OAuth exchange |
| `scopes` | Comma separated granted scopes including `business_management` |
| `status` | `active` or `reconnect_required` |
| `metadataJson` | See below |

`metadataJson` shape (JSON string):

```json
{
  "facebookPageId": "string",
  "facebookPageName": "string | null",
  "igUserId": "string",
  "username": "string | null",
  "igDisplayName": "string | null",
  "tokenIssuedAt": "ISO8601 string",
  "connectWarning": "string | null"
}
```

`connectWarning` is set when multiple IG accounts were found and only the first was stored (AC-9).

**State transitions**:

`connected_accounts.status`:
- `active` → `reconnect_required` when user token expired or refresh fails
- `reconnect_required` → `active` after successful `connect_account` again

Publish container polling: `IN_PROGRESS` → `FINISHED` | `ERROR` | `EXPIRED` (same semantics as Threads adapter)

**API surface**:

| Surface | Method / tool | Key inputs | Key outputs | Auth | Key errors |
|---------|---------------|------------|-------------|------|------------|
| OAuth callback | `GET /oauth/instagram/callback` | `code`, `state` | redirect HTML, upsert account | session state | invalid state, no IG account |
| Connect | `connect_account` | `platform: "instagram"` | authorize URL | local user context | scaffold if env missing |
| Validate | `validate_post` | `platforms: ["instagram"]`, text, `options.mediaUrls` | valid, errors, warnings | connected account | no account |
| Publish | `publish_now` | `confirm: true`, media URL | `platformPostId`, logs | Page token via resolver | AUTH_ERROR, VALIDATION_FAILED |
| Schedule | `schedule_post` | `scheduledAt`, media URL | schedule id | same as publish | same |
| Worker | internal | due `scheduled_posts` | publish result | token resolver | retry backoff (existing) |

Graph API calls (adapter internal):

| Step | Endpoint | Token |
|------|----------|-------|
| Resolve Page token | `GET /me/accounts?fields=id,name,access_token,instagram_business_account{...}` | User token |
| Create container | `POST /{ig-user-id}/media` | Page token |
| Poll | `GET /{container-id}?fields=status_code` | Page token |
| Publish | `POST /{ig-user-id}/media_publish` | Page token |

**Key invariants**:
- Instagram publish must not run without at least one HTTPS media URL.
- `platformAccountId` on the row must match `metadataJson.igUserId`.
- Page token used for publish must belong to `metadataJson.facebookPageId`.
- OAuth scopes must include `business_management` for Business Manager Pages.
- Carousel and video publish code must not be reachable in v1 (validate rejects more than one media URL for Instagram until a follow up slice).

**Security model**:
- Same local BYOA model as Threads: one dev user context, encrypted tokens at rest with `TOKEN_ENCRYPTION_KEY`.
- No token fields returned from `list_connected_accounts`.
- `publish_now` requires `dryRun: true` or `confirm: true` (existing guard).
- Multi tenant isolation deferred to feature three; adapter must not assume cross user access.

**Configuration required**:
- `META_CLIENT_ID`, `META_CLIENT_SECRET`: shared Meta app (Threads)
- `INSTAGRAM_REDIRECT_URI`: Facebook Login callback, HTTPS localhost
- `INSTAGRAM_GRAPH_API_VERSION`: default `v21.0`, used by adapter and OAuth helpers
- `TOKEN_ENCRYPTION_KEY`, `SSL_KEY_PATH`, `SSL_CERT_PATH`: existing

**Critical test scenarios**:
- Happy path: mocked Graph returns accounts, container, FINISHED, publish id → `publishPost` ok, verifies **AC-4**, **AC-7**
- Validation: text only post → `validatePost` invalid, verifies **AC-2**
- Validation: one HTTPS JPEG URL and caption → valid, verifies **AC-3**
- Token refresh: near expiry user token triggers `fb_exchange_token` mock, verifies **AC-6**
- Multi account connect: two Pages in `/me/accounts` → first stored, warning in metadata, verifies **AC-9**
- Registry: `getAdapter("instagram")` defined and `isPublishablePlatform("instagram")` true, verifies **AC-8**

## Build plan

Tracer Bullet ordering: prove connect and token resolution, then image publish through MCP and worker.

1. Add `business_management` to `INSTAGRAM_OAUTH_SCOPES`, extend `fetchInstagramBusinessAccounts` to request `access_token`, add `resolveInstagramPageAccessToken(userToken, facebookPageId)` helper with `/me/accounts` and `/me/assigned_pages` fallback, satisfies **AC-7** — [x]
2. Implement `GET /oauth/instagram/callback` branch in `apps/api/src/routes/oauth.ts`: code exchange, long lived user token, pick first IG account, upsert `connected_accounts`, set `metadataJson` and optional `connectWarning`, satisfies **AC-1**, **AC-9** — [x]
3. Wire `connect_account` and CLI `socialmcp connect instagram` with Facebook Login authorize URL and `INSTAGRAM_REDIRECT_URI`, satisfies **AC-1** — [x]
4. Implement `getValidInstagramTokenForAccount` in `packages/database/src/account-tokens.ts` using `instagram-token.ts` user refresh, satisfies **AC-6** — [x]
5. Replace or trim `InstagramAdapter` for v1: single JPEG `image_url`, caption via `composeInstagramCaption`, reject multiple media URLs, container poll defaults 5s x 24, satisfies **AC-2**, **AC-3** — [x]
6. Register adapter in `registry.ts`, export from `packages/adapters/src/index.ts`, set `platformCapabilities.instagram` to available with image only flags, satisfies **AC-8** — [x]
7. Wire `apps/mcp-server/src/lib/platforms.ts` token resolver and content type inference (media required), satisfies **AC-4** — [x]
8. Wire worker `process-due.ts` Instagram token path, satisfies **AC-5** — [x]
9. Unit tests: validate, publish mock flow, token refresh, registry, satisfies **AC-2**, **AC-3**, **AC-4**, **AC-6**, **AC-8** — [x]
10. Document opt in live smoke after connect in platform setup follow up; `get_post_status` local only, satisfies **AC-10** — [x]

## Consequences

**Positive**:
- Third publish platform in the registry using proven MCP and worker patterns.
- Step one smoke knowledge is encoded in token and lookup helpers.
- Image only v1 reduces App Review and test surface before video and carousel.

**Negative / tradeoffs**:
- Extra Graph call per publish to resolve Page token.
- Users with multiple IG accounts must reconnect or use a different product feature later to switch accounts.
- Draft carousel and video code is removed or disabled until follow up, possible throwaway work.
- `business_management` scope may need App Review explanation for SaaS launch.

**Neutral**:
- Same Meta app credentials as Threads; separate redirect URI for Facebook Login.
- Instagram capability flags in shared package will under report video and carousel until follow up slices land.

## Follow-up

- [ ] Slice two: single video and Reels publish (`media_type=VIDEO` / `REELS`) after image v1 is verified
- [ ] Slice three: carousel up to ten items
- [ ] Account picker when multiple Pages have linked IG accounts (product UI)
- [ ] `get_post_status` live lookup via Graph optional field
- [ ] `get_platform_limits` for Instagram (`content_publishing_limit`)

## Migration plan

**Strategy**: strangler (new platform wiring alongside unchanged Threads and LinkedIn)

**Phases**:
1. Land OAuth and token helpers without changing existing platforms
2. Register adapter and enable MCP publish behind capability `available`
3. Opt in live connect and publish on dev tester account

**Rollback**: Remove registry entry and OAuth branch; set capability back to `planned`; no data migration to revert

**Risks**: Page token resolution fails if user loses Page role; stale draft adapter confuses implementers if not trimmed clearly

## References

**Project sources**:
- `docs/platform-setup/instagram.md` (OAuth, scopes, publish flow, troubleshooting)
- `docs/plans/instagram_step1_results.md` (verified IDs and publish proof)
- `docs/plans/instagram_publish_plan.md` (chronological plan Steps 4 to 6)
- `packages/adapters/src/meta/threads.adapter.ts` (container poll pattern)
- `scripts/smoke-instagram-step1.mjs` (lookup and publish sequence)

**Practices & standards**:
- Tracer Bullet vertical slice before widening media types
- Strangler pattern for adding a new adapter without rewriting Threads or LinkedIn
- Encrypted token storage and confirm gated publish (existing SocialMCP guards)
