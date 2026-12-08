# `pi-gear` Copy-Editing & Educational Review Sheet (v0.4.0 Pre-Public Audit)

- **Date**: 2026-12-08
- **Prepared by**: Graphite 4 (`graphite@consulate`, Gemini 4 Carbon) for **Mint 5** (`mint@lumbroso-hq`) & **Jérémie Lumbroso**, with implementation steward **Pinion 4** (`pinion@pi-gear`, Gemini 4 Hydrogen)
- **Source of truth**: `/Users/jlumbroso/Programming/pi-gear/src/index.ts` (commit `f67ca0e`)

---

## Editorial Brief & Mission Principles

As `pi-gear` approaches public MIT release, Jérémie asked us to extract **every user-facing string** (commands, flags, footer badges, refusal cards, educational toasts, receipts, and error explanations) into one sheet so **Mint 5** can unify voice, terminology, restraint, and educational clarity:

1. **Educational Diaeresis Over Jargon**: Providers use deliberately tangled terms (`flex`, `priority`, `nitro`, `spot`, `Safety Retention`, `"Unpaid Services"`). Every `pi-gear` message should leave the user *clearer* about the underlying cost, latency, and privacy trade-off than before they saw it — never overwhelmed or scolded.
2. **Session = Individual Mind (`ADR-0002` Taboo)**: Never suggest switching models when a gear is unavailable. Frame every message strictly around what *this* active model supports on *this* surface.
3. **Typographic Restraint (Zero Glossy Color Emoji in Ambient Chrome)**: Monochrome text-presentation glyphs (`☾`, `⚙︎`, `⚡︎`, `⚠︎`, `●`, `↻`) and bracketed tags (`[ZDR]`, `[non-ZDR]`, `[fp4 BANNED]`) are welcome; **3 glossy color emoji slipped into v0.4.0 toasts (`⛔`, `🔓`, `⚠️`) and are flagged below (`[EMOJI-FIX]`) for replacement**.
4. **Metaphor Coherence (Strike №145)**: Keep the **gearbox** (`shift`, `armed`, `strict`) and **1870s ship's engine-order telegraph** (`engaged`, `slipped→1×`) working cleanly together without mixed metaphors.

---

## 1. Slash Commands & CLI Flags (`src/index.ts:2331–2950`)

| Surface | Name / Syntax | Current Verbatim Description (`src/index.ts`) | Notes / Questions for Mint |
|---|---|---|---|
| Command | `/slow [strict] [unlock]` | `"Toggle 50%-off slow gear on or off for this session (optional: strict, unlock)"` | Note: on Fireworks `spot` is 50% off; on OpenAI Background `2h`/`8h` is 30–40% off. Keep `"50%-off"` or `"discounted (~50% off)"`? |
| Command | `/async [strict] [unlock]` | `"Toggle async (overnight freight -50%) gear on or off for this session (optional: strict, unlock)"` | `"overnight freight"` came from Strike №145 — still sings? |
| Command | `/fast [strict] [unlock]` | `"Toggle priority fast gear on or off for this session (optional: strict, unlock)"` | Clean & concise. |
| Command | `/gear` | `"Shift or inspect inference gear: /gear [async \| slow \| normal \| fast \| ultrafast \| strict \| unlock \| retry \| receipt [N] \| status \| off]"` | Also accepts `probe` as alias for `retry` (`ADR-0003` open Mint check: **`retry` vs. `probe`**!). |
| CLI Flag | `--gear` | `"Initial inference gear: async \| slow \| normal \| fast \| ultrafast"` | |
| CLI Flag | `--strict` | `"Strict economy/SLA lock: disallow standard-rate fallback on OpenRouter"` | Note: Mistral also supports strict priority (`403/429/503`). Generalize beyond `"on OpenRouter"`? |
| CLI Flag | `--auto-retry` | `"Show active retrying state when slipped turns continue requesting the armed gear"` | |

---

## 2. Ambient Footer Status Badges — The Engine-Order Telegraph (`src/index.ts:1842–1869`)

*(Rendered on Pi's bottom status line via `ctx.ui.setStatus("pi-gear", ...)`; hidden completely in `normal` gear.)*

| State | Current Verbatim Template | Rendered Example | Notes |
|---|---|---|---|
| Armed (`async`, pre-turn or unverified) | `` `☾ gear:async${strictTag}${aliasTag} (overnight freight -50%)` `` | `☾ gear:async (overnight freight -50%)` | Text-presentation crescent `☾` (`U+263E`). |
| Armed (`slow`, pre-turn or unverified) | `` `⚙︎ gear:slow${strictTag}${aliasTag} (flex -50%)` `` | `⚙︎ gear:slow [strict] (flex -50%)` | Note: says `(flex -50%)` even on Fireworks `spot` — change to `(-50%)` or surface-neutral? |
| Armed (`fast`, pre-turn or unverified) | `` `⚡︎ gear:fast${strictTag}${aliasTag} (priority)` `` | `⚡︎ gear:fast (priority)` | `⚡︎` (`U+26A1 U+FE0E` text selector). |
| Armed (`ultrafast`, pre-turn) | `` `⚡︎⚡︎ gear:ultrafast${strictTag}${aliasTag}` `` | `⚡︎⚡︎ gear:ultrafast` | |
| **Engaged** (provider confirmed tier) | `` `${icon} gear:${gear}${strictTag}${aliasTag} · engaged (${servedTier}${rateNote})` `` | `⚙︎ gear:slow [strict] · engaged (flex -50%)` | Core Strike №145 telegraph payoff. |
| **Slipped** (provider served `1×`) | `` `⚠︎ gear:${gear}${strictTag}${aliasTag} · slipped→${servedLabel} (busy${retryNote})` `` | `⚠︎ gear:slow · slipped→1× (busy, retrying)` | Note: `(busy)` appears even when the slip was due to `[non-ZDR]` — keep `(busy)` or generalize? |

---

## 3. Shift Confirmations & Invalid-Input Notices (`src/index.ts:2538–3029`)

| Trigger | Current Verbatim Copy | Notes / Flags |
|---|---|---|
| Shift back to `normal` | `"● gear:normal (standard tier; fp4 banned on OpenRouter)"` | Should non-OpenRouter surfaces omit `"; fp4 banned on OpenRouter"` so Anthropic/OpenAI Direct users aren't confused? |
| `/gear unlock` armed | `"🔓 Unlock armed: pre-unlock outbound encrypted reasoning will be omitted on the next turn so this session can migrate across endpoints (your saved session log stays intact; expect a one-turn cache rebuild)."` | **`[EMOJI-FIX]`**: Replace glossy `🔓` with monochrome text prefix (`↻` or `◆` or plain `"Unlock armed:"`). |
| `/gear retry` while in `normal` | `"● gear:normal (shift into slow, fast, or async first)."` | |
| `/gear retry` executed | `` `↻ Re-checked ${provider}/${modelId} (${assessment.source}: ${assessment.support}). gear:${activeGear} armed for next turn.` `` | |
| `/gear strict` while in `normal` | `"Shift into slow, fast, or async first (e.g. /gear slow strict); normal gear has no tier lock."` | |
| Unknown `/gear <arg>` | `` `Unknown gear "${parsed.raw}". Choose: async, slow (flex), normal, fast (priority), ultrafast, strict, unlock, retry, receipt [N], or status.` `` | Unify parentheticals `(flex)` / `(priority)` vs. pure functional names? |

---

## 4. Upfront Refusals & Guardrail Cards (`src/index.ts:1410–2028, 2582, 2632`)

### 4A. Unsupported Gear Refusal (`ADR-0002`, `src/index.ts:1410–1415`)
```text
⛔ <provider>/<modelId> does not support gear:<requestedGear> (<assessment.reason>).
Supported gears on this model: <supported>. Staying in gear:<activeGear>.
Incident <CODE> — stale verdict? Report with code <CODE>: https://github.com/jlumbroso/pi-gear/issues/new?title=Capability+verdict+<CODE>
```
- **`[EMOJI-FIX]`**: Replace glossy red `⛔` (`U+26D4`) with crisp text `⚠︎` (`U+26A0 U+FE0E`) or `[refused]`.

### 4B. Strict ZDR Block Card (`ADR-0004`/`0005`, `src/index.ts:2000–2007`)
```text
⚠︎ gear:<gear> [strict] blocked: OpenRouter Zero Data Retention (ZDR) excludes <model>'s <gear> endpoint (<tags>).
To enable <gear> WITHOUT turning on model training or human review:
  1. Open https://openrouter.ai/settings/privacy (note: "Allow Safety Retention" inside Google ZDR STILL disables AI Studio — turn the Google ZDR toggle itself OFF; Guardrails can re-enforce ZDR on sensitive keys at https://openrouter.ai/settings/guardrails)
  2. Keep "Train on inputs / Data collection" OFF — Paid AI Studio retains abuse logs up to 55d with NO training, and pi-gear enforces data_collection: "deny" (blockHumanReview: true)
Or keep strict ZDR and return to standard: /<gear> nostrict or /gear normal
Incident <CODE> logged.
```
- **Question for Mint**: Is this 6-line educational walkthrough at the right density, or can we tighten the prose by ~25% while keeping every operational truth intact?

### 4C. Encrypted-Reasoning Endpoint Pin Card (`ADR-0005`, `src/index.ts:2013–2020`)
```text
⚠︎ gear:<gear> [strict] blocked: This conversation already contains encrypted reasoning blocks bound to <pinned>, so it cannot switch mid-session to <model>'s <gear> endpoint (<tags>).
Next steps:
  • Unlock mid-session migration (omits pre-unlock outbound encrypted blobs while keeping saved history intact; triggers 1-turn cache rebuild): /gear <gear> strict unlock
  • Or start fresh directly in <gear>: pi --gear <gear> --strict
  • Or continue this session on <pinned>: /<gear> nostrict or /gear normal
Incident <CODE> logged.
```

### 4D. Strict Slip & Model-Version Drift Warnings (`src/index.ts:2583, 2632`)
- Strict slip: `` `⛔ Strict gear:${activeGear} slipped to ${tier} on ${provider}/${modelId}. Incident ${code} logged.` `` (**`[EMOJI-FIX]`**: `⛔` → `⚠︎`)
- Model drift: `` `⚠️ Upstream response reported modelVersion "${observed}" for ${modelId} (incident ${code}).` `` (**`[EMOJI-FIX]`**: `⚠️` `U+FE0F` → `⚠︎` `U+FE0E`)

---

## 5. Educational Toasts — Diaeresis, Spillover, & Cache Pools (`src/index.ts:2067–2072, 2516, 2855`)

### 5A. ZDR-Pruned Non-Strict Spillover Toast (`src/index.ts:2068`)
```text
Note: <modelId>'s <activeGear> endpoint(s) (<tags>) are [non-ZDR]. Under OpenRouter Google ZDR (even with "Allow Safety Retention" selected), AI Studio endpoints stay disabled and OpenRouter routes to [ZDR] standard (1×). To allow <activeGear> without enabling training/human review: toggle Google ZDR OFF at https://openrouter.ai/settings/privacy (re-enforce ZDR on sensitive keys via https://openrouter.ai/settings/guardrails) while keeping training OFF (pi-gear enforces data_collection: "deny").
```
*(Note: Currently hardcodes `"Google ZDR"` / `"AI Studio"` even if another model family hits `[non-ZDR]` → `[ZDR]` spillover — generalize wording!)*

### 5B. Capacity-Busy Non-Strict Spillover Toast (`src/index.ts:2071`)
```text
Note: <provider>/<modelId>'s <activeGear> pool was at capacity on this turn (served <servedTier>, 1×). gear:<activeGear> remains armed for subsequent turns; run /gear retry to re-check capacity.
```

### 5C. Cross-Pool Prompt-Cache Rebuild Warning (`src/index.ts:2516`)
```text
Note: Shifting <activeGear> → <next> crosses prompt-cache pools (<prevPool> → <nextPool>). Next turn rebuilds ~<N>k tokens (~$<USD>) before locking in the new tier rate.
```

### 5D. Passive Turn-1 Switchable Fallback Notice (`src/index.ts:2855`)
```text
Note: Served by <observedProvider> ([ZDR]) instead of switchable <preferredProvider> ([non-ZDR]) — typically because OpenRouter Google ZDR privacy settings are active (or temporary AI Studio fallback). This session stays on <observedProvider> unless unlocked (/gear slow unlock). Set quietZdrNotice: true in ~/.pi/agent/gear.json to silence.
```
*(Same generalization catch: avoid hardcoding `"Google ZDR"` / `"AI Studio"` when `preferredProvider` might be another family!)*

---

## 6. Inspection Surfaces: `/gear status` & `/gear receipt` (`src/index.ts:2035–2305, 2970–2985`)

### 6A. `/gear status` Output Template
```text
Telegraph: normal (standard · fp4 banned on OpenRouter)
Active model: openrouter/google/gemini-4-carbon [surface: openrouter]
OpenRouter endpoints for google/gemini-4-carbon (cached)
  • google-ai-studio/flex [flex] [non-ZDR] [quantization unverified]: $2.00/M in · $10.00/M out
  • google-vertex/global [standard] [ZDR] [quantization unverified]: $4.00/M in · $20.00/M out
  • google-ai-studio [standard] [non-ZDR] [quantization unverified] [max out: 32k]: $4.00/M in · $20.00/M out
Note: [non-ZDR] tiers (such as AI Studio flex) are disabled whenever Google ZDR is enabled — even with "Allow Safety Retention" selected. Toggle Google ZDR OFF at https://openrouter.ai/settings/privacy (and re-enforce ZDR per sensitive key via https://openrouter.ai/settings/guardrails); training stays blocked via data_collection: "deny" (blockHumanReview: true).
```

### 6B. `/gear receipt [N]` Output Template
```text
Receipt (current branch · 12 turns · active: gear:slow [strict]):
  Session total (12 turns · 580.2k in + 4.12M cached + 9.4k out): sticker $2.8410 → billed $1.4205 (0.500× · saved $1.4205 · provider-verified)
  In gear:slow (8 turns · ...): sticker ... → billed ... (0.500× · saved ... · provider-verified)
  Last 5 turn(s):
    • [slow] 2.1k in + 560.4k cached (99.6%) + 412 out | sticker $0.0498 → billed $0.0249 (0.500×, verified)
```

---

## Summary of Specific Questions for Mint 5

1. **`/gear retry` vs. `/gear probe`** (`ADR-0003` open item): Which verb wins as the canonical name in help/docs (keeping the other as a quiet alias)?
2. **Tone & Density Pass**: Can we make the 3 multi-line Diaeresis notices (`4B`, `4C`, `5A`, `5D`) 20–30% punchier and provider-generic (not hardcoding `"Google ZDR"` when another vendor hits `[non-ZDR]`), while keeping their exact educational value?
3. **Glyph & Tag Audit**: Confirm replacing the 3 remaining glossy emoji (`⛔`, `🔓`, `⚠️`) with crisp monochrome glyphs (`⚠︎`, `↻` / `◆`), and check whether `(flex -50%)` on armed `slow` should read `(-50%)` or `(economy -50%)` so Fireworks `spot` / Azure don't wear OpenAI/Google's word `flex` before a turn runs.
