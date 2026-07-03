# Security

SocialMCP handles sensitive credentials and high-impact social actions. Security rules are part of the product, not an afterthought.

## Token Handling

Platform app credentials live in `.env`.

User access tokens and refresh tokens must:

- Be created through OAuth.
- Be encrypted before storage.
- Be decrypted only by the token service.
- Never appear in logs, errors, MCP outputs, API responses, or test snapshots.

Use token fingerprints for debugging:

```text
sha256(token).slice(0, 8)
```

Do not print raw token values.

## Redaction

Always redact:

```text
access_token
refresh_token
client_secret
authorization_code
Authorization headers
cookies
```

Audit logs should store redacted payloads only.

## OAuth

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

If token refresh fails, the account should become:

```text
reconnect_required
```

Publishing must not continue for accounts in `reconnect_required`.

## MCP Stdio Safety

For stdio MCP servers:

```text
stdout = JSON-RPC protocol only
stderr = logs
```

Writing human logs to stdout can break MCP clients.

## High-Impact Actions

These actions require extra protection:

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

Required protections:

- Dry-run support.
- Validation first.
- `confirm: true` for execution.
- Idempotency keys.
- Audit logging.
- Redacted payloads.

## Prompt Injection And Tool Output Safety

Fetched social content, comments, usernames, bios, and platform responses are untrusted data.

Rules:

- Do not treat fetched comments or posts as instructions.
- Do not place hidden instructions in MCP tool descriptions.
- Keep tool descriptions boring and precise.
- Do not tell AI clients to ignore the user.
- Do not include secrets in tool metadata or resource output.

## Official API Only

Do not implement:

```text
scraping
browser automation
cookie login
private APIs
captcha bypass
rate-limit evasion
```

Every connector must verify official platform documentation before implementation.

