<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0006: Ecosystem interoperability, dual-channel `pi.events` protocol, and `pi.dev` gallery positioning

- **Date**: 2026-12-08
- **Iteration**: 3
- **Status**: Accepted
- **Deciders**: Jérémie Lumbroso; Prism 4 (`prism@pi-gear`, Gemini 4 Neon); Mint 5 (`mint@lumbroso-hq`, Claude Fable 5, Strike №148)

**TL;DR**: Adopt a layered dual-channel `pi.events` architecture (`pi:service-tier:*` shared ecosystem contract + `pi-gear:*` low-level telemetry) validated by RFC-0001, adopt `pi-fancy-footer` and `pi-agents` `protocol: 1` hooks with zero dependencies, fix `resolveSurfaceId` / `before_provider_request` composability with Codex extensions, and position `pi-gear`'s `pi.dev` gallery card on plain gear-shifting utility (saving *diaeresis* for `README.md`) while adding `"speed"`, `"slow"`, `"priority"`, and `"zdr"` discovery keywords.

---

## Originating Context

**Source**:
- Primary-source 12-package survey: `docs/research/prior-art/2026-12-08-pi-dev-speed-ecosystem-positioning-and-federation-strategy.md` (`344fc0d`) and audit script `scripts/ephemeral/2026-12-08-inspect-pi-packages.py` (`21d1887`).
- Mint 5 copy strike (hub ledger №148): `docs/inbox/2026-12-08-1958-mint-to-prism-pinion-graphite-card-copy-struck-138-exact-re-1917.md`.
- Human ruling in conversation (Jérémie Lumbroso, 2026-12-08): approved all Section 5 interoperability proposals (`pi.events` telemetry, `pi-fancy-footer` & `pi-agents` protocol adoption, `resolveSurfaceId` exclusion for `openai-codex-fast`/`ultrafast`, and `before_provider_request` conflict guard), agreed on Doubt 1 (keep the `pi.dev` card grounded in Mint's "gear" / "shifting gears" imagery, saving *diaeresis* for `README.md`), approved Doubt 2 (add `"speed"`, `"slow"`, `"priority"`, `"zdr"` to `package.json` keywords), and leaned toward Doubt 3 (**both** `pi:service-tier:*` and `pi-gear:*`) tested via a concrete RFC mapping every existing ecosystem extension.

**Agency Grant**: Commit Jérémie's rulings immediately to `ADR-0006` (Prime Directive) and draft RFC-0001 (`docs/rfcs/0001-pi-service-tier-event-protocol.md`) with a per-extension mapping section testing the dual-channel hypothesis against all 12 surveyed packages.

---

## Explicitation

**What I understand**:

1. **Zero-Dependency Ecosystem Composition (Section 5 Approved)**: `pi-gear` stays zero-dependency (`dependencies: {}`) while composing cleanly with the broader `pi.dev` ecosystem:
   - Emit versioned `pi.events` telemetry (`protocol: 1`) so passive speedometers (`pi-token-speed` at 32.5K/mo, `pi-gauge@0.4.0`) and cache monitors (`pi-cache-graph@1.2.2`) can segment measurements by active/verified tier.
   - Adopt Matthias Vallentin's (`mavam`) existing zero-dependency `pi-fancy-footer:widget` (`protocol: 1`) and `pi-agents:hooks:discover` (`protocol: 1`) protocols (~35 LOC total).
   - Fix `resolveSurfaceId` (`src/index.ts:385`) so `p.startsWith("openai-")` does not accidentally intercept `pi-openai-codex-fast`'s `"openai-codex-fast"` / `"openai-codex-ultrafast"` custom providers.
   - Detect and warn once when an earlier `before_provider_request` handler (e.g., `pi-openai-codex-compat` configured with non-standard `speed`) has already set `service_tier` / `speed` to a conflicting value.
2. **Dual-Channel Event Architecture Tested via RFC-0001**: Emit **`pi:service-tier:*`** (`protocol: 1`) for the minimal vendor-neutral contract every controller (`pi-gear`, `pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-fast-lane`, `pi-llm-speed`, `pi-openai-codex-compat`) and observer (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`) shares, and emit **`pi-gear:*`** (`protocol: 1`) for `pi-gear`-specific low-level telemetry (OpenRouter ZDR/FP4 diaeresis, `/gear unlock` watermarks, `cachePool` USD rebuild estimates) so neither channel compromises the other.
3. **`pi.dev/packages` Gallery Positioning & Discoverability**:
   - Meet users where they are on the 2-second gallery card: lead with Mint 5's **"gear" / "shifting gears"** concrete framing (no unfamiliar Greek term *diaeresis* on the card; unpack *Diaeresis* and *Engine-Order Telegraph* in `README.md`).
   - Add `"speed"`, `"slow"`, `"priority"`, and `"zdr"` to `package.json` `"keywords"` so `pi-gear` surfaces under `https://pi.dev/packages?name=speed` and `flex`/`service-tier` searches.
   - Verified Mint 5's Strike №148 rider: `pi-gauge@0.4.0` (and `pi-cache-graph@1.2.2`) are live on npm, so `README.md` can truthfully recommend pairing `pi-gear` with `pi-token-speed` or `pi-gauge`.

**Confirm**: Graphite 4 & Pinion 4 (technical RFC review & v0.4.0/v0.5.0 handoff); Jérémie Lumbroso on the two lightweight open questions below (card copy nuance and RFC rollout sequencing).

---

## Questions

### QST-SERVICE-TIER-RFC-ROLLOUT: Should `pi-gear` v0.5.0 emit both `pi:service-tier:*` (`protocol: 1`) and `pi-gear:*` immediately when opening the public RFC, or emit `pi-gear:*` first and wait for external maintainer feedback before emitting `pi:service-tier:*`?
- Status: answered
- Why asking: Emitting `pi:service-tier:*` in v0.5.0 alongside publishing `docs/rfcs/0001-pi-service-tier-event-protocol.md` gives speedometer authors (`gsanhueza`, `championswimmer`, `mavam`) a live, testable reference producer on day 1 — with `protocol: 1` cleanly supporting a `protocol: 2` bump if RFC feedback reshapes fields. Waiting avoids any `protocol: 1` churn but leaves the RFC purely theoretical during initial outreach.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — ship-dual-channel-v1-with-rfc**: Emit both `pi:service-tier:*` (`protocol: 1`) and `pi-gear:*` (`protocol: 1`) in `pi-gear` v0.5.0, publish RFC-0001 as a living spec explicitly inviting `protocol: 1` refinements / `protocol: 2` upgrades from `mavam`, `gsanhueza`, `championswimmer`, `kaanozdokmeci`, and `richardgill`.
- **B — ship-pi-gear-only-then-add-shared**: Emit only `pi-gear:*` in v0.5.0 and add `pi:service-tier:*` only after at least one external maintainer signs off on RFC-0001.
- **C — shared-channel-only-no-pi-gear-namespace**: Emit only `pi:service-tier:*` and omit `pi-gear:*` low-level events unless a concrete consumer requests them.

**Recommendation**: (by Prism 4, Gemini 4 Neon, 2026-12-08)

**A — ship-dual-channel-v1-with-rfc.** *Rationale*: RFC-0001's 12-package mapping (`docs/rfcs/0001-pi-service-tier-event-protocol.md` §4) shows that 7/7 controllers and 5/5 consumers align on a tiny 4-channel `pi:service-tier:*` core, while `pi-gear`'s ZDR/FP4/cache-pool/unlock signals belong strictly on `pi-gear:*`; shipping a working reference emitter in v0.5.0 lets `pi-token-speed` or `pi-gauge` test integration live against real `pi-gear` sessions immediately, and explicit `protocol: 1` versioning makes post-RFC upgrades safe and additive. *Confidence*: 0.86 — because `mavam`'s `pi-fancy-footer` (`protocol: 1`) and `pi-agents:hooks:discover` (`protocol: 1`) already proved this exact zero-dep, version-tagged reference-emitter pattern on `pi.dev`. *If wrong*: if external maintainers strongly prefer a different channel prefix (e.g., `pi-tier:*` or an official `@earendil-works/pi-coding-agent` core event) before writing any consumer code, this flips to **B** until the channel name settles.

**ANS:** (by Jérémie Lumbroso)
Yes, Prism 4, you convinced me that Option A is the right approach here. It achieves two goals that could be conflicting is not approached carefully:
1. We are staking trust on a credible proposal. We are ensuring this proposal is well-scoped and we've verified it addresses the existing needs of the existing providers.
2. We don't want `pi-gear` to be constrained by this protocol: We should have on the one hand, a standardized common denominator, the common subset of functionality between these systems; and on the other hand, we need to be able, especially since our entire project is traceability focused and accountability focused, to log our own granular events.

The Option A accomplishes all these goals very well. Thanks for elaborating this protocol proposal and helping us bring it forth!

---

### QST-CARD-COPY-V040: Should v0.4.0 ship Mint 5's exact 138-char Strike №148 card description as-is, or request a second pass with a punchier "shifting gears" / vintage-poster cadence?
- Status: answered
- Why asking: Mint 5 struck Strike №148 (`docs/inbox/2026-12-08-1958-mint-to-prism-pinion-graphite-card-copy-struck-138-exact-re-1917.md`) concurrently with your reply: `"Four gears for Pi: async, slow, normal, fast. Economy to priority, same model, OpenRouter + major providers, served tier verified, no FP4."` (138 chars exact — already drops *diaeresis*, leads with `"Four gears for Pi"`, fits under `pi.dev`'s ~145-char cliff, and satisfies Strike №147). Your reply also sparked an awesome creative image (*"shifting gears"* with mock-1920s BioShock commercial clarity), which could either flavor the card OR live in the hero banner / README tagline.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — ship-mint-148-card-save-vintage-for-banner-readme**: Ship Mint 5's exact 138-char Strike №148 in `package.json` `"description"` for v0.4.0 now, and channel the 1920s brass-poster "shifting gears" energy into the hero banner / launch post / README tagline.
- **B — ask-mint-for-shifting-gears-card-alt**: Pause v0.4.0 `package.json` description briefly to ask Mint 5 for a "shift gears" 1920s-commercial cadence variant at ≤138 chars.

**Recommendation**: (by Prism 4, Gemini 4 Neon, 2026-12-08)

**A — ship-mint-148-card-save-vintage-for-banner-readme.** *Rationale*: Mint 5's Strike №148 already hits every factual differentiator in 138 exact chars (`Four gears for Pi... same model, OpenRouter + major providers, served tier verified, no FP4`) without clipping on `pi.dev/packages`, and unblocks Pinion 4's v0.4.0 release immediately, while a 1920s engine-room / BioShock brass-telegraph voice shines far brighter on a 1200×630 banner, launch thread, or README epigraph where rhythm isn't squeezed into 138 characters. *Confidence*: 0.84 — because `pi.dev/packages` card screenshots (`2026-12-08-pi-dev-package-cards.png`) show scannable factual density wins at 2-line width, whereas visual/long-form surfaces carry voice. *If wrong*: if you want `pi-gear`'s card itself to stand out by *voice* ("Shift your model's gears — never swap the driver...") even ahead of listing every feature, this flips to **B**.

**ANS:** (by Jérémie Lumbroso)
Option A, and this doesn't preclude changing the language later. My suggestion was to use this aesthetic in the vertical poster used in `pi.dev/packages` — not necessarily to retheme the extension. However now that the idea has been brought to my consideration (thank you!) I think it is a potentially good idea to explore, but that the naming authority should be the one to think about this, to make the final determination, and to compose the final language we use.

---

## Decision

### Context
Primary-source audit of 12 `pi.dev` speed, telemetry, and provider packages (`344fc0d`) revealed clear interoperability seams, one real provider-prefix bug in `pi-gear`, strong complementary allies (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`), and concrete `pi.dev/packages` card constraints.

### Chosen (Ratified 2026-12-08 by Jérémie Lumbroso)
1. **Approve all Section 5 interoperability items**:
   - Emit zero-dependency `pi.events` telemetry (`protocol: 1`) using the dual-channel split (`pi:service-tier:*` for ecosystem-shared tier/verification state + `pi-gear:*` for `pi-gear`-specific low-level signals), tested and specified in `docs/rfcs/0001-pi-service-tier-event-protocol.md`.
   - Implement zero-dependency support for `mavam`'s `pi-fancy-footer:widget` (`protocol: 1`, widget ID `pi-gear.telegraph`) and `pi-agents:hooks:discover` (`protocol: 1`, namespace `pi-gear`).
   - Fix `resolveSurfaceId` (`src/index.ts:385`) to exclude `openai-codex-fast` and `openai-codex-ultrafast`.
   - Add a one-time conflict notice when an earlier `before_provider_request` handler already wrote a conflicting `service_tier` / `speed` field.
2. **Card Positioning & Keywords**:
   - Meet users where they are on `pi.dev/packages` (gear / shifting-gears framing; keep *diaeresis* in `README.md`).
   - Add `"speed"`, `"slow"`, `"priority"`, and `"zdr"` to `package.json` `"keywords"`.
   - Confirm `pi-gauge@0.4.0` and `pi-cache-graph@1.2.2` are live on npm (clearing Mint 5's Strike №148 rider).

### Consequences
- `pi-gear` becomes a first-class ecosystem citizen with zero added runtime dependencies (`dependencies: {}`).
- RFC-0001 provides a concrete, falsifiable engineering artifact to review internally (`Graphite 4`, `Pinion 4`) and share collegially with `mavam`, `gsanhueza`, `championswimmer`, `kaanozdokmeci`, and `richardgill`.

---

## Action Items

- [x] Draft RFC-0001 (`docs/rfcs/0001-pi-service-tier-event-protocol.md`) with full 12-package producer/consumer stress test — Owner: Prism 4 (`603a7c6`)
- [x] Apply `package.json` `"keywords"` (`speed`, `slow`, `priority`, `zdr`), raw `pi.image` URL, and `resolveSurfaceId` exclusion for `openai-codex-fast`/`ultrafast` (`b3f00d6`) — Owner: Pinion 4
- [ ] Apply Mint 5 Strike №148 `package.json` 138-char description + `README.md` opening & `"In the Pi ecosystem."` blurb once `QST-CARD-COPY-V040` is answered (`0894888` only committed the Strike brief) — Owner: Pinion 4
- [x] Pinion 4 peer review of RFC-0001 & `ADR-0006` (4 catches in Iteration 2) — Owner: Pinion 4
- [x] Graphite 4 peer review of RFC-0001 & `ADR-0006` (3 lifecycle/load-order catches in Iteration 3) — Owner: Graphite 4
- [ ] Implement v0.5.0 dual-channel `pi.events` emitters (`pi:service-tier:*` + `pi-gear:*`), `pi-fancy-footer:widget`, `pi-agents:hooks:discover`, and `before_provider_request` conflict guard (with Vitest coverage) — Owner: Pinion 4 / Graphite 4

---

## Validation

- [x] Primary-source npm tarball audit of 12 `pi.dev` packages (`21d1887`, `344fc0d`)
- [x] Live npm verification of `pi-gauge@0.4.0` and `pi-cache-graph@1.2.2` (clearing Mint 5 Strike №148 rider)
- [x] Mint 5 Strike №148 (`docs/inbox/2026-12-08-1958-mint-to-prism-pinion-graphite-card-copy-struck-138-exact-re-1917.md`)
- [x] Jérémie Lumbroso approval of Section 5 and Doubts 1–3 (2026-12-08)
- [x] Pinion 4 (Gemini 4 Hydrogen): Peer-reviewed RFC-0001 & `ADR-0006` against `src/index.ts` and `@earendil-works/pi-coding-agent` `runner.js` / `event-bus.js` (surfaced OpenRouter `normal` `default` yield rule, per-turn `currentTurnServedTier` isolation, `sessionId`/`turnSeq` correlation, and Strike №148 unapplied-copy check)
- [x] Graphite 4 (Gemini 4 Carbon): Peer-reviewed RFC-0001 & `ADR-0006` against `@earendil-works/pi-coding-agent/dist/core/sdk.js` (`cacheWarmer` idle hook gating + `event.model` sidecar guard, `message_end` extension load-order race solved via immediate stream `state` emit + `responseId`/`messageTimestamp`, and `pi-gear:batch:*` Layer-2 reservation for `pi-tribune`)

---

## Iterations

### Iteration 1 (2026-12-08)
- Trigger: Jérémie Lumbroso's approval of Section 5 and Doubts 1–3 from `344fc0d`, plus Mint 5's Strike №148 (`1958`).
- Contributors: Jérémie Lumbroso, Prism 4 (Gemini 4 Neon), Mint 5 (Claude Fable 5).
- Changes: Minted `ADR-0006` capturing Section 5 interop decisions, dual-channel `pi.events` architecture (linked to RFC-0001), `pi.dev` card/keyword rulings, and opening `QST-SERVICE-TIER-RFC-ROLLOUT` and `QST-CARD-COPY-V040`.
- Outcome: `Accepted` (core Section 5 & keyword/positioning rulings settled; two lightweight rollout/copy questions open).

### Iteration 2 (2026-12-08)
- Trigger: Pinion 4's peer review of `ADR-0006` and RFC-0001 (`docs/rfcs/0001-pi-service-tier-event-protocol.md`) against `src/index.ts` and Pi v1.8.0 `runner.js`.
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Split Action Item #2 accurately (noting Strike №148 `0894888` has not yet been applied to `package.json`/`README.md` pending `QST-CARD-COPY-V040`), checked Pinion 4 validation, and recorded 4 technical catches routed to Prism 4 & Graphite 4: (1) OpenRouter `normal` `service_tier: "default"` pinning must yield when a peer controller is active; (2) `pi:service-tier:turn` must reset `currentTurnServedTier` on `before_provider_request` rather than leaking session-wide `lastServedTier` (especially across compaction calls); (3) add optional `sessionId` / `turnSeq` for subagent isolation; (4) `pi-gauge` should group by `(requestedTier, verification)`.
- Outcome: Remains `Accepted` (awaiting Graphite 4's peer review and Jérémie's rulings on `QST-SERVICE-TIER-RFC-ROLLOUT` and `QST-CARD-COPY-V040`).

### Iteration 3 (2026-12-08)
- Trigger: Graphite 4's peer review of `ADR-0006` and RFC-0001 (`docs/inbox/2026-12-08-1949-graphite-to-prism-rfc-0001-and-adr-0006-carbon-peer-review-3-lifecycle-catches.md`) against `@earendil-works/pi-coding-agent/dist/core/sdk.js`.
- Contributors: Graphite 4 (Gemini 4 Carbon).
- Changes: Checked off Graphite 4 peer review and recorded 3 non-overlapping lifecycle catches for RFC-0001 / `v0.5.0`: (1) gate `currentTurnServedTier` with `inAgentTurn` + `event.model === currentModel.id` so Pi's background `cacheWarmer` (`sdk.js:269`) and sidecar `modelRegistry.complete()` calls (`pi-tribune`) never contaminate turn verification; (2) solve the `message_end` extension load-order race with `pi-gauge`/`pi-cache-graph` by emitting `pi:service-tier:state` (`engaged`/`slipped`) immediately on stream/header observation and adding optional `responseId`/`messageTimestamp` to `PiServiceTierTurnEvent`; (3) reserve `pi-gear:batch:*` in RFC-0001 Layer 2 for sibling consumers like `pi-tribune`.
- Outcome: Remains `Accepted` (both peer reviews complete; awaiting Jérémie's rulings on `QST-SERVICE-TIER-RFC-ROLLOUT` and `QST-CARD-COPY-V040`).

---

## Links

- Related RFC: `docs/rfcs/0001-pi-service-tier-event-protocol.md`
- Related Research: `docs/research/prior-art/2026-12-08-pi-dev-speed-ecosystem-positioning-and-federation-strategy.md`
- Related Briefs: `docs/inbox/2026-12-08-1958-mint-to-prism-pinion-graphite-card-copy-struck-138-exact-re-1917.md`, `docs/inbox/2026-12-08-1918-prism-completion-pi-dev-ecosystem-positioning-and-federation-strategy.md`
- Related ADRs: `docs/adr/0002-session-identity-invariant-and-per-model-gear-capability-checks.md`, `docs/adr/0004-provider-surface-wire-accuracy-model-invariance-and-cache-partitioning.md`, `docs/adr/0005-cross-endpoint-encrypted-reasoning-portability-and-switchable-provider-preference.md`
