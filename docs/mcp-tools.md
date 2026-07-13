# MCP Tools

SocialMCP exposes high-level tools for AI clients. It must not expose raw platform API endpoints as MCP tools.

Good tool shape:

```text
validate_post
schedule_post
publish_now
get_post_status
```

Bad tool shape:

```text
POST /2/tweets
POST /v1.0/{ig-user-id}/media
```

## Initial Tools

Planned first tools:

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

## Safety Contract

High-impact tools:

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

High-impact tools must support:

- Dry run mode.
- Validation before execution.
- Explicit `confirm: true` for real execution.
- Idempotency keys.
- Redacted audit logs.
- Normalized platform errors.

If `confirm: true` is missing from a real publish/schedule/reply/delete operation, SocialMCP must not perform the external action.

## Validation First

`validate_post` must exist before platform publishing.

Publishing flow:

```text
validate_post
  -> publish_now with dryRun: true
  -> publish_now with confirm: true
```

The tool response should be useful for an AI client, but it must never include raw tokens, client secrets, authorization codes, cookies, or untrusted platform content treated as instructions.

## Unified Content Direction

SocialMCP should accept a unified content shape and let adapters handle platform-specific translation.

Planned fields:

```text
platforms
text
link
mediaAssetIds
contentType
scheduledAt
timezone
options
dryRun
confirm
idempotencyKey
```

The exact TypeScript and Zod schemas will be defined in the MVP 0 and tool-foundation phases.

