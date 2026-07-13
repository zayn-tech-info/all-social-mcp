# Phase 7: LinkedIn Personal — Integration Plan

**Status:** Done (2026-07-10) — Phase 7 complete; next platform (Instagram) unlocked later  
**Last verified:** 2026-07-10  
**Setup guide:** `[docs/platform-setup/linkedin.md](../platform-setup/linkedin.md)`  
**Prerequisite:** Phase 6.5 (Threads management) complete  

---

## Research verdict (what we can do)

LinkedIn **personal profile** posting is officially supported via **self-serve** products (no Marketing Partner approval required for the MVP).


| Capability                            | Officially available?        | Permission / product               | Primary API                                | In Phase 7 MVP?          |
| ------------------------------------- | ---------------------------- | ---------------------------------- | ------------------------------------------ | ------------------------ |
| OAuth connect                         | Yes                          | OpenID Connect + Share on LinkedIn | 3-legged OAuth                             | **Yes**                  |
| Resolve member identity               | Yes                          | `openid` `profile` `email`         | `GET /v2/userinfo` → `urn:li:person:{sub}` | **Yes**                  |
| Publish text post                     | Yes                          | `w_member_social`                  | `POST /v2/ugcPosts`                        | **Yes**                  |
| Publish link / article                | Yes                          | `w_member_social`                  | `POST /v2/ugcPosts` (`ARTICLE`)            | **Yes**                  |
| Publish image / video                 | Yes                          | `w_member_social`                  | registerUpload → binary upload → ugcPosts  | **Yes** (Step 8)         |
| Comment / like as member              | Yes                          | `w_member_social`                  | Share / social actions                     | **Deferred**             |
| Schedule posts                        | Via SocialMCP only           | —                                  | Local worker (same as Threads)             | **Yes**                  |
| Dry-run / confirm gates               | SocialMCP                    | —                                  | MCP safety                                 | **Yes**                  |
| List / read own posts                 | Restricted                   | `r_member_social`                  | Posts API finders                          | **No**                   |
| Live post status from LinkedIn        | Restricted                   | `r_member_social`                  | Get post by URN                            | **No** (local logs only) |
| Delete / analytics / inbox management | Not on self-serve Share path | Partner / Marketing                | Various                                    | **No**                   |
| Company Page posting                  | Separate product             | `w_organization_social`            | Org Posts API                              | **No** (later phase)     |




### Product framing

- **LinkedIn in SocialMCP v1** = **publish assistant** (connect + post + schedule).
- **Threads** remains the **publish + manage** platform.
- Future SaaS GUI: users **can** connect LinkedIn for AI-assisted posting; they should **not** expect Threads-style comment/analytics management on LinkedIn without restricted partner access.



### Official docs used

- [Authorization Code Flow](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow)
- [Getting Access](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access)
- [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin)
- [Sign In with LinkedIn (OIDC)](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2)
- [Programmatic Refresh Tokens](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens) (MDP partners)
- [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-05) (Marketing — not MVP primary path)



### Rate limits (Share on LinkedIn)


| Throttle    | Daily (UTC)      |
| ----------- | ---------------- |
| Member      | **150** requests |
| Application | 100,000 requests |


---



## Out of scope (this phase)

- Company Pages / organization posting
- Marketing `/rest/posts` as primary publish path
- `r_member_social` list/read tools
- Comment/like MCP tools
- LinkedIn analytics / delete / webhooks
- Image/video upload (tracked as Step 8 follow-up, not blocking MVP text+link)
- Applying for restricted partner programs (document only if needed later)

---



## Chronological steps (follow in order)



### Step 0 — LinkedIn Developer Portal (human / manual)

**Status:** Done (2026-07-10) — app Auth tab shows redirect + scopes

**You do this before or in parallel with Step 1.**

1. Open [LinkedIn Developer Portal](https://www.linkedin.com/developers/) and create (or select) an app.
2. Under **Products**, request / enable:
  - **Sign In with LinkedIn using OpenID Connect**
  - **Share on LinkedIn**
3. Under **Auth**:
  - Add redirect URL exactly: `https://localhost:3333/oauth/linkedin/callback`  
   (or your chosen absolute **HTTPS** callback — LinkedIn requires HTTPS)
  - Note **Client ID** and **Client Secret**
4. Confirm Auth tab shows scopes available after products are approved:
  - `openid`, `profile`, `email`, `w_member_social`
5. Add to repo `.env` (do not commit secrets):

```env
LINKEDIN_CLIENT_ID=...
LINKEDIN_CLIENT_SECRET=...
LINKEDIN_REDIRECT_URI=https://localhost:3333/oauth/linkedin/callback
```

1. Ensure local HTTPS certs already used for Meta still work (`SSL_KEY_PATH` / `SSL_CERT_PATH`).
2. Optional: fill app name, logo, privacy policy URL if LinkedIn prompts for them.

**Done when:** products enabled, redirect registered, `.env` filled, Auth tab shows the four scopes.

---



### Step 1 — Shared scopes + capability map

**Status:** Done (2026-07-10)

**Touch:** `packages/adapters/src/linkedin/linkedin-scopes.ts`, `packages/shared` (`linkedinPersonalCapability`)

- `LINKEDIN_OAUTH_SCOPE_STRING` = space-delimited `openid profile email w_member_social`
- `linkedin_personal` capability: `status: scaffolded`; text/links true; management flags false
- Not wired into OAuth yet (Step 2)

---



### Step 2 — LinkedIn OAuth (API + MCP connect)

**Status:** Done (2026-07-10)

**Touch:** `apps/api` OAuth callback, `apps/mcp-server` `connect_account`, CLI `connect linkedin_personal`, `packages/adapters/src/linkedin/linkedin-oauth.ts`

Implemented:

1. Authorize URL: `https://www.linkedin.com/oauth/v2/authorization` (no PKCE params)
2. Callback: `/oauth/linkedin/callback` (HTTPS via `LINKEDIN_REDIRECT_URI`)
3. Token exchange: `POST https://www.linkedin.com/oauth/v2/accessToken`
4. Identity: `GET https://api.linkedin.com/v2/userinfo`
5. Persist `connected_accounts` (`platform = linkedin_personal`, encrypted tokens)
6. Token helper: `resolveLinkedInAccessToken` + MCP `getValidLinkedInTokenForAccount`

**CLI:** `pnpm dev:cli -- connect linkedin_personal`

---



### Step 3 — LinkedIn adapter (publish)

**Status:** Done (2026-07-10)

**Touch:** `packages/adapters/src/linkedin/linkedin.adapter.ts`

Implement `LinkedInAdapter`:


| Method              | Behavior                                                                         |
| ------------------- | -------------------------------------------------------------------------------- |
| `getCapabilities()` | Text/links true; media false until Step 8; analytics/comments/delete false       |
| `validatePost()`    | Require text and/or link; length/sanity checks                                   |
| `publishPost()`     | Resolve person URN → `POST /v2/ugcPosts` with `X-Restli-Protocol-Version: 2.0.0` |
| Text share          | `shareMediaCategory: NONE`                                                       |
| Link share          | `shareMediaCategory: ARTICLE` + `originalUrl`                                    |
| Errors              | Map 401 → `AUTH_ERROR`, 403 → permission, 429 → `RATE_LIMITED`                   |


Return `{ ok, platformPostId }` from `X-RestLi-Id` header; redacted request/response for logs.

Unit tests with mocked `fetch`.

---



### Step 4 — MCP tools wiring

**Status:** Done (2026-07-10)

**Touch:** `apps/mcp-server` `service.ts`, `register.ts`, schemas as needed

Wire existing tools for `linkedin_personal`:


| Tool                      | Behavior                                                         |
| ------------------------- | ---------------------------------------------------------------- |
| `connect_account`         | Real LinkedIn authorize URL (not scaffold)                       |
| `list_connected_accounts` | Already works once rows exist                                    |
| `validate_post`           | Call LinkedIn adapter when platform included                     |
| `publish_now`             | dryRun preview; `confirm: true` → live ugcPosts + `publish_logs` |
| `schedule_post`           | Local schedule rows; worker calls adapter                        |
| `get_post_status`         | **Local logs only** (no LinkedIn read API in MVP)                |
| `create_draft`            | Unchanged (local)                                                |


Do **not** register Threads-style management tools for LinkedIn in this phase.

---



### Step 5 — Worker schedule path

**Status:** Done (2026-07-10)

**Touch:** `apps/worker`

- When due `scheduled_posts.platform === linkedin_personal`, load token → `LinkedInAdapter.publishPost`
- Same confirm/audit patterns as Threads worker publish
- Handle auth failures → `reconnect_required`

---



### Step 6 — Docs + env example

**Status:** Done (2026-07-10)

**Touch:** `docs/platform-setup/linkedin.md`, `docs/platform-capabilities.md`, `.env.example`, `docs/byoa-setup.md`

- Mark LinkedIn Personal **available** for publish MVP
- Document connect + smoke commands (short `pnpm` scripts, Node 22 wrapper)
- Clarify GUI expectation: publish assistant, not full management

---



### Step 7 — Automated tests + live smoke

**Status:** Done (2026-07-10)

**Automated**

- Adapter: text publish success; ARTICLE success; 401/429 mapping
- MCP: confirm gate on `publish_now`; dry-run does not call LinkedIn
- OAuth token exchange mocked

**Live smoke (after Step 0 + connect)**

```bash
pnpm smoke:linkedin-publish-dry
pnpm smoke:linkedin-publish   # confirm: true — text post
# optional: SMOKE_MEDIA_URL=... SMOKE_TEXT="Caption" pnpm smoke:linkedin-publish
```

**Pass criteria**

- Connect stores account without exposing tokens
- Dry-run never hits LinkedIn
- Live text post returns `ok: true` + `platformPostId`
- `publish_logs` row written
- Schedule → worker publish works for one test post

---



### Step 8 — Follow-up (optional, same phase or 7.1)

**Status:** Done (2026-07-10)

Image/video publish:

1. `POST /v2/assets?action=registerUpload`
2. Binary upload to `uploadUrl`
3. ugcPosts with `IMAGE` / `VIDEO`

Implemented: one HTTPS media URL + caption via `LinkedInAdapter`.

---



### Step 9 — Phase gate

**Status:** Done (2026-07-10)

- Phase 7 MVP **done**
- LinkedIn Personal = available for **publish + schedule** (text / ARTICLE / one image or video + caption)
- Do **not** claim management parity with Threads
- Next platform (Instagram) or LinkedIn Pages as a **separate** phase — not started here

---



## Suggested implementation order (dev)

```text
Step 0 (you) → Step 1 scopes/caps → Step 2 OAuth → Step 3 adapter
→ Step 4 MCP publish → Step 5 worker → Step 6 docs → Step 7 tests/smoke
→ [optional Step 8 media] → Step 9 gate
```

---



## Acceptance criteria

- [x] Step 0: LinkedIn app products + redirect + `.env` ready  
- [x] OAuth connect works for `linkedin_personal`  
- [x] Text (+ link) `publish_now` works with dryRun/confirm  
- [x] Schedule + worker publish works  
- [x] Tokens encrypted; never returned from list tools  
- [x] High-impact publish never hits LinkedIn without `confirm: true`  
- [x] Tests green under Node 22  
- [x] Live smoke documented and passed  
- [x] Docs state clearly: publish MVP only; no list/read/management  
- [x] Company Pages not started in this phase  

---



## GUI / SaaS implications (for later product)


| User expectation                                 | Supported by open LinkedIn API? |
| ------------------------------------------------ | ------------------------------- |
| Connect LinkedIn                                 | Yes                             |
| AI drafts & posts for me                         | Yes                             |
| AI schedules posts                               | Yes (your worker)               |
| AI manages comments / reads my LinkedIn activity | Not on self-serve permissions   |
| Company Page AI management                       | Separate product + scopes       |


Document this in product copy so users are not promised Threads-level management on LinkedIn.