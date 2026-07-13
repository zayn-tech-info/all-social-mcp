# BYOA Setup

BYOA means Bring Your Own App credentials.

In SocialMCP v1, developers create their own platform developer apps and run SocialMCP locally or in their own infrastructure. SocialMCP does not provide managed OAuth or centralized token storage.

## Prerequisites

For the first runnable scaffold:

```text
Node.js **22.x** (required — `better-sqlite3` breaks on Node 26+)
pnpm
Terminal access
An MCP-compatible local client for stdio testing
```

Root scripts auto-select Node 22 via `scripts/with-node22.sh` (Codex Desktop runtime, `SOCIALMCP_NODE22_BIN`, or nvm/fnm). You do **not** need to prefix commands with a long `PATH=...`.

```bash
pnpm node:check   # prints which Node 22 binary will be used
pnpm dev:api
pnpm dev:cli -- connect threads
pnpm dev:cli -- connect linkedin_personal
pnpm test
pnpm smoke:list-posts
SMOKE_POST_ID=... pnpm smoke:get-post
SMOKE_POST_ID=... pnpm smoke:reply    # dry-run; add SMOKE_CONFIRM=1 for live
pnpm smoke:linkedin-publish-dry
pnpm smoke:linkedin-publish           # live LinkedIn text; optional SMOKE_MEDIA_URL
```

If Node 22 cannot be found, set:

```bash
export SOCIALMCP_NODE22_BIN="$HOME/apps/codex-desktop-linux/codex-app/resources/node-runtime/bin"
```

For OAuth and real connectors:

```text
Platform developer app credentials
Local callback URL
SQLite database file
TOKEN_ENCRYPTION_KEY
JWT_SECRET
```

Default callback base:

```text
http://localhost:3333
```

## Local Environment

Create a local `.env` from `.env.example` once runtime code exists:

```bash
cp .env.example .env
```

Core variables:

```env
NODE_ENV=development
SOCIALMCP_MODE=local
SOCIALMCP_BASE_URL=http://localhost:3333
SOCIALMCP_CALLBACK_BASE_URL=http://localhost:3333
DATABASE_URL=file:./socialmcp.db
TOKEN_ENCRYPTION_KEY=replace-with-base64-32-byte-random-key
JWT_SECRET=replace-with-local-random-secret
LOG_LEVEL=info
```

Generate a local token encryption key with:

```bash
openssl rand -base64 32
```

Put the generated value only in your local `.env`. Do not commit it.

## Credential Model

Store app credentials in `.env`:

```env
META_CLIENT_ID=
META_CLIENT_SECRET=
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
```

Do not store user tokens in `.env`:

```env
# Do not do this.
JOHN_THREADS_ACCESS_TOKEN=
MARY_LINKEDIN_REFRESH_TOKEN=
```

User access tokens and refresh tokens must be encrypted by the token service and stored in the database.

## Expected Developer Flow

Planned local workflow:

```bash
pnpm install
cp .env.example .env
pnpm socialmcp init
pnpm socialmcp doctor
pnpm socialmcp connect threads
pnpm socialmcp validate --platform threads --text "Testing SocialMCP"
```

These commands are planned for future phases. Phase 0 is documentation only.

## Platform Apps

Each platform connector requires a developer app created in that platform's developer portal.

Threads and LinkedIn are first in the build order. Their setup docs must be verified from official documentation before implementation:

- [Threads setup](platform-setup/threads.md)
- [LinkedIn setup](platform-setup/linkedin.md)

## Local Callback Server

OAuth redirects should point to the local API server.

Examples:

```text
http://localhost:3333/oauth/meta/callback
https://localhost:3333/oauth/linkedin/callback
```

LinkedIn requires an **HTTPS** redirect URI (even for localhost). Meta/Threads can use HTTP locally.
