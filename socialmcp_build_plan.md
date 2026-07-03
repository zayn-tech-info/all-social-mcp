# SocialMCP Build Plan

**Document purpose:** Practical implementation guide for building SocialMCP from this repository into a developer-first Bring-Your-Own-App MCP server.

**Relationship to master plan:** This file operationalizes `socialmcp_developer_byoa_master_plan.md`. The master plan explains the product vision; this file explains the build order, required setup, environment variables, milestones, and acceptance criteria.

**Current implementation state:** Blank workspace except for the master plan. No existing runtime code is assumed.

---

## 1. Product Definition

SocialMCP is an open-source, developer-first Model Context Protocol server that lets AI agents safely create, validate, schedule, publish, and eventually analyze social content through official platform APIs.

The first version is **BYOA: Bring Your Own App credentials**.

Developers will:

1. Create their own platform developer apps.
2. Store app credentials in `.env`.
3. Run SocialMCP locally or self-hosted.
4. Connect social accounts through OAuth.
5. Store user access and refresh tokens in an encrypted local/self-hosted database.
6. Allow AI clients to call high-level MCP tools.

SocialMCP must not:

- Build a hosted SaaS dashboard in v1.
- Store platform user tokens in `.env`.
- Use scraping, browser automation, cookies, private APIs, captcha bypass, or rate-limit evasion.
- Expose raw social platform API endpoints as MCP tools.
- Send developer credentials or user tokens to any SocialMCP-owned service.

The core architecture is:

```text
AI client
  -> SocialMCP MCP tools
  -> SocialMCP core services
  -> platform adapters
  -> official platform APIs
```

---

## 2. Required Local Setup

### 2.1 Developer prerequisites

Required for MVP 0 and later:

```text
Node.js 22+
pnpm
Git, if the project is initialized as a Git repository later
A terminal environment that can run local Node processes
An MCP-compatible client for testing stdio transport
```

Required once OAuth begins:

```text
Local callback URL, default http://localhost:3333
Platform developer app credentials
SQLite database file
TOKEN_ENCRYPTION_KEY
JWT_SECRET or equivalent local API session secret
```

Required once Threads is implemented:

```text
Meta developer app configured for Threads API permissions
Redirect URI matching SocialMCP local callback URL
Official Threads API docs freshly verified and documented
Test account permissions approved by Meta as required
```

Required once LinkedIn Personal is implemented:

```text
LinkedIn developer app
Redirect URI matching SocialMCP local callback URL
Official LinkedIn docs freshly verified and documented
Member authorization scopes approved as required
```

### 2.2 MCP client setup direction

MVP 0 uses stdio first. This gives the fastest path to local MCP clients such as Claude Desktop, Cursor, and other agent environments that launch MCP servers as subprocesses.

The future HTTP MCP transport can be added after stdio works. HTTP is useful for OpenClaw, n8n, LangGraph, remote agents, and self-hosted integrations.

Important stdio rule:

```text
Never write logs or human-readable output to stdout from the MCP server.
```

For stdio MCP, stdout is reserved for JSON-RPC protocol messages. Logs must go to stderr or a log file.

---

## 3. Environment Variables

Environment variables store app credentials and local infrastructure secrets only. They must not store per-user social access tokens or refresh tokens.

### 3.1 Core SocialMCP variables

```env
# ======================================================
# SocialMCP Core
# ======================================================

NODE_ENV=development
SOCIALMCP_MODE=local
SOCIALMCP_BASE_URL=http://localhost:3333
SOCIALMCP_CALLBACK_BASE_URL=http://localhost:3333

DATABASE_URL=file:./socialmcp.db
TOKEN_ENCRYPTION_KEY=replace-with-32-byte-random-key
JWT_SECRET=replace-with-local-random-secret
LOG_LEVEL=info
```

### 3.2 Meta / Threads variables

These are app credentials created by the developer in Meta's developer portal.

```env
# ======================================================
# Meta / Threads
# ======================================================

META_CLIENT_ID=
META_CLIENT_SECRET=
META_REDIRECT_URI=http://localhost:3333/oauth/meta/callback
```

Threads endpoint URLs, OAuth scopes, publishing limits, media requirements, and review requirements must not be finalized from memory. They must be verified from official Meta docs immediately before implementation.

### 3.3 LinkedIn Personal variables

```env
# ======================================================
# LinkedIn Personal
# ======================================================

LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_REDIRECT_URI=http://localhost:3333/oauth/linkedin/callback
```

LinkedIn scopes, Posts API behavior, status/read support, media upload requirements, and review requirements must be verified from official LinkedIn/Microsoft docs immediately before implementation.

### 3.4 Future connector variables

These are documented early so the repo has one consistent BYOA model.

```env
# ======================================================
# Discord
# ======================================================

DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_REDIRECT_URI=http://localhost:3333/oauth/discord/callback
DISCORD_BOT_TOKEN=

# ======================================================
# TikTok
# ======================================================

TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
TIKTOK_REDIRECT_URI=http://localhost:3333/oauth/tiktok/callback

# ======================================================
# X
# ======================================================

X_CLIENT_ID=
X_CLIENT_SECRET=
X_REDIRECT_URI=http://localhost:3333/oauth/x/callback
X_REQUIRE_COST_CONFIRMATION=true
X_DISABLE_URL_POSTS_BY_DEFAULT=true

# ======================================================
# Reddit
# ======================================================

REDDIT_CLIENT_ID=
REDDIT_CLIENT_SECRET=
REDDIT_REDIRECT_URI=http://localhost:3333/oauth/reddit/callback
REDDIT_COMMERCIAL_MODE=false
```

### 3.5 Token storage rule

Bad:

```env
JOHN_THREADS_ACCESS_TOKEN=...
MARY_LINKEDIN_REFRESH_TOKEN=...
```

Good:

```env
META_CLIENT_ID=...
META_CLIENT_SECRET=...
LINKEDIN_CLIENT_ID=...
LINKEDIN_CLIENT_SECRET=...
```

User account tokens must be encrypted and stored through the token service in the database.

---

## 4. Technical Architecture

### 4.1 Chosen stack

```text
Language: TypeScript
Runtime: Node.js 22+
Package manager: pnpm
Workspace model: pnpm workspaces
MCP SDK: Official Model Context Protocol TypeScript SDK
Initial MCP transport: stdio
HTTP framework: Hono or Fastify, to be chosen during API scaffold
Validation: Zod
Database: SQLite
Database layer: Drizzle
Testing: Vitest
Lint/format: ESLint + Prettier
```

Turbo is intentionally deferred. pnpm workspaces are sufficient for the first scaffold.

### 4.2 Planned repo structure

The first runnable scaffold should use this shape:

```text
apps/
  mcp-server/
  api/
  cli/
  worker/

packages/
  shared/
  database/
  crypto/
  adapters/
  scheduler/
  media/

docs/
  platform-setup/
  architecture.md
  byoa-setup.md
  mcp-tools.md
  security.md
  platform-capabilities.md
  implementation-plan.md
```

MVP 0 does not need every future file, but it should establish this ownership model.

### 4.3 Runtime components

**MCP server**

- Exposes high-level MCP tools.
- Validates tool input.
- Applies safety rules.
- Calls core services.
- Starts with stdio transport.

**API callback server**

- Handles OAuth callback routes.
- Handles health checks.
- Later exposes local account and schedule endpoints for CLI/internal use.

**CLI**

- Runs setup and diagnostics.
- Starts local flows like account connection.
- Calls API or shared services.

**Worker**

- Polls scheduled posts.
- Publishes due jobs.
- Refreshes tokens.
- Applies retry policy.

**Core packages**

- Shared types and Zod schemas.
- Drizzle database schema and migrations.
- Encryption and token redaction utilities.
- Platform adapter interfaces.
- Scheduler and idempotency helpers.
- Media validation/storage helpers.

---

## 5. MCP Tool Contract

MCP tools must be high-level. They must not mirror raw platform endpoints.

Initial and planned tools:

```text
list_platforms
connect_account
list_connected_accounts
validate_post
create_draft
schedule_post
publish_now
get_scheduled_posts
cancel_scheduled_post
get_post_status
```

Future tools:

```text
get_platform_limits
get_analytics
fetch_comments
reply_to_comment
delete_post
```

### 5.1 High-impact tools

These actions are high impact:

```text
publish_now
schedule_post
reply_to_comment
delete_post
bulk_publish
bulk_schedule
reddit_submit
x_post_with_url
```

High-impact tools must require:

```text
dryRun support
validation before execution
explicit confirm: true for execution
idempotency key
audit logging
redacted payloads
normalized errors
```

If `confirm: true` is missing, the tool must return a clear error or confirmation-required result and must not perform the external action.

### 5.2 Validation-first behavior

`validate_post` must exist before any platform publishing implementation.

Every platform adapter must implement validation before publish:

```text
validatePost(input)
publishPost(input)
getPostStatus(platformPostId)
```

Optional adapter methods can be added only when supported and verified:

```text
deletePost
getAnalytics
fetchComments
replyToComment
refreshToken
estimateCost
```

---

## 6. Safety, Security, And Compliance

### 6.1 Token handling

Tokens must be handled only by the token service.

Never expose raw tokens in:

```text
logs
errors
MCP tool output
API responses
test snapshots
console.log
stdout
```

Debugging should use fingerprints:

```text
sha256(token).slice(0, 8)
```

### 6.2 Logging

Logs should be structured and redacted.

Good:

```json
{
  "event": "publish_attempt",
  "platform": "threads",
  "account_id": "acct_123",
  "status": "success"
}
```

Bad:

```json
{
  "access_token": "...",
  "refresh_token": "..."
}
```

### 6.3 OAuth security

Every OAuth flow must use:

```text
state parameter
PKCE where supported
redirect URI validation
short-lived pending OAuth session
CSRF protection
token encryption at rest
refresh failure handling
```

If refresh fails, the account status becomes:

```text
reconnect_required
```

### 6.4 Official API rule

Do not implement:

```text
scraping
browser automation
cookie login
private APIs
captcha bypass
rate-limit evasion
```

Each connector must have a platform setup doc with official docs links and a `Last verified` date.

---

## 7. Build Phases

### Phase 0: Plan and docs

Deliverables:

```text
socialmcp_build_plan.md
README.md
.env.example
docs/architecture.md
docs/byoa-setup.md
docs/mcp-tools.md
docs/security.md
docs/platform-capabilities.md
docs/platform-setup/threads.md
docs/platform-setup/linkedin.md
```

Acceptance criteria:

```text
Docs explain BYOA clearly.
Docs say official APIs only.
Docs forbid tokens in .env.
Threads and LinkedIn docs include official-doc verification checklists.
No unverified endpoint, scope, media, or rate-limit claim is presented as fact.
```

### Phase 1: MVP 0 scaffold

Deliverables:

```text
pnpm workspace
TypeScript base config
MCP server package boots on stdio
CLI package boots
API package exposes health check
Worker package boots as no-op
Shared package exports platform/content types
Docs skeleton exists
```

Acceptance criteria:

```text
pnpm install succeeds.
pnpm build succeeds.
MCP server starts without writing logs to stdout.
CLI doctor reports Node and env status.
API health route returns ok.
No platform publishing code exists yet.
```

### Phase 2: SQLite and Drizzle foundation

Deliverables:

```text
database package
Drizzle config
SQLite connection
initial schema for users, connected accounts, posts, variants, scheduled posts, publish logs, media assets, analytics snapshots
migration command
test database setup
```

Acceptance criteria:

```text
Migrations run locally.
Database file is created from DATABASE_URL.
Connected accounts schema stores encrypted token fields only.
No raw token is printed in logs or test output.
```

### Phase 3: Crypto and token service

Deliverables:

```text
TOKEN_ENCRYPTION_KEY validation
token encryption/decryption helpers
token redaction helpers
token fingerprint helper
token service API
tests for encryption, decryption, redaction, and bad key handling
```

Acceptance criteria:

```text
Access and refresh tokens are encrypted before storage.
Only token service can decrypt token payloads.
Logs and errors redact token-like values.
```

### Phase 4: OAuth base system

Deliverables:

```text
OAuth provider interface
state generation and verification
PKCE generation where supported
pending OAuth session store
callback route pattern
token exchange abstraction
reconnect_required account status handling
```

Acceptance criteria:

```text
OAuth state is required.
Redirect URI is validated.
Callback flow can be integration-tested with mocked provider responses.
Refresh failure marks account reconnect_required.
```

### Phase 5: Adapter interface and MCP tool foundation

Deliverables:

```text
PlatformAdapter interface
PlatformCapabilities model
normalized PlatformErrorCode model
list_platforms tool
connect_account tool
list_connected_accounts tool
validate_post tool
create_draft tool
schedule_post tool
publish_now tool with dryRun and confirm guard
```

Acceptance criteria:

```text
Tools validate inputs with Zod.
High-impact tools do nothing unless dryRun is true or confirm: true is present as required.
Tool outputs never contain raw tokens.
Errors are normalized.
```

### Phase 6: Threads connector

Before writing Threads code, do this:

```text
Read official Meta Threads API docs.
Read current Meta OAuth docs relevant to Threads.
Verify current scopes/permissions.
Verify endpoint URLs.
Verify API version.
Verify publishing flow.
Verify media requirements.
Verify rate limits and publishing limits.
Verify app review requirements.
Update docs/platform-setup/threads.md with Last verified date.
```

Deliverables:

```text
Threads capability map
Threads OAuth provider using shared OAuth base
Threads account connection
Threads validatePost
Threads publishPost for officially supported first publish surface
Threads getPostStatus where official docs support it
Threads normalized errors
Threads rate-limit handling
Threads mocked integration tests
Threads opt-in live test documentation
```

The "+1" developer-experience/safety improvement for Threads:

```text
Threads publish preview must show the final text/media plan, detected risks, account target, and required confirmation before non-dry-run publishing.
```

Acceptance criteria:

```text
Official docs were checked and documented.
No unverified Threads assumption remains in code or docs.
Threads publishing requires validation first.
Non-dry-run publishing requires confirm: true.
Mocked tests cover success, validation failure, auth failure, rate limit, and platform rejection.
Live tests are opt-in only.
```

### Phase 7: LinkedIn Personal connector

Before writing LinkedIn code, do this:

```text
Read official LinkedIn/Microsoft developer docs.
Verify current OAuth flow.
Verify scopes/permissions for personal member posting.
Verify Posts API behavior.
Verify media upload requirements.
Verify read/status support.
Verify app review requirements.
Update docs/platform-setup/linkedin.md with Last verified date.
```

Deliverables:

```text
LinkedIn Personal capability map
LinkedIn OAuth provider using shared OAuth base
LinkedIn account connection
LinkedIn validatePost
LinkedIn publishPost for personal posts
LinkedIn normalized errors
LinkedIn mocked integration tests
LinkedIn opt-in live test documentation
```

Acceptance criteria:

```text
Official docs were checked and documented.
Company Pages are not promised in this connector.
Non-dry-run publishing requires confirm: true.
Mocked tests cover success, validation failure, auth failure, permission failure, and platform rejection.
```

### Phase 8: Later platforms

Recommended order after LinkedIn:

```text
Instagram
Facebook Pages
Discord
TikTok
X
Reddit
```

Each connector must follow the same rule:

```text
official docs first
docs updated
capabilities defined
OAuth implemented
token refresh implemented
validation implemented
publishing implemented
status/error/rate-limit handling implemented
unit and mocked integration tests added
live test documented as opt-in only
```

---

## 8. Data Model Direction

Use SQLite and Drizzle for local-first storage.

Initial tables:

```text
users
connected_accounts
posts
post_variants
scheduled_posts
publish_logs
media_assets
analytics_snapshots
```

Key rules:

- Local MVP can use one default local user.
- `connected_accounts` stores encrypted access and refresh token fields.
- `publish_logs` stores redacted request/response payloads only.
- Scheduled posts require idempotency keys.
- Account status must include `active` and `reconnect_required`.

MongoDB/Mongoose is not selected for the core because SocialMCP v1 is local-first. SQLite avoids requiring a separate database service for developers testing BYOA locally.

---

## 9. Testing Strategy

### 9.1 Unit tests

Cover:

```text
input schemas
platform capability maps
content validation
URL detection
confirm guard
idempotency key generation
token encryption/decryption
token redaction
normalized error mapping
rate-limit parsing
```

### 9.2 Mocked integration tests

Cover:

```text
OAuth callback flow
token exchange
token refresh
connected account listing
validate -> publish dry run
validate -> publish confirmed
publish rejection
rate-limit response
scheduled publish flow
```

### 9.3 Live tests

Live tests must be opt-in only:

```bash
pnpm test:live --platform threads
pnpm test:live --platform linkedin_personal
```

Live tests must never run in default test commands.

### 9.4 Safety tests

Cover:

```text
dryRun does not publish
publish_now without confirm: true does not publish
raw tokens never appear in logs
raw tokens never appear in MCP outputs
duplicate idempotency key does not duplicate publish
reconnect_required account cannot publish
```

---

## 10. Documentation Requirements

Every platform guide must include:

```text
Official docs links
Developer app creation steps
Required environment variables
Required OAuth scopes
Redirect URI setup
Account requirements
App review requirements
Rate limits and publishing limits
Known API costs
Known restrictions
Test checklist
Troubleshooting
Last verified date
```

If a value is not yet verified, the guide must say:

```text
Not yet verified. Confirm from official docs before implementation.
```

Platform docs must not present guessed scopes, endpoints, limits, or media rules as facts.

---

## 11. Immediate Next Tasks

After this build plan is accepted, implement in this order:

1. Create docs-first repository files:
   - `README.md`
   - `.env.example`
   - `docs/architecture.md`
   - `docs/byoa-setup.md`
   - `docs/mcp-tools.md`
   - `docs/security.md`
   - `docs/platform-capabilities.md`
   - `docs/platform-setup/threads.md`
   - `docs/platform-setup/linkedin.md`
2. Create MVP 0 scaffold:
   - root `package.json`
   - `pnpm-workspace.yaml`
   - TypeScript config
   - `apps/mcp-server`
   - `apps/api`
   - `apps/cli`
   - `apps/worker`
   - `packages/shared`
3. Add SQLite + Drizzle foundation.
4. Add crypto/token service.
5. Add OAuth base system.
6. Add MCP tool foundation.
7. Verify official Threads docs.
8. Implement Threads connector.
9. Verify official LinkedIn docs.
10. Implement LinkedIn Personal connector.

---

## 12. Done Definition

A feature or connector is not done until:

```text
official docs checked
docs updated
types defined
validation implemented
adapter implemented
errors normalized
token handling secure
rate-limit handling implemented
unit tests pass
mocked integration tests pass
live test documented
README updated
```

For high-impact social actions, done also requires:

```text
dryRun support
confirm: true guard
idempotency
audit logging
redacted outputs
```

