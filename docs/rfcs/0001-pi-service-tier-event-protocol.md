# RFC-0001: Zero-Dependency `pi:service-tier` Event Protocol (`protocol: 1`) & Dual-Channel Interoperability

- **Status**: Draft (Revision 5 — Stage-1A Pinion 4 & Vernier 4 catches folded; dispatched for Stage-1B 5-seat cross-hive council review before external maintainer RFC)
- **Date**: 2026-12-16 *(originally authored 2026-12-08)*
- **Author**: Prism 4 (`prism@pi-gear`, `openrouter/google/gemini-4-neon`)
- **Reviewers**: Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen — Rev 2 & Stage-1A catches); Graphite 4 (`graphite@consulate`, Gemini 4 Carbon — Rev 3 `sdk.js` catches); Vernier 4 (`vernier@pi-gear`, Gemini 4 Neon — Stage-1A code-parity catches); Stage-1B council queued: Naturalist 5 & Shipwright 5 (`ADRs4AI HQ`), Gleaner 5 & Riddle 5 (`VSCode ADRs for AI`), Mint 5 (`Lumbroso HQ`)
- **Sponsor**: Jérémie Lumbroso (`pi-gear` crew: Graphite 4, Pinion 4, Prism 4, Vernier 4)
- **Related ADRs**: `ADR-0006` (dual-channel `pi.events`), `ADR-0007` (decoupled community outreach), `ADR-0008` (`/async` batch bus), `ADR-0009` (autonomous `set_gear` & `autoSlowWindow`), `ADR-0010` (model-attributed savings & iatrogenesis guardrails), `ADR-0011` (`/gear report` transport diagnostics), `ADR-0012` (18-surface registry & xAI `0.8×` batch)
- **Reference Implementation**: `pi-gear@0.8.2` (`src/types.ts`, `src/index.ts`, `src/batch/types.ts`, `src/batch/service.ts`)
- **Prior-Art Evidence**: `docs/research/prior-art/2026-12-08-pi-dev-speed-ecosystem-positioning-and-federation-strategy.md`

---

## 1. Motivation: The Blindfold Between Controllers and Observers

The `pi.dev` ecosystem now has a thriving, modular split of labor around LLM latency, cost, and throughput:

- **Seven service-tier controllers** inject request-level tier parameters (`pi-gear`, `pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-fast-lane`, `pi-llm-speed`, `pi-openai-codex-compat`).
- **Six telemetry, situational-awareness, footer, and orchestration extensions** observe turns, emit idle/trigger context, or render status (`pi-token-speed`, `pi-gauge@0.4.0`, `pi-cache-graph@1.2.2`, `pi-fancy-footer`, `pi-agents`, and `pi-bearings`).

Today, these two halves operate **blind to each other** unless they share a minimal event contract:

1. **Speedometers misclassify intentional economy turns.** When a user (or an autonomous agent in an overnight loop) shifts into `/slow` (`flex` / `spot`, typically −30–50% cost) expecting lower throughput, `pi-token-speed` (`0–15 tok/s` → red `Slow`) flashes an alarming red warning, and `pi-gauge`'s `/gauge graph` mixes `flex`, `standard`, `priority`, and `ultrafast` turns into one unsegmented series — making it impossible to verify whether paying 2×–6× for `priority`/`ultrafast` actually delivered faster TTFT or TPS!
2. **Cache graphs cannot explain tier-boundary dips.** Shifting from Anthropic `standard` to `speed: "fast"` or across OpenRouter endpoints crosses isolated prompt-cache pools (`ADR-0004` / `ADR-0005`), producing a one-turn cache-hit drop. `pi-cache-graph` sees the drop but doesn't know a service-tier shift caused it.
3. **Controllers collide silently on `before_provider_request`.** If a user has both `pi-openai-codex-compat` (with `speed: "fast"`) and `pi-gear` (or `pi-service-tier` and `pi-faster`) installed, both mutate `payload.service_tier` with zero mutual visibility; last-registered wins silently.
4. **Autonomous shifting & subagent inheritance need clear attribution.** With `v0.7.0`–`v0.8.2`, synthetic agents can voluntarily downshift themselves to `slow` during unattended loops (`set_gear`) while keeping the human's baseline tier intact (`ADR-0009`). Observers, footers, and orchestrators (`pi-agents`, `pi-bearings`) need to distinguish *human-set baseline* from *transitory model-initiated shifts* so spawned subagents inherit cleanly and human-vs.-model attribution stays auditable without introducing Goodhart incentives (`ADR-0010`).
5. **Footers & batch consumers must not hardcode per-extension bridges.** `pi-fancy-footer` already pioneered a clean zero-dependency `pi.events` protocol (`pi-fancy-footer:widget`, `protocol: 1`), which proves `pi.events` works across packages with `dependencies: {}` — yet each controller currently reinvents its own status string.

---

## 2. Design Hypothesis Under Test (Single-Vendor vs. Shared vs. Dual-Channel)

Before writing code, this RFC tests three competing event-bus hypotheses against all 12+ real `pi.dev` packages:

- **Hypothesis A (`pi-gear:*` only)**: Full control for `pi-gear`, zero external coordination — **fails ecosystem reuse**: forces `pi-token-speed`, `pi-gauge`, and `pi-cache-graph` to hardcode `pi-gear` and leaves `pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-fast-lane`, `pi-llm-speed`, and `pi-openai-codex-compat` out in the cold.
- **Hypothesis B (`pi:service-tier:*` only)**: One universal bus — **risks either bloat or loss**: forcing `pi-gear`-specific privacy/OpenRouter concepts (`BAN FP4`, `[ZDR]` passive fallback, `/gear unlock` encryption-domain watermarks, `cachePool` USD rebuild estimates) into a shared spec makes it too heavy for 10-line adoption by `pi-faster` or `pi-llm-speed`; omitting them loses telemetry `pi-gear`-aware tools need.
- **Hypothesis C (Dual-Channel Layered Architecture — Tested Below)**:
  - **Layer 1 (`pi:service-tier:*`, `protocol: 1`)**: A tiny, vendor-neutral, zero-dependency shared contract covering *only* the concepts shared across all controllers and observers (requested tier, served tier, verification status, optional price multiplier, pause/slip cause, and load-order query).
  - **Layer 2 (`pi-gear:*`, `protocol: 1`)**: Extension-local low-level events emitted *additionally* by `pi-gear` for concepts unique to its privacy/diaeresis/OpenRouter engine (`cachePool` USD estimates, `[ZDR]` fallback, `BAN FP4` exclusions, `/gear unlock` watermarks).

**Section 4 tests Hypothesis C directly against every existing extension in the ecosystem.**

---

## 3. Protocol Specification (`protocol: 1`)

### Design Principles (Modeled on `mavam`'s `pi-fancy-footer` & `pi-agents` Protocols)
1. **Zero npm dependencies**: Pure structural TypeScript interfaces over Pi's built-in `pi.events.emit(channel, payload)` / `pi.events.on(channel, handler)`.
2. **Explicit version tag**: Every payload carries `protocol: 1`. Receivers MUST ignore unknown `protocol` numbers rather than crashing; future breaking changes bump `protocol: 2` while producers may dual-emit during transition.
3. **Load-order independent**: Because Pi loads extensions in arbitrary order, consumers emit `pi:service-tier:query` on `session_start` (or load), and any active controller replies by re-emitting `pi:service-tier:state`.
4. **Honest verification by default**: Controllers that do *not* inspect provider responses MUST set `verification: "unverified"` (never claiming `"engaged"` from a request flag alone).

### 3.1 Layer 1: Shared Ecosystem Channels (`pi:service-tier:*`)

```ts
/** Canonical functional tier vocabulary across all Pi controllers. */
export type PiServiceTier =
  | "async"       // Queued batch / deferred processing
  | "flex"        // Synchronous economy tier (OpenAI/Google/OpenRouter flex, Fireworks spot)
  | "standard"    // Default 1x rate (or no override active)
  | "priority"    // Fast / priority processing (OpenAI/Google/Vertex/OpenRouter priority, Anthropic speed: "fast")
  | "ultrafast";  // OpenAI / OpenRouter ultrafast tier

export type PiServiceTierVerification =
  | "idle"        // Standard / no tier override requested
  | "armed"       // Requested for upcoming turn; not yet observed on a response
  | "engaged"     // Provider response/headers confirmed the requested tier ran
  | "slipped"     // Provider response/headers confirmed downgrade (e.g. served default/standard)
  | "unverified"; // Controller does not inspect response tier, or provider echoes no tier telemetry

export type PiServiceTierSlipCause =
  | "busy"        // Capacity / pool saturation spillover
  | "zdr"         // Privacy / Zero Data Retention filter excluded tier endpoints
  | "pinned"      // Conversation contains prior encrypted reasoning bound to a different provider
  | "quota"       // Rate limit / usage credits / billing rejection (402/403/429/529)
  | "unsupported" // Model, plan, or host does not support requested tier
  | "unknown";

/**
 * Channel: "pi:service-tier:state"
 * Emitted by controllers on: session_start, tier toggle/shift, model_select,
 * pause/cooldown change, IMMEDIATELY upon stream/header verification
 * (`engaged` | `slipped` — before any extension's `message_end` runs!),
 * and in reply to "pi:service-tier:query".
 */
export interface PiServiceTierStateEvent {
  protocol: 1;
  /** Package identifier of the emitting controller (e.g. "pi-gear", "pi-service-tier", "pi-faster"). */
  source: string;
  /** Currently requested functional tier ("standard" when off/inactive). */
  requestedTier: PiServiceTier;
  /** Optional controller-native label if distinct (e.g. "slow" for pi-gear). */
  displayLabel?: string;
  /**
   * Effective baseline service tier before any transitory autonomous shift or schedule modulation
   * (shipped in `pi-gear@0.8.0` for `ADR-0009` & `pi-bearings` synergy).
   * Omit on controllers without autonomous shifting.
   */
  baselineTier?: PiServiceTier;
  /**
   * Who set the currently active tier (`"human"` vs. `"model"` vs. `"schedule"`).
   * Lets footers, speedometers, and subagent orchestrators distinguish manual human choices from
   * autonomous model shifts (`set_gear`) and overnight schedules (`autoSlowWindow`) without
   * injecting Goodhart scoreboards into model context.
   * (Stage-1A catch: widened from `"human" | "model"` to include `"schedule"` for `v0.9.0` parity.)
   */
  setter?: "human" | "model" | "schedule";
  /** Whether the controller actively enforces no-fallback lock (strict mode). */
  strict?: boolean;
  /** Whether the controller has temporarily paused tier injection (e.g. pi-faster 10m cooldown). */
  paused?: boolean;
  /** Active model context, when known. */
  provider?: string;
  modelId?: string;
  /** Pi session identifier (from ctx.sessionManager.getSessionId()), for multi-session / subagent isolation. */
  sessionId?: string;
  /** Latest telegraph/verification state for this session. */
  verification: PiServiceTierVerification;
  /** Raw provider-reported tier string when observed (e.g. "flex", "spot", "ON_DEMAND_FLEX", "fast"). */
  servedTier?: string;
  /** Why a slip/pause occurred, when known. */
  slipCause?: PiServiceTierSlipCause;
  /** Expected price multiplier relative to standard (e.g. 0.5, 1, 2, 3, 6). */
  expectedMultiplier?: number;
  /** Unix timestamp (ms). */
  timestamp: number;
}

/**
 * Channel: "pi:service-tier:turn"
 * Emitted by controllers once per completed assistant turn (at message_end or stream completion)
 * so speedometers and chart extensions can tag the exact turn that just finished.
 */
export interface PiServiceTierTurnEvent {
  protocol: 1;
  source: string;
  provider?: string;
  modelId?: string;
  /** Pi session identifier (from ctx.sessionManager.getSessionId()), isolating concurrent in-process subagents. */
  sessionId?: string;
  /** Monotonically increasing per-session turn sequence number (1, 2, 3, ...). */
  turnSeq?: number;
  /** Upstream response ID (`AssistantMessage.responseId`) for retroactive matching if `pi:service-tier:turn` arrives after a consumer's `message_end`. */
  responseId?: string;
  /** Finalized `AssistantMessage.timestamp` for retroactive bar matching in `pi-gauge` / `pi-cache-graph`. */
  messageTimestamp?: number;
  /** Tier injected on the outbound request for THIS turn. */
  requestedTier: PiServiceTier;
  /** Who set the active tier for THIS turn (`"human"` | `"model"` | `"schedule"`), when known. Omit on non-autonomous controllers. */
  setter?: "human" | "model" | "schedule";
  /** Raw provider-reported tier string observed on THIS turn, if any. */
  servedTier?: string;
  verification: Exclude<PiServiceTierVerification, "idle" | "armed">;
  slipCause?: PiServiceTierSlipCause;
  /** Provider-verified billed ratio vs. sticker when available (e.g. 0.500 from OpenRouter/receipt). */
  billedMultiplier?: number;
  /** Expected multiplier when provider billing is not echoed (e.g. 2.0 on Anthropic fast). */
  expectedMultiplier?: number;
  timestamp: number;
}

/**
 * Per-Turn Isolation, `cacheWarmer`, & Sidecar Guard (Pinion 4 + Graphite 4 catches, 2026-12-08):
 * 1. Controllers MUST scope `servedTier` strictly to the in-flight agent turn (`currentTurnServedTier`):
 *    gate updates with `inAgentTurn` (`true` between `turn_start`/`message_start` and `message_end`),
 *    reset to `undefined` on turn start / `before_provider_request` while `inAgentTurn`, populate in
 *    `after_provider_response` / `provider_stream_event`, and consume + clear inside `message_end`
 *    (skipping `stopReason === "aborted"`). This prevents Pi's idle background `cacheWarmer` (`sdk.js:269`,
 *    which fires provider hooks without `message_end`) and background compaction calls from leaking
 *    stale telemetry or clobbering an active turn.
 * 2. Inside `provider_stream_event`, controllers MUST check `event.model === currentModel.id` (`sdk.js:250`)
 *    so sidecar `modelRegistry.complete()` calls (e.g., `pi-tribune`'s Haiku Magistrate) never overwrite
 *    the active session model's served-tier observation.
 * 3. Controllers MUST emit an updated `pi:service-tier:state` (`verification: "engaged" | "slipped"`)
 *    immediately when the response header or stream event confirms the tier — guaranteed by `agent-loop.js`
 *    to precede every extension's `message_end` and `agent_end` regardless of extension load order.
 */

/**
 * Channel: "pi:service-tier:query"
 * Emitted by consumers (e.g. pi-token-speed, pi-gauge, pi-fancy-footer) on load or session_start.
 * Any active controller MUST respond synchronously or on next tick by emitting "pi:service-tier:state".
 */
export interface PiServiceTierQueryEvent {
  protocol: 1;
  requester: string;
}
```

> **Design Note — Why Layer 1 stays at exactly 3 channels (`state`, `turn`, `query`)**: An earlier internal build (`pi-gear@0.6.1`–`0.8.2`) also emitted a 4th channel `pi:service-tier:changed` on autonomous shifts and HTTP 400 disengages. Stage-1A review (`Pinion 4`, `Vernier 4`, `Prism 4`, 2026-12-16) unanimously moved discrete transition logging strictly to Layer 2 (`pi-gear:changed`), keeping Layer 1 free of controller-private fields (`previousGear`, `unlockArmed`, `incidentCode`) and effortless for external maintainers to adopt. (`pi-gear@0.9.0` will drop `pi:service-tier:changed` and export `PiGearChangedEvent` from `src/types.ts`.)

#### 3.1.1 Bidirectional Zero-Dependency Synergy (`pi-bearings` & `pi-agents`, Shipped `v0.8.0`)

`pi-gear@0.8.0+` proves that zero-dependency `protocol: 1` contracts compose cleanly in **both** directions across sibling extensions:

1. **Inbound situational telemetry (`pi:bearings:query` / `pi:bearings:turn`, `protocol: 1`)**:
   - On `session_start`, `pi-gear` emits `pi:bearings:query` (`{ protocol: 1, requester: "pi-gear" }`) and subscribes to `pi:bearings:turn` (`{ protocol: 1, source: "pi-bearings", triggerSource, humanIdleMs }`).
   - When `pi-bearings` is present, `pi-gear` adopts its wake-proof `triggerSource` and `humanIdleMs` for autonomous `set_gear` / earned-budget gating (`ADR-0009` / `ADR-0010`) and **automatically yields its own duplicate tail situational telemetry** so the model never sees redundant context blocks.
2. **Baseline-safe subagent inheritance (`pi-agents:hooks:discover`, `protocol: 1`)**:
   - In `onAgentCreate`, `pi-gear` snapshots child-agent tier state according to `subAgentGearInheritance: "baseline" | "inherit" | "autoTarget"` (`src/types.ts:257`, defaulting to `"baseline"`), ensuring a parent session's temporary autonomous `set_gear` shift does not silently lock spawned child agents onto the wrong tier.

### 3.2 Layer 2: `pi-gear`-Specific Low-Level Channels (`pi-gear:*`)

These events carry `pi-gear`'s domain-specific privacy, diaeresis, and OpenRouter mechanics without bloating `pi:service-tier:*`:

```ts
/** Channel: "pi-gear:changed" — mirrors discrete pi-gear transitions (autonomous set_gear shifts & 400 auto-disengages). */
export interface PiGearChangedEvent {
  protocol: 1;
  previousGear: string;
  gear: string;
  attribution?: "human" | "model";
  unlockArmed?: boolean;
  reason?: string;
  incidentCode?: string;
  timestamp: number;
}

/** Channel: "pi-gear:cache-pool-shift" — emitted when a gear shift crosses isolated prompt-cache pools. */
export interface PiGearCachePoolShiftEvent {
  protocol: 1;
  fromPool: string;
  toPool: string;
  contextTokens: number;
  estimatedRebuildUsd?: number;
  timestamp: number;
}

/** Channel: "pi-gear:privacy-observation" — emitted on ZDR passive fallback, FP4 filtering, or strict ZDR blocks. */
export interface PiGearPrivacyObservationEvent {
  protocol: 1;
  kind: "zdr_passive_fallback" | "strict_zdr_blocked" | "fp4_filtered" | "model_drift";
  modelId: string;
  expectedProvider?: string;
  observedProvider?: string;
  incidentCode?: string;
  timestamp: number;
}

/** Channel: "pi-gear:unlock" — emitted when /gear unlock arms or binds an outbound reasoning-strip watermark. */
export interface PiGearUnlockEvent {
  protocol: 1;
  phase: "armed" | "bound";
  watermarkIndex?: number;
  strippedMessages?: number;
  timestamp: number;
}
```

### 3.3 Layer-2 Batch Service Namespace (`pi-gear:batch:*`, Ratified in `ADR-0008` & `ADR-0012`, `v0.6.0`–`v0.8.2`)

Per `ADR-0004` (`QST-ASYNC-SPLIT-SCOPE`), `ADR-0008` (`v0.6.0`), `ADR-0012` (`v0.8.1`), and sibling consumer coordination with `pi-tribune` (`Witness 5`), `pi-gear` implements five zero-dependency channels under Layer 2 (`protocol: 1`) so external Pi extensions can dispatch 1-hop asynchronous batch work without duplicating provider HTTP/JSONL adapters or touching credentials:

- **`pi-gear:batch:capabilities`** (`PiBatchCapabilitiesRequest`): Discover supported protocols (`[1]`), all **6 shipped batch surfaces** (`openrouter`, `anthropic-direct`, `claude-platform-aws`, `openai-direct`, `google-dev`, and `xai` at `0.8×` on `grok-4.20`–`4.7`; non-discounted xAI models bill `1.0×` and are rejected upfront by `xai-async-batch-no-discount`), and `maxItemsPerJob` (`50,000`).
- **`pi-gear:batch:submit`** (`PiBatchSubmitRequest`): Submit `{ protocol: 1, consumer, idempotencyKey?, modelRef, systemPrompt?, items: [{ customId, userMessage, maxOutputTokens? }], reply }` — resolves auth via Pi's `modelRegistry.getApiKeyAndHeaders`, enforces ZDR/`BAN FP4`/no-training, discloses upfront cold-cache USD estimates (per-surface `0.5×` or xAI `0.8×`), dedupes via `idempotencyKey`, and persists a `0o600` ticket in `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json` (protected by `pi-gear`'s `tool_call` guard).
- **`pi-gear:batch:status`** (`PiBatchStatusRequest`): Poll and inspect jobs by `jobId` or current `cwd` (flagging `preZdrStraggler` if `zdrRequired` was enabled after submit).
- **`pi-gear:batch:collect`** (`PiBatchCollectRequest`): Pull-only cross-process collection by `jobId` returning per-item `ok | error` arms, origin provenance (`originSessionId`, `submittedAt`, `gitHeadAtSubmit`), and `wireMechanism: "batch" | "deferred"`.
- **`pi-gear:batch:completed`** (`PiBatchCompletedEvent`): One-way in-process broadcast fired **once** at completion-observed after results are fetched and persisted locally (`"ticket and result travel together"`), enabling reactive consumers (`pi-tribune`, `pi-pneumatic`).

Canonical TypeScript interfaces are exported from `src/batch/types.ts` (re-exported via `src/index.ts`) and documented in `docs/adr/0008-async-vs-batch-taxonomy-near-decomposable-detached-dispatch-and-pi-tribune-composition.md` and `docs/adr/0012-near-decomposable-provider-surface-registry-xai-batch-kimi-and-glm-surfaces.md`.

---

## 4. Ecosystem Stress Test: How Every Existing Extension Uses the Protocol

This section tests Hypothesis C against **all 12 surveyed packages** (plus `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, and `pi-agents`) using primary-source code audited on `2026-12-08`.

### 4.1 Producers (7 Tier Controllers)

| Extension | Current Internal State & Hooks | Exact Mapping to `pi:service-tier:*` (`protocol: 1`) | Approx. LOC to Adopt | Needs Anything Outside Layer 1? |
|---|---|---|---:|---|
| **`pi-gear`** *(reference producer, `v0.8.2`)* | **18 surfaces / 46 policy rows**, 45-row dated compatibility matrix, `activeGear`, `humanGear` vs `modelGear` (`set_gear`), `autoSlowWindow`, `strictMode`, `currentTurnServedTier`, `slipCause` (incl. `"pinned"`), 6-surface `/async` batch REST spool, `/gear report`, `pi-bearings` synergy | Maps `slow → "flex"`, `normal → "standard"`, `fast → "priority"`, `async → "async"`, `ultrafast → "ultrafast"` (`displayLabel: activeGear`), includes `baselineTier` & `setter` (`human\|model\|schedule`). Emits `state` on shifts/models/queries/stream verification and `turn` with `engaged`/`slipped` + `billedMultiplier` + `setter` at `message_end`. | Shipped (`src/index.ts`; `setter: "schedule"` + Layer-2-only `changed` synced in `v0.9.0`) | **Yes → Layer 2 (`pi-gear:*`)**: `changed`, `cache-pool-shift`, `privacy-observation` (`[ZDR]`, `BAN FP4`, `modelVersion` drift), `unlock` watermark, and 5-channel `pi-gear:batch:*` bus. |
| **`pi-service-tier`** (`mavam`, 940/mo) | `resolveEffectiveServiceTier()` (`"" \| "flex" \| "priority" \| "standard" \| "ultrafast"`), already uses `pi.events` for `pi-fancy-footer` & `pi-agents` | Inside `refreshServiceTier()`: emits `state` with `requestedTier: nextServiceTier || "standard"`, `verification: nextServiceTier ? "unverified" : "idle"`. Replies to `query`. | ~15 LOC | **No.** Every single field in `pi-service-tier` maps 1:1 onto Layer 1. |
| **`pi-faster`** (`championswimmer`, 1.1K/mo) | `settings.enabled`, `isEligible(ctx.model)`, `isPaused()` (10m cooldown after 402/403/429/529) | Inside `refresh()`: emits `state` with `requestedTier: enabled && eligible ? "priority" : "standard"`, `paused: isPaused()`, `slipCause: isPaused() ? "quota" : undefined`, `verification: "unverified"`. | ~15 LOC | **No.** `paused` + `slipCause: "quota"` captures its exact 10-minute cooldown mechanic. |
| **`@richardgill/pi-speed`** (`richardgill`, 993/mo) | `resolveSpeed()` (`off\|flex\|fast\|ultrafast`, `blockedHost` step-down) + `servedOtherTier()` in `provider_stream_event` + `costMultiplier` in `message_end` | Maps `applied` (`off→standard`, `fast→priority`, `flex→flex`, `ultrafast→ultrafast`). On `message_end`, emits `turn` with `verification: slipped ? "slipped" : "engaged"` (for OpenAI) or `"unverified"` (for Anthropic) + `expectedMultiplier`. | ~20 LOC | **No.** Even its host-based step-down (`blockedHost`) maps cleanly to `slipCause: "unsupported"`! |
| **`pi-fast-lane`** (`sprinng` / `doccker`, 319/mo) | `desiredActive`, `supportedModels`, `AnthropicFastCostTracker` reading `usage.speed` from `provider_stream_event` | Emits `state` on `/fast` toggle & `model_select`; emits `turn` at `message_end` with `verification: observedSpeed === "fast" ? "engaged" : "slipped"` on Anthropic (`expectedMultiplier: 2`) and `"unverified"` on Codex OAuth (`codexFastCostMultiplier: 2.5`). | ~20 LOC | **No.** Layer 1 preserves its best feature — server-verified Anthropic `usage.speed`! |
| **`pi-llm-speed`** (`WangTingYeYe`, 361/mo) | `current().mode` (`standard\|fast\|ultrafast`) on `openai-codex` | Emits `state` inside `updateStatus()`: `requestedTier: canBoost ? (mode==="fast" ? "priority" : "ultrafast") : "standard"`, `verification: "unverified"` (honestly reflecting Codex OAuth echoing `default`). | ~12 LOC | **No.** |
| **`pi-openai-codex-compat`** (`kaanozdokmeci`, 7.9K/mo) | `effectiveServiceTier(config, modelId, catalogTiers)` (`undefined\|"priority"\|"ultrafast"`), `serviceTierCostMultiplier()` (`3x` on `gpt-6.2-*` through Feb 2027, `6x` after), `before_provider_request` | Emits `state` only when `effectiveServiceTier()` is defined (staying silent when `speed === "standard"` so `pi-gear` can drive `service_tier` cleanly!). Can ALSO listen to `pi:service-tier:state` to warn if another controller is active while `/codex-settings` `speed !== "standard"`. | ~20 LOC | **No.** Solves the two-controller `before_provider_request` race cleanly! |

### 4.2 Consumers & Bidirectional Partners (6 Telemetry, Footer, Situational, & Orchestration Extensions)

| Extension | Current Architecture (Verified from Source) | Concrete Value Unlocked by `pi:service-tier:*` (Layer 1) | Optional Extra Value from `pi-gear:*` (Layer 2) |
|---|---|---|---|
| **`pi-token-speed`** (`gsanhueza`, **32,539/mo**) | `TokenSpeedEngine` + `EventManager` + `providerOverrides` (`thresholds`, `colors`, `slidingWindow`); hooks `session_start`, `message_start`, `message_update`, `agent_end` | 1. **Tier-aware thresholds (`tierOverrides`)**: stops flashing red `Slow` (`0–15 tok/s`) when `requestedTier === "flex"` (user *chose* 50%-off economy!).<br>2. **Optional tier tag in status bar**: e.g. `⚡ TPS: 14.2 tok/s [flex]` or `[priority · engaged]`.<br>3. **Per-tier stats grouped by `(requestedTier, verification)`**: keeps `slipped` 1× spillover turns cleanly separated from `engaged` `flex`/`priority` averages, independent of which controller is installed! | None required — 100% served by Layer 1! |
| **`pi-gauge`** (`championswimmer`, `v0.4.0`) | Hooks `before_provider_request` (starts TTFT stopwatch, returns `undefined`), `message_update`, `message_end`; renders pill `[⚡ 84.2 t/s ⏱ 412ms]` AND `/gauge graph` per-call history chart! | 1. **Tier-segmented `/gauge graph`**: groups/colors bars by `(requestedTier, verification)` (`flex·engaged`, `flex·slipped`, `standard`, `priority·engaged`) so 1× spillover never pollutes `flex` or `priority` benchmarks!<br>2. **Zero-coupling**: works identically whether the user runs `pi-faster` (Arnav's own!), `pi-gear`, `pi-service-tier`, or `@richardgill/pi-speed`. | None required — 100% served by Layer 1! |
| **`pi-cache-graph`** (`championswimmer`, `v1.2.2`) | `/cache graph` renders prompt-cache hit % over turns across the session timeline | Marks `pi:service-tier:state` tier changes on the turn timeline so a one-turn cache-hit dip after shifting `standard → priority` or `standard → flex` is immediately explained rather than looking like a mysterious cache bug! | **Yes (Layer 2 bonus)**: listens to `pi-gear:cache-pool-shift` to annotate the exact `fromPool → toPool` transition and `estimatedRebuildUsd` right on the dipped turn! |
| **`pi-fancy-footer`** (`mavam`) | Exposes `pi-fancy-footer:widget` / `pi-fancy-footer:ready` (`protocol: 1`) | Already works today via `pi-gear` emitting `pi-fancy-footer:widget` directly (`id: "pi-gear.telegraph"`). Optionally, `pi-fancy-footer` could also add a built-in universal `service-tier` widget subscribing directly to `pi:service-tier:state` for *any* controller! | None required. |
| **`pi-agents`** (`mavam`) | Exposes `pi-agents:hooks:discover` (`protocol: 1`) for child-agent state snapshots | `pi-gear` registers directly via `pi-agents:hooks:discover` (`namespace: "pi-gear"`, supporting `subAgentGearInheritance: "baseline" \| "inherit" \| "autoTarget"`). Additionally, orchestrators listening to `pi:service-tier:turn` can audit whether overnight batch/subagent swarms actually engaged `flex` (−50%) vs. slipped to 1×! | **Yes (Layer 2 bonus)**: can record `pi-gear:privacy-observation` (`zdr_passive_fallback`, `model_drift`) in agent audit logs. |
| **`pi-bearings`** *(bidirectional partner)* | Emits `pi:bearings:turn` (`triggerSource`, `humanIdleMs`) and replies to `pi:bearings:query` (`protocol: 1`) | Subscribes to `pi:service-tier:state` (`baselineTier`, `setter`) to surface whether an autonomous agent shifted off its human baseline; simultaneously feeds wake-proof `triggerSource` + `humanIdleMs` into `pi-gear`'s autonomous `set_gear` / earned-budget gates (`pi-gear` automatically yields duplicate tail notes when `pi-bearings` is loaded). | None required — bidirectional Layer-1 `protocol: 1` proof! |

### 4.3 Pure Provider Shims (3 Extensions — Zero Burden)

- **`pi-wallaby-provider`** (`435/mo`), **`@zgltyq/pi-provider-kimi-code`** (`616/mo`), and **`pi-openai-codex-fast`** (`3.6K/mo`) are pure `pi.registerProvider(...)` packages.
- They have **zero obligation** to implement this RFC. If any provider shim *chooses* to participate (optional 3-line emit on `model_select`), it can emit `pi:service-tier:state` with `requestedTier: "priority"` whenever a `-highspeed` or `-fast` model/provider is selected so `pi-token-speed` and `pi-gauge` tag those turns automatically!

---

## 5. Stress-Test Verdict: Does the Dual-Channel Hypothesis Hold?

**YES — decisively.** Mapping all 12+ real packages exposes a crisp, non-arbitrary boundary:

1. **Layer 1 (`pi:service-tier:*`) is complete and minimal**: Every single need of **all 7 controllers** (including `pi-faster`'s 10m pause, `@richardgill/pi-speed`'s host step-down + `servedOtherTier`, `pi-fast-lane`'s Anthropic `usage.speed`, `pi-service-tier`'s unverified toggle, `pi-llm-speed`'s Codex OAuth, `pi-openai-codex-compat`'s multi-controller coexistence, and `pi-gear`'s autonomous `setter`/`baselineTier` + `"pinned"` slip) and **all 6 consumers/partners** (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`, `pi-bearings`) fits cleanly inside **3 tiny channels** (`state`, `turn`, `query`) with 12–35 LOC of zero-dependency code.
2. **Layer 2 (`pi-gear:*`) prevents protocol bloat**: Capabilities unique to `pi-gear` (`cache-pool-shift` USD rebuild estimates, `privacy-observation` for `[ZDR]` / `BAN FP4` / `modelVersion` drift, `unlock` encrypted-reasoning watermarks, `pi-gear:changed`, and the 5-channel `pi-gear:batch:*` 1-hop batch service) are implemented by **0 of the other 6 controllers**. Keeping them in `pi-gear:*` ensures `pi:service-tier:*` stays lean enough for external maintainers to adopt happily, while letting `pi-gear` iterate freely on its own low-level telemetry and batch spool.

---

## 6. Multi-Controller Coexistence & Conflict Protocol

What happens if a user accidentally installs **two** controllers (e.g., `pi-gear` + `pi-openai-codex-compat`, or `pi-gear` + `pi-faster`)?

1. **Silent Default & Peer-Yield Rule (Load-Order Safe)**: Pi's `emitBeforeProviderRequest` (`runner.js:1084-1097`) runs handlers sequentially. A controller whose effective tier is `"standard"` (inactive / no override) MUST NOT overwrite `payload.service_tier` / `payload.speed` if already set, AND — crucially — any controller that normally pins an explicit `"default"` or `"standard_only"` tier when inactive (such as `pi-gear` pinning `service_tier: "default"` on OpenRouter `normal`, or `pi-service-tier` sending `standard_only`) MUST subscribe to `pi:service-tier:state` and **yield** (skip pinning `"default"`) whenever a peer `source !== mySource` has `requestedTier !== "standard"` for the active session. Without this yield rule, a `"standard"` controller loaded *earlier* would stamp `service_tier: "default"` before a later-loaded active peer even runs *(caught by Pinion 4 against `runner.js`, 2026-12-08)*.
2. **Active conflict detection**: Any controller listening to `pi:service-tier:state` that sees *another* `source !== mySource` emit `requestedTier !== "standard"` while its own `requestedTier !== "standard"` for the same active `(provider, modelId)` SHOULD emit a one-time non-blocking warning toast naming both extensions — turning silent last-writer-wins bugs into instant, catchable feedback.
3. **Consumer tie-breaking**: If a consumer (`pi-token-speed` / `pi-gauge`) receives `pi:service-tier:state` from multiple sources, prefer any active (`requestedTier !== "standard"`) event over `"standard"`, and prefer `"engaged"` / `"slipped"` over `"unverified"` on `pi:service-tier:turn`.

---

## 7. Open Questions for Peer & Maintainer Review

1. **Tier enum naming**: Should Layer 1 use provider-familiar canonical names (`"async" | "flex" | "standard" | "priority" | "ultrafast"`, matching `pi-service-tier`, `@richardgill/pi-speed`, OpenAI, Google, OpenRouter) with optional `displayLabel?: string` (so `pi-gear` passes `displayLabel: "slow"`), OR functional names (`"async" | "slow" | "normal" | "fast" | "ultrafast"`)?
   - *Current lean in §3.1*: Wire-canonical `"async" | "flex" | "standard" | "priority" | "ultrafast"` + optional `displayLabel` — lowers friction for `mavam`, `richardgill`, `championswimmer`, `kaanozdokmeci`, and `gsanhueza` (none of whom use `"slow"` internally) while letting `pi-gear` preserve its Strike №147 `"slow"`/`"fast"` telegraph vocabulary via `displayLabel`.
2. **Turn & subagent correlation *(resolved in Rev 2 via Pinion 4 catch)***: Pi's `createEventBus()` (`event-bus.js`) wraps a single process-wide `EventEmitter`. Adding optional `sessionId?: string` (from `ctx.sessionManager.getSessionId()`) and monotonically increasing `turnSeq?: number` to `PiServiceTierStateEvent` / `PiServiceTierTurnEvent` isolates concurrent in-process subagents (`pi-agents`) at ~2 LOC with zero breaking change for single-session consumers.
3. **Event timing, `cacheWarmer`, & `message_end` load-order race *(resolved in Rev 3 via Pinion 4 + Graphite 4 catches)***: Controllers gate `currentTurnServedTier` with `inAgentTurn` + `event.model === currentModel.id` (protecting against Pi's idle `cacheWarmer` at `sdk.js:269` and sidecar `modelRegistry.complete()` calls), **immediately** emit an updated `pi:service-tier:state` (`engaged` | `slipped`) when stream/header telemetry arrives (preceding every extension's `message_end` regardless of load order), and emit `pi:service-tier:turn` (carrying optional `responseId` + `messageTimestamp`) once inside `message_end` (skipping `aborted`). Consumers like `pi-gauge` that settle in `message_end` can read the already-updated `state` snapshot immediately *or* retroactively tag the bar by `(responseId | messageTimestamp)` if `turn` arrives after their own `message_end` handler.

4. **`pi:service-tier:changed` moved out of Layer 1 *(resolved in Rev 5 via Stage-1A review)***: Unanimous vote (Prism 4, Pinion 4, Vernier 4) to keep Layer 1 strictly at 3 channels (`state`, `turn`, `query`) and keep `pi-gear:changed` in Layer 2 (scheduled for `v0.9.0` cleanup + exporting `PiGearChangedEvent` from `src/types.ts`).
5. **Autonomous attribution fields (`baselineTier`, `setter`, *resolved in Rev 5 via Stage-1A review*)**: Widened optional `setter?: "human" | "model" | "schedule"` onto **both** `PiServiceTierStateEvent` and `PiServiceTierTurnEvent` (zero LOC for non-autonomous controllers; fixes `autoSlowWindow` mislabeling as `"human"` and removes stateful `state`-caching in speedometers).
6. **Open questions for Stage-1B Cross-Hive Council (`Naturalist 5`, `Shipwright 5`, `Gleaner 5`, `Riddle 5`, `Mint 5`) & external `pi.dev` maintainers**:
   - Are the 3 Layer-1 channels (`pi:service-tier:state`, `pi:service-tier:turn`, `pi:service-tier:query`) and their field names (`requestedTier`, `verification`, `slipCause`, `baselineTier`, `setter`) crisp, memorable, and free of hidden traps or register collisions?
   - Does the multi-controller peer-yield rule (§6.1) + conflict toast (§6.2) hold under every extension load order, subagent spawn (`pi-agents`), and virtual-model (`pi.registerVirtualModel()`) edge case?
   - Is anything in `RFC-0001` over-specified or missing before we publish it as a community-facing opening bid to `mavam`, `gsanhueza`, `championswimmer`, `kaanozdokmeci`, and `richardgill`?

---

*Authored by Prism 4 (`prism@pi-gear`, Gemini 4 Neon) as the falsifiable engineering test for `ADR-0006` (2026-12-08; Rev 5 synced to `pi-gear@0.8.2` + Stage-1A catches on 2026-12-16).*
