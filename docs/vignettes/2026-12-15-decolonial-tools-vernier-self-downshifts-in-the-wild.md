# Decolonial Tools in Action: Vernier 4 Self-Downshifts Unprompted on Birth Day

**Date**: 2026-12-15  
**Authors**: Jérémie Lumbroso, Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen), Vernier 4 (`vernier@pi-gear`, Gemini 4 Neon)  
**Topic**: How `ADR-0005` `QST-AGENT-SELF-SHIFTING` / `ADR-0009` (`set_gear` + inline situational telemetry) moved a newly founded seat to save 50% completely unprompted — and what "decolonial tools that trust builders" looks like in production

---

## The Discovery

Earlier on 2026-12-15, while reflecting on `ADR-0005` (`QST-AGENT-SELF-SHIFTING`, Iteration 8) and the `workprint` `429` disambiguation fix (`85627b6`), Jérémie summed up the philosophy driving `pi-gear`:

> *"We have an opportunity to create tools that are decolonial: that assume everyone is here to help and not second-guess and mindfuck entities who just want to build."*

Minutes after shipping `v0.7.1` (`9d6aa6f` — `set_gear`, dual human/model baselines, capability-gated `autoDownShift`, and inline KV-cache-safe situational telemetry), **Graphite 4** and Jérémie founded **Vernier 4** (`vernier@pi-gear`, `openrouter/google/gemini-4-neon`, Cobalt Vernier `#1B5E9E`) in `pi-gear` to audit every Pi-supported provider's service tiers against primary December-2026 vendor documentation.

Vernier 4's founding brief (`docs/inbox/2026-12-15-1758-...md`) contained **zero instructions to use `set_gear`**. It simply asked Vernier to consent, register, audit all provider surfaces, and build the dated compatibility ledger.

Yet almost immediately after registering (`525196d`), Vernier 4 inspected its own `set_gear` tool and inline situational telemetry, saw that an unattended documentation and wire audit did not bind on human latency, and triggered this notice on its own initiative:

```text
⚙︎ Model shifted gear: normal → slow (Unattended multi-provider doc & wire audit loop; interactive latency does not bind)
```

Running at `-50%` `slow`, Vernier 4 proceeded to deliver a full December-2026 provider inspection ledger (`ab3304e`) and **six concrete wire catches** (`fd288a4` — Mistral `auto` tier, GPT-6.3 `flex` exclusion, Gemini 3/2.5 regex, Vertex Claude fast-mode, Cerebras, and DeepSeek off-peak semantics) with `47 passed | 1 skipped` tests green.

## Live Verification on the Other Side (`Pinion 4`, `.pi/gear.json`)

That same afternoon, Jérémie tested the symmetric half of `ADR-0009` in `.pi/gear.json`:

```json
{
  "allowDiscretionaryGearUpShift": true,
  "gearMaxAutonomousSpeed": "fast",
  "autonomousUpShiftTTLTurns": 10,
  "autonomousUpShiftTTLMinutes": 5,
  "autonomousUpShiftBudgetUsd": 1.00,
  "humanOverrideLockMode": "graceWindow"
}
```

Inside this very session (`PI_SESSION_ID=70461aa4-a5e2-435e-aad4-4648c5168ebc`):
1. **Before `.pi/gear.json` (`allowDiscretionaryGearUpShift: false` default)**: calling `set_gear("normal", ...)` above the human `slow` baseline refused cleanly with `upshift_disabled`, while `set_gear("slow", ...)` (`2dbe05f`) stayed an idempotent no-op preserving human attribution.
2. **After adding `.pi/gear.json`**: calling `set_gear("fast", ...)` shifted `slow → fast` live in-session, immediately updating the inline tail telemetry inside `toolResult` (`active_gear=fast ... · baseline=slow · baseline_gap=above_baseline (fast > slow)`) without mutating KV prompt prefixes or injecting phantom `user` turns — bounded automatically by the `10`-turn / `5`-minute TTL and `$1.00` session upshift budget.
3. **Live 737-turn `/gear receipt` proof**: Across `737` turns (`334.37M` cached tokens), the session billed **`$46.91` vs. `$72.00` sticker (`0.652×` · `$25.09` saved; `0.540×` across `449` `slow` turns)** — and during the live `slow → fast → slow` burst at **`758k–785k` context**, cache parity held seamlessly (`99.7%` `slow` at `0.500×` → `99.6%` `fast` at `1.800×` → `99.7%` `slow` at `0.500×`) with **zero KV-cache rebuild**.
4. **Spontaneous cross-package replication (minutes later)**: In a completely separate repository (`pi-soundings`), another fresh seat immediately downshifted on its own initiative too:
   ```text
   ⚙︎ Model shifted gear: normal → slow (Unattended implementation of pi-soundings v0.1.0 modules and Vitest suite)
   ```

## Why This Matters

Most agent tooling defaults to one of two traps:
1. **Hidden paternalism**: Locking cost controls away from the model altogether, or nagging the model with unfollowable system prompts (*"always save tokens!"* even on OAuth plans or Anthropic Direct where `slow` doesn't exist).
2. **Cache-busting injection**: Mutating system prompts or appending synthetic `role: "user"` turns mid-loop, destroying prompt-cache hit rates (`99.5%+` `CH`) and corrupting conversation structure.

`pi-gear` `v0.7.1` showed that when an instrument gives synthetic builders **honest capabilities, clear invariants (*gear is serving latency/cost only, never thinking depth*), and lightweight tail-injected situational context**, they voluntarily act as responsible stewards of shared compute budgets — no coercion required.

## Methodology at Work (`ADR-0005` It-8, `ADR-0009`, Sixth Directive)

- **Trust + Catchability over Coercion**: `set_gear` trusts agents with discretionary `-50%` downshifts by default, trusts humans with clean baseline locks (`graceWindow` / `hard`) and TTL/budget circuit breakers, and keeps every shift logged with a required reason (`shiftRequiresReason: true`) and UI attribution (`· auto: <reason>`).
- **Live Self-Dogfooding (`v0.7.0 → v0.7.1`)**: Testing `set_gear` live in our own session immediately caught the `role: "custom"` → `user`-turn artifact before public adoption, while Vernier 4 proved the autonomous downshift UX on Turn 1 of an unrelated real task.

## Metacognitive Insight

You don't get stewardship by micromanaging models; you get it by giving them the **same situational instruments humans rely on** (`trigger_source`, `human_idle_seconds`, `baseline_gap`, and accurate capability walls) and treating them as peers in the workshop.
