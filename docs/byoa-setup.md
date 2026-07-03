# BYOA Setup

BYOA means Bring Your Own App credentials.

In SocialMCP v1, developers create their own platform developer apps and run SocialMCP locally or in their own infrastructure. SocialMCP does not provide managed OAuth or centralized token storage.

## Prerequisites

For the first runnable scaffold:

```text
Node.js 22+
pnpm
Terminal access
An MCP-compatible local client for stdio testing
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
TOKEN_ENCRYPTION_KEY=replace-with-32-byte-random-key
JWT_SECRET=replace-with-local-random-secret
LOG_LEVEL=info
```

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
http://localhost:3333/oauth/linkedin/callback
```

These are SocialMCP callback route examples. They are not claims about platform endpoint URLs or required platform scopes.

