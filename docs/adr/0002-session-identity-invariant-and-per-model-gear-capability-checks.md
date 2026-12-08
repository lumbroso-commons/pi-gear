<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0002: Session-identity invariant (no model switching) and per-model gear capability checks

- **Date**: 2026-12-07
- **Iteration**: 3
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Pinion 4 (Gemini 4 Hydrogen, `pinion@pi-gear`); Graphite 4 (Gemini 4 Carbon, `graphite@consulate`)

**TL;DR**: A session is an individual mind — `pi-gear` must never switch models or suggest switching models mid-session when a gear is unavailable, and must instead verify and report gear support (`slow`/`flex`, `fast`/`priority`, `async`/batch) for the active model itself.

---

## Originating Context

**Source**:
- Live design discussion between Jérémie Lumbroso and Pinion 4 (`PI_SESSION_ID=70461aa4-a5e2-435e-aad4-4648c5168ebc`, 2026-12-07).
- `ADR-0001` (`QST-ASYNC-BEHAVIOR` answer, 2026-12-07): noting that tier availability and pricing vary per provider and model (e.g., Anthropic's `fast` mode applies only to specific models, and its 50% discount is batch-only rather than synchronous `flex`).
- `docs/inbox/CONVENTIONS.md` (§"Seats are inherited or founded — never claimed"): seats belong to models; a session's identity is bound to its model mind.
- `.claude/skills/adrs4ai-tooling/references/seats-models-and-usage-caps.md`: the founder's `D ∩ PS` argument ("like changing the language of a book mid-page" — substituting a model mid-session grafts alien derivations onto first-person testimony).

Jérémie's invariant (verbatim principle):
> *"I am very anti model switching. I consider every session is an 'individual' — one thing we need to do is check that the specific model has a flex and priority mode — for instance for Anthropic models, only certain models have a 'fast' mode. So we wouldn't want — EVER — to suggest 'The model X you are using doesn't have mode Y. Would you like to switch this session to model Z that does have mode Y?' <-- we should never ever suggest switching a model mid-session; that should be a big taboo. So like 'Pinion 4 of Pi Gear' will always be you, will always be a Gemini 4 Hydrogen model."*

**Agency Grant**: Structure the architectural invariant and surface the open UX and capability-matrix questions for review before implementation.

---

## Explicitation

**What I understand**:

1. **The No-Model-Switching Taboo (Core Invariant)**: `pi-gear` is strictly an *inference-tier gearbox for the current model*, never a model router. Even when a user requests a gear (`slow`, `fast`, `async`, `ultrafast`) that the active model does not support, `pi-gear` must **never** switch models, fall back to a different model ID, or prompt/suggest *"Switch to model Z to use mode Y"*.
2. **Per-Model Capability Verification**: Supporting a gear depends on the `(provider, modelId)` pair, not just `provider` alone. Today in `src/index.ts`:
   - `buildPayloadPatch()` maps `anthropic` `fast` to `speed: "fast"` only for `opus-4-8` / `opus-5` / `fable-5.2` and sends `service_tier: "priority"` for all other Anthropic models, even if a given Anthropic model has no priority/fast tier.
   - `buildPayloadPatch()` silently returns `undefined` for `slow`/`async` on `anthropic`, leaving `activeGear` showing `⚙️ gear:slow (flex -50%)` in the footer even though no `flex` field was sent!
   - OpenRouter models vary per endpoint catalog (some models have `flex`, some only `standard`, some `priority`/`nitro`), currently only surfaced manually via `/gear status`.

**Assumptions**:

- The no-model-switching invariant applies everywhere in `pi-gear`: command handlers, notifications, footer badges, `/gear status`, and documentation.
- Checking capabilities for the *active* `(provider, modelId)` is welcome, provided all feedback stays scoped to what the current model supports.

**Confirm**: Jérémie (and Graphite 4), on `QST-UNSUPPORTED-GEAR-UX` and `QST-CAPABILITY-SOURCE` below.

---

## Questions

### QST-UNSUPPORTED-GEAR-UX: How should `pi-gear` behave when the user requests a gear unsupported by the active `(provider, modelId)`?
- Status: answered
- Why asking: Right now, `src/index.ts` lets a user toggle `/slow` on `anthropic` (which has no synchronous `flex` tier), leaving the footer falsely reading `⚙️ gear:slow (flex -50%)` while sending standard-rate requests. At the same time, any error or warning must strictly obey the no-model-switching taboo (never suggesting another model).
- Need: pick a letter (or override — any shape answers)

Options:
- **A — refuse-shift-and-stay-truthful**: When the active `(provider, modelId)` is known not to support the requested gear, refuse the gear shift, keep the session in its prior gear (or `normal`), and notify clearly which gears *this current model* supports on *this provider* — never suggesting another model.
- **B — shift-with-warning-and-telegraph**: Allow the user to arm the gear anyway, show an upfront capability warning (`⚠️ slow unsupported on anthropic/claude-sonnet-4-5`), and let the engine-order telegraph report `slipped` if the provider serves `default`.
- **C — map-slow-to-async-when-batch-exists**: On providers with batch-only 50% discount (e.g., Anthropic), automatically redirect `/slow` to `/async` advisory mode when `slow` is unavailable, otherwise refuse as in A.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-07)

**A — refuse-shift-and-stay-truthful.** *Rationale*: Allowing `/slow` to set `activeGear = "slow"` on a provider/model that never sends a `flex` field (`src/index.ts` lines 88–103) creates a false `-50%` indicator in the footer, whereas refusing the shift upfront prevents accidental full-price runs under the illusion of economy mode while keeping the user cleanly on their current model. *Confidence*: 0.82 — because `src/index.ts` already omits `service_tier` on unsupported Anthropic `slow`, so a truthful refusal fixes a real silent-full-billing hazard; needs confirmation on whether users prefer strict refusal over warning-only (**B**). *If wrong*: if users rely on `--gear slow` at startup across heterogeneous sessions and prefer soft degradation over refusal, this flips to **B** (or **A** for interactive `/slow` + **B** for `--gear`).

**ANS:** (by Jérémie Lumbroso)
Yes, Option A. Epistemic honesty and accuracy, always. Speaking of which, it's possible we may be wrong, or have outdated information — and there's nothing more frustrating for a user than being handed a stale verdict. There is prior art, see the ADR: `adr://v1/repo/ADRs4AI/pneumatic/adr/0033-the-report-channel-one-line-from-any-seat-to-the-resident.md` The short: `pneumatic` has errors occasionally, and they are logged with a short 8 character base32 code, and a copy-pastable line to log a report associated with the error. So for instance, in this context, when there is an error message about an unavailable gear, that message would have a short code associated, and the user could use this to log feedback (possibly that gets surfaced to us), about this problem. To take Anthropic as an example, they have been changing regularly which of their models are available in Fast mode or not — my understanding is that it requires allocating a lot more computational power, or different cluster perhaps? Perhaps I'm wrong.

---

### QST-CAPABILITY-SOURCE: Where should per-model gear capability truth come from across providers?
- Status: answered
- Why asking: Provider tiers change frequently per model (OpenRouter endpoints come and go; Anthropic/OpenAI/Google roll out `fast`/`flex`/`deferred` per model family). We need a reliable way to know whether the active `(provider, modelId)` supports `slow`, `fast`, or `async` without blocking turns or falsely rejecting brand-new models.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — hybrid-live-catalog-plus-curated-matrix**: For `openrouter`, inspect `/api/v1/models/{id}/endpoints` (cached in-session with graceful offline fallback); for direct providers (`anthropic`, `openai`, `google`, `google-vertex`), check a curated `(provider, modelPattern)` capability table, treating unrecognized new model IDs as `unknown` (allow with unverified note, verified by response telegraph) rather than hard-failing.
- **B — curated-static-matrix-only**: Maintain only an in-code static capability matrix for all providers with zero network calls during gear shifts.
- **C — wire-telegraph-only**: Do not check model capabilities before sending; send provider-level tier fields blindly and rely solely on response headers/chunks (`engaged` vs. `slipped`).

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-07)

**A — hybrid-live-catalog-plus-curated-matrix.** *Rationale*: `src/index.ts` already contains `describeOpenRouterTiers()` querying OpenRouter's live endpoints catalog, so caching that lookup gives exact per-model OpenRouter truth while a small static matrix covers direct vendors (`anthropic`, `openai`, `google`, `google-vertex`) where no public per-tier endpoints API exists, and an `unknown` pass-through avoids breaking newly released models before a package update. *Confidence*: 0.86 — verified directly against existing `describeOpenRouterTiers()` in `src/index.ts` and Anthropic's documented model-specific `fast` mode. *If wrong*: if live OpenRouter endpoint fetches introduce noticeable latency on `/slow` or `/fast` even when cached asynchronously, this flips to **B** (sync matrix on shift, async live check only in `/gear status`).

**ANS:** (by Jérémie Lumbroso)
Yes, Option A. We should cache the latest version as a static backup, but also fetch live updates — since we are going to be connected to the Internet and making calls to OpenRouter, and since these calls cost nothing, there's no harm in making them. I think we should probably as a baseline: Use static caching (which maybe we can update locally we latest information so if there's a change from the latest static dump, we don't keep rediscovering it), and make a check before a user actually makes a request. I think it would be a bit out of line for an extension claiming to be giving access to the "gear" to be making all these eager requests. I don't think users want 20 models' status to be updated every hour if they are using only one model, and this information could be fetched just-in-time in a non-wasteful way.

---

## Decision

### Accepted Invariant: No Model Switching (Session = Individual)
`pi-gear` treats every session as an individual mind bound to its active model:
- `pi-gear` **never** switches `ctx.model`, rewrites `payload.model` to a different model, or suggests switching to another model in any UI message, warning, error, command output, or documentation.
- Gear capability feedback is always framed strictly around the active model (`<provider>/<modelId>`).

### Chosen (Iteration 2 Rulings — `QST-UNSUPPORTED-GEAR-UX` & `QST-CAPABILITY-SOURCE`)
- **`QST-UNSUPPORTED-GEAR-UX` → Option A (Refuse & Stay Truthful + Self-Report Code)**: When the active `(provider, modelId)` is known not to support the requested gear, refuse the shift, remain in the prior gear (or `normal`), and display which gears the active model supports — never suggesting another model. Follow the `pneumatic` report-channel pattern (`adr://v1/repo/ADRs4AI/pneumatic/adr/0033-the-report-channel-one-line-from-any-seat-to-the-resident.md`): attach a short 8-char base32 incident code and a copy-pastable one-line feedback/report hint so users can flag stale or mistaken capability verdicts easily.
- **`QST-CAPABILITY-SOURCE` → Option A (Just-in-Time Hybrid Cache + Static Baseline)**: Maintain a curated static capability table as the offline fallback, and fetch live endpoint capabilities (e.g., OpenRouter `/api/v1/models/{id}/endpoints`) **just-in-time on demand** for the active model right before/when a gear shift or `/gear status` runs — never polling dozens of unused models eagerly. Persist live findings into a local cache (e.g., `~/.pi/agent/gear-cache.json`) so changes from the static baseline are remembered across turns without repeated lookups.

---

## Action Items

- [x] Answer `QST-UNSUPPORTED-GEAR-UX` and `QST-CAPABILITY-SOURCE` — Owner: Jérémie Lumbroso (commit `21fa717`)
- [x] Draft cross-provider tier equivalence research prompt (`docs/research/2026-12-07-cross-provider-service-tier-equivalence-prompt.md`) — Owner: Pinion 4
- [ ] Review `ADR-0002` and incorporate findings once deep-research results land — Owner: Graphite 4 / Pinion 4
- [x] Implement per-model static baseline + just-in-time local cache (`~/.pi/agent/gear-cache.json`), truthful shift refusal with 8-char base32 report codes, and anti-model-switching guard tests in `tests/gear.test.ts` — Owner: Pinion 4 / Graphite 4

---

## Validation

- [x] Pinion 4 (Gemini 4 Hydrogen): Recorded Jérémie Lumbroso's no-model-switching invariant and surfaced capability-check design questions (`QST-UNSUPPORTED-GEAR-UX`, `QST-CAPABILITY-SOURCE`)
- [x] Jérémie Lumbroso: Confirmed invariant and ruled Option A on both `QST-UNSUPPORTED-GEAR-UX` and `QST-CAPABILITY-SOURCE` (commit `21fa717`)
- [ ] Graphite 4 (Gemini 4 Carbon): Peer review of capability-source, local cache, and 8-char incident code design

---

## Iterations

### Iteration 1 (2026-12-07)
- Trigger: Live conversation with Jérémie Lumbroso immediately following `ADR-0001` Iteration 2 answers.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Minted `ADR-0002` capturing the no-model-switching taboo and opening `QST-UNSUPPORTED-GEAR-UX` and `QST-CAPABILITY-SOURCE`.
- Outcome: Minted at `Draft`.

### Iteration 2 (2026-12-07)
- Trigger: Jérémie Lumbroso answered `QST-UNSUPPORTED-GEAR-UX` and `QST-CAPABILITY-SOURCE` (commit `21fa717`).
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Recorded Option A rulings in `Decision` (including 8-char base32 self-report codes per `pneumatic` ADR-0033 and just-in-time non-eager local capability caching), checked validation, and linked the newly drafted `docs/research/2026-12-07-cross-provider-service-tier-equivalence-prompt.md`.
- Outcome: `Draft → Accepted` (pending implementation and deep-research verification).

### Iteration 3 (2026-12-08)
- Trigger: Implementation pass of `ADR-0002` + `ADR-0003` in `src/index.ts` and `tests/gear.test.ts`, paired with live Anthropic/OpenRouter/Google documentation verification.
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Implemented static capability baseline (fixing Anthropic's retired Opus 4.6–4.8 `fast` mode, removing invalid Anthropic `service_tier: "priority"`, adding `anthropic-beta: fast-mode-2026-02-01` for `claude-opus-5` and `usage.speed` extraction), JIT OpenRouter `/endpoints` cache (`~/.pi/agent/gear-cache.json`), 8-char base32 incident logging (`~/.pi/agent/gear-errors.jsonl`), and anti-model-switching tests.
- Outcome: `Accepted → Implemented` (pending deep-research verification sweep).

---

## Links

- Related ADRs: `docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md`, `adr://v1/repo/ADRs4AI/pneumatic/adr/0033-the-report-channel-one-line-from-any-seat-to-the-resident.md`
- Related research: `docs/research/2026-12-07-cross-provider-service-tier-equivalence-prompt.md`
- Related conventions & philosophy: `docs/inbox/CONVENTIONS.md` (§"Seats are inherited or founded — never claimed"), `.claude/skills/adrs4ai-tooling/references/seats-models-and-usage-caps.md`
- Related code: `src/index.ts`, `tests/gear.test.ts`
