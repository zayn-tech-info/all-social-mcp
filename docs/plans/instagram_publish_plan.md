# Instagram Publish — Step-by-Step Plan

**Status:** Shipped (v1 image Tracer Bullet) — 2026-07-13  
**Last researched:** 2026-07-13  
**Scope:** Instagram publish + schedule only (v1). No Facebook Pages connector yet. No comment/management tools in v1. Video / Reels / carousel remain follow-ups.  
**Depends on:** Existing SocialMCP core (MCP tools, worker, adapter registry, OAuth API).  
**Related:** `[docs/scope/scope.md](../scope/scope.md)` feature 7 · `[docs/platform-capabilities.md](../platform-capabilities.md)` · `[docs/specs/0001-instagram-publish-adapter.md](../specs/0001-instagram-publish-adapter.md)`

---

## 1. What we intend to build (SocialMCP v1 for Instagram)

Aligned with how Threads and LinkedIn Personal work today:


| Capability                                                           | In v1?                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------- |
| `connect_account` (OAuth)                                            | Yes                                                            |
| `validate_post`                                                      | Yes                                                            |
| `publish_now`                                                        | Yes                                                            |
| `schedule_post` + worker publish                                     | Yes                                                            |
| `get_post_status` (local `publish_logs`; optional live lookup later) | Yes (local first)                                              |
| Cross-post with Threads + LinkedIn in one call                       | Yes                                                            |
| Text + image publish                                                 | Yes                                                            |
| Video / Reels publish                                                | Yes (phase within v1, after image path works)                  |
| Carousel (up to 10 items)                                            | Yes (after single media works)                                 |
| Links in caption                                                     | Yes (caption text only; no separate link attachment)           |
| Text-only post (no image/video)                                      | **No** (API does not support it)                               |
| Native Instagram scheduling                                          | No (worker schedules, same as Threads)                         |
| Comments, replies, delete, insights                                  | **Deferred** (separate permissions + App Review)               |
| Stories                                                              | **Deferred** (optional later; extra `media_type=STORIES` work) |
| Facebook Pages publishing                                            | **Separate platform** (`facebook_pages`), not this plan        |


**Product note (SaaS later):** Non-technical users must be told that Instagram always needs an image or video. The agent should not promise a caption-only Instagram post.

---



## 2. Research: what Instagram officially supports vs our intent

Sources verified on **2026-07-13** from Meta Developer Documentation. Re-verify before implementation if Meta updates docs.

### 2.1 Account and app requirements


| Requirement               | Official position                                                         | Impact on us                                                                                 |
| ------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Account type              | **Instagram professional account** (Business or Creator)                  | Personal IG accounts cannot use Content Publishing API                                       |
| Facebook Page             | IG professional account must be **connected to a Facebook Page**          | OAuth must resolve `instagram_business_account` via Page                                     |
| Same Meta app as Threads? | **Yes, one app can add multiple products**                                | Add Instagram + Facebook Login to existing app; same `META_CLIENT_ID` / `META_CLIENT_SECRET` |
| OAuth path                | **Facebook Login for Business** (`graph.facebook.com`)                    | Different authorize URL and callback than Threads (`threads.net`)                            |
| App Review                | **Advanced Access** required when serving users outside your own business | BYOA local dev: testers/own business first; SaaS: App Review before public launch            |


Official overview: [Instagram Platform Content Publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing) (updated Jun 30, 2026)

### 2.2 Login type we should use

Meta documents two login paths. For SocialMCP (same Meta app as Threads, Page-linked IG accounts):


|                       | Instagram API with **Facebook Login** (recommended for us)                                 | Instagram API with Instagram Login                               |
| --------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Host                  | `graph.facebook.com`                                                                       | `graph.instagram.com`                                            |
| Token                 | Facebook User access token (Page-scoped for publish)                                       | Instagram User access token                                      |
| Key permissions       | `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement` | `instagram_business_basic`, `instagram_business_content_publish` |
| Fits existing `.env`? | Yes (`META_CLIENT_ID`, `META_CLIENT_SECRET`)                                               | Would need separate Instagram Login product setup                |


**Decision for this plan:** use **Facebook Login for Business** on the **existing Meta app**.

### 2.3 Publish flow (API)

Official three-step flow:

1. `POST /<IG_ID>/media` — create container (`image_url` or `video_url`, optional `caption`, `media_type` for video/reels/carousel)
2. `GET /<CONTAINER_ID>?fields=status_code` — poll until `FINISHED`
3. `POST /<IG_ID>/media_publish` — publish with `creation_id`

Media must be on a **publicly accessible HTTPS URL** at publish time (Meta fetches the file). Same constraint as Threads.

### 2.4 Supported content vs our intent


| Content                | API support                                | Our v1             | Notes                                                                                      |
| ---------------------- | ------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------ |
| Single image + caption | Yes                                        | Yes                | **JPEG only** (extended JPEG formats not supported)                                        |
| Single video (feed)    | Yes (`media_type=VIDEO`)                   | After image        | Poll container status required                                                             |
| Reels                  | Yes (`media_type=REELS`)                   | After video        | 9:16, duration limits per Meta; API may lag native app max length                          |
| Carousel (≤10 items)   | Yes (`media_type=CAROUSEL`, `children`)    | After single media | Reels **not** supported as carousel items; images cropped to first item aspect ratio       |
| Caption / text         | Yes (`caption` field)                      | Yes                | Max **2,200** characters (platform convention; verify in endpoint reference at build time) |
| Link in post           | Caption only                               | Yes                | No LinkedIn-style article attachment                                                       |
| Text-only (no media)   | **No**                                     | **Out of scope**   | Validation must reject                                                                     |
| Alt text               | Yes (`alt_text` on images, since Mar 2025) | Optional later     | Not required for first slice                                                               |
| Stories                | Yes (`media_type=STORIES`)                 | Deferred           | Separate UX and review                                                                     |
| Shopping tags, filters | No                                         | No                 |                                                                                            |




### 2.5 Rate and publishing limits


| Limit                  | Official (Meta)                                                    | What we should do                                                                      |
| ---------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| API-published posts    | **100 per 24-hour rolling window** per IG account                  | Enforce in validation/scheduling; surface in `get_platform_limits` later               |
| Carousel creation note | Docs also mention **50 posts / 24h** in carousel section           | Treat **100/24h** as primary; query `GET /<IG_ID>/content_publishing_limit` at runtime |
| Container creation     | Containers expire after **24 hours**; max **400 containers / 24h** | Worker must publish before expiry                                                      |
| Media format           | Public HTTPS URL required                                          | Reuse existing `resolveMediaUrls` / media guards                                       |




### 2.6 Permissions for publish-only v1

Request at OAuth time (Facebook Login path):

```
instagram_basic
instagram_content_publish
pages_show_list
pages_read_engagement
business_management
```

**Not in v1** (add later with management phase + App Review):

```
instagram_manage_comments
instagram_manage_insights
instagram_manage_messages
```

If the user’s Page is managed via Business Manager, `business_management` is **required** for `/me/accounts` to return Pages (verified Step 1). Meta may also require `ads_management` and `ads_read` in some delegated-role setups.

### 2.7 App Review (SaaS timeline)


| Scenario                                                   | App Review                                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------------- |
| You only post to **your own** IG business (local BYOA dev) | Standard Access may be enough initially                           |
| SocialMCP SaaS serves **many businesses**                  | **Advanced Access** + App Review required for publish permissions |


Plan App Review screencasts **after** local E2E works (Step 9), not before.

### 2.8 Gaps and risks to track

1. **No text-only posts** — agent and `validate_post` must require media for Instagram.
2. **Page Publishing Authorization (PPA)** — if the linked Facebook Page requires PPA, publish fails until the user completes it in Meta Business Suite.
3. **Multiple Pages / multiple IG accounts** — user may have more than one; v1 can connect first eligible account, later add explicit Page/IG picker.
4. **Multi-tenant SaaS** — adapter can be built on current `user_local_default` for dev; production product still needs scope feature 3 (multi-tenant) before serving real customers.
5. **Draft code** — four unfinished files exist under `packages/adapters/src/meta/instagram`* from an early attempt. **Do not treat as canonical.** Review or replace during Step 5.

---



## 3. One Meta app or separate apps?

**Answer: use your existing Threads Meta app. Do not create a new app for Instagram.**


| Product                | Same app?                   | OAuth entry                                                   |
| ---------------------- | --------------------------- | ------------------------------------------------------------- |
| Threads (live)         | Existing app                | `threads.net/oauth/authorize` → `/oauth/meta/callback`        |
| Instagram (this plan)  | **Same app** — add products | `facebook.com/.../dialog/oauth` → `/oauth/instagram/callback` |
| Facebook Pages (later) | **Same app**                | Facebook Login + Page permissions                             |


Add to the existing app:

1. **Instagram** product (Instagram Graph API)
2. **Facebook Login** product (if not already added)

Keep one App ID and App Secret in `.env` as `META_CLIENT_ID` and `META_CLIENT_SECRET`.

---



## 4. Step-by-step plan (chronological)



### Step 0 — Your setup (Meta app + Instagram account) — **you do this first**

Nothing in the repo runs until this is done.

#### 0.1 Instagram account (you)

- [x] Convert the target Instagram account to **Professional** (Business or Creator) if it is not already.
- [x] In Meta Business Suite (or Facebook Page settings), **link the Instagram account to a Facebook Page**.
- [x] Confirm you are **admin** on that Facebook Page (or have `CREATE_CONTENT` / `MANAGE` task on the Page).
- [ ] Complete **Page Publishing Authorization (PPA)** if Meta prompts for it on the Page.
- [ ] Note the Instagram **@username** and which **Facebook Page** it is linked to.



#### 0.2 Meta Developer app (you) — same app as Threads

Open [Meta for Developers](https://developers.facebook.com/) → your existing Threads app.

- [ ] **Add product → Instagram** (Instagram Graph API).
- [ ] **Add product → Facebook Login** (if not present).
- [ ] Under **Facebook Login → Settings**, add Valid OAuth Redirect URI:
  ```
  https://localhost:3333/oauth/instagram/callback
  ```
  (Keep existing Threads URI: `https://localhost:3333/oauth/meta/callback`.)
- [ ] Under **App settings → Basic**, confirm **App ID** and **App Secret** match your `.env` `META_CLIENT_ID` / `META_CLIENT_SECRET`.
- [ ] Add yourself (and any dev testers) as **App roles → Administrator / Developer / Tester**.
- [ ] Under **Instagram** product settings, connect the app to the Facebook Page that owns the IG account (if prompted).



#### 0.3 Permissions (you)

In **App Review → Permissions and Features**, ensure these are available for development:

- [ ] `instagram_basic`
- [ ] `instagram_content_publish`
- [ ] `pages_show_list`
- [ ] `pages_read_engagement`

For local dev, **Standard Access** plus tester role is usually enough. SaaS launch needs **Advanced Access** later.

#### 0.4 Environment (you)

Add to `.env` (values already partly present for Threads):

```env
META_CLIENT_ID=<same as Threads>
META_CLIENT_SECRET=<same as Threads>
INSTAGRAM_REDIRECT_URI=https://localhost:3333/oauth/instagram/callback
```

Keep HTTPS local API running (`pnpm dev:api` with localhost TLS certs, same as Threads).

#### 0.5 Step 0 done when

- [ ] IG is Professional + linked to a Facebook Page you control.
- [ ] Instagram + Facebook Login products are on the **same** Meta app as Threads.
- [ ] Redirect URI registered.
- [ ] `.env` updated.

---



### Step 1 — Smoke test with Meta tools (you + us)

Before writing production code, prove the account chain works.

**Automated (recommended):** after Part A below, run:

```bash
# Full test (lookup + publish one JPEG)
pnpm smoke:instagram-step1

# Lookup only (no post to Instagram)
pnpm smoke:instagram-step1:lookup

# One-off token without editing .env
pnpm smoke:instagram-step1 --token "<GRAPH_API_EXPLORER_USER_TOKEN>"
```

On success, results are written to `docs/plans/instagram_step1_results.md`.

**Part A — get a User token (manual, once per token):**

- [x] Open [Graph API Explorer](https://developers.facebook.com/tools/explorer/)
- [x] Select your **same Meta app** as Threads (`META_CLIENT_ID`)
- [x] User Token → Generate Access Token with scopes:  
  `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`
- [x] Set `INSTAGRAM_SMOKE_TEST_TOKEN` in `.env` or pass `--token`

**Parts B–D — automated by** `scripts/smoke-instagram-step1.mjs`:

- [x] `GET /me/accounts?fields=id,name,instagram_business_account{id,username,name}`
- [x] Confirm `instagram_business_account.id` (stored later as `platformAccountId`)
- [x] `POST /<IG_ID>/media` → poll `status_code` → `POST media_publish` (unless `INSTAGRAM_SMOKE_SKIP_PUBLISH=1`)
- [x] Optional: `GET /<IG_ID>/content_publishing_limit`

**Blocked?** Common causes: IG not professional, not linked to Page, missing Page role, PPA incomplete, or wrong scopes.

**Step 1 done when:** `docs/plans/instagram_step1_results.md` shows **PASSED** with a verified IG User ID.

---



### Step 2 — Write platform setup guide (engineering)

- [x] Create `docs/platform-setup/instagram.md` (mirror structure of `threads.md` and `linkedin.md`).
- [x] Record official doc URLs, last verified date, scopes, redirect URI, limits, and troubleshooting.
- [x] Update `docs/platform-capabilities.md` Instagram section from `planned` to `in progress`, then to **Available** when adapter shipped.

**Done when:** a developer can follow the doc without this plan file.

---



### Step 3 — Design spec (engineering)

- [x] Run `/architect Instagram publish adapter` → `docs/specs/0001-instagram-publish-adapter.md`.
- [x] Decide: first Page/IG when multiple accounts exist (pick first eligible, warn if others exist).
- [x] Decide: token storage shape in `connected_accounts.metadataJson` (store `facebookPageId`, `igUserId`, `username`, plus Page names and `connectWarning`).
- [x] Decide: Page access token vs user token strategy for `media_publish` (store long lived user token; resolve Page token from `/me/accounts` at publish).

**Done when:** spec approved; no code until spec exists.

---



### Step 4 — OAuth connect flow (engineering)

- [ ] Add `GET /oauth/instagram/callback` handler in `apps/api/src/routes/oauth.ts`.
- [ ] Facebook Login authorize URL in `connect_account` for `platform: "instagram"`.
- [ ] Exchange code → short-lived → long-lived Facebook user token.
- [ ] Resolve `instagram_business_account` via `/me/accounts`.
- [ ] Upsert `connected_accounts` row (`platform: "instagram"`).
- [ ] Add token refresh helper (long-lived token refresh via `fb_exchange_token`).
- [ ] Wire CLI: `socialmcp connect instagram`.
- [ ] Update `.env.example` with `INSTAGRAM_REDIRECT_URI`.

**Done when:** `connect_account` + CLI connect completes and `list_connected_accounts` shows active Instagram account.

---



### Step 5 — Instagram adapter (engineering)

- [ ] Implement or replace `packages/adapters/src/meta/instagram.adapter.ts`.
- [ ] `validatePost`: require media URL, caption length, HTTPS, carousel max 10, JPEG note for images.
- [ ] `publishPost`: container → poll → `media_publish` for image first.
- [ ] Register in `packages/adapters/src/registry.ts`.
- [ ] Set `instagram` capability to `status: "available"` in `packages/shared`.
- [ ] Wire `getValidInstagramTokenForAccount` in `packages/database/src/account-tokens.ts`.
- [ ] Wire `apps/mcp-server/src/lib/platforms.ts` (token, content type, preview text).

**Done when:** unit tests pass with mocked Graph API responses.

---



### Step 6 — MCP tools + worker (engineering)

- [ ] `validate_post` / `publish_now` / `schedule_post` work for `platforms: ["instagram"]`.
- [ ] Worker `process-due.ts` resolves Instagram tokens and calls adapter.
- [ ] `inferContentTypeForPlatform`: Instagram requires media; map video URLs to reel/video types.
- [ ] `composePlatformText` / caption: text + optional link in caption (not Threads-style for link-only posts).
- [ ] Publish logs include `postVariantId` (already pattern from bug fixes).

**Done when:** `publish_now` with `dryRun: false` publishes a real image post in dev.

---



### Step 7 — Tests and regression (engineering)

- [ ] Adapter unit tests (validate rules, publish happy path, error mapping).
- [ ] MCP `service.test.ts`: Instagram validate, dry-run preview, reject text-only, publish with mocked fetch.
- [ ] Registry test: `isPublishablePlatform("instagram") === true`.
- [ ] Worker test: scheduled Instagram row publishes (mocked).

**Done when:** full test suites pass under Node 22.

---



### Step 8 — Manual end-to-end checklist (you + engineering)

- [ ] `socialmcp connect instagram` → active account.
- [ ] `validate_post` with image URL + caption → valid.
- [ ] `validate_post` with text only → **invalid** with clear error.
- [ ] `publish_now` with public HTTPS JPEG → post appears on Instagram.
- [ ] `schedule_post` + worker → post appears at scheduled time.
- [ ] Cross-post `platforms: ["threads", "instagram", "linkedin_personal"]` with appropriate media (IG still needs image).

**Done when:** all checks pass on a real professional account.

---



### Step 9 — Documentation and README (engineering)

- [ ] Update `README.md` platform table (Instagram: connect, publish, schedule).
- [ ] Update `docs/mcp-tools.md` if tool behavior changes.
- [ ] Mark this plan status **Implemented** with date and link to `instagram.md`.

---



### Step 10 — SaaS-only follow-ups (later, not blocking BYOA dev)

- [ ] Multi-tenant identity (scope feature 3) before production SaaS.
- [ ] Meta **App Review** for Advanced Access (`instagram_content_publish`, etc.).
- [ ] Screencast: connect → validate → publish flow for reviewers.
- [ ] Management tools (`instagram_manage_comments`, insights) as a **separate phase** with separate plan.

---



## 5. Suggested implementation order inside engineering (Steps 4–7)

```
OAuth connect  →  image publish  →  worker schedule  →  video/reels  →  carousel
```

Do not start with carousel or Reels. Prove the thinnest image + caption path first (Tracer Bullet, same as scope).

---



## 6. Out of scope for this plan

- Facebook Pages connector (`facebook_pages`)
- Instagram Stories
- Comment reply, delete, insights, DMs
- On-platform media hosting (users supply public HTTPS URLs, same as Threads)
- Multi-tenant SaaS product layer (separate scope features)
- App Review submission (Step 10)

---



## 7. References (official)


| Topic                                           | URL                                                                                                                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content Publishing                              | [https://developers.facebook.com/docs/instagram-platform/content-publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing)                                                   |
| IG User Media endpoint                          | [https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media) |
| App Review (Instagram Platform)                 | [https://developers.facebook.com/docs/instagram-platform/app-review/](https://developers.facebook.com/docs/instagram-platform/app-review/)                                                                 |
| Permissions reference                           | [https://developers.facebook.com/docs/permissions/reference](https://developers.facebook.com/docs/permissions/reference)                                                                                   |
| SocialMCP Threads setup (same Meta app pattern) | `[docs/platform-setup/threads.md](../platform-setup/threads.md)`                                                                                                                                           |


---



## 8. Checklist summary


| Step | Owner             | Blocks        |
| ---- | ----------------- | ------------- |
| 0    | You               | Everything    |
| 1    | You + us          | Step 4+       |
| 2    | Engineering       | Step 3        |
| 3    | Engineering       | Step 4+       |
| 4    | Engineering       | Step 5+       |
| 5    | Engineering       | Step 6+       |
| 6    | Engineering       | Step 8        |
| 7    | Engineering       | Step 8        |
| 8    | You + engineering | Step 9        |
| 9    | Engineering       | —             |
| 10   | Product (SaaS)    | Public launch |


**Spec:** [`docs/specs/0001-instagram-publish-adapter.md`](../specs/0001-instagram-publish-adapter.md)

**Next action:** run `/develop Instagram publish adapter` (Step 4 OAuth + Step 5 adapter per spec build plan).