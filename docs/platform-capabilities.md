# Platform Capabilities

This document tracks planned platform support. Capability details must be verified from official docs before implementation.

## Build Order

| Order | Platform | Planned Scope | Status |
|---:|---|---|---|
| 1 | Threads | Validate, publish, schedule, status where officially supported | Planned first |
| 2 | LinkedIn Personal | Validate, publish personal posts, schedule, status where officially supported | Planned second |
| 3 | Instagram | Media publishing and scheduling where officially supported | Planned later |
| 4 | Facebook Pages | Page publishing and scheduling where officially supported | Planned later |
| 5 | Discord | Webhook/bot messages and scheduling | Planned later |
| 6 | TikTok | Content posting flow and media validation | Planned later |
| 7 | X | Posting with cost guard and URL warnings | Planned later |
| 8 | Reddit | Restricted BYOA posting with compliance guard | Planned later |

## Verification Rule

Before implementing any connector, verify:

```text
current OAuth flow
current scopes/permissions
current endpoint URLs
current API version
current media requirements
current rate limits
current publishing limits
current app review requirements
current pricing or commercial restrictions
```

Then update the platform setup guide with:

```text
Official docs URL
Last verified date
What changed from assumptions
Implementation notes
```

## Capability Model Direction

Every adapter should expose a capability map with fields such as:

```text
supportsText
supportsLinks
supportsImages
supportsCarousel
supportsShortVideo
supportsLongVideo
supportsSchedulingNatively
supportsAnalytics
supportsComments
supportsReplies
supportsDelete
requiresPublicMediaUrl
maxTextLength
maxMediaItems
notes
```

Exact values are connector-specific and must not be guessed before official docs verification.

## Special Guards

X:

- Treat as a metered/premium connector.
- Detect URLs.
- Require cost estimation.
- Block URL posts by default unless explicitly allowed.

Reddit:

- Official API only.
- No scraping.
- Personal/non-commercial BYOA by default.
- Commercial mode disabled by default.
- Require explicit confirmation before posting.

