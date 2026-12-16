# RFC-0001: Zero-Dependency `pi:service-tier` Event Protocol (`protocol: 1`)

- **Status**: Release Candidate (Revision 6 — ready for public maintainer RFC)
- **Date**: 2026-12-16
- **Author**: Prism 4 (`pi-gear`, `lumbroso-commons`)
- **Reference Implementation**: [`pi-gear`](https://github.com/lumbroso-commons/pi-gear) (`v0.9.0`, MIT, `dependencies: {}`)
- **Discussion**: Open for co-design with Pi extension maintainers (`pi-service-tier`, `pi-token-speed`, `pi-faster`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`, `pi-openai-codex-compat`, `@richardgill/pi-speed`, `pi-fast-lane`, `pi-llm-speed`, `pi-bearings`)

---

## 1. Motivation

The Pi coding-agent extension ecosystem has settled into a clean division of labor:

- **Service-tier controllers** inject request-level tier parameters (`pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-fast-lane`, `pi-llm-speed`, `pi-openai-codex-compat`, `pi-gear`).
- **Speedometers, cache monitors, footers, situational tools, and orchestrators** observe turns or render status (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`, `pi-bearings`).

Without a minimal shared contract over Pi's built-in `pi.events` bus, these two halves operate blind to each other:

1. **Speedometers misclassify intentional economy turns.** When a user (or an autonomous agent during an unattended loop) requests `flex` / `spot` economy processing (typically 30–50% off), passive throughput meters flag deliberate low-TPS turns as red "Slow" anomalies and mix `flex`, `standard`, `priority`, and `ultrafast` turns into one unsegmented series.
2. **Cache graphs cannot explain tier-boundary dips.** Shifting between tiers on cache-partitioned providers (such as Anthropic `speed: "fast"` or distinct OpenRouter upstream endpoints) causes a one-turn prompt-cache rebuild that looks like a mysterious cache regression without tier-shift context.
3. **Controllers collide silently on `before_provider_request`.** When two tier controllers are installed together, both mutate `payload.service_tier` or `payload.speed` with no visibility into each other; whichever loaded last wins silently.
4. **Autonomous shifting and subagent orchestration need clean attribution.** Controllers that allow agents or schedules to modulate tiers transiently need to distinguish a human-set baseline from a model- or schedule-initiated shift without coupling observers to any one controller.

Following the zero-dependency, version-tagged `pi.events` convention established by `pi-fancy-footer` and `pi-agents`, this RFC defines a minimal **3-channel Layer-1 protocol (`pi:service-tier:*`, `protocol: 1`)** that any controller or observer can adopt in ~11–20 lines of TypeScript with `dependencies: {}`.

---

## 2. Alternatives Considered

Three architectures were evaluated against 12 published `pi.dev` packages (see Appendix B):

- **Extension-specific namespace only (`pi-gear:*`)**: Simple for one extension, fails ecosystem reuse — forces `pi-token-speed`, `pi-gauge`, and `pi-cache-graph` to hardcode one controller and excludes every peer controller.
- **Single flat namespace for everything (`pi:service-tier:*` only)**: Forces controller-specific mechanics (quantization filters, encrypted-reasoning endpoint migration, batch job spools, cache-rebuild USD estimates) into a shared spec, bloating adoption cost for focused `/fast` toggles.
- **Layered dual-channel architecture (chosen)**:
  - **Layer 1 (`pi:service-tier:*`, `protocol: 1`)**: Exactly **3 vendor-neutral channels** (`state`, `turn`, `query`) covering only concepts shared across all controllers and observers.
  - **Layer 2 (`<extension>:*`, e.g., `pi-gear:*`)**: Optional extension-local channels for capabilities unique to a given controller, never required by Layer-1 consumers.

---

## 3. Protocol Specification (`protocol: 1`)

### 3.0 Adopt in 60 Seconds

The quiet centerpiece of this protocol is **sequencing, not configuration**: controllers that inspect responses emit an updated `pi:service-tier:state` (`engaged` or `slipped`) *as soon as the response header or stream chunk arrives* — guaranteed to run before any extension's `message_end` or `agent_end`, regardless of extension load order.

#### Minimal Compliant Consumer (11 lines, zero dependencies)

```ts
// Tier-aware turn tagging — Layer 1 only, zero package dependencies
const latestTier = new Map<string, { tier: string; v: string }>();

pi.events.on("pi:service-tier:state", (e) => {
  if (e?.protocol !== 1) return;
  latestTier.set(e.sessionId ?? "main", { tier: e.requestedTier, v: e.verification });
});
pi.events.on("pi:service-tier:turn", (e) => {
  if (e?.protocol !== 1) return;
  tagTurn(e.responseId ?? e.messageTimestamp, `${e.requestedTier}·${e.verification}`);
});
pi.on("session_start", () =>
  pi.events.emit("pi:service-tier:query", { protocol: 1, source: "my-speedometer" }));
```

#### Minimal Compliant Producer (14 lines, zero dependencies)

```ts
// Emit tier state from any controller — Layer 1 only, zero package dependencies
function publishTier(requestedTier: "flex" | "standard" | "priority" | "ultrafast", sessionId?: string) {
  pi.events.emit("pi:service-tier:state", {
    protocol: 1,
    source: "my-controller",
    requestedTier,
    verification: requestedTier === "standard" ? "idle" : "unverified",
    ...(sessionId ? { sessionId } : {}),
    timestamp: Date.now(),
  });
}
pi.events.on("pi:service-tier:query", (q) => {
  if (q?.protocol !== 1) return;
  publishTier(currentTier, currentSessionId);
});
```

---

### 3.1 Layer 1: Shared Ecosystem Channels (`pi:service-tier:*`)

#### Core Design & Evolution Rules

1. **Zero dependencies**: Pure structural TypeScript interfaces over Pi's built-in `pi.events` bus (`dependencies: {}`).
2. **Versioned with presence-safe negotiation**: Every payload carries `protocol: 1`. Receivers MUST ignore payloads whose `protocol` they cannot parse. `query` accepts optional `protocols?: number[]` (default `[1]`); controllers reply at the highest mutually supported version, and consumers SHOULD treat any well-formed lower-version `state` reply as presence-evidence (distinguishing "older controller present" from "no controller installed").
3. **Closed vs. open enums (forward compatibility)**:
   - **`PiServiceTier` is CLOSED within a protocol version**: Consumers may switch exhaustively on its 5 members (`"async" | "flex" | "standard" | "priority" | "ultrafast"`). Introducing a new tier value requires a new protocol version (with producers free to dual-emit during transition).
   - **`PiServiceTierSlipCause` and `PiServiceTierAttribution` are OPEN with tolerant read**: New informational values may be added additively; consumers MUST treat unrecognized values as `"unknown"` (for `slipCause`) or absent (for `attribution`).
4. **Wire vocabulary vs. display strings**:
   - The wire uses canonical machine-readable enums (`requestedTier`, `verification`, `slipCause`).
   - **`displayLabel` is presentation-only**: Consumers MUST NOT parse, compare, or branch on `displayLabel`; all logic keys on `requestedTier`.
   - **`servedTier` is display-grade only**: It carries a raw provider string (`"flex"`, `"spot"`, `"ON_DEMAND_FLEX"`, `"fast"`). Consumers MUST dispatch on `verification` and `slipCause` and render `servedTier` opaquely.
   - **Display-string hygiene**: `source` and `displayLabel` SHOULD be short (≤ 32 chars), single-line, printable text free of ANSI escapes or control characters.
5. **Honest verification & `idle` precedence**:
   - When no non-standard tier is requested (`requestedTier === "standard"`), `verification` MUST be `"idle"` regardless of whether the controller inspects responses.
   - Controllers that do not inspect provider responses MUST emit `verification: "unverified"` whenever a non-standard tier is active — never `"engaged"` from a request flag alone.

#### TypeScript Interfaces (Layer 1)

```ts
/** CLOSED within protocol: 1. Wire-canonical service-tier taxonomy. */
export type PiServiceTier =
  | "async"       // Queued batch / deferred processing
  | "flex"        // Synchronous economy tier (e.g., OpenAI/Google/OpenRouter flex, Fireworks spot)
  | "standard"    // Default 1x rate (or no tier override active)
  | "priority"    // Fast / priority processing (e.g., OpenAI/Google/Vertex/OpenRouter priority, Anthropic speed: "fast")
  | "ultrafast";  // Ultrafast / high-speed priority tier

/** CLOSED within protocol: 1. Request-vs.-served verification state. */
export type PiServiceTierVerification =
  | "idle"        // No non-standard tier requested (precedence rule: always "idle" when requestedTier === "standard")
  | "armed"       // Requested for upcoming turn; not yet observed on a response
  | "engaged"     // Provider response or headers confirmed the requested tier ran
  | "slipped"     // Provider response or headers confirmed downgrade (e.g., served standard/default)
  | "unverified"; // Controller does not inspect response tier, or provider echoes no tier telemetry

/** OPEN with tolerant read. Consumers MUST treat unrecognized values as "unknown". */
export type PiServiceTierSlipCause =
  | "busy"        // Upstream capacity or pool saturation spillover
  | "zdr"         // Privacy / Zero Data Retention filter excluded tier endpoints
  | "bound"       // Conversation state binds the session to an endpoint incompatible with the requested tier (e.g., provider-bound reasoning artifacts)
  | "quota"       // Rate limit, usage credits, or billing rejection (e.g., HTTP 402/403/429/529)
  | "unsupported" // Model, account plan, or host does not support the requested tier
  | "unknown";

/** OPEN with tolerant read. Consumers MUST treat unrecognized values as absent. */
export type PiServiceTierAttribution =
  | "human"       // Explicitly set by the human user
  | "model"       // Autonomously shifted by the model
  | "schedule";   // Activated by a time-window schedule (e.g., overnight economy window)

/**
 * Channel: "pi:service-tier:state"
 * Emitted on: session_start, tier changes, model_select, pause/cooldown transitions,
 * immediately upon response header or stream verification (before message_end),
 * and in reply to "pi:service-tier:query".
 */
export interface PiServiceTierStateEvent {
  protocol: 1;
  /** Emitting controller package name (short, single-line, e.g. "pi-gear", "pi-service-tier", "pi-faster"). */
  source: string;
  /** Currently requested canonical tier ("standard" when inactive). */
  requestedTier: PiServiceTier;
  /** Presentation-only controller label (e.g., "slow"). Consumers MUST NOT branch on this field. */
  displayLabel?: string;
  /** Effective human baseline tier before any transitory autonomous or scheduled shift. Omit if not applicable. */
  baselineTier?: PiServiceTier;
  /** Who set the currently active tier. Omit on controllers without autonomous or scheduled shifting. */
  attribution?: PiServiceTierAttribution;
  /** Whether the controller actively enforces a no-fallback tier lock. */
  strict?: boolean;
  /** Whether tier injection is temporarily paused (e.g., rate-limit cooldown). */
  paused?: boolean;
  /** Active physical provider and model ID, when known. */
  provider?: string;
  modelId?: string;
  /** Session identifier isolating concurrent in-process sessions/subagents. Absent defaults to "main". */
  sessionId?: string;
  /** Verification state for this session. */
  verification: PiServiceTierVerification;
  /** Raw provider-echoed tier string for display only. Consumers MUST NOT branch on this field. */
  servedTier?: string;
  /** Why a slip or pause occurred, when known. */
  slipCause?: PiServiceTierSlipCause;
  /** Expected price multiplier relative to standard (e.g., 0.5, 1, 2, 3, 6). */
  expectedMultiplier?: number;
  /** Unix timestamp (ms). */
  timestamp: number;
}

/**
 * Channel: "pi:service-tier:turn"
 * Emitted once per completed assistant turn (at message_end, skipping aborted turns)
 * so speedometers and chart extensions can tag the exact turn that finished.
 */
export interface PiServiceTierTurnEvent {
  protocol: 1;
  source: string;
  /** Physical provider and model ID that served this turn (resolved past any virtual-model alias). */
  provider?: string;
  modelId?: string;
  /** Virtual model alias, if this turn was routed through a virtual model. */
  virtualModelId?: string;
  /** Session identifier isolating concurrent in-process subagents. Absent defaults to "main". */
  sessionId?: string;
  /** Ordering counter monotonic within one (source, sessionId); MAY reset on reload. Use responseId/messageTimestamp for identity. */
  turnSeq?: number;
  /** Upstream response ID for exact turn correlation if turn arrives after a consumer's message_end. */
  responseId?: string;
  /** Finalized assistant message timestamp (ms) as fallback correlation key. */
  messageTimestamp?: number;
  /** Canonical tier injected on the outbound request for this turn. */
  requestedTier: PiServiceTier;
  /** Who set the active tier for this turn, when known. */
  attribution?: PiServiceTierAttribution;
  /** Raw provider-echoed tier string observed on this turn, for display only. */
  servedTier?: string;
  verification: Exclude<PiServiceTierVerification, "idle" | "armed">;
  slipCause?: PiServiceTierSlipCause;
  /** Provider-verified billed ratio relative to standard when echoed (e.g., 0.500). */
  billedMultiplier?: number;
  /** Expected multiplier when provider billing is not echoed (e.g., 2.0). */
  expectedMultiplier?: number;
  timestamp: number;
}

/**
 * Channel: "pi:service-tier:query"
 * Emitted by consumers on session_start (or load) for load-order independence.
 * Any active controller MUST reply by emitting "pi:service-tier:state".
 */
export interface PiServiceTierQueryEvent {
  protocol: 1;
  /** Emitting consumer package name (e.g., "pi-token-speed", "pi-gauge"). */
  source: string;
  /** Supported protocol versions in preference order (defaults to [1] when omitted). */
  protocols?: number[];
  /** Optional session scope when querying for a specific subagent session. */
  sessionId?: string;
  /** Deprecated alias for `source`; controllers SHOULD accept either `source` or `requester`. */
  requester?: string;
}
```

#### Consumer Guidance Table

| `verification` | How Consumers Should Treat It |
|---|---|
| `idle` | Controller is present but inactive; display no tier tag and use normal thresholds. |
| `armed` | Optimistic requested-tier tag while streaming; not yet verification evidence. |
| `engaged` | Provider confirmed the tier; group benchmarks under `(requestedTier, engaged)`. |
| `slipped` | **Assume `1×` standard billing unless `billedMultiplier` states otherwise**; chart/bucket separately as `(requestedTier, slipped)` so spillover never pollutes `flex` or `priority` benchmarks. |
| `unverified` | Requested-only (controller does not inspect responses, or provider echoes no tier); safe to display as a tag, do not treat as verified billing proof. |

#### Consumer Lifecycle Rules

1. **Session-scoped ephemera**: Consumers MUST NOT persist received tier state across sessions or reloads; re-emitting `pi:service-tier:query` on every `session_start` is the self-healing sync mechanism.
2. **Graceful silence**: Silence after `query` is by design indistinguishable from "no controller installed." Consumers MUST degrade cleanly to normal behavior with zero timeout machinery.
3. **Session keying & identity**: Treat absent `sessionId` as `"main"`. Correlate `pi:service-tier:turn` by `responseId`, falling back to `messageTimestamp`; treat `turnSeq` strictly as ordering within `(source, sessionId)`, never as persistent identity.

---

### 3.2 Producer Conformance Requirements

Controllers emitting `engaged` or `slipped` verification MUST follow four isolation rules so background requests, sidecar helpers, and virtual-model routers never corrupt turn telemetry:

1. **Per-turn `servedTier` scoping**: Scope observed tier telemetry strictly to the in-flight agent turn (`currentTurnServedTier`), gated by an `inAgentTurn` flag (`true` from turn/message start until `message_end`). Reset on turn start / outbound request while `inAgentTurn`, capture in response/stream hooks, and consume + clear in `message_end` (skipping `aborted` turns). Never re-emit a sticky session-level footer value across turns, idle background cache-warmer requests, or compaction calls.
2. **Physical-model resolution & sidecar filtering**: In stream hooks, ignore events whose `event.model` does not match the in-flight physical model so sidecar helper completions never overwrite the main session's served tier. When the selected session model is a virtual-model router (where the host routes to a physical model underneath a virtual alias), capture the routed physical model ID from the outbound request payload while `inAgentTurn`, compare stream events against that physical model ID, and emit the physical `provider`/`modelId` (plus optional `virtualModelId`) on `pi:service-tier:turn`. *(See Appendix A for Pi SDK implementation details.)*
3. **Immediate verification emit before `message_end`**: Emit an updated `pi:service-tier:state` (`engaged` or `slipped`) immediately when response headers or stream events confirm the served tier — preceding every extension's `message_end` and `agent_end` hooks regardless of extension load order.
4. **Session-scoped peer & inbound caches**: Because Pi's `pi.events` bus can be shared across parent and child sessions in-process, controllers MUST key cached peer states (`peerActiveTiers`), conflict-warning flags, and inbound situational telemetry by `sessionId` (and clean them on `session_shutdown`).

---

### 3.3 Bidirectional Ecosystem Synergy (Existing Zero-Dep Protocols)

Layer 1 composes cleanly alongside three existing zero-dependency `protocol: 1` Pi protocols:

- **`pi-fancy-footer`** (`pi-fancy-footer:widget` / `pi-fancy-footer:ready`, `protocol: 1`): Controllers can publish a compact telegraph widget without depending on `pi-fancy-footer`.
- **`pi-agents`** (`pi-agents:hooks:discover`, `protocol: 1`): Controllers can snapshot effective tier state for spawned child agents (for example, `pi-gear` supports `subAgentGearInheritance: "baseline" | "inherit" | "autoTarget"`, defaulting to `"baseline"` so transitory autonomous shifts do not unexpectedly carry into child agents).
- **`pi-bearings`** (`pi:bearings:query` / `pi:bearings:turn`, `protocol: 1`): Bidirectional proof — any controller emitting Layer-1 `pi:service-tier:state` automatically surfaces in `pi-bearings` telemetry and capsules, while autonomous controllers can subscribe to `pi:bearings:turn` (`triggerSource`, `humanIdleMs`) and yield duplicate situational context blocks when `pi-bearings` is loaded.

---

### 3.4 Layer 2: Optional Extension-Local Channels (`pi-gear:*` Example)

Capabilities unique to a specific controller belong in its own namespace so Layer 1 stays minimal. As an illustrative example, `pi-gear` emits the following optional Layer-2 channels (`protocol: 1`) that Layer-1 consumers never need to know about:

- **`pi-gear:changed`**: Discrete transition log for autonomous shifts and HTTP 400 auto-disengages (`previousGear`, `gear`, `attribution?`, `unlockArmed?`, `reason?`, `incidentCode?`).
- **`pi-gear:cache-pool-shift`**: Cross-cache-pool transition notices (`fromPool`, `toPool`, `contextTokens`, `estimatedRebuildUsd?`) — useful for cache-graph extensions wanting rebuild-cost annotations.
- **`pi-gear:privacy-observation`**: Privacy and fidelity events (`zdr_passive_fallback`, `strict_zdr_blocked`, `fp4_filtered`, `model_drift`).
- **`pi-gear:unlock`**: Outbound encrypted-reasoning migration watermark events (`phase: "armed" | "bound"`, `watermarkIndex?`, `strippedMessages?`).
- **`pi-gear:batch:*`** (`capabilities`, `submit`, `status`, `collect`, `completed`): A 5-channel zero-dependency 1-hop asynchronous Batch REST service spanning 6 surfaces (`openrouter`, `anthropic-direct`, `claude-platform-aws`, `openai-direct`, `google-dev`, and `xai` at `0.8×` on `grok-4.20`–`4.7`; `maxItemsPerJob: 50,000`), persisting `0o600` local job tickets and firing `completed` once after results are persisted locally.

---

## 4. Multi-Controller Coexistence & Conflict Protocol

When two tier controllers are installed simultaneously (for example, `pi-openai-codex-compat` alongside `pi-gear` or `pi-faster`):

1. **Silent Default & Payload-as-Truth Peer-Yield Rule**:
   - A controller whose effective tier is `"standard"` (inactive) MUST NOT overwrite `payload.service_tier` or `payload.speed` if already set by an earlier handler.
   - Any controller that normally pins an explicit `"default"` or `"standard_only"` value when inactive MUST subscribe to `pi:service-tier:state` (scoped by `sessionId`) **and** treat a payload already carrying a non-default tier on the current turn as peer-activity evidence — yielding (skipping its `"default"` pin) whenever a peer is active. Payload-as-truth guarantees load-order safety even before either controller's first `state` event fires.
2. **Active Conflict Detection**: A controller observing another `source !== mySource` emit `requestedTier !== "standard"` for the same `sessionId` while its own `requestedTier !== "standard"` SHOULD display a one-time, session-scoped warning naming both extensions, turning silent last-writer-wins bugs into visible feedback.
3. **Consumer Tie-Breaking**: If a consumer receives events from multiple controllers for the same `sessionId`, prefer active (`requestedTier !== "standard"`) over `"standard"`; if two controllers are simultaneously active, prefer the latest verified (`engaged` or `slipped`) event, falling back to the latest `timestamp`.

---

## 5. Open Questions for External Maintainers

1. **Tier enum & field ergonomics**: Are the 5 closed `PiServiceTier` values (`async | flex | standard | priority | ultrafast`), open `slipCause`/`attribution` values, and 3 Layer-1 channels (`state`, `turn`, `query`) the right minimal shape for your extension?
2. **Subagent & virtual-model correlation**: Does `(sessionId, responseId ?? messageTimestamp)` with physical `provider`/`modelId` + optional `virtualModelId` fit `pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-agents`, and `pi-openai-codex-compat` cleanly?
3. **Shared adoption path**: Would any maintainer prefer co-hosting this spec in a neutral Pi community repo or upstreaming the channel types into `@earendil-works/pi-coding-agent` once two or more extensions prove it in production?

---

## Appendix A: Pi SDK Implementation Notes (Non-Normative, Verified on Pi `v1.8.0`–`v1.10.0`)

- **Sequential request hooks**: Pi's `ExtensionRunner.emitBeforeProviderRequest` invokes handlers sequentially in extension load order, which motivates §4.1's payload-as-truth + event-bus peer-yield rule.
- **Background `cacheWarmer`**: Pi's built-in idle `cacheWarmer` invokes provider payload/response/stream hooks outside any user turn and without firing `message_end`. Gating per-turn `currentTurnServedTier` with `inAgentTurn` prevents idle keepalives from contaminating conversation turn metrics.
- **Virtual models (`api === "pi-virtual"`)**: In Pi `v1.10.0` (`virtual-models.d.ts` and `ModelRuntime.streamSimple`), `ctx.model` remains the virtual alias while routing resolves to a physical `Model` before `before_provider_request` and `provider_stream_event` fire (`event.payload.model` and `event.model` carry the routed physical model ID). Controllers should capture `inFlightPhysicalModelId` from `event.payload.model` inside `before_provider_request` when `ctx.model?.api === "pi-virtual"`, resolve capabilities via `ctx.modelRegistry`, and compare `event.model === (inFlightPhysicalModelId ?? currentModel.id)`.
- **Per-session closures vs. shared `pi.events`**: In Pi `v1.10.0` (`createAgentSession`), each child `AgentSession` instantiates its own `ExtensionRunner` closure, while `pi.events` (`EventEmitter`) can be shared across parent and child sessions in-process — making `sessionId` scoping on `pi.events` listeners both necessary and sufficient.

---

## Appendix B: Ecosystem Mapping Across 12+ Published `pi.dev` Packages (Non-Normative)

Primary-source inspection of published npm tarballs (`2026-12-08`–`2026-12-16`) confirms every surveyed controller and observer fits Layer 1 with 11–35 LOC and zero dependencies:

### Producers (7 Service-Tier Controllers)

| Extension | Key Mechanics | Layer-1 Mapping | Est. LOC |
|---|---|---|---:|
| **`pi-gear`** *(reference)* | 18 surfaces / 46 policy rows, 45-row compatibility matrix, 6 batch adapters, autonomous `set_gear`, `autoSlowWindow`, stream/header verification | Emits `state` (with `displayLabel`, `baselineTier`, `attribution`, `engaged`/`slipped`) and `turn` (with `billedMultiplier`); replies to `query` | Shipped |
| **`pi-service-tier`** (`mavam`) | 5 providers + multi-account aliases; `/service-tier`, `/fast`, `/ultrafast`; `pi-fancy-footer` & `pi-agents` | Inside `refreshServiceTier()`: emits `state` (`verification: "unverified"` or `"idle"`); replies to `query` | ~15 LOC |
| **`pi-faster`** (`championswimmer`) | Declarative `fast-config.json`; 10m cooldown on 402/403/429/529 | Inside `refresh()`: emits `state` (`priority`/`standard`, `paused: isPaused()`, `slipCause: "quota"`) | ~15 LOC |
| **`@richardgill/pi-speed`** | `speed.jsonc` (`off\|flex\|fast\|ultrafast`), host step-down, OpenAI `servedOtherTier()` | Emits `state` (`slipCause: "unsupported"` on host block) and `turn` (`engaged`/`slipped` + `expectedMultiplier`) | ~20 LOC |
| **`pi-fast-lane`** (`doccker`) | OpenAI + Anthropic `/fast`; `AnthropicFastCostTracker` inspecting `usage.speed` | Emits `state` on toggle/model change; emits `turn` (`engaged`/`slipped` on Anthropic, `unverified` on Codex OAuth) | ~20 LOC |
| **`pi-llm-speed`** (`WangTingYeYe`) | `openai-codex` session/project/global `/fast` & `/ultrafast` | Inside `updateStatus()`: emits `state` (`verification: "unverified"` reflecting Codex OAuth echoing `default`) | ~12 LOC |
| **`pi-openai-codex-compat`** (`kaanozdokmeci`) | Full Codex runtime + `/codex-settings` `fast`/`ultrafast` + `/codex/models` catalog | Emits `state` only when configured speed is non-standard; listens to `state` for two-controller conflict warning | ~20 LOC |

*(Pure provider shims — `pi-wallaby-provider`, `@zgltyq/pi-provider-kimi-code`, `pi-openai-codex-fast` — have zero obligation to emit; any shim may optionally emit a 3-line `state` on `model_select` when a `-highspeed` or `-fast` model/provider is active.)*

### Consumers & Bidirectional Partners (6 Extensions)

| Extension | Concrete Value Unlocked by Layer 1 | Optional Layer-2 Bonus |
|---|---|---|
| **`pi-token-speed`** (`gsanhueza`) | Tier-aware `tierOverrides` (stops flashing red "Slow" on deliberate `flex` turns), optional status-bar tier tag, stats grouped by `(requestedTier, verification)` | None needed |
| **`pi-gauge`** (`championswimmer`) | Tier-segmented `/gauge graph` bars colored/grouped by `(requestedTier, verification)` across all 7 controllers | None needed |
| **`pi-cache-graph`** (`championswimmer`) | Annotates tier-shift turns on `/cache graph` so one-turn cache-pool rebuild dips are self-explanatory | `pi-gear:cache-pool-shift` (`fromPool → toPool` + rebuild USD) |
| **`pi-fancy-footer`** (`mavam`) | Already composes via `pi-fancy-footer:widget`; optionally can render a universal `service-tier` widget for any Layer-1 controller | None needed |
| **`pi-agents`** (`mavam`) | Already composes via `pi-agents:hooks:discover`; orchestrators can audit whether subagent swarms engaged `flex` vs. slipped to `1×` | `pi-gear:privacy-observation` |
| **`pi-bearings`** | Consumes `pi:service-tier:state` (`baselineTier`, `attribution`) out of the box for any Layer-1 controller; feeds `pi:bearings:turn` back into autonomous controllers | None needed |

---

## Revision History & Acknowledgments

- **Rev 1 (2026-12-08, Prism 4)**: Initial dual-channel proposal and 12-package primary-source mapping.
- **Rev 2 (2026-12-08, Pinion 4 review)**: Added `sessionId`/`turnSeq` correlation, per-turn `currentTurnServedTier` isolation, OpenRouter `default` peer-yield rule, and `(requestedTier, verification)` consumer grouping.
- **Rev 3 (2026-12-08, Graphite 4 review)**: Added `cacheWarmer` `inAgentTurn` gating, sidecar `event.model` filtering, immediate stream `state` emit before `message_end`, `responseId`/`messageTimestamp` correlation, and Layer-2 `pi-gear:batch:*` reservation.
- **Rev 4–5 (2026-12-16, Pinion 4 & Vernier 4 Stage-1A review)**: Synced to `pi-gear@0.8.2` (18 surfaces, 6 batch adapters incl. xAI `0.8×`, `pi-bearings` synergy, `subAgentGearInheritance` enum accuracy), unanimously pruned `:changed` from Layer 1 back to Layer 2, and added `"schedule"` attribution to both `state` and `turn`.
- **Rev 6 (2026-12-16, Stage-1B Cross-Hive Council)**:
  - **Shipwright 5** (`ADRs4AI HQ`): Closed-vs.-open enum evolution rule, `query.protocols` + `query.sessionId`, `displayLabel` no-branch fence, payload-as-truth pin-yield & two-controller tie-breaker, and normative/non-normative separation.
  - **Mint 5** (`Lumbroso HQ`, Strike №170): Ratified wire-canonical enum + `displayLabel` under №147, renamed `setter → attribution` and `pinned → bound`, added `idle` precedence rule, unified `query.source`, and public-register polish.
  - **Riddle 5** (`VSCode ADRs for AI`): Live 11-line cold-reader proof (`§3.0 Adopt in 60 seconds`), consumer `verification` guidance table, `servedTier` display-only fence, session-ephemera lifecycle rules, and `turnSeq` ordering-vs.-identity split.
  - **Gleaner 5** (`VSCode ADRs for AI`): Session-scoped `peerActiveTiers`/conflict/inbound state requirement, display-string hygiene bound, and `registerVirtualModel()` breakage catch.
  - **Graphite 4** (`consulate`): Primary-source Pi `v1.10.0` SDK proofs for `pi-virtual` physical-model routing (`inFlightPhysicalModelId` + `virtualModelId`) and per-session `ExtensionRunner` closure isolation.
