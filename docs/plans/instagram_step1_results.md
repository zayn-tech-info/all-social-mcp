# Instagram Step 1 — Smoke Test Results

**Status:** PASSED  
**Completed at:** 2026-07-13T14:56:36.526Z  
**Graph API version:** v21.0

## Part B — Account lookup

| Field | Value |
|-------|-------|
| Facebook Page ID | 1058689687320458 |
| Facebook Page name | Zayn Tech |
| IG User ID (`platformAccountId`) | 17841475019894723 |
| IG username | @zayntechinfo |
| IG display name | Abdulbasit Adeniyi |
| Lookup method | /me/accounts |
| Publish token source | /me/accounts access_token field |
| Page access token available | yes |

## Part C — Test publish

| Field | Value |
|-------|-------|
| Publish attempted | yes |
| Container ID | 17899236447500664 |
| Published media ID | 17922978363383385 |
| Test image URL | https://upload.wikimedia.org/wikipedia/commons/9/9a/Gull_portrait_ca_usa.jpg |
| Caption | SocialMCP Step 1 smoke test |

## Part C4 — Publishing limit (optional)

```json
{
  "data": [
    {
      "quota_usage": 0
    }
  ]
}
```

## Next steps

- Step 2: create `docs/platform-setup/instagram.md`
- Step 3: `/architect Instagram publish adapter`
