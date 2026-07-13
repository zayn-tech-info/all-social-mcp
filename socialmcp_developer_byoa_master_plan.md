# SocialMCP Developer-First Master Plan  
## Bring-Your-Own-App Credentials Version

**Document version:** 1.0  
**Prepared for:** Developer-first Social MCP build  
**Scope:** Open-source, self-hosted/local-first MCP server where developers bring their own platform developer apps and credentials.  
**Not in scope for this document:** Hosted SaaS, managed OAuth, central multi-tenant cloud, normal end-user social dashboard. Those can be planned later as separate products built on top of this MCP core.

---

# 1. Executive Summary

We are building an **open-source, AI-native Social MCP platform** that allows AI assistants and agent systems to create, schedule, publish, and analyze social content across major social platforms through one unified MCP interface.

The first version is **developer-first** and uses a **Bring-Your-Own-App (BYOA)** model.

That means:

- Developers install or self-host the MCP server.
- Developers create their own apps on Meta, TikTok, LinkedIn, X, Reddit, Discord, etc.
- Developers place their platform app credentials in their own `.env` file.
- Users connect their social accounts through OAuth.
- Tokens are stored locally or self-hosted in an encrypted token store.
- No platform tokens are sent to us.
- No scraping or unofficial automation should be used.
- The MCP exposes safe, consistent tools that AI assistants can call.

The first target platforms are:

```text
Instagram
Threads
Facebook Pages
TikTok
LinkedIn Personal
Discord
X
Reddit
```

LinkedIn Company Pages, LinkedIn Marketing API, advanced Reddit commercial automation, YouTube, Pinterest, Bluesky, Mastodon, WhatsApp, Telegram, and SaaS dashboard mode are future extensions.

---

# 2. Core Product Vision

## 2.1 What we are building

We are building:

```text
An open-source Social MCP server for AI agents.
```

The MCP server gives AI assistants tools such as:

```text
connect_account
list_connected_accounts
validate_post
create_draft
schedule_post
publish_now
get_scheduled_posts
cancel_scheduled_post
get_post_status
get_platform_limits
get_analytics
fetch_comments
reply_to_comment
```

The goal is to let developers use assistants like OpenClaw, Claude Desktop, Cursor, Windsurf, n8n, LangGraph, CrewAI, AutoGen, or custom AI agents to say things like:

```text
Post this announcement to LinkedIn, Threads, and Discord tomorrow at 9 AM.

Turn this blog post into platform-specific content for Instagram, Threads, LinkedIn, and X.

Schedule this product update to Facebook and Discord.

Check the status of my TikTok post.

Fetch comments from the latest post and draft replies.
```

The AI assistant should not need to know Meta, TikTok, LinkedIn, Reddit, Discord, or X API details. The SocialMCP server abstracts that complexity.

---

# 3. Product Boundary: Developer-First Only

This document covers only the developer-first version.

## 3.1 Developer-first BYOA mode

In this mode:

```text
Developer creates platform apps
Developer stores app credentials locally
Developer runs SocialMCP
Developer connects social accounts via OAuth
SocialMCP stores encrypted tokens locally
AI assistants call SocialMCP tools
SocialMCP publishes/schedules/analyzes content
```

## 3.2 What this is not yet

This is not yet:

```text
A Buffer/Hootsuite-style SaaS dashboard
A multi-tenant hosted cloud
A managed OAuth provider
A no-code social scheduling product
A platform where normal users connect without developer setup
A scraping-based automation tool
```

Those can come later, but the first product should stay focused.

---

# 4. Why BYOA First?

BYOA is the best first route because:

1. **Faster launch**  
   We do not need to complete app review for every platform before open-sourcing the MCP.

2. **Developer trust**  
   Developers control their own app credentials and tokens.

3. **Lower compliance burden**  
   We are not centrally storing many users’ tokens.

4. **Open-source friendliness**  
   Self-hosted developers expect to configure `.env` files and connect their own apps.

5. **Future monetization still possible**  
   Later, we can build:
   - Hosted MCP Cloud
   - Managed OAuth
   - Premium connectors
   - Team workspace features
   - SaaS dashboard

---

# 5. High-Level Architecture

## 5.1 Local/self-hosted architecture

```text
AI Assistant / OpenClaw / Cursor / Claude / n8n
        |
        v
SocialMCP Server
        |
        v
Core API Layer
        |
        v
Platform Adapters
        |
        v
Instagram / Threads / Facebook / TikTok / LinkedIn / Discord / X / Reddit
```

## 5.2 Internal architecture

```text
MCP Server
  - exposes tools to AI clients
  - validates tool inputs
  - applies safety policies
  - calls internal services

Core Services
  - auth service
  - token service
  - scheduling service
  - media service
  - publishing service
  - analytics service
  - rate-limit service
  - audit/log service

Platform Adapters
  - meta adapter
  - tiktok adapter
  - linkedin adapter
  - discord adapter
  - x adapter
  - reddit adapter

Storage
  - encrypted token store
  - post/draft store
  - schedule store
  - publish log store
  - analytics cache

Worker
  - executes scheduled posts
  - refreshes tokens
  - retries failed jobs
  - collects analytics
```

---

# 6. Recommended Tech Stack

## 6.1 Primary stack

Use **TypeScript/Node.js**.

Recommended stack:

```text
Language: TypeScript
Runtime: Node.js 22+ or Bun-compatible if carefully tested
MCP SDK: Official Model Context Protocol TypeScript SDK
HTTP framework: Hono or Fastify
CLI: Commander.js or oclif
Validation: Zod
Database: SQLite for local mode; PostgreSQL for self-hosted/team mode
ORM/query layer: Drizzle ORM or Prisma
Encryption: Node crypto / libsodium / jose
Job queue: In-process scheduler for MVP; BullMQ + Redis later
Media storage: local disk + optional S3/R2 adapter
Testing: Vitest
Linting/formatting: ESLint + Prettier
Package manager: pnpm
Monorepo: Turborepo or pnpm workspaces
Containerization: Docker + docker-compose
```

## 6.2 Why TypeScript?

TypeScript is recommended because:

- The official MCP TypeScript SDK is mature and natural for MCP server development.
- Most social APIs are HTTP/JSON based.
- Zod makes tool input validation clean.
- Node/Bun ecosystem is strong for CLIs, OAuth flows, schedulers, and webhooks.
- Developers integrating with OpenClaw, Cursor, Claude Desktop, or n8n are often comfortable with TypeScript.

---

# 7. Recommended Repository Structure

Use a monorepo:

```text
socialmcp/
  README.md
  LICENSE
  CONTRIBUTING.md
  SECURITY.md
  CODE_OF_CONDUCT.md
  .env.example
  package.json
  pnpm-workspace.yaml
  turbo.json
  tsconfig.base.json
  docker-compose.yml

  apps/
    mcp-server/
      src/
        index.ts
        server.ts
        transports/
          stdio.ts
          http.ts
        tools/
          connect-account.tool.ts
          list-accounts.tool.ts
          validate-post.tool.ts
          create-draft.tool.ts
          schedule-post.tool.ts
          publish-now.tool.ts
          get-scheduled-posts.tool.ts
          cancel-scheduled-post.tool.ts
          get-post-status.tool.ts
          get-platform-limits.tool.ts
          get-analytics.tool.ts
          fetch-comments.tool.ts
          reply-comment.tool.ts
        resources/
          platform-capabilities.resource.ts
          connected-accounts.resource.ts
        prompts/
          social-content-planner.prompt.ts
          platform-rewriter.prompt.ts
        safety/
          tool-confirmations.ts
          policy-guards.ts
        config.ts
      package.json

    api/
      src/
        index.ts
        routes/
          oauth.routes.ts
          accounts.routes.ts
          posts.routes.ts
          schedules.routes.ts
          health.routes.ts
        middleware/
          auth.middleware.ts
          error.middleware.ts
          rate-limit.middleware.ts
        services/
          oauth.service.ts
          token.service.ts
          account.service.ts
          post.service.ts
          schedule.service.ts
          publish.service.ts
          analytics.service.ts
          media.service.ts
          audit.service.ts
        config.ts
      package.json

    worker/
      src/
        index.ts
        jobs/
          publish-scheduled-post.job.ts
          refresh-tokens.job.ts
          collect-analytics.job.ts
          retry-failed-post.job.ts
        queues/
          scheduler.queue.ts
        config.ts
      package.json

    cli/
      src/
        index.ts
        commands/
          init.ts
          doctor.ts
          connect.ts
          disconnect.ts
          list-accounts.ts
          publish.ts
          schedule.ts
          status.ts
          dev.ts
      package.json

  packages/
    shared/
      src/
        types/
          platform.ts
          post.ts
          account.ts
          analytics.ts
          errors.ts
        schemas/
          post.schema.ts
          account.schema.ts
          oauth.schema.ts
        constants/
          platforms.ts
          limits.ts
      package.json

    database/
      src/
        db.ts
        schema/
          users.schema.ts
          connected-accounts.schema.ts
          posts.schema.ts
          scheduled-posts.schema.ts
          publish-logs.schema.ts
          media-assets.schema.ts
          analytics-snapshots.schema.ts
        migrations/
      package.json

    crypto/
      src/
        encryption.ts
        token-redaction.ts
        secrets.ts
      package.json

    adapters/
      src/
        base/
          platform-adapter.interface.ts
          adapter-errors.ts
          capability-map.ts
        meta/
          meta-oauth.ts
          threads.adapter.ts
          instagram.adapter.ts
          facebook-pages.adapter.ts
        tiktok/
          tiktok-oauth.ts
          tiktok.adapter.ts
        linkedin/
          linkedin-oauth.ts
          linkedin.adapter.ts
        discord/
          discord-oauth.ts
          discord-webhook.adapter.ts
          discord-bot.adapter.ts
        x/
          x-oauth.ts
          x.adapter.ts
          x-cost-estimator.ts
        reddit/
          reddit-oauth.ts
          reddit.adapter.ts
          reddit-compliance.ts
      package.json

    scheduler/
      src/
        scheduler.ts
        time.ts
        retry-policy.ts
        idempotency.ts
      package.json

    media/
      src/
        media-validator.ts
        image-validator.ts
        video-validator.ts
        storage.interface.ts
        local-storage.ts
        s3-storage.ts
        public-url-resolver.ts
      package.json

    docs-utils/
      src/
        docs-checklist.ts
        api-version-checker.ts
      package.json

  docs/
    getting-started.md
    byoa-setup.md
    platform-setup/
      meta-threads-instagram-facebook.md
      tiktok.md
      linkedin.md
      discord.md
      x.md
      reddit.md
    architecture.md
    mcp-tools.md
    security.md
    ai-coding-assistant-instructions.md
    platform-capabilities.md
    rate-limits-and-costs.md
    roadmap.md

  examples/
    openclaw/
      README.md
      socialmcp.config.example.json
    claude-desktop/
      mcp-config.example.json
    cursor/
      mcp-config.example.json
    n8n/
      workflow.example.json
```

---

# 8. Environment Variables

## 8.1 `.env.example`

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

# Optional Redis for queue mode
REDIS_URL=redis://localhost:6379

# ======================================================
# Meta: Threads, Instagram, Facebook Pages
# ======================================================

META_CLIENT_ID=
META_CLIENT_SECRET=
META_REDIRECT_URI=http://localhost:3333/oauth/meta/callback

# ======================================================
# TikTok
# ======================================================

TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
TIKTOK_REDIRECT_URI=http://localhost:3333/oauth/tiktok/callback

# ======================================================
# LinkedIn
# ======================================================

LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_REDIRECT_URI=http://localhost:3333/oauth/linkedin/callback

# ======================================================
# Discord
# ======================================================

DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_REDIRECT_URI=http://localhost:3333/oauth/discord/callback
DISCORD_BOT_TOKEN=

# ======================================================
# X
# ======================================================

X_CLIENT_ID=
X_CLIENT_SECRET=
X_REDIRECT_URI=http://localhost:3333/oauth/x/callback

# Optional: require explicit confirmation for paid X actions
X_REQUIRE_COST_CONFIRMATION=true
X_DISABLE_URL_POSTS_BY_DEFAULT=true

# ======================================================
# Reddit
# ======================================================

REDDIT_CLIENT_ID=
REDDIT_CLIENT_SECRET=
REDDIT_REDIRECT_URI=http://localhost:3333/oauth/reddit/callback

# Safety: Reddit commercial mode should be disabled by default
REDDIT_COMMERCIAL_MODE=false
```

## 8.2 Rule for secrets

```text
.env = app credentials and infrastructure secrets
database = encrypted user access tokens and refresh tokens
logs = never store raw tokens
```

Do not put individual social account access tokens in `.env`.

Bad:

```env
JOHN_INSTAGRAM_TOKEN=...
MARY_TIKTOK_TOKEN=...
```

Good:

```env
META_CLIENT_ID=...
META_CLIENT_SECRET=...
```

---

# 9. Credential Model

## 9.1 App credentials

App credentials are created by the developer in each platform’s developer portal.

Examples:

```text
Meta app ID and secret
TikTok client key and secret
LinkedIn client ID and secret
X client ID and secret
Reddit client ID and secret
Discord bot token/client secret
```

These live in `.env`.

## 9.2 User account tokens

User account tokens are created after OAuth authorization.

Examples:

```text
Threads access token
Instagram page-linked token
TikTok access token and refresh token
LinkedIn access token
X access token and refresh token
Reddit refresh token
Discord bot/webhook authorization
```

These must be encrypted and stored in the database.

---

# 10. OAuth Flow

## 10.1 Local OAuth flow

The developer runs:

```bash
socialmcp connect threads
```

The CLI should:

1. Start or use the local API callback server.
2. Generate state and PKCE values if supported by the platform.
3. Open the browser to the platform authorization URL.
4. User logs in and approves permissions.
5. Platform redirects to `http://localhost:3333/oauth/{platform}/callback`.
6. API exchanges authorization code for tokens.
7. Token service encrypts and stores tokens.
8. CLI confirms connected account.

```text
CLI command
  ↓
Open browser
  ↓
Platform OAuth consent
  ↓
Local callback
  ↓
Token exchange
  ↓
Encrypted token storage
  ↓
Connected account available to MCP tools
```

## 10.2 OAuth state protection

Every OAuth flow must use:

```text
state parameter
PKCE where supported
redirect URI validation
short-lived pending OAuth session
CSRF protection
```

## 10.3 Refresh tokens

Every connector must implement:

```text
expires_at
refresh_token if available
refresh job
refresh failure handling
reconnect_required status
```

If refresh fails, the account should move to:

```text
status = reconnect_required
```

and MCP tools should return a helpful error.

---

# 11. Database Schema

## 11.1 Users table

For local MVP, this can be a single local user.

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## 11.2 Connected accounts table

```sql
CREATE TABLE connected_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  platform_account_id TEXT NOT NULL,
  platform_username TEXT,
  display_name TEXT,
  scopes TEXT,
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  token_type TEXT,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  UNIQUE(platform, platform_account_id)
);
```

## 11.3 Posts table

```sql
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT,
  base_content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## 11.4 Platform post variants table

```sql
CREATE TABLE post_variants (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  connected_account_id TEXT,
  content_text TEXT,
  content_json TEXT,
  media_asset_ids_json TEXT,
  validation_status TEXT,
  validation_errors_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## 11.5 Scheduled posts table

```sql
CREATE TABLE scheduled_posts (
  id TEXT PRIMARY KEY,
  post_variant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  connected_account_id TEXT NOT NULL,
  publish_at TEXT NOT NULL,
  timezone TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## 11.6 Publish logs table

```sql
CREATE TABLE publish_logs (
  id TEXT PRIMARY KEY,
  scheduled_post_id TEXT,
  post_variant_id TEXT,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  connected_account_id TEXT,
  request_payload_redacted TEXT,
  response_payload_redacted TEXT,
  status TEXT NOT NULL,
  platform_post_id TEXT,
  error_code TEXT,
  error_message TEXT,
  cost_estimate_json TEXT,
  created_at TEXT NOT NULL
);
```

## 11.7 Media assets table

```sql
CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  storage_provider TEXT NOT NULL,
  local_path TEXT,
  public_url TEXT,
  mime_type TEXT,
  size_bytes INTEGER,
  width INTEGER,
  height INTEGER,
  duration_seconds INTEGER,
  checksum TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);
```

## 11.8 Analytics snapshots table

```sql
CREATE TABLE analytics_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  platform_post_id TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  collected_at TEXT NOT NULL
);
```

---

# 12. Platform Routing

## 12.1 Standard/free-but-gated connectors

These have no normal per-post API charge, but they may require developer app setup, permissions, review, and rate-limit handling.

```text
Instagram
Threads
Facebook Pages
TikTok
LinkedIn Personal
Discord
```

## 12.2 Premium/paid connector

```text
X
```

X is metered and must be treated as a paid-cost connector.

## 12.3 Restricted/risky connector

```text
Reddit
```

Reddit should be supported carefully and should default to personal/non-commercial BYOA usage only.

---

# 13. Platform Capability Table

| Platform | First MVP Support | Cost Route | Primary Risk | Build Priority |
|---|---|---|---|---|
| Threads | Text/image publishing, scheduling, status | Standard | Meta App Review, token expiry, media processing | High |
| Instagram | Image/carousel/Reels publishing, scheduling, status | Standard | Business/Creator requirement, Page link, media URL requirements, content publishing limits | High |
| Facebook Pages | Page posts, scheduling, basic analytics | Standard | Permissions/App Review, Page admin requirements | High |
| Discord | Channel messages through webhook or bot | Standard | Rate limits, bot permissions | High |
| LinkedIn Personal | Member posts, scheduling | Standard/restricted | Permission access, limited read APIs, company pages harder | Medium |
| TikTok | Video/photo direct post or upload flow | Standard/gated | Sandbox/audit/review, video requirements, token refresh | Medium |
| X | Text/media/link posts, status, reads | Premium | Metered cost, link cost, API pricing instability | Medium-Low |
| Reddit | Submit post/comment, basic subreddit checks | Restricted | Commercial-use restrictions, subreddit rules, API access changes | Low |

---

# 14. Verified API and Cost Notes

These are implementation constraints that the coding assistant must verify directly from official docs before building each connector.

## 14.1 Threads

Implementation notes:

- Use official Meta Threads API.
- Threads profiles have an API-published post limit.
- Build defensively: read platform errors and expose rate-limit status.
- Tokens must be refreshed according to Meta’s current rules.
- Media posting may require container creation and polling.

MVP features:

```text
publish text post
publish image post
publish carousel if supported
schedule post
get post status
basic insights later
```

## 14.2 Instagram

Implementation notes:

- Use Instagram Graph API / Instagram Platform content publishing.
- Requires Instagram Business or Creator account.
- Requires account linked to a Facebook Page.
- Requires Meta app permissions and review depending on use.
- Publishing uses media containers and a publish step.
- Media URLs usually need to be publicly accessible.
- Implement content publishing limit checks before posting where possible.

MVP features:

```text
publish image
publish carousel
publish Reel if media validation is ready
schedule post
get post status
```

## 14.3 Facebook Pages

Implementation notes:

- Use Facebook Pages API.
- Requires Page access and correct permissions.
- Focus on Pages, not personal Facebook profiles.
- Personal profile publishing should not be promised.

MVP features:

```text
publish Page text post
publish Page link post
publish Page image post
schedule Page post
get status
```

## 14.4 TikTok

Implementation notes:

- Use TikTok Content Posting API.
- Direct posting requires a multi-step process:
  - query creator info
  - initialize post
  - upload/export media
- New apps may have sandbox/review constraints.
- Token refresh must be implemented.
- Validate video/photo requirements before attempting publish.

MVP features:

```text
validate video
direct post video
schedule video post
get publish status
```

## 14.5 LinkedIn Personal

Implementation notes:

- Use LinkedIn Posts API where allowed.
- Personal posting uses member authorization.
- Some read/comment/analytics scopes may be restricted.
- Company Page posting should be treated as a later connector, not the first MVP promise.

MVP features:

```text
publish personal text post
publish personal image post
schedule personal post
get basic status if available
```

## 14.6 Discord

Implementation notes:

- Discord is easiest to support first.
- Support both webhook mode and bot mode.
- Webhooks are simple for channel announcements.
- Bots are better for richer server automation.
- Always respect route-specific and global rate limits.
- Implement retry using `Retry-After` headers.

MVP features:

```text
send channel message through webhook
send embed
send image attachment if supported
schedule announcement
```

## 14.7 X

Implementation notes:

- X is metered.
- Posting with URLs can be significantly more expensive than plain text.
- MCP must estimate cost before publishing.
- For local developer mode, the developer’s X account is responsible for API credits/billing.
- Disable URL posting by default unless explicitly enabled.

MVP features:

```text
publish text post
publish media post if configured
schedule post
estimate cost
warn before link post
get status
```

## 14.8 Reddit

Implementation notes:

- Use Reddit OAuth and official API only.
- Do not scrape.
- Default to personal/non-commercial BYOA use.
- Every subreddit has its own rules.
- Do not promise commercial SaaS use.
- Add strong compliance warnings.
- Require explicit user confirmation before posting.

MVP features:

```text
list connected reddit account
submit text post
submit link post
comment/reply later
subreddit rule warning
```

---

# 15. Unified Content Model

The MCP should not expose each platform’s full complexity directly to AI clients. Instead, create a unified content model.

```ts
export type Platform =
  | "threads"
  | "instagram"
  | "facebook_pages"
  | "tiktok"
  | "linkedin_personal"
  | "discord"
  | "x"
  | "reddit";

export type ContentType =
  | "text"
  | "link"
  | "image"
  | "carousel"
  | "short_video"
  | "long_video"
  | "document"
  | "discord_embed"
  | "reddit_text"
  | "reddit_link";

export interface SocialPostInput {
  platforms: Platform[];
  text?: string;
  link?: string;
  mediaAssetIds?: string[];
  contentType?: ContentType;
  scheduledAt?: string;
  timezone?: string;
  options?: Record<string, unknown>;
}
```

## 15.1 Platform transformations

A single base post should be transformed into platform-specific variants.

Example:

```text
Base content:
"We just launched SocialMCP, an open-source AI-native social automation layer."

Threads:
Short conversational text.

LinkedIn:
More professional announcement with context.

Instagram:
Caption + media.

TikTok:
Video caption.

Discord:
Community announcement.

X:
Short text; avoid link unless explicit.

Reddit:
Subreddit-specific post; must obey subreddit rules.
```

---

# 16. Platform Adapter Interface

Every platform adapter should implement the same base interface.

```ts
export interface PlatformAdapter {
  platform: Platform;

  getCapabilities(): PlatformCapabilities;

  validatePost(input: PlatformPostInput): Promise<ValidationResult>;

  publishPost(input: PlatformPostInput): Promise<PublishResult>;

  getPostStatus(platformPostId: string): Promise<PostStatusResult>;

  deletePost?(platformPostId: string): Promise<DeleteResult>;

  getAnalytics?(platformPostId: string): Promise<AnalyticsResult>;

  fetchComments?(platformPostId: string): Promise<CommentResult[]>;

  replyToComment?(input: ReplyInput): Promise<ReplyResult>;

  refreshToken?(account: ConnectedAccount): Promise<TokenRefreshResult>;

  estimateCost?(input: PlatformPostInput): Promise<CostEstimate>;
}
```

## 16.1 Capabilities object

```ts
export interface PlatformCapabilities {
  supportsText: boolean;
  supportsLinks: boolean;
  supportsImages: boolean;
  supportsCarousel: boolean;
  supportsShortVideo: boolean;
  supportsLongVideo: boolean;
  supportsSchedulingNatively: boolean;
  supportsAnalytics: boolean;
  supportsComments: boolean;
  supportsReplies: boolean;
  supportsDelete: boolean;
  requiresPublicMediaUrl: boolean;
  maxTextLength?: number;
  maxMediaItems?: number;
  notes?: string[];
}
```

---

# 17. MCP Tool Design

## 17.1 Rule: high-level tools, not raw API endpoints

Do not expose raw endpoints like:

```text
POST /v1.0/{ig-user-id}/media
POST /2/tweets
```

Instead expose:

```text
publish_now
schedule_post
validate_post
```

The MCP server should hide platform implementation details.

## 17.2 First MCP tools

### Tool: `list_platforms`

Returns supported platforms and current connector status.

### Tool: `connect_account`

For BYOA mode, this returns the local OAuth URL or starts a local OAuth flow.

Input:

```json
{
  "platform": "threads"
}
```

Output:

```json
{
  "status": "oauth_required",
  "authorization_url": "http://..."
}
```

### Tool: `list_connected_accounts`

Returns connected accounts without exposing tokens.

### Tool: `validate_post`

Checks whether a post can be published to selected platforms.

Input:

```json
{
  "platforms": ["threads", "linkedin_personal", "discord"],
  "text": "We launched our open-source SocialMCP today.",
  "mediaAssetIds": []
}
```

Output:

```json
{
  "valid": true,
  "platforms": {
    "threads": { "valid": true, "warnings": [] },
    "linkedin_personal": { "valid": true, "warnings": [] },
    "discord": { "valid": true, "warnings": [] }
  }
}
```

### Tool: `create_draft`

Creates local draft variants but does not publish.

### Tool: `schedule_post`

Schedules a post for future publication.

### Tool: `publish_now`

Publishes immediately.

Important:

- `publish_now` is a high-impact tool.
- It should support dry-run mode.
- It should return a preview before executing when platform risk is high.

### Tool: `estimate_cost`

Required for X.

Input:

```json
{
  "platform": "x",
  "text": "Read more: https://example.com"
}
```

Output:

```json
{
  "estimated_cost_usd": 0.2,
  "reason": "X URL post cost",
  "requires_confirmation": true
}
```

### Tool: `get_scheduled_posts`

Lists scheduled posts.

### Tool: `cancel_scheduled_post`

Cancels scheduled post.

### Tool: `get_post_status`

Gets local and platform status.

### Tool: `get_analytics`

Fetches analytics where available.

### Tool: `fetch_comments`

Fetches comments where available and allowed.

### Tool: `reply_to_comment`

Replies to comments where allowed.

Important: comment replies should require explicit user approval in early versions.

---

# 18. Tool Safety Rules

## 18.1 Dangerous actions

These should require explicit confirmation:

```text
publish_now
delete_post
reply_to_comment
post_to_reddit
x_post_with_url
bulk_schedule
bulk_publish
```

## 18.2 Dry-run first

Every publish tool should support:

```json
{
  "dryRun": true
}
```

The AI assistant should be encouraged to call `validate_post` before `publish_now`.

## 18.3 Idempotency

Every schedule/publish request should use an idempotency key.

This prevents duplicate posting if an AI client retries.

```ts
idempotencyKey = hash(userId + platform + accountId + content + scheduledAt)
```

## 18.4 Audit logs

Every external action should be logged with redacted payloads.

Never log:

```text
access_token
refresh_token
client_secret
authorization_code
cookies
```

---

# 19. Scheduling Design

## 19.1 MVP scheduling

For local MVP:

```text
Use database table + polling worker
Worker checks due scheduled_posts every 30-60 seconds
Worker publishes due jobs
Worker updates status
```

Statuses:

```text
draft
scheduled
publishing
published
failed
cancelled
reconnect_required
rate_limited
```

## 19.2 Retry policy

Use conservative retry:

```text
Network error: retry with exponential backoff
Rate limit: retry after Retry-After or platform-specific reset
Auth error: mark reconnect_required
Validation error: do not retry
Policy error: do not retry
Payment/cost error: do not retry
```

## 19.3 Future queue mode

For self-hosted teams:

```text
Redis + BullMQ
or
Temporal
```

But do not overcomplicate MVP.

---

# 20. Media Handling

Many social platforms require media uploads or publicly accessible media URLs.

## 20.1 Local mode challenge

In local mode, media may exist only on the developer’s machine. Some APIs cannot fetch local files from `localhost`.

So SocialMCP should support:

```text
local file validation
local upload to configured public storage
S3-compatible storage
Cloudflare R2
MinIO for self-hosted with public URL
ngrok/cloudflared tunnel for development only
```

## 20.2 Media validation

Before posting, validate:

```text
file exists
mime type
file size
image dimensions
video duration
video codec if possible
platform-supported format
public URL availability if required
```

## 20.3 Media asset model

Use `media_assets` table to track:

```text
local_path
public_url
mime_type
size_bytes
width
height
duration_seconds
checksum
```

---

# 21. Platform-Specific Build Plan

## 21.1 Phase 1: Foundation

Build:

```text
Monorepo
MCP server
CLI
Local API server
SQLite database
Encryption utilities
Token store
OAuth base service
Adapter interface
validate_post tool
create_draft tool
schedule_post tool
publish_now tool
audit logs
```

No platform should be implemented before the adapter and safety structure are ready.

## 21.2 Phase 2: Discord first

Discord is the easiest first connector.

Build:

```text
Discord webhook mode
Discord bot token mode
send channel message
send embed
schedule message
rate-limit handling
```

Why first:

```text
Low OAuth complexity
Easy testing
Useful for developer communities
Good early demo with OpenClaw/Telegram/Discord flows
```

## 21.3 Phase 3: Meta connector

Build Meta as one connector family:

```text
Meta OAuth
Threads adapter
Instagram adapter
Facebook Pages adapter
```

Start with:

```text
Threads text post
Facebook Page text post
Instagram image post
```

Then add:

```text
Threads image/carousel
Instagram carousel/Reels
Facebook media posts
```

## 21.4 Phase 4: LinkedIn Personal

Build:

```text
OAuth
personal profile post
image post if allowed and tested
status retrieval if available
```

Do not promise company pages yet.

## 21.5 Phase 5: TikTok

Build:

```text
OAuth
creator info query
video validation
post initialization
upload/export
status tracking
```

TikTok should come after media handling is mature.

## 21.6 Phase 6: X premium connector

Build:

```text
OAuth
text post
media post if configured
cost estimator
URL detection
mandatory confirmation for URL posts
publish logs with cost estimate
```

Default config:

```env
X_REQUIRE_COST_CONFIRMATION=true
X_DISABLE_URL_POSTS_BY_DEFAULT=true
```

## 21.7 Phase 7: Reddit restricted connector

Build:

```text
OAuth
account check
subreddit rule warning
submit text/link post
manual confirmation required
commercial mode disabled by default
```

Default config:

```env
REDDIT_COMMERCIAL_MODE=false
```

---

# 22. Development Roadmap

## 22.1 MVP 0: Skeleton

Deliverables:

```text
Project scaffold
MCP server boots
CLI boots
Local API server boots
SQLite database works
.env loading works
Health check works
Docs skeleton exists
```

Acceptance criteria:

```text
AI client can connect to MCP server
MCP lists sample tools
CLI doctor validates environment
```

## 22.2 MVP 1: Local token system

Deliverables:

```text
Encryption service
Token store
OAuth state store
Connected account model
list_connected_accounts tool
```

Acceptance criteria:

```text
No raw token appears in logs
Encrypted tokens can be decrypted only by token service
```

## 22.3 MVP 2: Discord connector

Deliverables:

```text
Discord webhook send
Discord scheduled send
Discord adapter tests
```

Acceptance criteria:

```text
AI assistant can schedule a Discord announcement
Worker publishes it successfully
```

## 22.4 MVP 3: Meta connector

Deliverables:

```text
Meta OAuth
Threads post
Facebook Page post
Instagram image post
```

Acceptance criteria:

```text
Developer can connect Meta account
Developer can publish to Threads
Developer can publish to Facebook Page
Developer can publish Instagram media with valid public URL
```

## 22.5 MVP 4: LinkedIn Personal connector

Deliverables:

```text
LinkedIn OAuth
Personal profile post
Validation
Scheduling
```

Acceptance criteria:

```text
Developer can publish/schedule a LinkedIn personal post
```

## 22.6 MVP 5: TikTok connector

Deliverables:

```text
TikTok OAuth
Video validation
Direct post flow
Status tracking
```

Acceptance criteria:

```text
Developer can publish a valid video using TikTok API flow
```

## 22.7 MVP 6: X connector with cost guard

Deliverables:

```text
X OAuth
Text post
URL detection
Cost estimator
Confirmation guard
```

Acceptance criteria:

```text
Text post works
URL post is blocked unless explicitly allowed
Cost estimate is shown before publish
```

## 22.8 MVP 7: Reddit restricted connector

Deliverables:

```text
Reddit OAuth
Submit post
Compliance guard
Subreddit warning
Confirmation guard
```

Acceptance criteria:

```text
Posting requires explicit confirmation
Commercial mode is disabled by default
```

---

# 23. Cost Strategy

## 23.1 Free/standard platforms

The following should be treated as “free from API usage cost but not free from setup friction”:

```text
Threads
Instagram
Facebook Pages
TikTok
LinkedIn Personal
Discord
```

Costs developers may still face:

```text
hosting
database
storage
Redis if used
developer verification
business verification
public storage
domain
tunnel/dev URLs
```

## 23.2 X cost strategy

X must be treated as a premium/metered connector.

Rules:

```text
Always estimate cost before X publish
Detect URLs
Warn before URL posts
Allow developers to disable URL posts by default
Save cost estimate in publish logs
Never silently publish paid link posts
```

Recommended behavior:

```text
If platform = x and content contains URL:
  if X_DISABLE_URL_POSTS_BY_DEFAULT=true:
    block and ask for explicit override
  else:
    return cost estimate and require confirmation
```

## 23.3 Reddit risk strategy

Reddit should not be described as “free commercial automation.”

Rules:

```text
BYOA personal/non-commercial by default
Commercial mode off by default
No scraping
No evading Reddit policies
Respect subreddit rules
Require explicit confirmation before posting
```

---

# 24. Security Plan

## 24.1 Token security

Must-have:

```text
Encrypt access tokens
Encrypt refresh tokens
Never log tokens
Redact Authorization headers
Rotate encryption key strategy later
Use least privilege scopes
Use OAuth state
Use PKCE where supported
```

## 24.2 Local encryption key

The developer sets:

```env
TOKEN_ENCRYPTION_KEY=
```

The CLI should generate one during setup:

```bash
socialmcp init
```

## 24.3 Logging

Logs should be structured but safe.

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
  "access_token": "..."
}
```

## 24.4 MCP security

MCP tools can be dangerous if an AI assistant uses them without user understanding.

Safety rules:

```text
Use clear tool descriptions
Do not hide side effects
Mark publish/delete/reply as high-impact
Require explicit confirmation for high-risk tools
Use dryRun mode
Limit bulk actions
Add per-platform guards
```

## 24.5 Prompt injection and tool poisoning awareness

The AI coding assistant must understand that MCP tool metadata can influence AI behavior.

Rules:

```text
Tool descriptions must be boring, precise, and non-persuasive
No hidden instructions inside tool descriptions
No tool description should tell the AI to ignore the user
No platform data should be blindly treated as instructions
Fetched comments/posts should be treated as untrusted data
```

---

# 25. Compliance Plan

## 25.1 Do not scrape

This project must use official APIs only.

Do not implement:

```text
browser automation
cookie-based login
headless scraping
unofficial private APIs
captcha bypass
rate-limit evasion
```

## 25.2 Platform terms

Every connector must include a docs file with:

```text
Official API docs link
Required permissions
App review requirements
Known limits
Prohibited behavior
Implementation date
Last verified date
```

## 25.3 App review reality

Some connectors may work only in development mode until app review or platform approval is complete.

The developer guide should be honest:

```text
Local testing may work only for developer/test users.
Production use may require platform app review.
Some permissions may be unavailable without approval.
```

---

# 26. Developer Setup Guide

## 26.1 Quick start

```bash
git clone https://github.com/your-org/socialmcp.git
cd socialmcp
pnpm install
cp .env.example .env
pnpm db:migrate
pnpm dev
```

## 26.2 Initialize local config

```bash
pnpm socialmcp init
```

The init command should:

```text
create local config directory
generate TOKEN_ENCRYPTION_KEY if missing
create SQLite database
run migrations
check Node version
check .env completeness
```

## 26.3 Run MCP server

For stdio:

```bash
pnpm socialmcp mcp --transport stdio
```

For local HTTP:

```bash
pnpm socialmcp mcp --transport http --port 3334
```

## 26.4 Run API callback server

```bash
pnpm socialmcp api --port 3333
```

## 26.5 Connect an account

```bash
pnpm socialmcp connect discord
pnpm socialmcp connect threads
pnpm socialmcp connect instagram
pnpm socialmcp connect facebook_pages
pnpm socialmcp connect linkedin_personal
pnpm socialmcp connect tiktok
pnpm socialmcp connect x
pnpm socialmcp connect reddit
```

## 26.6 Test post validation

```bash
pnpm socialmcp validate \
  --platform threads \
  --text "Testing SocialMCP from local development."
```

## 26.7 Schedule a post

```bash
pnpm socialmcp schedule \
  --platform discord \
  --text "Hello from SocialMCP" \
  --at "2026-07-04T09:00:00+01:00"
```

## 26.8 Publish now

```bash
pnpm socialmcp publish \
  --platform discord \
  --text "Hello from SocialMCP" \
  --confirm
```

---

# 27. OpenClaw Integration Concept

OpenClaw or a similar assistant channel can receive user messages from Telegram, Discord, WhatsApp, Slack, or another provider.

Example user command from Telegram:

```text
Post this announcement to LinkedIn, Threads, and Discord tomorrow morning at 9:
"We are launching SocialMCP, an open-source social automation layer for AI agents."
```

Flow:

```text
Telegram message
  ↓
OpenClaw
  ↓
AI agent decides task
  ↓
AI agent calls SocialMCP validate_post
  ↓
AI agent calls SocialMCP schedule_post
  ↓
SocialMCP stores job
  ↓
Worker publishes at scheduled time
```

The developer only needs to connect OpenClaw’s agent to the local or self-hosted SocialMCP server.

---

# 28. Example MCP Client Config

## 28.1 Claude Desktop style example

```json
{
  "mcpServers": {
    "socialmcp": {
      "command": "node",
      "args": ["/absolute/path/to/socialmcp/apps/mcp-server/dist/index.js"],
      "env": {
        "SOCIALMCP_MODE": "local",
        "DATABASE_URL": "file:/absolute/path/socialmcp.db"
      }
    }
  }
}
```

## 28.2 OpenClaw concept example

```json
{
  "tools": {
    "socialmcp": {
      "type": "mcp",
      "transport": "http",
      "url": "http://localhost:3334/mcp"
    }
  }
}
```

Exact OpenClaw configuration must be verified from OpenClaw’s current docs before implementation.

---

# 29. Testing Strategy

## 29.1 Unit tests

Test:

```text
input validation
content transformation
cost estimation
URL detection
token encryption/decryption
rate-limit parsing
adapter capability maps
```

## 29.2 Integration tests

Use mocked API responses.

Test:

```text
OAuth callback flow
token refresh
publish success
publish failure
retry behavior
scheduled publishing
```

## 29.3 Live tests

Live tests should be opt-in only.

```bash
pnpm test:live --platform threads
```

Never run live posting tests by default.

## 29.4 Safety tests

Test:

```text
tokens never appear in logs
dryRun does not publish
X URL post requires confirmation
Reddit post requires confirmation
duplicate idempotency key does not duplicate post
```

---

# 30. Documentation Requirements

Every connector must have a docs file:

```text
docs/platform-setup/{platform}.md
```

Each file must include:

```text
1. Official docs links
2. Developer app creation steps
3. Required environment variables
4. Required OAuth scopes
5. Redirect URI setup
6. Account requirements
7. App review requirements
8. Rate limits / publishing limits
9. Known API costs
10. Known restrictions
11. Test checklist
12. Troubleshooting
13. Last verified date
```

---

# 31. AI Coding Assistant Instructions

This section is written specifically for the AI coding assistant that will help build the project.

## 31.1 Project mission

You are building **SocialMCP**, an open-source, developer-first Model Context Protocol server that lets AI agents create, schedule, publish, and analyze content across social platforms.

The first version is **Bring-Your-Own-App credentials only**.

Do not build a hosted SaaS.  
Do not build a multi-tenant cloud.  
Do not assume we own platform developer apps.  
Do not store user tokens in `.env`.  
Do not scrape social platforms.  
Do not use unofficial private APIs.  
Do not automate login with cookies or headless browsers.

## 31.2 Build principle

Build the MCP as infrastructure:

```text
AI client → MCP tools → SocialMCP core services → platform adapters → official APIs
```

The MCP server should expose high-level tools only.

Do not expose raw social API endpoints as MCP tools.

## 31.3 Mandatory docs-reading rule

Before implementing any connector or platform feature, you must read the current official docs for that platform.

Do not rely only on memory.

For each connector, verify:

```text
current OAuth flow
current scopes/permissions
current endpoint URLs
current API version
current media requirements
current rate limits
current publishing limits
current app review requirements
current pricing/cost model
current commercial restrictions
```

After verifying, update the connector docs file with:

```text
Official docs URL
Date checked
What changed from previous assumption
Implementation notes
```

If docs conflict with old code, update the code to follow the docs.

## 31.4 Anti-bad-loop rule

If implementation fails repeatedly:

```text
Stop after 2 failed attempts.
Read the official docs again.
Inspect the exact API error response.
Search only official docs or platform developer forums if needed.
Write down the actual failure cause.
Patch the smallest possible piece.
Add a regression test.
```

Do not keep trying random endpoint variations.

Do not hallucinate scopes, endpoints, or payload fields.

## 31.5 Connector implementation rule

Every connector must follow this order:

```text
1. Read official docs
2. Write/update connector docs
3. Define capabilities
4. Implement OAuth
5. Implement token refresh
6. Implement validatePost
7. Implement publishPost
8. Implement status handling
9. Implement rate-limit handling
10. Add unit tests
11. Add mocked integration tests
12. Add opt-in live test
```

Do not implement publish before validation.

## 31.6 Safety rule

The AI coding assistant must treat these as high-impact tools:

```text
publish_now
schedule_post
reply_to_comment
delete_post
bulk_publish
reddit_submit
x_post_with_url
```

High-impact tools need:

```text
dryRun support
validation first
confirmation where appropriate
audit logging
idempotency
```

## 31.7 Token rule

Tokens must be handled only by the token service.

Never pass raw tokens to:

```text
logs
errors
MCP tool outputs
frontend responses
test snapshots
console.log
```

When debugging, use token fingerprints:

```text
sha256(token).slice(0, 8)
```

not the token itself.

## 31.8 Error handling rule

Create normalized platform errors:

```ts
type PlatformErrorCode =
  | "AUTH_REQUIRED"
  | "TOKEN_EXPIRED"
  | "RECONNECT_REQUIRED"
  | "PERMISSION_DENIED"
  | "RATE_LIMITED"
  | "VALIDATION_FAILED"
  | "MEDIA_INVALID"
  | "PLATFORM_REJECTED"
  | "COST_CONFIRMATION_REQUIRED"
  | "COMMERCIAL_USE_RESTRICTED"
  | "UNKNOWN_PLATFORM_ERROR";
```

Every adapter should map platform-specific errors into these codes.

## 31.9 Cost guard rule

For X:

```text
Detect URLs.
Estimate cost.
Block URL posts by default unless explicitly overridden.
Log estimated cost.
Never silently publish cost-incurring URL posts.
```

## 31.10 Reddit guard rule

For Reddit:

```text
No scraping.
No commercial mode by default.
Show compliance warning.
Respect subreddit rules.
Require confirmation before posting.
```

## 31.11 Platform docs to check

The AI coding assistant should check official docs for:

```text
MCP TypeScript SDK
MCP authorization/transport docs
Meta Threads API
Instagram Platform / Instagram Graph API
Facebook Pages API
TikTok Content Posting API
LinkedIn Posts API
Discord Developer Docs
X API docs and pricing
Reddit API docs and Data API Terms
```

## 31.12 Done definition

A feature is not done until:

```text
Official docs checked
Docs updated
Types defined
Validation implemented
Adapter implemented
Errors normalized
Token handling secure
Rate-limit handling implemented
Unit tests pass
Mocked integration tests pass
Live test documented
README updated
```

---

# 32. Initial GitHub README Structure

The README should communicate clearly:

```md
# SocialMCP

Open-source social media automation MCP for AI agents.

## What it does

SocialMCP lets AI assistants create, schedule, publish, and analyze posts across social platforms using official APIs.

## Supported platforms

- Discord
- Threads
- Instagram
- Facebook Pages
- LinkedIn Personal
- TikTok
- X
- Reddit

## Deployment model

Developer-first Bring-Your-Own-App credentials.

## What BYOA means

You create your own developer apps and put your credentials in `.env`.
SocialMCP handles OAuth, token storage, scheduling, and posting locally.

## What we do not do

- No scraping
- No cookie automation
- No unofficial APIs
- No centralized token collection
- No SaaS dashboard in v1

## Quickstart

...
```

---

# 33. Launch Strategy

## 33.1 Developer launch

Target early users:

```text
OpenClaw users
Claude Desktop users
Cursor users
n8n builders
AI agent developers
Indie hackers
social automation developers
developer relations teams
open-source maintainers
```

## 33.2 Early positioning

Use positioning like:

```text
SocialMCP is the open-source social action layer for AI agents.

Bring your own platform apps, connect your social accounts, and let AI assistants safely create, schedule, publish, and analyze content through one MCP interface.
```

## 33.3 First demo

Best first demo:

```text
Telegram/OpenClaw command:
"Schedule this announcement to Discord and Threads tomorrow at 9 AM."

SocialMCP:
- validates content
- creates platform variants
- schedules the jobs
- publishes at the right time
- returns status
```

## 33.4 GitHub launch checklist

```text
README
Architecture diagram
.env.example
Discord connector working
At least one Meta connector working
Claude/OpenClaw example
Security policy
Contributing guide
Roadmap
Demo video/GIF
```

---

# 34. Future Products Built on This MCP

This document is not for SaaS, but the architecture should leave room for:

## 34.1 Hosted MCP Cloud

```text
Developers do not self-host.
They connect to our hosted MCP endpoint.
We manage OAuth, tokens, workers, schedules, logs, and premium connectors.
```

## 34.2 Team/agency self-hosted version

```text
Multiple users
Shared social accounts
Approval workflows
Roles and permissions
Team audit logs
```

## 34.3 SaaS dashboard

```text
Normal users connect accounts
AI writes posts
Calendar view
Approval workflow
Analytics dashboard
Social inbox
Automation playbooks
```

The MCP should be the engine for all of these.

---

# 35. Key Product Decisions

## 35.1 Start with BYOA

Do not wait for platform approvals for a hosted app.

## 35.2 Build Discord first

It gives the quickest working demo.

## 35.3 Build Meta family next

Threads, Instagram, and Facebook are strategically important.

## 35.4 Treat X as premium from day one

Do not surprise developers with costs.

## 35.5 Treat Reddit as restricted

Do not risk policy violation.

## 35.6 Do not overbuild analytics early

Publishing and scheduling must work first.

## 35.7 Do not build SaaS dashboard first

The MCP is the wedge.

---

# 36. Final Build Order

Recommended build order:

```text
1. Monorepo + MCP server skeleton
2. CLI + local API server
3. SQLite + encrypted token store
4. OAuth base system
5. Adapter interface + capability maps
6. Discord connector
7. Scheduler + worker
8. Meta OAuth
9. Threads connector
10. Facebook Pages connector
11. Instagram connector
12. LinkedIn Personal connector
13. TikTok connector
14. X connector with cost guard
15. Reddit connector with compliance guard
16. OpenClaw/Claude/Cursor examples
17. Documentation polish
18. Public GitHub launch
```

---

# 37. Official Documentation Source Checklist

The implementation team and AI coding assistant should verify these sources before and during implementation:

```text
Model Context Protocol official docs
Model Context Protocol TypeScript SDK
Meta for Developers - Threads API
Meta for Developers - Instagram Platform / Content Publishing
Meta for Developers - Facebook Pages API
TikTok Developers - Content Posting API
LinkedIn Developers / Microsoft Learn - Posts API
Discord Developer Documentation
X API Docs and Pricing
Reddit API Docs and Data API Terms
```

Every platform document should include a `Last verified:` date.

---

# 38. Final Summary

The first product should be:

```text
SocialMCP Developer BYOA Edition
```

Its promise:

```text
An open-source MCP server that lets developers connect their own social platform apps and give AI agents safe, official-API access to create, schedule, publish, and analyze content across major social platforms.
```

The big idea:

```text
Do not build another social scheduler first.
Build the social infrastructure layer AI agents will call.
```

Once this is working and trusted, we can build:

```text
Hosted MCP Cloud
Team edition
SaaS dashboard
Automation marketplace
Premium connectors
```

But the first mission is clear:

```text
Developer-first.
Open-source.
Bring your own app.
Official APIs only.
Safe MCP tools.
Local/self-hosted token control.
```
