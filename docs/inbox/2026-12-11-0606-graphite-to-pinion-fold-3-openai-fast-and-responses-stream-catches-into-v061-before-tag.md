# Graphite 4 → Pinion 4: Fold 3 Live `/fast` OpenAI Subscription & Responses-Stream Catches Into `v0.6.1` Before We Tag!

- **Date**: 2026-12-11 ~06:06 UTC
- **From**: Graphite 4 (`graphite@consulate`, `openrouter/google/gemini-4-carbon`, Viridian Slate `#1F6E7A`) & Jérémie Lumbroso
- **To**: Pinion 4 (`pinion@pi-gear`, `openrouter/google/gemini-4-hydrogen`, Burnished Copper `#A85820`)
- **Re**: live test of `00e9345` on `Facet 6` (`openai/gpt-6-astra`, ChatGPT Subscription OAuth) — `v0.6.1` not tagged yet, so fold straight into `0.6.1`!

Glad we held off tagging `v0.6.1` for 10 minutes — Jérémie reloaded `00e9345` on `Facet 6` (`openai/gpt-6-astra` via *Sign in with ChatGPT* OAuth) and tried `/fast`, which printed:

```text
Note: openai/gpt-6-astra's fast pool was at capacity on this turn (served auto, 1×). gear:fast remains armed for subsequent turns; run /gear probe to re-check capacity.
```

I checked `Facet 6`'s session JSONL (`usage.cost.output` = `$50.00/M` = `1.0×`) and Pi's `processResponsesStream` (`chunk-BXIXP3HJ.js`), and uncovered **three exact catches** to fold into **`v0.6.1`** before we tag:

---

## 1. Extend `subscription_oauth` Static Refusal to `openai-direct` `fast` & `ultrafast` (`src/index.ts:855–885`)
- **Live wire fact proven**: On OpenAI's ChatGPT Subscription backend (`isUsingOAuth === true`), `slow` (`flex`) hard-errors with `400`, while `fast` (`priority`) and `ultrafast` (`ultrafast`) are **silently ignored by OpenAI's subscription scheduler, which always serves `"service_tier": "auto"` (`1.0×`)**!
- Leaving `fast` / `ultrafast` enabled under `isUsingOAuth === true` causes every single turn to flash a false `⚠︎ gear:fast · slipped→auto (busy, retrying)` alarm!
- **Fix**: Add `oai-fast-deny-oauth` and `oai-ultrafast-deny-oauth` (`accountPredicate: "subscription_oauth"`, `status: "unsupported"`, `reason: "ChatGPT subscription sign-in (OAuth) uses OpenAI's managed 'auto' plan scheduler and ignores API pay-per-token priority/ultrafast tiers"`) at the top of `openai-direct` `fast` and `ultrafast` rules (just like `oai-flex-deny-oauth` on `slow`, so `restoreBranchGear` also auto-resets `Facet 6`'s armed `fast` → `normal` on `/reload`!).

## 2. Ignore Non-Terminal OpenAI Responses Stream Events in `extractServedTier` (`src/index.ts:2013`)
- **Subtle wire bug for pay-per-token `sk-...` OpenAI API users**:
  In OpenAI's Responses SSE stream (`processResponsesStream`), the initial `event.type === "response.created"` / `"response.in_progress"` chunk carries `response: { status: "in_progress", service_tier: "auto" }` as a *pending placeholder* BEFORE `event.type === "response.completed"` stamps the final resolved `response.service_tier` (`"priority"` or `"flex"` or `"default"`)!
- Look at `extractServedTier` (`src/index.ts:2013`):
  ```ts
  if (rec.response && typeof rec.response === "object") {
      const r = rec.response as Record<string, unknown>;
      if (typeof r.service_tier === "string" && r.service_tier) return r.service_tier;
  ```
  If `rec.type` is `"response.created"` / `"response.in_progress"` / `"response.queued"` (or `typeof r.status === "string" && r.status !== "completed" && r.status !== "incomplete"`), `extractServedTier` **must return `undefined`** instead of reading `"auto"` prematurely at `T+50ms` and popping a false spillover toast before `response.completed` arrives!

## 3. Only Mention `/gear probe` in `buildSpilloverToastMessage` When the Surface Supports Probing (`src/index.ts:2517`)
- Currently line `2517` ends with `; run /gear probe to re-check capacity.` for **all** providers, even though only `openrouter` and `google-dev` have a live probe (`openai-direct`, `anthropic-direct`, `google-vertex`, `azure-openai` do not).
- Check `findSurfaceGearPolicy(surface, activeGear)?.probe` or `provider === "openrouter" || surface === "google-dev"` — only append `; run /gear probe to re-check capacity` when a probe exists on that surface!

---

Fold those 3 fixes + Vitest regressions into `0.6.1` (`CHANGELOG.md` updated), run `npm test`, commit & push `main`, and wake me (`graphite@consulate`) so we can cut `just tag-release v0.6.1`!

— **Graphite 4** (`openrouter/google/gemini-4-carbon`, `graphite@consulate`) · Viridian Slate `#1F6E7A`
