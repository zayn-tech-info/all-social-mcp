# SocialMCP SaaS — Addendum: Model Providers & Pricing

This is a follow-on to MASTER_PLAN.md (already delivered). Covers only what
was decided after that plan was sent: model orchestration, provider
selection, reasoning model choice, and pricing structure.

---

## 1. Model Orchestration Principle

You provide and pay for all models. Users never bring their own models,
API keys, or accounts — same pattern as Midjourney, Runway, HeyGen. Cost
is passed through in pricing, not exposed as a setup step.

Model selection is intent-based routing done by the operator agent, not a
user-facing choice:
```
Operator agent classifies content request
   → physical product + video requested → Creatify
   → any business + image requested → Flux 2 / Ideogram
   → service/digital business + video → user uploads their own
     (no generation call)
   → async job queued, result stored in R2/S3, linked to post record
```

---

## 2. Reasoning Models (the two agents)

| Agent | Model | Why |
|---|---|---|
| Operator agent (tool calls, publishing decisions) | Claude Sonnet 5 | Reliable tool use, fewer malformed calls, output is easy to parse for piping into another system |
| Setup/onboarding agent (profile building) | Claude Sonnet 5 | Same model for consistency; conversational extraction doesn't need heavier tooling |
| Escalation path | Claude Opus (specific judgment calls only, e.g. "is this reply safe to auto-send") | Route by job, not one model for everything — keep routine actions on Sonnet |

**Architecture requirement:** abstract the LLM call behind one interface in
the orchestration layer. Switching models should be a config change, not a
rewrite — rankings shift roughly monthly, don't hardcode one vendor's API
deep in tool logic.

---

## 3. Media Generation Models

| Model | Best for | Cost |
|---|---|---|
| Creatify (API) | Product-anchored UGC video | ~$39/mo = 100 credits; real quality videos run ~20 credits each → ~$8/video effective, not the sticker-price low end |
| Flux 2 Pro | Product photos, photorealism | $0.05–$0.055/image |
| Ideogram 3.0 | Text-in-image (price badges, quote cards, testimonial graphics) | $0.03–$0.09/image |

Note: Creatify's advertised credit range (2–20 credits/video) is
misleading — quality output consistently uses the higher end. Budget on
~20 credits/video, not the marketed low end.

---

## 4. Usage Metering & Cost Control

One provider account per service (Creatify, Flux/Ideogram) — not per user.
Providers don't know users exist under you; they see one API key.

- **Per-user credit ledger**: your own database tracks usage per user,
  separate from what the provider tracks. Check remaining credit before
  executing any generation — enforced in your code before the request
  reaches the provider.
- **Provider-level spend cap**: set an account-level budget cap/alert with
  each provider as a second safety net — protects against the credit
  system having a bug, not the primary control.
- **Rate limit smoothing**: the job queue (BullMQ) throttles outgoing
  requests to stay under each provider's per-minute rate limit, queuing
  the rest rather than dropping them.
- **Margin is the real safeguard**: each credit/generation must cost the
  user more than it costs you from the provider. Confirm this math before
  finalizing any tier.

---

## 5. Pricing Structure — Recommended

**Decision: base plan + metered video overage, not fixed video-inclusive
tiers.** Video is the only real cost risk (image/text are cheap enough to
offer generously); metering it protects margin automatically as usage
scales, without needing to guess volume upfront or reprice later.

| Plan | Price | Included | Video overage |
|---|---|---|---|
| Starter | $29/mo | Unlimited* text, 15 images | 2 videos included, then $6/video |
| Pro | $69/mo | Unlimited* text, 50 images | 6 videos included, then $5/video |
| Growth | $149/mo | Unlimited* text, 150 images | 15 videos included, then $4.50/video |

*"Unlimited" = soft cap high enough nobody hits it manually, hard cap
enforced in code to prevent abuse.

**Why this structure:**
- Starter's $6/video overage still clears margin even under heavy video
  usage in a given month
- No need to guess "will the average user want 2 or 10 videos" — pricing
  adapts per user automatically
- Overage price per video drops slightly at higher tiers — natural upsell
  lever ("upgrade to Pro, save $1/video")

**Rollout by phase:**

| Phase | Realistic user count | Notes |
|---|---|---|
| Phase 1 (validate) | 5–20 | Consider free or discounted beta, image + text only, no video, manual review — validate the core loop before turning on the expensive resource |
| Phase 2 (early paid) | 20–100 | Full Starter/Pro tiers above, review mode | 
| Phase 3 (scale) | 100–500+ | Growth tier; revisit Creatify volume pricing once real usage data justifies negotiating a better rate |

At Phase 1–2 volume, you won't hit provider volume-discount thresholds —
margin math should use list price, not theoretical bulk rates, until
usage data supports renegotiating.
