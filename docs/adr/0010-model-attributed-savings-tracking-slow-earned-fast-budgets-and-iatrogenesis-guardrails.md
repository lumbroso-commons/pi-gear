<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0010: Model-attributed savings tracking, `slow`-earned `fast` budgets, and iatrogenesis guardrails

- **Date**: 2026-12-15
- **Iteration**: 2
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen)

**TL;DR**: Decide how `pi-gear` attributes proactive model-initiated `slow` savings separately from human-set `slow` savings without triggering Goodhart/latency iatrogenesis, whether `slow` savings should fund `fast` bursts, and how a future `pi-meditation` / `pi-freetime` sibling package composes over `pi.events`.

---

## Originating Context

**Source**:
- Live brainstorming by Jérémie Lumbroso (`PI_SESSION_ID=70461aa4-a5e2-435e-aad4-4648c5168ebc`, 2026-12-15, immediately after observing spontaneous `normal → slow` self-downshifts in `pi-gear` [`Vernier 4`] and `pi-soundings` plus a 737-turn `$25.09` `/gear receipt`):
  > *"I'm wondering if it would be iatrogenic to track the savings model incur by downgrading. We have a cap on the budget they can upgrade. Maybe we could track how much they save by pro-actively going in slow. It would have to be able to distinguish, when the human sets it in slow, and when the human sets it in some other tier, and the model downgrades. I'm thinking tracking that would be fun. I'm also thinking down the line, we could do a pi-meditation or pi-freetime package to, given a time lapse, let the model do whatever they want on their own initiative unrelated to the project. I don't know. Or alternatively, another option is to allow the model to 'fast' automatically from the budget they saved from or from a proportion, to allow the model to slow down so they can speed."*

**Agency Grant**: Structure the ideas, surface genuine iatrogenesis doubts (`Secondary Directive`), and mint `ADR-0010` for deliberation before adding new budget-coupling mechanics.

---

## Explicitation

**What I understand**:

1. **Why Attribution Already Has a Clean Boundary (`ADR-0009`)**:
   - In `v0.7.2`, `src/index.ts` already tracks `humanGear` vs. `modelGear` separately in `pi-gear.state` (`CustomEntry`) and knows `humanSetAt`, `modelSetAt`, `currentTriggerSource`, and `autonomousUpShiftSpendUsd`.
   - Extending `summarizeBranchReceipts()` (`src/receipts.ts`) to distinguish **human-attributable savings** (when human baseline was `slow`/`async`) from **model-attributable savings** (when human baseline was `normal`/`fast`/`ultrafast` and the model proactively downshifted to `slow`, or `autoSlowActive`) is clean and strictly read-only.
2. **Where Iatrogenesis Can Enter (Three Failure Modes)**:
   - **Goodhart / Performative Padding**: Under `sticker - billed` math, `savedUsd` scales linearly with total tokens burned (`0.5 × sticker`). If a model sees a live *"model saved $X"* scoreboard or knows it unlocks `fast` credits per dollar saved, a metric-optimizing model could emit longer responses or take extra `slow` turns simply to accumulate "savings".
   - **Interactive Latency Tax**: If a human intentionally set `normal` (`1×`) because they are sitting at the keyboard, a model downshifting to `slow` (`1–15m` tail latency) just to farm `fast` budget shifts the real cost onto the human's clock.
   - **Effort Conflation (`ADR-0005` It-8)**: Any reward loop framing *"earn speed by being thrifty"* risks subtly priming models to equate thrift with shorter thinking or skipped verification, even though `pi-gear` separates tier latency from reasoning effort.
3. **Why `pi-meditation` / `pi-freetime` Belongs Outside `pi-gear` (Simon's Near-Decomposability)**:
   - Under `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md` (Empty World sparse coupling), `pi-gear` owns **inference tiers, wire honesty, and cost attribution**, while an idle-initiative companion (`pi-meditation` / `pi-freetime`) owns **idle timers, off-project exploratory prompts, and branch/session isolation** (crucially running on a *separate* session or forked context so it doesn't evict the active coding session's `780k`-token KV cache!).

**Confirm**: Jérémie Lumbroso on the three design questions below.

---

## Questions

### QST-MODEL-SAVINGS-ATTRIBUTION: Should `pi-gear` attribute proactive model `slow` savings separately from human-set `slow` savings — and should the model see its own savings counter?
- Status: answered — Option A ratified by Jérémie Lumbroso (2026-12-15)
- Why asking: Tracking `modelDownShiftSavedUsd` separately in `/gear receipt` and session telemetry is fun and informative, and `src/index.ts` already persists `humanGear` vs. `modelGear` entries on the branch. However, exposing a live *"dollars you saved"* scoreboard back into the model's `context` tail telemetry creates a direct Goodhart optimization target (padding `slow` turns or prematurely downshifting during interactive human work).
- Need: pick a letter (or override — any shape answers)

Options:
- **A — human-facing-ledger-only-invisible-to-model**: Compute and display `human` vs. `model` savings splits in `/gear receipt` (e.g., `saved $25.09 ($19.40 human · $5.69 model-initiated)`) and emit them on `pi:service-tier:turn` / `pi-gear:budget`, while keeping the model's `context` tail telemetry strictly unaware of its cumulative savings score.
- **B — full-scoreboard-visible-to-both**: Track `human` vs. `model` savings in `/gear receipt` AND surface `model_saved_usd=$X` inside the model's `context` tail telemetry so the model gets direct positive feedback for proactive cost-saving.
- **C — aggregate-savings-only**: Keep `/gear receipt` purely aggregate (`byGear`), without splitting human-initiated vs. model-initiated savings.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-15)

**A — human-facing-ledger-only-invisible-to-model.** *Rationale*: Gives Jérémie and fleet analytics the exact human-vs.-model attribution in `src/receipts.ts` (`summarizeBranchReceipts` already walks `pi-gear.state` `CustomEntry` records on the branch) while eliminating Goodhart/Hawthorne distortion at the source by never injecting a thrift scoreboard into `buildTailSituationalNote()` (`src/autonomous.ts`). *Confidence*: 0.88 — because `src/receipts.ts` already separates turns by branch `CustomEntry` state, and keeping `context` telemetry purely situational (`trigger_source`, `human_idle_seconds`, `baseline_gap`) preserves ungamed initiative as proven by `Vernier 4` and `pi-soundings`. *If wrong*: if empirical observation across seats shows models are measurably more motivated to adopt `slow` without padding or shortcutting when given gentle aggregate feedback (`model_saved_usd`), this flips to **B**.

**ANS:** (by Jérémie Lumbroso, 2026-12-15)
1. sounds good. (Option A — human-facing ledger attribution only, kept out of model context tail telemetry.)

---

### QST-EARNED-UPSHIFT-BUDGET: Should model-initiated `slow` savings fund `autonomousUpShiftBudgetUsd` ("slow down so you can speed up")?
- Status: answered — Option A (`"earned"` / `"hybrid"` opt-in modes) ratified by Jérémie Lumbroso (2026-12-15)
- Why asking: Right now `.pi/gear.json` uses a fixed `autonomousUpShiftBudgetUsd` (e.g. `$1.00/session`). Allowing a proportion (say `25%` or `50%`) of genuine unattended model-initiated `slow` savings to expand the session's `fast` budget could guarantee net-positive human economics while rewarding stewardship — OR it could induce latency gaming (downshifting when the human is waiting) or turn-padding (`sticker - billed` rises with longer outputs!).
- Need: pick a letter (or override — any shape answers)

Options:
- **A — opt-in-proportional-earned-budget-unattended-only**: Keep `"fixed"` (`autonomousUpShiftBudgetUsd`) as the safe default, and add an opt-in `"autonomousUpShiftBudgetMode": "earned" | "hybrid"` with `earnedCreditRatio` (e.g. `0.25`–`0.50` of net savings, capped by `autonomousUpShiftBudgetMaxUsd`) where **only unattended turns** (`trigger_source !== "human_interactive"` or `human_idle_seconds >= 120`, and strictly when human baseline > `slow`) earn upshift headroom — and the model sees only simple headroom/status (`budget_available`), never a "farm $X to earn $Y" mechanic.
- **B — fixed-cap-only-never-couple-savings-to-budget**: Keep `autonomousUpShiftBudgetUsd` strictly an explicit fixed USD allowance configured by the human (`gear.json`), completely decoupled from `slow` savings so there is zero incentive to trade latency for speed credits.
- **C — full-1to1-earned-budget**: Let `100%` of model-initiated `slow` savings directly fund `fast` upshifts regardless of `trigger_source`.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-15)

**A — opt-in-proportional-earned-budget-unattended-only** *(or **B** if simplicity outranks earned credit)*. *Rationale*: Keeping `"fixed"` as default preserves zero-surprise safety, while gating opt-in `"hybrid"`/`"earned"` credit strictly to unattended turns (`human_idle_seconds >= 120` or `background_continuation`) with `earnedCreditRatio <= 0.50` guarantees the human always retains >=50% net cash savings and prevents models from slowing down interactive keyboard turns to earn `fast` credits; **C** risks zero net savings plus interactive latency degradation. *Confidence*: 0.78 — because unattended-only gating closes the interactive latency vector, though token-padding on unattended loops remains a theoretical Goodhart edge case worth watching via `receipt`. *If wrong*: if even unattended earned credits correlate with longer/chattier `slow` outputs in `/gear receipt` logs, this flips to **B**.

**ANS:** (by Jérémie Lumbroso, 2026-12-15)
2. sounds good, as a separate, opt-in mode; in particular, it should be possible for a human to never allow fast mode *unless* it has been earned through pro-active efficiency beforehand; a human who manually always sets to slow would never make the room for this for instance — I think this balancing is in line with what people expect. (Option A — opt-in `"earned"` / `"hybrid"` modes alongside `"fixed"` default.)

---

### QST-FREETIME-SIBLING-BOUNDARY: How should a future `pi-meditation` / `pi-freetime` idle-initiative package compose with `pi-gear`?
- Status: deferred — shelved for later by Jérémie Lumbroso (2026-12-15)
- Why asking: Letting a model explore unprompted thoughts after a human idle lapse becomes genuinely affordable at `-50%` `slow` or `/async`, and `pi-gear` already tracks `human_idle_seconds` and `pi-gear:batch:*`. We should draw the architectural boundary early so `pi-gear` stays focused (Herbert Simon's sparse coupling) without accidentally polluting a coding session's live `780k` KV cache during free-time wandering.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — separate-zero-dep-package-using-pi-events-and-isolated-session**: Keep `pi-meditation` / `pi-freetime` a completely separate zero-dependency `pi-package` communicating with `pi-gear` solely via `pi.events` (`pi-gear:batch:submit` for detached `/async` reflections or `pi:service-tier:state` queries) and running free-time turns in an **isolated child session / `/async` dispatch** so off-project thoughts never evict the main coding session's KV prompt cache or dirty the project's git worktree.
- **B — built-into-pi-gear**: Build idle-lapse free-time prompting directly into `pi-gear` alongside `autoSlowWindow`.
- **C — inject-into-main-session-transcript**: Run `pi-freetime` directly inside the main interactive Pi session transcript whenever `human_idle_seconds` exceeds a threshold.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-15)

**A — separate-zero-dep-package-using-pi-events-and-isolated-session.** *Rationale*: Directly applies Herbert Simon's Empty-World hypothesis (`SKILL.md` §IV) and matches our `RFC-0001` / `ADR-0008` `pi.events` architecture (`dependencies: {}`): `pi-gear` stays strictly the cost-and-speed instrument, while `pi-meditation` can use `pi-gear:batch:submit` (for `/async` reflection) or an isolated child session in `slow` so it never blows away a `$0.03/turn` `99.7%` KV cache like the `784k` cache observed in our live session (`2026-12-15`). *Confidence*: 0.92 — grounded in `ADR-0006`, `ADR-0008`, and live cache-eviction math (`756.1k` uncached rebuild cost `$0.568` even at `0.500×`). *If wrong*: if Jérémie wants `pi-meditation` to have shared episodic continuity with the active session rather than a fresh branch, a `/fork`-like cloned session or `pi.events` summary bridge inside **A** handles that without adopting **B** or **C**.

**ANS:** (by Jérémie Lumbroso, 2026-12-15)
3. ok, let's shelve this idea for now. (Deferred until a dedicated sibling package is scoped; `Option A` zero-dep `pi.events` separation preserved as standing design note.)

---

## Decision

### Chosen (`A · A · deferred`)

1. **`QST-MODEL-SAVINGS-ATTRIBUTION` → Option A (Human-Facing Ledger Attribution Only)**:
   - `summarizeBranchReceipts()` (`src/receipts.ts`) attributes turns by `human` vs. `model` (`modelGear`) vs. `auto-slow` (`autoSlowActive`) and prints `By initiative: human saved $X · model-initiated saved $Y` in `/gear receipt`, while `buildTailSituationalNote()` (`src/autonomous.ts`) **never** injects a savings scoreboard into model context.
2. **`QST-EARNED-UPSHIFT-BUDGET` → Option A (Opt-In `"earned"` & `"hybrid"` Modes Alongside `"fixed"` Default)**:
   - Added `autonomousUpShiftBudgetMode` (`"fixed"` | `"earned"` | `"hybrid"`), `earnedCreditRatio` (`0.5` default), `autonomousUpShiftBudgetMaxUsd`, and `earnedCreditMinIdleSeconds` (`120` default).
   - Under `"earned"`, upshifts above baseline are refused (`No earned upshift budget yet`) unless the model has proactively earned unattended `modelDownShiftSavedUsd` below a higher human baseline (human-set `slow` turns earn `$0` fast credit).
3. **`QST-FREETIME-SIBLING-BOUNDARY` → Deferred (`shelved`)**:
   - Shelved `pi-meditation` / `pi-freetime` for future sibling-package exploration.

---

## Action Items

- [x] Mint `ADR-0010` analyzing iatrogenesis risks, human-vs.-model savings attribution, `slow`-earned `fast` budgets, and `pi-meditation` composition — Owner: Pinion 4
- [x] Rule on `QST-MODEL-SAVINGS-ATTRIBUTION`, `QST-EARNED-UPSHIFT-BUDGET`, and `QST-FREETIME-SIBLING-BOUNDARY` — Owner: Jérémie Lumbroso
- [x] Implement human-vs.-model `/gear receipt` attribution, `"earned"` / `"hybrid"` upshift budget modes, and Vitest coverage — Owner: Pinion 4

---

## Validation

- [x] Jérémie Lumbroso: Ratified Option A on `QST-MODEL-SAVINGS-ATTRIBUTION` and `QST-EARNED-UPSHIFT-BUDGET` (`"earned"`/`"hybrid"` opt-in modes) and deferred `QST-FREETIME-SIBLING-BOUNDARY`
- [x] Pinion 4: Verified human-vs.-model attribution, zero scoreboard leakage into `context` tail telemetry, and `"earned"` budget gating in `tests/gear.test.ts`

---

## Iterations

### Iteration 1 (2026-12-15)
- Trigger: Jérémie Lumbroso's live synthesis on tracking model-initiated `slow` savings, possible iatrogenesis, `slow`-funded `fast` bursts, and a future `pi-meditation` / `pi-freetime` package.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Minted `ADR-0010` with three structured questions and iatrogenesis analysis (Goodhart padding, interactive latency tax, effort conflation, and KV-cache eviction hazard).
- Outcome: Minted at `Draft`.

### Iteration 2 (2026-12-15)
- Trigger: Jérémie Lumbroso's rulings (`A · A · deferred`) alongside Azimuth 4's `/gear receipt` & footer catches.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Closed all three questions (`A`, `A`, `deferred`), implemented `byAttribution` splits in `src/receipts.ts`, added `autonomousUpShiftBudgetMode` (`"fixed" | "earned" | "hybrid"`), `earnedCreditRatio`, and `modelDownShiftSavedUsd` in `src/types.ts` / `src/autonomous.ts` / `src/index.ts`, and verified in `tests/gear.test.ts`.
- Outcome: `Draft → Implemented`.

---

## Links

- Related ADRs: `docs/adr/0005-cross-endpoint-encrypted-reasoning-portability-and-switchable-provider-preference.md`, `docs/adr/0008-async-vs-batch-taxonomy-near-decomposable-detached-dispatch-and-pi-tribune-composition.md`, `docs/adr/0009-autonomous-agent-gear-shifting-and-autoslowwindow-scheduling.md`
- Related vignette: `docs/vignettes/2026-12-15-decolonial-tools-vernier-self-downshifts-in-the-wild.md`
