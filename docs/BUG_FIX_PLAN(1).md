# SocialMCP — Bug Fix Plan

Source: technical summary of the current MCP codebase (Threads + LinkedIn
Personal). These should be resolved before adding new platforms or starting
the multi-tenant rework, since they're small, contained, and will otherwise
carry forward into more code paths.

---

## 1. `composedTextLength` uses Threads composer for all platforms
**Severity: real bug, not cosmetic.**

**Problem:** `validate_post`'s normalized output always computes
`composedTextLength` via `composeThreadsText(input)`, even when the target
platform is LinkedIn only. LinkedIn uses `input.text` directly and does not
append the link into the body the way Threads does. This means validation
can pass or fail based on text-length math that doesn't reflect what is
actually sent to LinkedIn's API.

**Fix:**
- Branch text composition by platform before computing length: use
  `composeThreadsText()` only when `"threads"` is in the target platforms
  for that computation, and use the raw LinkedIn text builder for LinkedIn.
- If a single validate call targets both platforms, compute and validate
  length separately per platform rather than one shared value.
- Add a test case: LinkedIn-only post with a link, assert
  `composedTextLength` matches `input.text.length`, not the Threads-composed
  length.

**What the agent should check:** any place `composeThreadsText` is called,
confirm the call site is Threads-specific or is branching correctly per
platform before reusing this function's output for another platform.

---

## 2. `buildPublishPreview` uses Threads composition for cross-post previews
**Severity: real bug.**

**Problem:** When Threads is included in `platforms[]`, the preview builder
uses Threads' text composition logic even for the LinkedIn side of a
cross-post preview, so the LinkedIn preview shown to the user (or checked
programmatically) doesn't match what will actually be sent to LinkedIn.

**Fix:**
- Same branching principle as Bug 1: `buildPublishPreview` should compose
  each platform's preview independently using that platform's own adapter
  logic, then assemble the combined preview from the per-platform results —
  never share one composed string across platforms.

**What the agent should check:** confirm `buildPublishPreview` produces
different preview text for Threads vs LinkedIn when the same input includes
a link, since Threads appends links into the body and LinkedIn does not.

---

## 3. Misleading HTTPS error message on LinkedIn media resolution
**Severity: low, but wastes debugging time later.**

**Problem:** `resolveMediaUrls` throws an error saying "Threads requires
publicly reachable HTTPS URLs" even when the media resolution failure
occurred while resolving for a LinkedIn-only publish.

**Fix:**
- Parametrize the error message by platform:
  `` `${platform} requires publicly reachable HTTPS URLs` ``, or use a
  platform-agnostic message if the HTTPS requirement is actually shared
  across both platforms (confirm this is true for LinkedIn's media upload
  flow before deciding the message needs to differ vs just needs to not
  name the wrong platform).

**What the agent should check:** confirm whether the HTTPS requirement
is actually platform-specific or shared; fix the message accordingly rather
than assuming.

---

## 4. Management tool schemas hard-code `platform?: "threads"`
**Severity: low — correctly blocks LinkedIn today, but schema design will
not scale cleanly as more platforms are added.**

**Problem:** Threads-only management tools (`list_posts`, `get_post`,
`fetch_comments`, `reply_to_comment`, `hide_comment`, `delete_post`,
`get_analytics`, `get_platform_limits`) hard-code the platform field to
only accept `"threads"`. This correctly rejects LinkedIn calls today, but
the schema is written Threads-centric rather than "restricted to platforms
that support this capability," which won't extend cleanly when
Instagram/Facebook are added and have their own different capability sets.

**Fix (can be deferred to the multi-tenant rework, not urgent standalone):**
- Consider deriving allowed platforms for each management tool from the
  platform capability map (already referenced in `list_platforms`) instead
  of a hard-coded literal, so adding a new platform with comment/reply
  support doesn't require editing every tool schema individually.

**What the agent should check:** whether the capability map already has
enough granularity (e.g. `supportsCommentManagement: true/false` per
platform) to drive this, or whether it needs to be extended first.

---

## 5. Worker has no retry backoff on failed scheduled posts
**Severity: real reliability issue for production use, not cosmetic.**

**Problem:** Scheduled posts that fail (including transient failures like
rate limits or momentary API errors) go straight to `failed` status with no
retry. For a product where non-technical users trust the system to "just
post," a permanently failed post from a transient error will erode trust
and may go unnoticed until the user checks manually.

**Fix:**
- Add retry with exponential backoff (e.g. 3 attempts: immediate, +5min,
  +30min) before marking a scheduled post as permanently `failed`.
- Distinguish retryable failures (rate limit, timeout, 5xx) from
  non-retryable ones (invalid token requiring reconnect, content rejected
  by platform) — only retry the former.
- On final failure, the status should be surfaced somewhere the user (or
  the operator agent) will actually see it, not just logged silently.

**What the agent should check:** current worker polling logic
(`SOCIALMCP_WORKER_POLL_MS`) and how `failed` status is currently set, to
confirm where the retry logic needs to be inserted.

---

## 6. README is out of date
**Severity: trivial, fix anyway.**

**Problem:** README still states "No runtime code exists yet," which is
inaccurate given the current implementation.

**Fix:** Update README to reflect actual current state — platforms
supported, tools available, setup steps. Low effort, prevents confusion for
future collaborators or future-you.

---

## Fix Order

1. Bug 1 (`composedTextLength`) — real validation bug, fix first
2. Bug 2 (`buildPublishPreview`) — same root cause pattern as Bug 1, fix
   together
3. Bug 5 (worker retry backoff) — reliability issue, needed before any
   real user depends on scheduled posting
4. Bug 3 (HTTPS error message) — quick, low risk
5. Bug 6 (README) — quick, no code risk
6. Bug 4 (schema hard-coding) — can be folded into the multi-tenant /
   platform-expansion work rather than fixed standalone

## Explicit note for the agent
Bugs 1 and 2 share a root cause: platform-specific composition logic
(Threads' link-append behavior) being reused as if it were
platform-agnostic. When fixing, check for any other function that composes
or measures post content and confirm it branches by platform rather than
defaulting to Threads' behavior everywhere.
