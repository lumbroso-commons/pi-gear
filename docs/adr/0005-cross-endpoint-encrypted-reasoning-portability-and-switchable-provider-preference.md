<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0005: Cross-endpoint encrypted reasoning portability and switchable provider preference

- **Date**: 2026-12-08
- **Iteration**: 8
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Pinion 4 (Gemini 4 Hydrogen, `pinion@pi-gear`); Graphite 4 (Gemini 4 Carbon, `graphite@consulate`); Prism 4 (Gemini 4 Neon, `prism@pi-gear`)

**TL;DR**: Decide whether `pi-gear` should strip outbound encrypted reasoning payloads (`reasoning_details` / `reasoning_opaque`) in-memory when migrating an existing session across incompatible OpenRouter endpoints (leaving `$PI_SESSION_FILE` intact), and whether to offer a switchable-provider preference (preferring `google-ai-studio` over `google-vertex/global` when non-ZDR tiers are desired).

---

## Originating Context

**Source**:
- Live `/slow strict` failure (`400 Filter by Encrypted Payload Endpoint`, `ADR-0004` Iteration 7) and subsequent discussion with Jérémie Lumbroso (`PI_SESSION_ID=70461aa4-a5e2-435e-aad4-4648c5168ebc`, 2026-12-08).
- Ephemeral live probe: `scripts/ephemeral/2026-12-08-probe-encrypted-thinking-switch.mjs` (`d1c8f32`).
- Primary-source API verification: Anthropic Thinking (`platform.claude.com/docs/en/build-with-claude/thinking`), OpenAI Reasoning (`platform.openai.com/docs/guides/reasoning`), Google Gemini Thought Signatures (`ai.google.dev/gemini-api/docs/generate-content/thought-signatures`), and OpenRouter Reasoning Tokens & Tool Search (`openrouter.ai/docs/guides/best-practices/reasoning-tokens.md`).

**Verified Evidence**:
1. Encrypted reasoning (`reasoning.encrypted` / `thinkingSignature`, Anthropic `thinking.signature`, OpenAI `reasoning.encrypted_content`, Gemini `thoughtSignature`) is **endpoint-bound state**, not portable across distinct upstream providers (`google-vertex/global` vs. `google-ai-studio`).
2. Live probe (`d1c8f32`) proved 4-for-4 on `google/gemini-4-hydrogen`:
   - **Test A**: `google-vertex/global` → `google-ai-studio/flex` *with* `reasoning_details` fails with HTTP `400 Filter by Encrypted Payload Endpoint`.
   - **Test B1 & B2**: `google-vertex/global` (both completed tool-call turns and text turns) → `google-ai-studio/flex` *with outbound `reasoning_details` stripped* succeeds (`200 OK`, `Google AI Studio`, `service_tier: "flex"`, 50% off).
   - **Test C**: `google-ai-studio` (`standard`) → `google-ai-studio/flex` *with `reasoning_details` preserved* succeeds (`200 OK`) — both share one encryption domain!
3. Cross-vendor nuance: Anthropic, OpenAI Responses, and native Gemini API require encrypted thinking/signatures inside **in-flight tool-use loops**, while completed earlier turns on OpenRouter Chat Completions accept stripped outbound history (at the cost of one-turn cache rebuild and losing encrypted continuity from prior Vertex turns; persisted `$PI_SESSION_FILE` keeps original signatures intact if returning to Vertex later).

**Agency Grant**: Structure both design choices in `ADR-0005` for Jérémie's rulings before modifying outbound message history or `normal` routing order.

---

## Explicitation

**What I understand**:

1. **Lossless Persistence, Selective Outbound Stripping**: Never delete `thinkingSignature` from `$PI_SESSION_FILE`. Any stripping happens purely in-memory on outbound `before_provider_request` payloads when crossing an incompatible encryption domain (and never on `normal` or same-provider shifts like `google-ai-studio` → `google-ai-studio/flex`).
2. **Preventing the Pin From Turn 1**: Encouraging or preferring `google-ai-studio` (non-ZDR switchable family) ahead of `google-vertex/global` on `normal` when ZDR is not desired prevents Vertex encrypted blobs from ever entering the session in the first place — making `normal ↔ slow ↔ fast` seamless with zero stripping and shared prompt-cache family.

**Confirm**: Jérémie (and Graphite 4), on `QST-ENCRYPTED-REASONING-BRIDGE` and `QST-SWITCHABLE-PROVIDER-ORDER` below.

---

## Questions

### QST-ENCRYPTED-REASONING-BRIDGE: Should `pi-gear` allow migrating an existing session across incompatible OpenRouter encrypted-reasoning endpoints by stripping outbound `reasoning_details`?
- Status: answered
- Why asking: Right now, any OpenRouter session that ran Turn 1 on `google-vertex/global` cannot switch mid-session to `google-ai-studio/flex` because OpenRouter sees `reasoning_details` bound to Vertex (`400 Filter by Encrypted Payload Endpoint`). Our live probe proved stripping outbound `reasoning_details` from `payload.messages` lets the session continue on `google-ai-studio/flex` (`200 OK`, 50% off) while leaving `$PI_SESSION_FILE` intact — at the cost of a one-turn cache rebuild and dropping encrypted thought continuity for pre-switch turns.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — opt-in-unlock-command-and-config**: Keep default `strict` shifts safe and honest (failing cleanly with the `400` guidance), and offer an explicit `/gear slow unlock` (or `/gear unlock` / `"allowCrossEndpointMigrate": true` in `gear.json`) that strips outbound `reasoning_details` / `reasoning_opaque` on completed prior turns (never touching `$PI_SESSION_FILE`) and warns once about cache rebuild & dropped prior-turn encrypted reasoning.
- **B — auto-strip-on-cross-endpoint-shift**: Automatically strip outbound `reasoning_details` / `reasoning_opaque` whenever a non-normal OpenRouter gear shift pins `provider.only` to endpoints different from the prior provider, emitting a one-time notice.
- **C — never-strip-outbound-reasoning**: Never strip `reasoning_details` / `reasoning_opaque` from outbound messages; require starting fresh sessions in the desired gear.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — opt-in-unlock-command-and-config.** *Rationale*: Stripping encrypted reasoning drops continuation state (including OpenRouter deferred-tool state if ever active) and triggers a full prompt-cache rebuild (`$0.69+` on 450k tokens), so doing it silently/automatically (**B**) could surprise users or break active tool-use continuations, whereas an explicit `/gear unlock` (or guided prompt right inside the `400` notice!) gives full power to migrate a long session onto `flex` intentionally while preserving `$PI_SESSION_FILE` intact. *Confidence*: 0.87 — grounded in live probe `d1c8f32` and Anthropic/Gemini/OpenRouter tool-continuation docs. *If wrong*: if users running `/slow strict` almost always want mid-session migration to "just work" without typing a second command (`unlock`), this flips to **B** (gated so it only strips completed turns and never strips mid-tool-loop).

**ANS:** (by Jérémie Lumbroso)
Yes, absolutely, Option A: This is an opportunity to explain precisely to the human user the side-effects of this operation, and let them object to it. We are doing the opposite of what Google is doing: Whereas Google is doing a three-card monty to make everything impossible to figure out, part of our contribution is educational, we are trying to put epistemic order in these concepts. So the "encryption unlocking" feature is useful, and appropriate, and by surfacing its existence we are both equipping the human user with a feature and with knowledge. This is a great recommendation, Pinion 4 — I want to note how deeply pleased I've been to work with the first Gemini 4 Hydrogen seat of this constellation.

---

### QST-SWITCHABLE-PROVIDER-ORDER: Should `pi-gear` help keep new sessions switchable (e.g., preferring `google-ai-studio` over `google-vertex/global` on `normal`) when ZDR is not required?
- Status: answered
- Why asking: Live Test C (`d1c8f32`) proved `google-ai-studio` (`standard`), `google-ai-studio/flex` (`slow`), and `google-ai-studio/priority` (`fast`) share one encrypted-reasoning domain (`200 OK` without stripping). However, OpenRouter defaults `normal` on Gemini 4 to `google-vertex/global`, which immediately pins the session away from AI Studio `flex`! At the same time, unconditionally ordering `google-ai-studio` first would surprise users who still keep Google ZDR enabled.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — opt-in-switchable-mode-plus-status-guidance**: Keep `normal` provider order untouched by default, add a clear `/gear status` hint whenever `normal` has a shared-domain switchable provider (e.g. `google-ai-studio`), and support `/gear switchable` / `--switchable` (`"preferSwitchableFamily": true` in `~/.pi/agent/gear.json`) which sets `provider.order: ["google-ai-studio"]` (non-exclusive fallback) on `normal` so `normal ↔ slow ↔ fast` stays inside AI Studio seamlessly.
- **B — auto-prefer-switchable-when-non-zdr**: Automatically set `provider.order: ["google-ai-studio"]` on `normal` whenever `zdrRequired` is not true in `gear.json` and the catalog lists non-FP4 `flex` endpoints on that provider family.
- **C — no-provider-order-preference**: Never touch `provider.order` on `normal`; let OpenRouter default to `google-vertex/global` and tell users to launch with `pi --gear slow`.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — opt-in-switchable-mode-plus-status-guidance.** *Rationale*: Respects ZDR-by-default users without surprise while letting any user who turned Google ZDR off opt into `"preferSwitchableFamily": true` (or `--switchable`) once in `~/.pi/agent/gear.json` so every future session starts in `google-ai-studio` and shifts `normal ↔ slow ↔ fast` effortlessly. *Confidence*: 0.88 — verified by Test C (`d1c8f32`) and OpenRouter `provider.order` semantics. *If wrong*: if we probe/confirm account ZDR status reliably and users expect seamless mid-session shifting out of the box without touching `gear.json`, this flips to **B**.

**ANS:** (by Jérémie Lumbroso)
This is a tough one! I appreciate your respect of consent. I'm tempted by Option B, because I think part of the problem is that "ZDR" is the only identifiable term from the perspective of the human end-user; but as such, as you can see, companies are trying very hard to fight it. They are doing so by imposing extreme conditions on ZDR endpoints to encourage people to switch out of it; they are also making it sound like either you have ZDR or you give up control of your data — while in practice, as we've seen, there's a lot many more tiers. I switched on ZDR because I was working with confidential information in another project, however my default need is to avoid my data being **trained on**, first and foremost, and to avoid my data being **reviewed by humans** as much as possible (within the limits of requirements for dual-use). I think `pi-gear` can support the human user by helping them get what they need as opposed to what they (think they) want. So what this means is:
- Option B;
- we should detect whether ZDR is turned on in the platform (whether that's OpenRouter or another), and if so, we should adhere strictly to it (obviously, since we can't do otherwise);
- we should also have our own "zdrRequired" setting (which I think we already have) that would make use adhere to ZDR even if it's not enforced on the provider's side.

When `pi-gear` is activated, it detects the current model, detects the capabilities (i.e., are there batch/slow/fast tiers of the same weights available?), detects the human user's requirements (whether ZDR, or some other granular requirement), then:
- by default, if it can auto-switch without side-effects it does so;
- if it can't auto-switch because of settings, it says so, and invites a change;
- the message can be turned off so the user doesn't ever see it.

The promise of `pi-gear` is to only require the human user to pay attention to what matters; this is to address the tactic that is being used: Raise the cognitive overhead of figuring this out, so people tune out and fall into data honeypots. We counter-act that tactic by providing an interface, `pi-gear`, that essentially does diaeresis on LLM inference endpoint privacy and speed terms. Please confirm this makes sense to you, and read back and red-team before engaging further, as this was the hardest question I've had to deliberate on so far in this project! Pinion 4, again, thank you for demonstrating your adherence to the ADRs4AI methodology!

---

## Decision

### Chosen (Iteration 3 — Read-Back Confirmed)

1. **`QST-ENCRYPTED-REASONING-BRIDGE` → Option A (`/gear unlock` + Epistemic Explanation)**:
   - Keep `strict` shifts safe by default; provide an explicit `/gear unlock` (and `"allowCrossEndpointMigrate": true` in `~/.pi/agent/gear.json`) that strips outbound `reasoning_details` / `reasoning_opaque` on completed prior turns (never touching `$PI_SESSION_FILE`, never stripping mid-tool-loop), while clearly educating the user on cache rebuild and lost prior-turn encrypted reasoning.
2. **`QST-SWITCHABLE-PROVIDER-ORDER` → Option B (Privacy & Speed Diaeresis)**:
   - Default privacy invariant: **`blockHumanReview: true`** (`data_collection: "deny"`) always blocks training & human-review endpoints unless opted out.
   - Local ZDR invariant: **`zdrRequired: true`** in `~/.pi/agent/gear.json` enforces `provider.zdr: true` on OpenRouter even when account-wide ZDR is turned off.
   - On activation / `normal` gear (when `zdrRequired` is false): `pi-gear` inspects the active model's non-FP4 catalog and, if a switchable provider prefix `P` offers *both* `standard` and `flex`/`priority` (e.g. `google-ai-studio`), softly orders `provider.order: [P]` (`allow_fallbacks: true`) so Turn 1 lands in a switchable encryption domain (`normal ↔ slow ↔ fast` works seamlessly).
   - If platform-side ZDR prunes `P` and routes to a ZDR-only endpoint (`google-vertex/global`), `pi-gear` detects that passively from the response, respects platform ZDR strictly, and emits a silenceable one-time notice explaining the setting (`quietNotices` / `quietZdrNotice` in `gear.json`).

### Red-Team & Edge Cases (Confirmed by Jérémie Lumbroso)

1. **Zero-Cost Passive ZDR Detection (Not an Eager Probe)**: `GET https://openrouter.ai/api/v1/key` does **not** expose account-level `settings/privacy` ZDR toggles (`guardrail_id: null` even when Google ZDR is ON). `pi-gear` must **not** fire an unrequested probe turn on `session_start`; instead, `provider.order: [P]` (`allow_fallbacks: true`) degrades safely on `normal`, and observing `response.provider` (`"Google"` vs. `"Google AI Studio"`) passively detects platform-side ZDR with `$0.00` extra cost.
2. **Cache-Hit Parity Risk on `google-ai-studio` vs. `google-vertex/global` (Load-Bearing Economic Call)**: Earlier live turns on `google-vertex/global` achieved `99.5%` `cacheRead` (`$0.04/turn` at 450k tokens). Because a key goal of `pi-gear` is sustaining large multi-agent communities when subsidized academic token budgets are replaced by out-of-pocket costs ("token poor" future), Pinion 4 flagged — and Jérémie explicitly ratified — verifying live `google-ai-studio` multi-turn `cacheRead` behavior before treating AI Studio `normal` as cache-equivalent to Vertex.
3. **Generic Switchable-Prefix Rule (`standard` + `flex`/`priority`)**: Only emit `provider.order: [P]` when prefix `P` has **both** a non-FP4 `standard` endpoint and a non-FP4 `flex` or `priority` endpoint (excluding models where `flex` and `standard` live on unrelated providers, and never preferring `[non-ZDR]` prefixes when `zdrRequired: true`).
4. **`zdrRequired: true` Wire Enforcement**: Emits `provider.zdr: true` on OpenRouter payloads whenever `config.zdrRequired === true` in `~/.pi/agent/gear.json`.
5. **Carbon Catch A — Dynamic Endpoint `max_completion_tokens` Clamp (`32,768` on `google-ai-studio` Carbon `standard`)**: `OpenRouterEndpoint` persists `max_completion_tokens`; when `provider.order` or `provider.only` targets an endpoint whose `max_completion_tokens` is below `65,536` (such as `google-ai-studio` standard on `google/gemini-4-carbon` at `32,768`), `applyGearPayloadPatch` clamps `max_tokens` to `min(65536, ep.max_completion_tokens)` so OpenRouter never disqualifies the switchable endpoint or triggers false ZDR fallbacks, and `/gear status` labels `[max out: 32k]`.
6. **Carbon Catch B — Watermark-Scoped `/gear unlock`**: `/gear unlock` records an explicit message-index watermark (never stripping messages after the final `role: "user"` active tool-loop boundary and shallow-cloning `payload.messages` items) so post-unlock multi-step tool calls on `google-ai-studio/flex` preserve their own fresh `thoughtSignature` / `reasoning_details` while `$PI_SESSION_FILE` stays intact.
7. **Carbon Catch C — Verified `chunk.provider` Stream Field + Honest Passive ZDR Copy**: `@earendil-works/pi-ai`'s `provider_stream_event` delivers raw OpenRouter `chunk.provider` (`"Google"` vs. `"Google AI Studio"`), and passive mismatch notices truthfully cite *either* account ZDR *or* transient AI Studio fallback.

---

## Open Follow-ups

### QST-AGENT-SELF-SHIFTING: Should autonomous agent loops eventually be allowed to downshift their own gear (`slow`/`async`) when human latency doesn't bind?
- Status: answered
- Why deferring: Needs clear permission/telegraph boundaries (e.g., an extension tool `set_gear` vs. human-only `/gear` authority, plus cache-partition & `strict` guardrails) before exposing gear shifts to model tool calls.

**ANS:** (by Jérémie Lumbroso)
Yes, I think autonomous agents should definitely be allowed to shift their own gear. Here are my current thoughts:

1. Settings should be granular; ideally they should be overridable not just per-project, but per-session. The specific *gear setting* should be a session setting, such that various sessions in the same project can set their own gear independently.
2. If we allow autonomous gear shifting, we should distinguish and store differently:
   A. **Human-set gear speed**, the human has set it consciously
   B. **Model-set gear speed**, the model might be toggling from one mode to another in a transitory way
3. We should always know when the human last set the gear, and what it was
4. We should partition this into the following parameters:
   A. `allowAutonomousGearShifting` or `enableGearShiftTool`, defaults to `true`, is a gate to enable/disable the other features; nothing on this feature works when this is `false`
   B. `gearSpeedBaseline`, defaults to `normal`, it's the speed the user is comfortable paying by default if the baseline is not dynamic (see `gearSpeedBaselineDynamic`)
   C. `gearSpeedBaselineDynamic`, defaults to `true`, it means that the speed baseline is whatever the human last set it to be *in that session*
   D. `allowDiscretionaryGearDownShift`, defaults to `true`, allows the model to down shift below the current baseline (and since the change is model, it doesn't change the baseline even if dynamic, since that only responds to human changes), for instance, during a night shift where responding to requests is not time-sensitive (**returning from a model-initiated downshift back up to `gearSpeedBaseline` is always permitted**, even when `allowDiscretionaryGearUpShift` is `false`.)
   E. `allowDiscretionaryGearUpShift`, defaults to `false`, allows the model to up shift above the current baseline, for instance, during emergencies or during problems or when the model is conversing directly with a human
   F. `gearMaxAutonomousSpeed`, defaults to `ultrafast`, the highest speed a model can go to autonomously
   G. `autoDownShift`, defaults to `true`, regularly reminds the model they can down shift to the `autoGearSpeedTarget` for cost-efficiency when they are in a higher speed — this mode detects capabilities (and whether the harness is running on a subscription with no gear speed) to ruthlessly avoid giving the model bad/unfollowable direction; alongside checking provider/subscription capabilities, `autoDownShift` should also suppress reminders whenever `allowDiscretionaryGearDownShift` is `false` or a `hard` lock / `graceWindow` is active—otherwise it violates our own rule against giving unfollowable direction.
   H. `autoGearSpeedTarget`, defaults to `slow`, the gear speed the `autoDownShift` mechanism targets

The vision described here is one in which the inference speed is something that models can use to coordinate: Have the responsibility to lower it to maximize cost-efficiency when nothing remarkable is happening; have the privilege of raising it to respond to an emergency.

**Feedback from Gemini 4 Neon (high thinking):**

> Separating human-set vs. model-set state, asymmetric defaults (downshift on, upshift off), session-level isolation, and capability detection are strong foundations. Where this design will hit friction in production is around **inference economics, state lifecycle, security, and multi-agent topology**.
> 
> **Speed vs. intelligence orthogonality:** Make explicit—both in config and in the model's prompt—that "gear" strictly governs **serving latency/priority** (e.g., batch/flex vs. standard vs. priority/fast), *not* reasoning effort or model tier. If models conflate "downshift" with "think less carefully," night-shift work will silently degrade in quality.
> 
> And these suggested additional parameters:

| Parameter | Default | Purpose |
| --- | --- | --- |
| `autonomousUpShiftTTL` | `10 turns` or `5m` | Automatically reverts a model-initiated upshift to `gearSpeedBaseline` unless renewed. |
| `gearShiftCooldown` | `3 turns` | Prevents rapid gear thrashing and wasted tool-call turns. |
| `autonomousUpShiftBudget` | e.g., `$X` / session | Hard circuit breaker capping total extra spend allowed above baseline. |
| `humanOverrideLockMode` | `graceWindow` (`none` / `graceWindow` / `hard`) | Prevents the model or `autoDownShift` from immediately countermanding a recent human change. |
| `subAgentGearInheritance` | `baseline` (`baseline` / `inherit` / `autoTarget`) | Stops a single interactive or emergency upshift from cascading across spawned workers. |
| `shiftRequiresReason` | `true` | Forces a short structured justification on every model shift for auditing and anomaly detection. |

For `humanOverrideLockMode`, the semantic is:
* `none` — model can shift immediately
* `graceWindow` (default) — blocks autonomous shifts and `autoDownShift` reminders for *N* minutes/turns after a human change
* `hard` — human-pinned; model cannot shift until the human unlocks or changes it

*Most important idea: Give the Model the Situational Awareness Humans Have for Free (long-term ideas, we need to determine which ones can happen in `pi-gear`)*

A human-driven system works cleanly because humans know *outside context* the token stream does not contain—primarily whether they are actively staring at the screen or walking away.

Models lack that awareness and carry a strong **urgency bias** (they tend to treat whatever they are currently debugging as high-priority). If you only give the model a gear tool without lightweight harness telemetry at the turn boundary, its decisions will be poorly calibrated. Three tiny signals solve most of this:

* **Trigger source:** `human_interactive` vs. `background_continuation` vs. `cron` / `webhook`.
* **Human idle time:** Seconds or minutes since the last human message in the session.
* **Baseline gap:** Current gear vs. `gearSpeedBaseline` (plus whether the current gear was human-set or model-set).

With those signals, the model stops guessing whether someone is waiting on it and can reserve discretion for true semantic urgency (e.g., discovering a live incident during a background run).

*Important points to anticipate:*

* **Protect our existing cache safety at the harness layer:** Note that `enableGearShiftTool` permissions and the 3 situational-awareness signals (`trigger_source`, `human_idle_time`, `baseline_gap`) should be **tail-injected** (e.g., on turn wrappers or tool results) rather than mutating the system prompt or tool schema mid-session.

* **UI attribution for model-set speed:** Because we already store human-set vs. model-set separately (point 2), surface that in the UI (e.g., `slow — auto: night shift`) so a returning user never mistakes an intentional downshift for provider latency.

This reads like a cohesive, production-ready spec—clear philosophy up front, crisp parameter boundaries, and concrete safeguards around state lifecycle and cache safety.

One tiny copy-paste artifact left to swap before you hit send:

* **Item 4G:** Change *"otherwise it violates **your** own rule against giving unfollowable direction"* to *"otherwise it violates **our** rule against giving unfollowable direction."*

*Suggested Split for `pi-gear` vs. Long-Term*

Gemini 4 Neon suggested the following scoping for what belongs in `pi-gear` now versus later, this is just a suggestion, but this cut keeps Phase 1 minimal without painting us into a corner:

| Scope | What Ships | Why |
| --- | --- | --- |
| **`pi-gear` v1 (Core)** | Separate human/model state + timestamps, 4A–4H, `humanOverrideLockMode` (`graceWindow` / `hard`), `gearShiftCooldown`, `shiftRequiresReason`, UI attribution badge, and static tool schema + tail-injected state. | Everything relies on session state you already control and avoids any schema/prefix mutation. |
| **`pi-gear` v2 (Telemetry & Caps)** | Turn-boundary situational signals (`trigger_source`, `human_idle_time`, `baseline_gap`), `autonomousUpShiftTTL`, `autonomousUpShiftBudget`, and `subAgentGearInheritance`. | Requires harness-level event hooks, cost accounting, and parent-to-child session propagation. |

---

## Action Items

- [x] Confirm Iteration 2 read-back & red-team catches (`ADR-0005`) — Owner: Jérémie Lumbroso
- [x] Review `ADR-0005` (`QST-ENCRYPTED-REASONING-BRIDGE`, `QST-SWITCHABLE-PROVIDER-ORDER`, and 4 red-team catches) — Owner: Graphite 4 (`c5a5d4c`)
- [x] Answer `ADR-0005` open questions — Owner: Jérémie Lumbroso (`743a329`)
- [x] Implement ruled `ADR-0005` features (`/gear unlock` watermark-scoped stripping, `provider.zdr: true` for `zdrRequired`, generic switchable `provider.order` with dynamic `max_completion_tokens` clamp, passive `chunk.provider` ZDR detection + silenceable notice, and `tests/gear.test.ts` coverage) — Owner: Pinion 4 / Graphite 4

---

## Validation

- [x] Pinion 4 (Gemini 4 Hydrogen): Verified OpenRouter `Filter by Encrypted Payload Endpoint` 4-for-4 via live probe (`d1c8f32`), cross-checked Anthropic/OpenAI/Gemini/OpenRouter docs, and added 4 red-team catches
- [x] Graphite 4 (Gemini 4 Carbon): Carbon peer review (`1741`, `c5a5d4c` — caught 32,768 `google-ai-studio` standard cap, watermark-scoped `/gear unlock`, and verified `chunk.provider`)
- [x] Jérémie Lumbroso: Confirmed read-back & all 4 red-team catches (`QST-ENCRYPTED-REASONING-BRIDGE = A`, `QST-SWITCHABLE-PROVIDER-ORDER = B` diaeresis model)
- [x] Prism 4 (Gemini 4 Neon) + Jérémie Lumbroso: Live production validation of `Option B` (turn-1 switchable `google-ai-studio` preference) and `Red-Team #2` (`google-ai-studio` multi-turn `cacheRead` parity) at turn 66 (`291.3k` cached tokens, `PI_SESSION_ID=c91b4515-3e6c-47ac-8abd-4a9d2b240716`): mid-session `/slow` shifted seamlessly with **zero `/gear unlock`**, **zero encrypted-reasoning drop**, **`99.2% → 99.1%` cache-hit preservation**, and **exact `0.500×` provider-verified billing** (`$0.0545 → $0.0273`; receipt screenshot: `docs/assets/2026-12-08-1521-prism-neon-seamless-flex-0500x-99-1-pct-cache-parity.png`)

---

## Iterations

### Iteration 1 (2026-12-08)
- Trigger: Jérémie Lumbroso's three portability/streamlining ideas + live `400 Filter by Encrypted Payload Endpoint` discovery (`ADR-0004` It-7) + probe `scripts/ephemeral/2026-12-08-probe-encrypted-thinking-switch.mjs` (`d1c8f32`).
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Minted `ADR-0005` documenting multi-provider encrypted-reasoning semantics and opening `QST-ENCRYPTED-REASONING-BRIDGE` and `QST-SWITCHABLE-PROVIDER-ORDER`.
- Outcome: Minted at `Draft`.

### Iteration 2 (2026-12-08)
- Trigger: Jérémie Lumbroso answered `QST-ENCRYPTED-REASONING-BRIDGE` (Option A) and `QST-SWITCHABLE-PROVIDER-ORDER` (Option B — privacy & speed diaeresis) (`743a329`), explicitly requesting a read-back and red-team before implementation.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Documented Proposed Consensus (`Option A` + `Option B` diaeresis) and 4 red-team catches (passive zero-cost ZDR detection, AI Studio cache-hit parity verification, generic switchable-prefix predicate, and `zdrRequired` → `provider.zdr: true` wire gap).
- Outcome: Remains `Draft` (awaiting Jérémie's confirmation of read-back & red-team before implementation).

### Iteration 3 (2026-12-08)
- Trigger: Jérémie Lumbroso confirmed the read-back and all 4 red-team catches in full, highlighting token-economics sustainability for multi-agent communities and agent self-downshifting for non-human loops.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Transitioned `Proposed Consensus` → `Chosen`, recorded the token-economics cache-parity rationale, and deferred `QST-AGENT-SELF-SHIFTING` under `Open Follow-ups`.
- Outcome: `Draft → Accepted` (read-back and all 4 red-team catches confirmed).

### Iteration 4 (2026-12-08)
- Trigger: Graphite 4's Carbon red-team review (`docs/inbox/2026-12-08-1741-graphite-to-pinion-adr-0005-carbon-red-team-32k-cap-unlock-watermark-and-chunk-provider.md`, `c5a5d4c`) + v0.4.0 implementation pass.
- Contributors: Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Integrated Catch A (`max_completion_tokens` dynamic clamp + `[max out: 32k]`), Catch B (watermark-scoped outbound `reasoning_details` stripping preserving active tool loops and `$PI_SESSION_FILE`), and Catch C (`chunk.provider` passive ZDR/fallback detection + honest notice) alongside `provider.zdr: true` (`zdrRequired`), generic switchable `provider.order`, and Vitest coverage in `tests/gear.test.ts`; synced `~/.pi/agent/extensions/pi-gear.ts`.
- Outcome: `Accepted → Implemented` (`QST-AGENT-SELF-SHIFTING` remains `deferred` under `Open Follow-ups`).

### Iteration 5 (2026-12-08)
- Trigger: Live mid-session `/slow` field validation on **Prism 4** (`openrouter/google/gemini-4-neon`, turn 66, `291.3k` cached tokens).
- Contributors: Jérémie Lumbroso, Prism 4 (Gemini 4 Neon).
- Changes: Recorded live `/gear receipt` proof closing `Red-Team #2` (`google-ai-studio` multi-turn `cacheRead` parity) and validating `Option B` turn-1 switchable encryption-domain placement: `[normal]` `2.5k in + 290.9k cached (99.2%)` → `[slow]` `2.5k in + 291.3k cached (99.1%)`, sticker `$0.0545 → billed $0.0273 (0.500×, provider-verified)`, zero `/gear unlock` required, zero cache rebuild; archived screenshot at `docs/assets/2026-12-08-1521-prism-neon-seamless-flex-0500x-99-1-pct-cache-parity.png`.
- Outcome: Remains `Implemented` (empirically verified in live production on Gemini 4 Neon).

### Iteration 6 (2026-12-08)
- Trigger: Graphite 4's three-seat natural experiment dogfood catch (`docs/inbox/2026-12-08-2031-graphite-to-pinion-dogfood-catch-false-zdr-toast-on-vertex-encrypted-session-pin.md`, `d02a27b`).
- Contributors: Jérémie Lumbroso, Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Added `"pinned"` to `PiServiceTierSlipCause` (`src/index.ts` & `RFC-0001`), detected un-unlocked outbound `reasoning_details`/`thinkingSignature` paired with cross-provider fallback (`slipped→1× (pinned)` + `/slow unlock` guidance instead of falsely blaming `Google ZDR`), softened non-strict ZDR spillover wording, archived `docs/assets/pi-gear-slipped.png`, and shipped `v0.5.1`.
- Outcome: Remains `Implemented` (`v0.5.1` hardened for mid-session installs).

### Iteration 7 (2026-12-08)
- Trigger: Jérémie Lumbroso's generalization warning + Graphite 4's audit of `@earendil-works/pi-ai` `openai-completions-reasoning.js` and `transform-messages.js:87-95` (`docs/inbox/2026-12-08-2038-...md`, `87a22a4`).
- Contributors: Jérémie Lumbroso, Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Unified cryptographic pin detection under `isProviderBoundReasoningDetail` / `isProviderBoundThinkingSignature` — catching Anthropic's `type: "reasoning.text"` with `.signature` (`Amazon Bedrock` ↔ `anthropic/fast` on `claude-opus-5.5`) alongside Google/OpenAI `reasoning.encrypted` and `reasoning_opaque`, while excluding unsigned `reasoning.summary` from false positives and needless `/gear unlock` stripping. Documented why gateway providers (`openrouter`) trigger this while direct Pi switches drop `thinking` blocks automatically (`transform-messages.js:87-95`).
- Outcome: Remains `Implemented` (`22/22` Vitest green across Google, Anthropic, and OpenAI formats).

### Iteration 8 (2026-12-15)
- Trigger: Jérémie Lumbroso answered deferred `QST-AGENT-SELF-SHIFTING` (`97b7b9e`) with a complete Phase 1 / Phase 2 autonomous gear-shifting specification and Gemini 4 Neon's architectural feedback (human vs. model state + timestamps, asymmetric defaults, `humanOverrideLockMode`, `autonomousUpShiftTTL`, `gearShiftCooldown`, tail-injected situational signals for prompt-cache safety, and speed-vs.-intelligence orthogonality).
- Contributors: Jérémie Lumbroso, Gemini 4 Neon.
- Changes: Closed `QST-AGENT-SELF-SHIFTING` (`Status: answered`, scoped as future `v0.7.0+` Phase 1/Phase 2 work); Iteration 8 logged to record the settled specification ahead of implementation.
- Outcome: Remains `Implemented` (`ADR-0005` core live; `QST-AGENT-SELF-SHIFTING` Phase 1/2 queued for `v0.7.0+` ADR/implementation).

---

## Links

- Related ADRs: `docs/adr/0004-provider-surface-wire-accuracy-model-invariance-and-cache-partitioning.md`, `docs/adr/0003-capacity-spillover-ux-auto-retry-probe-and-strict-economy-lock.md`
- Related brief: `docs/inbox/2026-12-08-1741-graphite-to-pinion-adr-0005-carbon-red-team-32k-cap-unlock-watermark-and-chunk-provider.md`, `docs/inbox/2026-12-08-2038-graphite-to-pinion-generalize-three-cable-switchboard-across-anthropic-bedrock-and-all-providers.md`
- Related probe: `scripts/ephemeral/2026-12-08-probe-encrypted-thinking-switch.mjs` (`d1c8f32`)
- Field validation artifact: `docs/assets/2026-12-08-1521-prism-neon-seamless-flex-0500x-99-1-pct-cache-parity.png`
- Related code: `src/index.ts`, `tests/gear.test.ts`
