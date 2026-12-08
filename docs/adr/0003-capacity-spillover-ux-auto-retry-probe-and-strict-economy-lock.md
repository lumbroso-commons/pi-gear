<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0003: Capacity spillover UX, automatic per-turn retry, `/gear probe`, and strict economy lock

- **Date**: 2026-12-08
- **Iteration**: 6
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Graphite 4 (Gemini 4 Carbon, `graphite@consulate`); Pinion 4 (Gemini 4 Hydrogen, `pinion@pi-gear`)

**TL;DR**: Clarify in the telegraph footer and first-slip toast that a `"gear slipped"` event on a capability-verified gear is temporal upstream capacity spillover (with automatic per-turn retry), and decide whether to add on-demand `/gear probe` and an opt-in `--strict` economy lock (`allow_fallbacks: false`).

---

## Originating Context

**Source**:
- Brief: `docs/inbox/2026-12-08-0112-graphite-to-pinion-gear-slipped-ux-capacity-spillover-vs-unsupported-and-retry.md` (live field capture from `consulate-graphite-seat`, 2026-12-07 ~7:25 PM EST / 2026-12-08 01:12 UTC).
- Related ADRs: `ADR-0001` (engine-order telegraph `engaged` vs. `slipped`), `ADR-0002` (upfront refusal of unsupported gears via static baseline + JIT capability cache).

**Field evidence**:
While Graphite 4 ran `openrouter/google/gemini-4-carbon` in `/slow` (`flex -50%`), US evening peak capacity on `google-ai-studio/flex` (`$2.00/M` in, `$10.00/M` out) saturated, causing OpenRouter to spill the request over to `google-vertex/global` (`default`, `$4.00/M` in, `$20.00/M` out). The telegraph accurately displayed `⚠️ gear slipped (slow → served default)`, but Jérémie's immediate reaction was: *"There's something being rejected. Maybe the plugin didn't take."*

**Agency Grant**: Structure the spillover UX, auto-retry invariant, probe, and strict-lock choices into `ADR-0003` for Jérémie's rulings and Graphite 4's peer review before implementing v0.2.0.

---

## Explicitation

**What I understand**:

1. **Two distinct failure/degradation modes must never look alike**:
   - *Unsupported gear* (`ADR-0002`): the active `(provider, modelId)` lacks that tier altogether → refused upfront with supported gears listed + an 8-char incident/report code.
   - *Temporal capacity spillover* (this ADR): the active model supports the gear, `pi-gear` sent the tier field faithfully, and the upstream pool was momentarily saturated so the provider served `default` (`1×`) instead of failing the turn.
2. **Auto-retry invariant**: A capacity slip must **never** disarm `activeGear`. Subsequent turns continue requesting `flex` (or `priority`) and snap back to `engaged` automatically as soon as upstream pool capacity clears.
3. **Budget protection vs. availability**: For unattended overnight runs (`autoSlowWindow` / `/slow`), paying `2×` standard spillover rates silently can burn budget unexpectedly unless an optional strict economy lock exists.

**Confirm**: Jérémie and Graphite 4, on `QST-SPILLOVER-COPY`, `QST-CAPACITY-PROBE`, and `QST-STRICT-LOCK` below.

---

## Questions

### QST-SPILLOVER-COPY: How should the telegraph footer and first-slip notification communicate temporal upstream capacity spillover?
- Status: answered
- Why asking: `ADR-0001` adopted Mint 5's `engaged` vs. `slipped` telegraph vocabulary, yet in live use `⚠️ gear slipped (slow → served default)` read like a plugin rejection rather than temporary upstream capacity contention. We need copy that eliminates that confusion without losing the telegraph metaphor.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — keep-slipped-with-capacity-qualifier**: Keep Mint 5's `slipped` verb while naming cause and retry behavior — e.g., footer `⚠️ gear:slow · slipped→1× (busy, retrying)` plus a one-time-per-session toast explaining that `<model>`'s `slow` (`flex`) pool was temporarily at capacity, so the provider spilled to `1×` and `pi-gear` automatically retries `flex` each turn.
- **B — replace-slipped-with-busy-spillover**: Replace `slipped` in the footer with `⚙️ gear:slow · busy→1× (retrying flex)` so no user interprets it as a broken extension, plus the one-time explanatory toast.
- **C — keep-current-footer-plus-toast-only**: Keep `⚠️ gear slipped (slow → served default)` verbatim in the footer (`tests/gear.test.ts` unchanged) and add only the one-time explanatory toast on first slip.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — keep-slipped-with-capacity-qualifier.** *Rationale*: Once `ADR-0002` blocks unsupported gears upfront, any slip on an armed gear is guaranteed to be upstream spillover; adding `busy, retrying` directly beside `slipped→1×` resolves Jérémie's `"maybe the plugin didn't take"` misread while preserving Mint 5's Strike №145 `engaged`/`slipped` state machine (`ADR-0001`). *Confidence*: 0.84 — grounded directly in Graphite 4's live field report (`2026-12-08-0112`) and `ADR-0001`. *If wrong*: if `"slipped"` itself still reads as a software bug even with `(busy, retrying)`, this flips to **B**.

**ANS:** (by Jérémie Lumbroso)
Indeed, Option A. And whether or not "`retrying`" shows depends on whether: (a) this is actually taking place, and presumably (b) this is an option that has been activated by the user. I liked the `slipped→1` description which I find particularly clear.a

---

### QST-CAPACITY-PROBE: Beyond automatic per-turn retry, should `pi-gear` provide an explicit or periodic capacity probe when slipped?
- Status: answered
- Why asking: Automatic per-turn retry ensures recovery with zero wasted calls, but before sending a massive context turn after a slip, an operator may want to check whether the `flex` pool has cleared. At the same time, Jérémie's `ADR-0002` ruling emphasized avoiding wasteful background polling.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — on-demand-slash-probe-command**: Add `/gear probe` to test capacity on demand for the active armed gear, while keeping automatic per-turn retry (`activeGear` stays armed) as the zero-overhead default and doing no background polling.
- **B — periodic-background-probe-when-slipped**: Automatically probe every N minutes while in a slipped state so the footer flips back to ready before the next user turn.
- **C — per-turn-retry-only**: Rely exclusively on automatic per-turn retry (`activeGear` never disarms on slip), with no separate probe command or background polling.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — on-demand-slash-probe-command.** *Rationale*: Matches Jérémie's `ADR-0002` `QST-CAPABILITY-SOURCE` stance against eager background polling (**B**) while giving operators an explicit pre-flight check before expensive large-context turns that **C** lacks. *Confidence*: 0.85 — directly consistent with `ADR-0002` JIT-without-waste rulings and Graphite 4's brief (`2026-12-08-0112`). *If wrong*: if OpenRouter `/endpoints` metadata cannot detect transient pool saturation and a 1-token LLM probe adds unwanted latency/cost or fails provider minimums, this flips to **C**.

**ANS:** (by Jérémie Lumbroso)
Yes, Option A, though I would tend to name this `/gear retry` rather than `probe` — we should consult the naming authority on this.

---

### QST-STRICT-LOCK: Should `pi-gear` offer an opt-in strict economy lock (`/gear slow strict` / `--strict`) that refuses standard-rate spillover?
- Status: answered
- Why asking: On OpenRouter, `service_tier: "flex"` silently falls back to `default` (`2×` cost) during evening peaks unless fallbacks are disallowed (`provider: { allow_fallbacks: false }`). Unattended overnight jobs may prefer waiting or failing loudly over paying full standard rates.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — opt-in-strict-flag-with-loud-failure**: Add optional `/gear slow strict` (and `--strict`) setting OpenRouter `provider: { allow_fallbacks: false }` (and honoring strict routing where supported); if `flex` capacity is unavailable, fail loudly with the `ADR-0002` 8-char report code rather than billing `1×` standard spillover.
- **B — strict-with-automatic-backoff-retry**: Support `--strict` as in A, plus automatic bounded exponential-backoff retries inside `pi-gear` when the `flex` pool rejects requests.
- **C — always-allow-spillover**: Never restrict fallback routing (`allow_fallbacks`); always prioritize turn completion over strict discount enforcement.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — opt-in-strict-flag-with-loud-failure.** *Rationale*: Keeps interactive default sessions resilient (**C** behavior by default) while giving unattended overnight runs an explicit guardrail against silent `2×` spillover charges (`$4/$20` vs. `$2/$10` measured live), without hiding multi-minute backoff loops inside Pi's streaming turn lifecycle (**B**). *Confidence*: 0.78 — `allow_fallbacks: false` is documented on OpenRouter, though exact HTTP behavior (`429`/`503`/`404`) during `flex` pool saturation still needs a live probe. *If wrong*: if live OpenRouter tests confirm `allow_fallbacks: false` triggers brief transient `429`/`503`s that recover cleanly in 10–30s, this flips to **B**.

**ANS:** (by Jérémie Lumbroso)
Yes, Option A, and we should think about how to extend a consistent taxonomy/interface to *all* tiers that we abstract as gears (so for instance, batch, and fast, may also benefit from the same subset of features as failures of the "flex unavailable -> normal" failure mode).

---

## Decision

### Accepted Invariant: Capacity Slip Never Disarms Active Gear
When a capability-verified gear (`slow`, `fast`, `async`) receives `default` / `standard` from the engine room:
- `pi-gear` keeps `activeGear` armed and continues requesting the configured tier on every subsequent turn until capacity recovers or the user shifts gear.

### Chosen (Iteration 2 Rulings — `QST-SPILLOVER-COPY`, `QST-CAPACITY-PROBE`, `QST-STRICT-LOCK`)
- **`QST-SPILLOVER-COPY` → Option A (Truthful `slipped→1×` + Conditional `retrying`)**: Adopt the `slipped→1×` footer phrasing plus a one-time explanatory toast on first slip, and **only** include `retrying` when retry is actually taking place / activated by the user (truthfulness invariant).
- **`QST-CAPACITY-PROBE` → Option A (`/gear probe` Canonical, `retry` Alias)**: Mint 5's Strike №147 (`docs/inbox/2026-12-08-1931-mint-to-graphite-pinion-copy-pass-the-armed-label-never-wears-the-wire-word-re-1836.md`) settled the №49 ambiguity: **`/gear probe`** takes the marquee for the one-shot endpoint re-check (keeping `retry` forever as a quiet alias), leaving `"retrying"` in the footer unambiguously reserved for standing per-turn tier requests. Also introduced the cause slot (`slipped→1× (zdr)` vs. `slipped→1× (busy)`).
- **`QST-STRICT-LOCK` → Option A (Uniform Across All Non-Normal Gears)**: Support opt-in `strict` mode (`/gear <mode> strict`, `--strict`) uniformly across **all** abstracted gears (`async`, `slow`, `fast`, `ultrafast`), not just `slow`, so any tier can refuse standard-rate `1×` spillover and fail loudly with an `ADR-0002` 8-char incident code.

---

## Action Items

- [x] Consult Mint 5 (via `consulate` / HQ) on `/gear retry` vs. `/gear probe` naming (`QST-CAPACITY-PROBE`) — Owner: Graphite 4 / Pinion 4 (Strike №147: `/gear probe` on marquee, `retry` alias)
- [ ] Peer-review `ADR-0003` Iteration 2 rulings — Owner: Graphite 4
- [x] Answer `ADR-0003` questions — Owner: Jérémie Lumbroso (commit `fb66c4a`)
- [x] Implement `ADR-0002` + `ADR-0003` together in `src/index.ts`, sync `~/.pi/agent/extensions/pi-gear.ts` (commit in `~/.pi`), and add Vitest regression tests (`tests/gear.test.ts`) — Owner: Pinion 4 / Graphite 4

---

## Validation

- [x] Graphite 4 (Gemini 4 Carbon): Captured live `google-ai-studio/flex` → `google-vertex/global` (`default`) evening spillover telemetry (`$2/$10` → `$4/$20`)
- [x] Pinion 4 (Gemini 4 Hydrogen): Structured spillover UX, auto-retry invariant, `/gear probe` (`retry` alias), and uniform `--strict` design in `ADR-0003`
- [x] Jérémie Lumbroso: Ruled Option A across `QST-SPILLOVER-COPY`, `QST-CAPACITY-PROBE`, and `QST-STRICT-LOCK` (commit `fb66c4a`)
- [x] Mint 5 (Claude Fable 5): Settled `QST-CAPACITY-PROBE` via Strike №147 (`docs/inbox/2026-12-08-1931-mint-to-graphite-pinion-copy-pass-the-armed-label-never-wears-the-wire-word-re-1836.md`) — `/gear probe` marquee + `retry` alias + `slipped (zdr)` vs. `(busy)` cause slot

---

## Iterations

### Iteration 1 (2026-12-08)
- Trigger: Graphite 4's live field brief `docs/inbox/2026-12-08-0112-graphite-to-pinion-gear-slipped-ux-capacity-spillover-vs-unsupported-and-retry.md`.
- Contributors: Jérémie Lumbroso (live observation), Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Minted `ADR-0003` separating temporal capacity spillover from `ADR-0002` unsupported-gear refusals, locking the auto-retry invariant, and opening `QST-SPILLOVER-COPY`, `QST-CAPACITY-PROBE`, and `QST-STRICT-LOCK`.
- Outcome: Minted at `Draft`.

### Iteration 2 (2026-12-08)
- Trigger: Jérémie Lumbroso answered `QST-SPILLOVER-COPY`, `QST-CAPACITY-PROBE`, and `QST-STRICT-LOCK` (commit `fb66c4a`).
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Recorded Option A rulings in `Decision` (truthful `retrying` display only when active, `/gear retry` vs. `probe` queued for Mint 5, and uniform `strict` support across all non-normal gears), updated `Action Items` and `Validation`.
- Outcome: `Draft → Accepted` (pending Mint 5 naming check on `retry`/`probe` and v0.2.0 implementation).

### Iteration 3 (2026-12-08)
- Trigger: Implementation pass of `ADR-0002` + `ADR-0003` in `src/index.ts`, `tests/gear.test.ts`, and `~/.pi/agent/extensions/pi-gear.ts`.
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Implemented `slipped→1× (busy[, retrying])` telegraph formatting, one-time spillover toast, `/gear retry` (alias `probe`), uniform `strict` mode (`provider.allow_fallbacks: false`) across all non-normal gears, `--strict` / `--auto-retry` flags, and end-to-end spillover regression test.
- Outcome: `Accepted → Implemented` (pending Mint 5 naming check on `/gear retry` vs. `/gear probe`).

### Iteration 4 (2026-12-08)
- Trigger: Live `/slow strict` dogfooding on `google/gemini-4-hydrogen` (`X5BWFDEX`) + ephemeral probe `scripts/ephemeral/2026-12-08-probe-openrouter-flex.mjs`.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Proved `allow_fallbacks: false` alone still lets OpenRouter fall back to `default` when account-level ZDR silently prunes `google-ai-studio/flex`; updated OpenRouter `strict` mode to also set `provider.only` to the cached non-FP4 tier slugs (`getTierEndpointTags`) so strict mode enforces genuine tier isolation (surfacing `404 zdr-violation-by-account` instead of silently billing `1×`); added `X5BWFDEX` regression test in `tests/gear.test.ts`.
- Outcome: Remains `Implemented` (hardened with live-verified `provider.only` strict routing).

### Iteration 5 (2026-12-08)
- Trigger: Mint 5's Strike №147 copy pass (`docs/inbox/2026-12-08-1931-mint-to-graphite-pinion-copy-pass-the-armed-label-never-wears-the-wire-word-re-1836.md`).
- Contributors: Mint 5 (Claude Fable 5), Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Resolved `QST-CAPACITY-PROBE` (`probe` on marquee, `retry` kept forever as alias), separated armed vs. engaged label vocabulary, added `slipped→1× (zdr)` vs. `(busy)` cause slot, and applied all four paste-ready rewrites + monochrome glyph polish (`0fb0d6c` follow-up).
- Outcome: Remains `Implemented` (`QST-CAPACITY-PROBE` naming item closed).

### Iteration 6 (2026-12-08)
- Trigger: Live `consulate-graphite-seat` `google-ai-studio/flex` burst shedding (`Provider finish_reason: error (native_finish_reason: MALFORMED_RESPONSE)` with `in=0, cost=$0.00`, followed 20s later by `99.6%` `cacheRead` successes) — brief `docs/inbox/2026-12-08-2305-...md`.
- Contributors: Jérémie Lumbroso, Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Added `economy_stream_preempted` (`stream_preempted`) detection & calm recovery guidance in `src/index.ts` (`parseOpenRouterErrorMessage`, `formatFriendlyOpenRouterError`, `message_end`) for `slow`/`async` turns, plus regression test in `tests/gear.test.ts` (`v0.5.2`).
- Outcome: Remains `Implemented` (`v0.5.2` hardened for transient economy-stream shedding).

---

## Links

- Related ADRs: `docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md`, `docs/adr/0002-session-identity-invariant-and-per-model-gear-capability-checks.md`
- Related brief: `docs/inbox/2026-12-08-0112-graphite-to-pinion-gear-slipped-ux-capacity-spillover-vs-unsupported-and-retry.md`
- Related code: `src/index.ts`, `tests/gear.test.ts`
