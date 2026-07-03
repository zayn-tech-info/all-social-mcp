# Architecture

SocialMCP is designed as local/self-hosted infrastructure for AI agents.

```text
AI client
  -> MCP server
  -> core services
  -> platform adapters
  -> official platform APIs
```

The MCP server exposes high-level social tools. Platform-specific OAuth, validation, publishing, status, and error handling stay behind adapter interfaces.

## Runtime Components

### MCP Server

The MCP server is the interface AI clients call.

Initial responsibilities:

- Start with stdio transport.
- Register high-level tools such as `validate_post`, `schedule_post`, and `publish_now`.
- Validate tool inputs.
- Apply dry-run and `confirm: true` guards.
- Call core services rather than raw platform APIs.

Important stdio rule:

```text
Do not write logs to stdout.
```

Stdout is reserved for MCP JSON-RPC protocol messages. Logs should go to stderr or a log file.

### API Callback Server

The API server handles local HTTP needs.

Initial responsibilities:

- Health check route.
- OAuth callback routes.
- Local account/session routes when needed by the CLI.

Default local callback base:

```text
http://localhost:3333
```

### CLI

The CLI gives developers a practical local workflow.

Planned commands:

- `init`
- `doctor`
- `connect`
- `disconnect`
- `list-accounts`
- `validate`
- `schedule`
- `publish`
- `status`

### Worker

The worker handles background work.

Initial responsibilities:

- Boot as a no-op in MVP 0.
- Later poll scheduled posts.
- Publish due jobs.
- Refresh tokens.
- Retry safe failures.

### Core Packages

Planned package boundaries:

- `shared`: platform/content types and schemas.
- `database`: SQLite + Drizzle schema and migrations.
- `crypto`: encryption, redaction, token fingerprints.
- `adapters`: platform adapter interface and connector implementations.
- `scheduler`: scheduling, retries, idempotency.
- `media`: media validation and storage helpers.

## Data Flow

### Account Connection

```text
CLI or MCP connect_account
  -> OAuth service creates state/PKCE session
  -> user approves in platform consent UI
  -> API callback receives authorization code
  -> OAuth service exchanges code for tokens
  -> token service encrypts tokens
  -> connected account is stored
```

### Publishing

```text
AI client calls validate_post
  -> core validates unified content
  -> platform adapter validates platform-specific requirements
  -> AI client calls publish_now with dryRun or confirm: true
  -> core checks idempotency and safety rules
  -> adapter publishes through official API
  -> publish log stores redacted request/response details
```

## Connector Rule

Every connector must be built in this order:

1. Verify official docs.
2. Update platform setup docs.
3. Define capability map.
4. Implement OAuth.
5. Implement token refresh.
6. Implement validation.
7. Implement publishing.
8. Implement status/error/rate-limit handling.
9. Add unit and mocked integration tests.
10. Document opt-in live testing.

