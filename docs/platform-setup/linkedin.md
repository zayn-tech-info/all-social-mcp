# LinkedIn Personal Setup

**Status:** Planned second connector.

**Last verified:** Not yet verified.

This guide is a setup stub. Do not implement LinkedIn OAuth, scopes, endpoint URLs, media rules, rate limits, publishing limits, or app-review behavior until current official LinkedIn/Microsoft documentation has been checked and this file has been updated.

## Official Docs To Verify

Add official LinkedIn/Microsoft documentation links here before implementation:

- LinkedIn 3-legged OAuth flow: https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow
- LinkedIn developer documentation: https://learn.microsoft.com/en-us/linkedin/
- LinkedIn Developer Portal: https://www.linkedin.com/developers/

Verification status:

```text
Not yet verified. Confirm current details from official docs before implementation.
```

Required areas to verify:

```text
OAuth flow
Required scopes/permissions for member posting
Posts API behavior
Endpoint URLs
Current API version
Text post support
Media post support
Status/read support
Rate limits
Publishing limits
App review requirements
Token expiration and refresh behavior
```

## Required Environment Variables

SocialMCP expects LinkedIn app credentials to use:

```env
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_REDIRECT_URI=http://localhost:3333/oauth/linkedin/callback
```

The redirect URI above is the SocialMCP local callback route. It is not a claim about LinkedIn's OAuth endpoint.

## Developer App Setup

Before implementation:

1. Create or select a LinkedIn developer app.
2. Configure the SocialMCP redirect URI.
3. Verify required member authorization scopes from official docs.
4. Verify whether product access or app review is required.
5. Document any development-mode restrictions.

## Account Requirements

Not yet verified. Confirm from official docs before implementation.

Document here:

```text
Eligible account type
Member authorization requirements
Production access requirements
Media upload requirements
```

## Planned MVP Behavior

Planned only after docs verification:

```text
connect_account for LinkedIn Personal
list_connected_accounts
validate_post
publish_now with dryRun support
publish_now requiring confirm: true for real publishing
schedule_post through SocialMCP scheduler
get_post_status where officially supported
```

Company Pages are not part of the LinkedIn Personal connector.

## Test Checklist

Before marking LinkedIn Personal done:

```text
Official docs verified and linked
Last verified date updated
OAuth mocked integration test added
validatePost tests added
dryRun publish test added
confirm: true publish guard test added
auth failure test added
permission failure test added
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
Product access or app review restriction
Expired token
Rate limit
Platform validation rejection
```
