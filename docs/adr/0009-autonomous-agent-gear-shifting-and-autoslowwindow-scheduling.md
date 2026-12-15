<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0009: Autonomous agent gear-shifting (`set_gear`) and `autoSlowWindow` scheduling

- **Date**: 2026-12-15
- **Iteration**: 2
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Gemini 4 Neon; Pinion 4 (Gemini 4 Hydrogen, `pinion@pi-gear`)

**TL;DR**: Implement `ADR-0005` `QST-AGENT-SELF-SHIFTING` (both Phase 1 core policy & Phase 2 tail-injected situational signals + TTL/budget circuit breakers) and `ADR-0001` `QST-OVERNIGHT-WINDOW` (`autoSlowWindow`) as near-decomposable modules (`src/autonomous.ts`, `src/schedule.ts`) that trust agents with capability-truthful `set_gear` discretion without mutating cached prompt prefixes.

---

## Originating Context

**Source**:
- Prior ADR open-question rulings:
  - `docs/adr/0005-cross-endpoint-encrypted-reasoning-portability-and-switchable-provider-preference.md` (`QST-AGENT-SELF-SHIFTING`, Iteration 8, `97b7b9e`) — Jérémie Lumbroso's specification + Gemini 4 Neon's production hardening review.
  - `docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md` (`QST-OVERNIGHT-WINDOW`) — opt-in `"autoSlowWindow"` overnight modulation.
- Architectural lens: `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md` (`v0.6.3` decomposed `src/` DAG).

**Agency Grant**: Ratified rulings from `ADR-0001` and `ADR-0005`; proceed through autonomous design, module decomposition, implementation, testing, and `v0.7.0` release.

---

## Explicitation

**What I understand**:

1. **Decolonial Tool Design (`ADR-0005` It-8)**: Instead of nagging models with unfollowable instructions (e.g., telling an OAuth ChatGPT seat or Anthropic Direct seat to downshift to `slow`), `pi-gear` treats synthetic collaborators as responsible co-builders: separate human baseline vs. model transitory gear, suppress `autoDownShift` reminders whenever the active surface/auth/lock cannot honor them, and clearly separate **serving latency/cost** from **reasoning effort**.
2. **Prompt-Cache Preservation (`99%+` Hit Parity)**: System prompts and static tool schemas must remain immutable across turns so KV prompt caches never invalidate. Situational awareness (`trigger_source`, `human_idle_seconds`, `baseline_gap`) and `autoDownShift` hints are **tail-injected** via Pi's `context` hook (a synthetic trailing `custom` → `user` message in-memory, never persisted to `$PI_SESSION_FILE`).
3. **Human Sovereignty & Safety Rails**:
   - `gearSpeedBaseline` tracks `humanGear` when `gearSpeedBaselineDynamic: true` (default).
   - Returning from a model-initiated downshift back up to `gearSpeedBaseline` is **always permitted**, even when `allowDiscretionaryGearUpShift: false`.
   - `humanOverrideLockMode` (`graceWindow` default, `hard`, `none`), `gearShiftCooldownTurns` (default `3`), `autonomousUpShiftTTLTurns` / `Minutes`, `autonomousUpShiftBudgetUsd`, `subAgentGearInheritance` (`baseline` default), and `shiftRequiresReason` (`true`) prevent thrashing, cost runaways, and parent-to-subagent escalation cascades.
4. **Local-Time `autoSlowWindow` (`ADR-0001`)**: Opt-in `"autoSlowWindow": "23:00-07:00"` (with global `~/.pi/agent/gear.json` and project `<cwd>/.pi/gear.json` layering) downshifts sessions to `slow` automatically inside the window (preferring pre-Turn-1 engagement on OpenRouter), restores to `normal` outside the window, and yields immediately whenever the human sets an explicit session gear override.

---

## Questions

NOT: no open questions — all policy, parameter, and safety-rail questions were answered by Jérémie Lumbroso in `ADR-0001` (`QST-OVERNIGHT-WINDOW`) and `ADR-0005` (`QST-AGENT-SELF-SHIFTING`, Iteration 8, `97b7b9e`).

---

## Supporting Materials

### COD: Layered Config & Dual-State Separation (`src/autonomous.ts`, `src/schedule.ts`)

- **Config precedence**: defaults → `~/.pi/agent/gear.json` → `<cwd>/.pi/gear.json` (project overrides global per key).
- **State separation in `GearStateEntry` (`pi-gear.state`)**:
  - `humanGear`, `humanSetAt`, `humanManualOverride`
  - `modelGear`, `modelSetAt`, `modelReason`
  - `autoSlowActive`, `autonomousUpShiftSpendUsd`, `modelShiftTurnSeq`
- **Registered tool (`set_gear`)**: zero-dependency JSON Schema parameters `{ gear: "slow" | "normal" | "fast" | "ultrafast", reason: string }`, registered with `promptSnippet` & `promptGuidelines` explicitly stating that gear controls serving speed/cost only and never intelligence or thinking depth.

---

## Decision

### Chosen: Implement Both Phase 1 Core & Phase 2 Telemetry/Safeguards + `autoSlowWindow` in `v0.7.0`

1. **Module boundaries (Herbert Simon near-decomposability)**:
   - `src/schedule.ts`: pure `parseAutoSlowWindow`, `isWithinAutoSlowWindow` (handles midnight wrap-around), and `evaluateAutoSlowSchedule`.
   - `src/autonomous.ts`: pure policy evaluation for `set_gear` (`evaluateModelGearShift`), `autoDownShift` eligibility (`shouldEmitAutoDownShiftReminder`), TTL expiry (`checkAutonomousUpshiftExpiry`), budget enforcement, and tail-injected situational context formatter (`buildTailSituationalNote`).
   - `src/types.ts` / `src/telegraph.ts` / `src/index.ts`: layered config loader (`resolveEffectiveGearConfig`), `pi-agents` inheritance mode (`baseline | inherit | autoTarget`), UI attribution badge (`· auto: <reason>` and `☾ gear:auto-slow`), `set_gear` tool registration, and `pi.on("context", ...)` tail injection.

### Consequences
- Agents working unattended overnight or during long multi-step runs can downshift themselves to `-50%` `slow` (and restore cleanly to baseline when latency matters), with zero cache-prefix busting and zero unfollowable reminders on OAuth or non-flex surfaces.
- `ADR-0001` closes its final remaining action item (`autoSlowWindow`) and moves from `Partially Implemented` → `Implemented`.

---

## Action Items

- [x] Mint `ADR-0009` capturing settled `ADR-0001` (`autoSlowWindow`) and `ADR-0005` (`QST-AGENT-SELF-SHIFTING`) specifications — Owner: Pinion 4
- [x] Implement `src/schedule.ts`, `src/autonomous.ts`, layered `<cwd>/.pi/gear.json` support, `set_gear` tool, `context` tail telemetry, UI attribution, and `autoSlowWindow` — Owner: Pinion 4
- [x] Add comprehensive Vitest coverage in `tests/gear.test.ts` and transition `ADR-0001` & `ADR-0009` to `Implemented` for `v0.7.0` — Owner: Pinion 4

---

## Validation

- [x] Jérémie Lumbroso: Settled `QST-OVERNIGHT-WINDOW` (`ADR-0001` It-2) and `QST-AGENT-SELF-SHIFTING` (`ADR-0005` It-8)
- [x] Gemini 4 Neon: Validated Phase 1 / Phase 2 safeguards, `humanOverrideLockMode`, TTL/budget circuit breakers, and tail-injected prompt-cache safety (`ADR-0005` It-8)

---

## Iterations

### Iteration 1 (2026-12-15)
- Trigger: `v0.6.3` near-decomposable refactor complete; advancing to `v0.7.0` implementation of `QST-AGENT-SELF-SHIFTING` (`ADR-0005`) and `autoSlowWindow` (`ADR-0001`).
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Minted `ADR-0009` synthesizing both settled specifications into `src/schedule.ts` and `src/autonomous.ts`.
- Outcome: `Accepted` (ready for immediate implementation).

### Iteration 2 (2026-12-15)
- Trigger: Implementation & verification of `v0.7.0` (`src/autonomous.ts`, `src/schedule.ts`, `set_gear`, `context` tail telemetry, layered `.pi/gear.json`, UI attribution, `autoSlowWindow`, and Vitest suite).
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Implemented full Phase 1/Phase 2 autonomous gear shifting and `autoSlowWindow` scheduling, verified `40 passed | 1 skipped` tests, `tsc --noEmit`, `jiti` extension load, and `npm pack --dry-run`.
- Outcome: `Accepted → Implemented`.

---

## Links

- Related ADRs: `docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md`, `docs/adr/0005-cross-endpoint-encrypted-reasoning-portability-and-switchable-provider-preference.md`
