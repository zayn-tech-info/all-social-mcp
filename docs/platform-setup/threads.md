# Threads Setup

**Status:** Planned first connector.

**Last verified:** Not yet verified.

This guide is a setup stub. Do not implement Threads OAuth, scopes, endpoint URLs, media rules, rate limits, publishing limits, or app-review behavior until current official Meta documentation has been checked and this file has been updated.

## Official Docs To Verify

Add official Meta documentation links here before implementation:

- Meta Threads API docs: https://developers.facebook.com/docs/threads/
- Meta for Developers docs: https://developers.facebook.com/docs/

Verification status:

```text
Not yet verified. Confirm current details from official docs before implementation.
```

Required areas to verify:

```text
Threads API overview
OAuth flow relevant to Threads
Required scopes/permissions
Endpoint URLs
Current API version
Text publishing support
Media publishing support
Status/read support
Rate limits
Publishing limits
App review requirements
Token expiration and refresh behavior
```

## Required Environment Variables

SocialMCP expects Meta app credentials to use:

```env
META_CLIENT_ID=
META_CLIENT_SECRET=
META_REDIRECT_URI=http://localhost:3333/oauth/meta/callback
```

The redirect URI above is the SocialMCP local callback route. It is not a claim about Meta's OAuth endpoint.

## Developer App Setup

Before implementation:

1. Create or select a Meta developer app.
2. Verify which product configuration is required for Threads API access.
3. Configure the SocialMCP redirect URI.
4. Verify required permissions/scopes from official docs.
5. Verify whether app review is required for the intended use.
6. Document any test-user or development-mode restrictions.

## Account Requirements

Not yet verified. Confirm from official docs before implementation.

Document here:

```text
Eligible account type
Developer/test user requirements
Connected profile requirements
Production access requirements
```

## Planned MVP Behavior

Planned only after docs verification:

```text
connect_account for Threads
list_connected_accounts
validate_post
publish_now with dryRun support
publish_now requiring confirm: true for real publishing
schedule_post through SocialMCP scheduler
get_post_status where officially supported
```

## Threads +1 Safety Improvement

Threads publishing should include a publish preview before non-dry-run execution:

```text
final text/media plan
target account
detected risks
validation result
required confirmation
```

## Test Checklist

Before marking Threads done:

```text
Official docs verified and linked
Last verified date updated
OAuth mocked integration test added
validatePost tests added
dryRun publish test added
confirm: true publish guard test added
auth failure test added
rate-limit test added if supported by documented behavior
platform rejection test added
opt-in live test documented
```

## Troubleshooting

To be completed after official docs verification.

Initial troubleshooting categories:

```text
Invalid redirect URI
Missing or incorrect app credentials
Permission/scope denial
App review or development-mode restriction
Expired token
Rate limit
Platform validation rejection
```
