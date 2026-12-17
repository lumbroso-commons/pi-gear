# Changelog

All notable changes to `pi-gear` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.0] - 2026-12-17

### Added
- **Day-one diagnostics (`/gear doctor` + `gear_doctor` tool, `ADR-0013`, `src/doctor.ts`)**:
  - Runs 6 deterministic onboarding & health checks with ALL-CAPS section headers, aligned status badges, and columnar OpenRouter endpoint pricing: Pi `settings.json` resilience (`httpIdleTimeoutMs >= 900000`, `retry.maxRetries >= 6`, `baseDelayMs >= 3000`, `maxAgentDelayMs >= 60000`), active model/OAuth vs. metered surface + `ADR-0002` same-model alternate-route hints, OpenRouter privacy/`BAN FP4`/Turn-1 switchable/pin status, layered `gear.json` key validation, compatibility matrix & incident health, and live `pi.events` + `packages` sibling/collision detection.
  - Read-only by default; `/gear doctor --fix` previews the exact minimal JSON patch for `~/.pi/agent/settings.json`, refuses to clobber JSONC/commented files, saves a `.bak` backup, and writes atomically after explicit confirmation (or `--yes`).
  - Exposes the model-callable `gear_doctor` tool (allowing confirmed mechanized fixes unless `"disableModelDoctorFix": true` is set in `gear.json`).
- **Granular cross-session `/gear savings` ledger (`ADR-0013`, `src/ledger.ts`, `src/receipts.ts`, `src/batch/service.ts`)**:
  - Persists zero-secret, `0o600` rows in `$PI_CODING_AGENT_DIR/gear-ledger.jsonl` keyed by repo basename + 12-char SHA-256 `projectId` (never storing prompts or raw paths, excluded from `src/report.ts`, protected from Worker `tool_call` mutation, and strictly invisible to model `context` telemetry per `ADR-0010`).
  - Slices net impact across **time windows** (`today` | `7d` | `30d` | `all`), **projects** (`--project <name>` | `--all-projects`), **models** (`--by-model`), and **initiative** (`human`, `model`, `auto-slow`, `batch`), separating `slow` economy savings, `/async` batch savings (dual collect hook + xAI `0.8×` vs. `0.5×`), and `fast`/`ultrafast` over-cost while skipping synthetic USD on flat-rate OAuth sessions.
  - Supports `/gear savings [on | off | reset | prune [days]]` and `--backfill`, records `ledger_meta` active-since/paused-gap timestamps, and gracefully degrades to a confirmation-gated on-demand session-JSONL scan when `"savingsLedger": false`.

### Changed
- **`RFC-0001 Rev 7` Release Candidate code parity (`docs/rfcs/0001-pi-service-tier-event-protocol.md`, `src/types.ts`, `src/index.ts`)**:
  - Adopted `attribution?: "human" | "model" | "schedule"` (replacing `setter` and fixing `autoSlowWindow` `"schedule"` attribution), renamed wire `slipCause` `"pinned"` → `"bound"`, enforced `idle` precedence when `requestedTier === "standard"`, and pruned `pi:service-tier:changed` out of Layer 1 (exporting `PiGearChangedEvent` cleanly for Layer 2).
  - Updated `PiServiceTierQueryEvent` (`source`, `protocols`, `sessionId`), omitted `pi:service-tier:turn` on inactive `normal` turns to prevent speedometer double-counting, added 10-minute staleness TTL on cached peer states + payload-as-truth peer-yield, isolated peer/conflict/bearings caches by `sessionId`, and added `pi.registerVirtualModel()` (`api === "pi-virtual"`) physical-model resolution (`virtualModelId`).

### Fixed
- **Compaction + `/reload` `unlockWatermark` resurrection causing Gemini `<thought>` leakage (`src/types.ts`, `src/index.ts`)**:
  - `extractBranchGearState()` now clears pre-compaction `unlockWatermark` / `unlockPending` across `compaction` and `branch_summary` entries, `session_compact` persists the cleared watermark immediately, and `before_provider_request` drops any stale out-of-bounds `unlockWatermark > payload.messages.length` before stripping outbound reasoning (`docs/vignettes/2026-12-17-ghost-watermarks-and-compaction-amnesia.md`).

## [0.8.2] - 2026-12-16

### Added
- **Internal dated `MODEL_COMPATIBILITY_MATRIX`, alternate-route hints, & generated `docs/COMPATIBILITY-MATRIX.md` (`src/surfaces/compatibility-matrix.ts`, `scripts/inspect-provider-tiers.mjs`)**:
  - Shipped a dated internal model × source matrix (`44` rows across 18 surfaces) that powers ADR-0002-compliant same-model alternate-route hints on unsupported shifts, adds `matrixDiagnostics` to `/gear report` (`pi-gear-report/v1`), and generates both `docs/COMPATIBILITY-MATRIX.md` and the staleness-checked **Half-Price `/slow` Models** callout at the top of `README.md` (`npm run inspect:tiers -- --matrix --write`).
- **Cross-endpoint unlock & encrypted-reasoning guide (`docs/UNLOCK-AND-ENCRYPTED-REASONING.md`)**:
  - Documents OpenRouter `Filter by Encrypted Payload Endpoint` pinning, Turn-1 prevention, exact in-memory outbound stripping semantics (`idx < unlockWatermark`), `$PI_SESSION_FILE` disk immutability, KV-cache impact, and auto-re-arm recovery.

### Fixed
- **Auto-re-arm `/gear unlock` on stale persisted watermarks & spillover re-pins (fixes #1 / `5VDLT6HH`, `src/index.ts`)**:
  - When a post-unlock turn still slips as `pinned` and residual encrypted reasoning blobs remain at `idx >= unlockWatermark` (e.g., from a pre-`v0.8.0` persisted watermark or a single slipped Vertex turn), `pi-gear` now logs `unlock_pin_persisted` (with `outboundMessageCount` & `turnHasOutboundEncryptedPin` in `routingContext`) and auto-re-arms `unlockPending = true` (capped at 2 auto-re-arms per session, reset on `engaged` / `session_compact` / explicit shift) so the next turn advances `unlockWatermark` cleanly.
- **Transport report rendering & OpenRouter verdict polish (`src/report.ts`, `.github/ISSUE_TEMPLATE/transport-issue.yml`, fixes #1)**:
  - Removed `render: markdown` from the GitHub YAML form's `diagnostics` textarea so headings and fenced ` ```json ` bundles render natively without broken nested code fences.
  - Resolved OpenRouter `policyVerdict` from cached endpoints (`assessOpenRouterEndpoints`) instead of reporting `"unknown"`.
  - Switched browser prefill URLs (`buildGitHubIssueUrl`) to compact JSON while keeping pretty-printed 2-space JSON in saved `0o600` local files, keeping full reports (including `matrixDiagnostics`) untruncated under `7,200` chars.
- **`ADR-0012` Iteration 2 (`QST-NATIVE-MXFP4-ALLOWLIST`)**: Ratified keeping `BAN FP4` strict across OpenRouter endpoints today while recording the forced-vs.-native quantization principle.

## [0.8.1] - 2026-12-15

### Added
- **Moonshot/Kimi, Z.ai/GLM surfaces, & direct xAI `/v1/batches` (`0.8×`) adapter (`ADR-0012`, `src/surfaces/*`, `src/batch/adapters.ts`)**:
  - Expanded surface coverage to **18 declared surfaces** (`46` policy rows), adding `moonshotai` (`slow`/`fast`/direct batch + `QST-NATIVE-MXFP4-ALLOWLIST` allowing native Kimi `mxfp4` checkpoints while keeping `BAN FP4` strict on OpenRouter) and `zai` (GLM).
  - Added direct xAI `/v1/batches` adapter (`0.8×` = `-20%` async pricing reflected in cold-cache estimates).
- **`ADR-0011` It-4 unlock & routing surveillance (`src/report.ts`, `src/index.ts`)**:
  - Added `unlock_pin_persisted` (with passive `/gear report <CODE>` nudge if a post-watermark turn still pins), `switchable_pref_missed` backstop, and non-secret `routingContext` (`unlockWatermark`, `unlockPending`, `lastStrippedMessages`, `selectedSwitchableStandardTag`) inside `pi-gear-report/v1`.

### Changed
- **Near-decomposable surface registry (`src/surfaces/*`)**: Decomposed `src/surfaces.ts` into per-surface descriptor modules and engine alongside descriptor-driven `npm run inspect:tiers` (`66 passed | 1 skipped`).

## [0.8.0] - 2026-12-15

### Added
- **Human-vs.-model savings attribution & opt-in `"earned"` / `"hybrid"` upshift budgets (`ADR-0010`, `src/receipts.ts`, `src/autonomous.ts`)**:
  - `/gear receipt` now breaks down `By initiative: human saved $X · model-initiated saved $Y` (and tags `[... · auto]` / `[... · schedule]` turns) without exposing a Goodhart savings scoreboard inside the model's `context` telemetry.
  - Added `"autonomousUpShiftBudgetMode": "fixed" | "earned" | "hybrid"` (plus `earnedCreditRatio`, `autonomousUpShiftBudgetMaxUsd`, and `earnedCreditMinIdleSeconds`): in `"earned"` mode, autonomous `fast` upshifts stay blocked (`$0.00` credit, even if the human always sets `slow` manually) until proactive unattended model downshifts earn savings beforehand.
- **Autonomous encrypted-pin awareness & `set_gear(..., unlock=true)` (`allowAutonomousUnlock`, default `true`)**:
  - Informs the model via `context` tail advisory when a session is `slipped→1× (pinned)` or carries an OpenRouter endpoint-bound reasoning pin, and allows `set_gear` to pass `unlock: true` (including on the already-active gear, e.g. `slow → slow`) to migrate safely across endpoints (opt-out via `"allowAutonomousUnlock": false`).
- **Sanitized transport-drift reporting pipeline (`ADR-0011`, `src/report.ts`)**:
  - Added `/gear report [code|list] [--open|--gh|--file path]` and the strictly opt-in `report_transport_issue` tool (`allowAutonomousTransportReports: false` by default) to capture and submit zero-secret provider transport diagnostics.
- **Native `pi-bearings` (`protocol: 1`) event synergy (`src/index.ts`, `src/autonomous.ts`)**:
  - Emits `baselineTier` & `setter` (`"human" | "model"`) on `pi:service-tier:state`, queries `pi:bearings:query`, subscribes to `pi:bearings:turn` for wake-proof `triggerSource` and `humanIdleMs`, and yields duplicate situational telemetry when `pi-bearings` is loaded.
- **`/gear receipt [N|all]` un-capped**: Supports inspecting up to `10,000` turns (or `all`) instead of silently clamping at `25`.

### Fixed
- **Turn-1 switchable family ranking (`src/openrouter.ts`, `Azimuth 4` & `Fathom 4` catch)**: `findSwitchableProviderPreference` now scores `flex + priority` families (such as `google-ai-studio`) ahead of `priority`-only endpoints (`google-vertex/global`) regardless of OpenRouter catalog order, stopping fresh `google/gemini-4-hydrogen` sessions from accidentally pinning onto Vertex on Turn 1.
- **Mid-tool-loop `/slow unlock` watermark & non-strict `flex` steering (`src/payload.ts`, `src/index.ts`, `Fathom 4` catch)**: Bound `unlockWatermark` to `payloadObj.messages.length` rather than `lastUserIdx` (stripping every `idx < watermark` message without clamping to `lastUserIdx`), and steered non-strict post-unlock turns via `provider.order = tierEndpointTags` so mid-loop Vertex blobs no longer survive unlock.
- **Receipt slip disambiguation & `-0` surcharge epsilon (`src/receipts.ts`, `Azimuth 4` catch)**: Turns that requested `slow`/`async`/`fast`/`ultrafast` but settled at `~1.000×` are now annotated `[slow · slipped→1×]` (with `slipped→1×` counts on bucket summaries), and floating-point `-0` differences (`< $0.00005`) format cleanly as `saved $0.0000` instead of `surcharge +$0.00000`.
- **Actionable pinned-session footer hint (`src/telegraph.ts`)**: When OpenRouter stays pinned on `1×` due to pre-existing encrypted reasoning, the persistent footer now displays `⚠︎ gear:slow · slipped→1× (pinned · /slow unlock)` so the unlock path stays visible even after the first toast scrolls off.

## [0.7.2] - 2026-12-15

### Added
- **Dated Provider Service-Tier Inspection Ledger & reproducible verifier (`README.md`, `docs/research/2026-12-15-provider-service-tier-inspection-ledger.md`, `npm run inspect:tiers`)**: Added a facility-door compatibility table across all Pi-supported inference providers/gateways and a reproducible verification script (`scripts/inspect-provider-tiers.mjs`).

### Fixed
- **December-2026 provider wire catches (`src/surfaces.ts`, `src/telegraph.ts`, `src/types.ts`)**: Added Mistral `service_tier: "auto"` baseline/echo handling, OpenAI `gpt-6.3*` `flex` exclusion, Gemini 3 / 2.5 regex & Vertex Claude fast-mode updates, and Cerebras / DeepSeek surface coverage (`tests/vendor-contracts.test.ts`).
- **Idempotent `set_gear` same-gear shifts & clean return-to-baseline attribution (`src/autonomous.ts`, `src/index.ts`)**: Calling `set_gear` for the already-active gear is now a clean no-op preserving `strictMode` and human attribution, and returning to `baseline` from an upshift (`fast → slow`/`normal`) clears `modelGear` / `modelReason` back to human attribution (`47 passed | 1 skipped`).

## [0.7.1] - 2026-12-15

### Added
- **`/gear version` (alias `about`), `/gear help`, & version in `/gear status`**: Displays the loaded `pi-gear` version (`package.json`) and load path on demand, plus a concise command reference (`help`).

### Fixed
- **Live-caught `context` tail telemetry role (`appendTailTelemetryToMessages`)**: Instead of appending a standalone `role: "custom"` message (which Pi's `convertToLlm()` converts into an apparent extra `role: "user"` turn), situational telemetry now appends inline to the trailing `user` or `toolResult` message in memory without altering KV prompt prefixes or creating phantom user turns.

## [0.7.0] - 2026-12-15

### Added
- **Autonomous agent gear-shifting (`ADR-0005` `QST-AGENT-SELF-SHIFTING`, `ADR-0009`, `src/autonomous.ts`)**:
  - Added the `set_gear` extension tool (`slow`, `normal`, `fast`, `ultrafast` + required `reason`) with strict separation between **human-set baseline** (`humanGear`, `humanSetAt`) and **transitory model gear** (`modelGear`, `modelSetAt`, `modelReason`).
  - Asymmetric defaults: `allowDiscretionaryGearDownShift: true`, `allowDiscretionaryGearUpShift: false` (returning from a model downshift back up to baseline is always allowed), `humanOverrideLockMode: "graceWindow"` (`10m` / `2 turns`, or `"hard"` / `"none"`), `gearShiftCooldownTurns: 3`, `autonomousUpShiftTTLTurns: 10` / `Minutes: 5`, `autonomousUpShiftBudgetUsd`, and `subAgentGearInheritance: "baseline"`.
  - **Capability-gated `autoDownShift` & tail-injected situational telemetry (`pi.on("context")`)**: Tail-injects `trigger_source`, `human_idle_seconds`, and `baseline_gap` without mutating system prompts or breaking KV caches, and suppresses downshift reminders whenever the active surface/OAuth login cannot downshift.
  - **UI attribution & layered config**: Shows `· auto: <reason>` in the footer telegraph when model-shifted, and layers `<cwd>/.pi/gear.json` over `~/.pi/agent/gear.json`.
- **Opt-in `autoSlowWindow` overnight scheduling (`ADR-0001`, `ADR-0009`, `src/schedule.ts`)**:
  - Set `"autoSlowWindow": "23:00-07:00"` (local time) in `~/.pi/agent/gear.json` or `.pi/gear.json` to automatically engage `☾ gear:auto-slow (-50%)` before Turn 1 inside the window and restore `normal` in the morning, while respecting manual human shifts and OpenRouter encrypted-reasoning pins.

## [0.6.3] - 2026-12-15

### Changed
- **Modular near-decomposable architecture (`src/*`)**: Decomposed the 4,234-line monolith in `src/index.ts` into a strict acyclic DAG of focused modules (`src/types.ts`, `src/surfaces.ts`, `src/cache.ts`, `src/openrouter.ts`, `src/payload.ts`, `src/telegraph.ts`, `src/receipts.ts`, alongside `src/batch/*`) while preserving every re-export on `src/index.ts` and clean `jiti` `/reload` loading.

## [0.6.2] - 2026-12-15

### Added
- **Google subscription OAuth guard (`google-dev`)**: Extended `subscription_oauth` static checks to `google-dev` `slow` and `fast` so subscription OAuth logins (such as Google AI Ultra / Code Assist) cleanly refuse upfront rather than assuming pay-per-token Gemini Developer API tiers.

### Fixed
- **Model vs. mode outage disambiguation (`upstream_rate_limited`, `workprint` catch)**: When OpenRouter returns `429`/`503` on a non-strict turn or with `limit_source: "upstream_provider_shared_pool"` / `metadata.raw`, `pi-gear` preserves `metadata.raw` and `metadata.provider_name`, logs `upstream_rate_limited` (never `strict_capacity_blocked`), clearly states the limit is **not** caused by `gear:<mode>`, avoids futile `/gear probe` or discount-losing `/gear normal` advice, and reserves `/<mode> nostrict` guidance for true strict-mode capacity blocks.
- **Persistent auto-heal on `/reload` & `model_select`**: When `restoreBranchGear` or `model_select` refuses an unsupported persisted gear (e.g., reloading a session onto an OAuth subscription model), `pi-gear` appends `{ gear: "normal", strict: false }` to the branch so subsequent reloads do not re-trigger the old gear.

## [0.6.1] - 2026-12-11

### Added
- **OpenAI ChatGPT subscription (`SIWC` OAuth) guard across `slow`, `fast`, & `ultrafast`**: Checks Pi's zero-secret `ctx.modelRegistry.isUsingOAuth(model)` (`subscription_oauth` rule on `openai-direct` `slow`, `fast`, and `ultrafast`), refusing `/slow`, `/fast`, `/gear ultrafast`, `--gear`, and `PI_GEAR` upfront on flat-rate subscription sessions (where `flex` 400s and `priority`/`ultrafast` silently serve `auto` 1×) — while leaving pay-per-token OpenAI API keys (`sk-...`) active.
- **Responses SSE placeholder guard & accurate `/gear probe` hint**: `extractServedTier` ignores non-terminal `response.created` / `response.in_progress` / `response.queued` OpenAI Responses chunks (and `status !== "completed" | "incomplete"`) so `"auto"` placeholders never trigger false premature spillover toasts ahead of `response.completed`, and `buildSpilloverToastMessage` only suggests `/gear probe` on surfaces that support probing (`openrouter`, `google-dev`).
- **Universal `Unsupported service_tier` 400 auto-disengage across all 15 surfaces**: When any direct provider or proxy rejects a `service_tier` / `serviceTier` parameter in `message_end`, `pi-gear` caches the negative capability in `gear-cache.json`, logs an 8-char `unsupported_service_tier_rejected` incident code, automatically disengages back to `gear:normal (1×)` (emitting `pi:service-tier:state` `idle`, `pi:service-tier:changed`, and `pi-gear:changed`), and rewrites the error so immediate retry succeeds without hitting Pi's `/bug` prompt.
- **`PI_GEAR` environment variable boot fallback**: `restoreBranchGear` now honors `restoredBranch > --gear > PI_GEAR > "normal"`, enabling crash-proof `PI_GEAR=slow` injection in tmux/pneumatic seat launches even before checking per-machine extension installs.

## [0.6.0] - 2026-12-10

### Added
- **Detached `/async` job spool & `/batch` alias (`ADR-0008`, `src/batch/*`)**: Split live synchronous streaming turns (`/gear slow | normal | fast | ultrafast`) cleanly from non-blocking queued jobs (`/async "<prompt>"`, `/async status [id]`, `/async collect [id] [--out file]`, `/async cancel <id>`).
- **Primary-source Batch REST adapters (`dependencies: {}`)**: Pure `fetch` + Pi `modelRegistry.getApiKeyAndHeaders()` adapters across **OpenRouter** (`/api/v1/batches`, streaming key-order safe, ZDR-blocked & `data_collection: "deny"` + `BAN FP4`), **Anthropic** (`/v1/messages/batches` with `custom_id` sanitization), **OpenAI** (`/v1/files` + `/v1/batches` incl. `gpt-6.2-*`), and **Google Gemini Dev** (`batchGenerateContent`).
- **Durable `jobId`-keyed spool & self-protection**: Writes `0o600` tickets under `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json` (fetching & persisting outputs immediately when completion is observed, surfacing `session_start` read-ready doorbells + >28d expiry warnings, reporting `gitHead` drift, and blocking Worker `write`/`edit`/`bash` mutations via `tool_call`).
- **Zero-dependency `pi-gear:batch:*` 5-channel `pi.events` bus (`RFC-0001` §3.3, `protocol: 1`)**: Implemented `capabilities`, `submit` (with `idempotencyKey` deduplication & upfront cold-cache USD estimates), `status` (with `preZdrStraggler` detection), pull-only cross-process `collect`, and one-way `pi-gear:batch:completed` broadcast for sibling extensions (`pi-tribune`).
- **Strike №149 `/gear async` & `--gear async` teaching bridge**: Prevents silent fake streaming modes and guides directly to `/async "<prompt>"`, `/async status`, `/async collect [id]`.

### Fixed
- **Abolished silent `async → flex` & `google-vertex` inline `deferred` mutations (`ADR-0008`)**: Streaming `before_provider_request` payloads no longer inject `service_tier: "flex"` or invalid inline `service_tier: "deferred"` on `generateContentStream` for `async`.

## [0.5.3] - 2026-12-08

### Added
- **Educational Pi retry & idle-timeout guidance for economy runs**: Added a point-of-friction tip in `stream_preempted` (`MALFORMED_RESPONSE`) notices (`src/index.ts`) and a copy-pastable `~/.pi/agent/settings.json` snippet in `README.md` (`httpIdleTimeoutMs: 900000` + `retry: { enabled: true, maxRetries: 6, baseDelayMs: 3000, maxAgentDelayMs: 60000 }`) explaining how to match provider 10–15m `flex` queue SLAs and ride through ~2.5m congestion bursts.

### Changed
- **Bronze engine-order telegraph emblem (`pi.image` & `README.md`)**: Switched `package.json` `"pi.image"` to the transparent 16:9 cast-bronze engine-order telegraph (`docs/assets/pi-gear-bronze-dial-16-9.png`) for crisp light/dark rendering on `pi.dev/packages/pi-gear`, featured the cropped telegraph emblem (`docs/assets/pi-gear-bronze-dial-cropped.png`) at the top of `README.md`, and shipped both images in the npm package tarball.

## [0.5.2] - 2026-12-08

### Added
- **Friendly economy-stream preemption UX (`MALFORMED_RESPONSE`)**: When `slow` or `async` turns encounter transient upstream economy-pool stream drops (`MALFORMED_RESPONSE`, `"returned an empty response"`, `"stopped before completing"`), `pi-gear` logs an `economy_stream_preempted` incident code and rewrites the error into calm recovery guidance (send a short follow-up or shift to `/gear normal`, noting `$0.00` unbilled) instead of raw provider failure jargon.

### Fixed
- **npm OIDC Trusted Publisher alignment**: Normalized `package.json` `repository.url` (`git+https://github.com/lumbroso-commons/pi-gear.git`) and removed `registry-url` from `.github/workflows/release.yml` so `actions/setup-node@v4` does not inject a conflicting `_authToken` `.npmrc` stub ahead of `npm publish --provenance`.

## [0.5.1] - 2026-12-08

### Fixed
- **Encrypted-session pin vs. ZDR slip diagnosis (`slipCause: "pinned"`)**: When a user enables a non-strict gear inside an existing session that already has provider-bound reasoning (`reasoning.encrypted`, Anthropic `reasoning.text` with `.signature` across `Amazon Bedrock` ↔ `Anthropic`, `reasoning_opaque`, or `thoughtSignature`) bound to another endpoint, `pi-gear` reports `⚠︎ gear:<mode> · slipped→1× (pinned)` and guides cleanly to `/<mode> unlock` instead of falsely blaming ZDR — while excluding unsigned `reasoning.summary` items from false positives. Softened non-strict `[non-ZDR]` spillover copy and added `"pinned"` to `RFC-0001`'s `PiServiceTierSlipCause`.

## [0.5.0] - 2026-12-08

### Added
- **Zero-dependency dual-channel `pi.events` interoperability (`ADR-0006`, `RFC-0001` Rev 3)**:
  - Emits shared `pi:service-tier:state` and `pi:service-tier:turn` (`protocol: 1`) plus responds to `pi:service-tier:query`, enabling passive speedometers (`pi-token-speed`, `pi-gauge`) and cache monitors (`pi-cache-graph`) to segment metrics by `(requestedTier, verification)` with `sessionId`, `turnSeq`, `responseId`, `messageTimestamp`, and `billedMultiplier`.
  - Emits `pi-gear`-specific Layer-2 telemetry (`pi-gear:cache-pool-shift`, `pi-gear:privacy-observation`, `pi-gear:unlock`).
  - Adopts `pi-fancy-footer:widget` (`pi-gear.telegraph`, `protocol: 1`) and `pi-agents:hooks:discover` (`pi-gear`, `protocol: 1`) with `dependencies: {}`.
  - Hardens multi-controller coexistence with OpenRouter `normal` peer-yielding (`yieldNormalPin`), `before_provider_request` two-controller conflict detection, `inAgentTurn` background `cacheWarmer` isolation, and `event.model` sidecar filtering.

## [0.4.0] - 2026-12-08

### Changed
- **Strike №147 copy-editing pass (Mint 5)**:
  - **Telegraph label doctrine**: Armed footer labels never wear the wire's word (`⚙︎ gear:slow (-50%)`, `⚡︎ gear:fast`); engaged footer labels always wear the provider's confirmed word (`· engaged (flex -50%)`, `· engaged (spot -50%)`).
  - **`/gear probe` takes the marquee**: Promoted `/gear probe` as the canonical one-shot capacity/capability re-check verb while keeping `retry` forever as a quiet alias (disambiguating it from standing per-turn `retrying`).
  - **Cause-specific slip & zero color emoji**: Separated `slipped→1× (zdr)` vs. `slipped→1× (busy)` in the footer, replaced remaining color emoji (`⛔`, `🔓`, `⚠️`) with crisp monochrome glyphs (`⚠︎` / plain text), generalized vendor ZDR guidance (`Google ZDR` / `OpenAI ZDR` / `Anthropic ZDR`), and conditionalized OpenRouter-only notes (`fp4 banned`) away from direct surfaces.

### Added
- **Verifiable `/gear receipt [N]` audit readout**: Reads the active branch's session entries (`ctx.sessionManager.getBranch()`) to report session totals, current-gear totals, and the last `N` turns with exact uncached input + cached (`%`) + output token counts and sticker vs. provider-billed ratios (`0.500× · provider-verified` vs. `estimate only`).
- **Cross-endpoint encrypted reasoning bridge & Diaeresis routing (`ADR-0005`)**:
  - Added `/gear unlock` (and `allowCrossEndpointMigrate` in `~/.pi/agent/gear.json`) with watermark-scoped outbound `reasoning_details` / `reasoning_opaque` stripping — preserving `$PI_SESSION_FILE` intact and keeping post-unlock multi-step tool signatures untouched while unblocking Vertex → AI Studio `flex` mid-session migration.
  - Added switchable-provider diaeresis preference (`preferSwitchableFamily: true` default on OpenRouter `normal` when `zdrRequired` is false), dynamically clamping `max_tokens` to endpoint `max_completion_tokens` (fixing `google-ai-studio` Carbon standard's `32,768` ceiling) and labeling `[max out: 32k]` in `/gear status`.
  - Enforced `provider.zdr: true` on OpenRouter whenever `zdrRequired: true` in `~/.pi/agent/gear.json`, and added passive zero-cost `chunk.provider` ZDR/fallback observation with silenceable `quietZdrNotice` / `quietNotices` config.
- **Declarative `SurfaceId × GearMode` policy engine & Pi-SDK wire accuracy (`ADR-0004`)**:
  - Keys capability resolution on `(provider, api, baseUrl)` (`resolveSurfaceId`), separating `google-dev`, `google-vertex`, `openai-direct`, `azure-openai`, `aws-bedrock`, `claude-platform-aws`, `openrouter`, `anthropic-direct`, `groq`, `fireworks`, `xai`, `mistral`, `together`, and `cohere`.
  - **OpenRouter `[ZDR]` / `[non-ZDR]` tagging & `data_collection: "deny"`**: Lazily caches `/api/v1/endpoints/zdr` (6h TTL), labels every endpoint `[ZDR]` vs. `[non-ZDR]` in `/gear status`, emits a ZDR-aware spillover toast when all eligible tier endpoints are `[non-ZDR]`, and sets `provider.data_collection: "deny"` when unset (`allowDataCollection` opt-out in `~/.pi/agent/gear.json`).
  - **Clean typographic telemetry**: Replaced glossy color emoji in ambient footer glyphs (`⚙︎`, `⚡︎`, `☾`, `⚠︎`) and `/gear status` labels with crisp text presentation, and formatted OpenRouter 404/429/503 strict routing errors into actionable notices preserving privacy links.
  - **OpenRouter `BAN FP4` & `normal` pinning**: Bans `fp4`, `mxfp4`, `nvfp4`, and `int4` quantizations in `provider.quantizations` and endpoint checks (even when slugs omit `fp4`), pins `service_tier: "default"` when unset on `normal`, and displays `quantization unverified` on unlabeled endpoints in `/gear status`.
  - **Pi SDK wire fixes**: Uses `params.config.serviceTier` on `google-dev` (`@google/genai`), dual `X-Vertex-AI-LLM-Request-Type: shared` + `X-Vertex-AI-LLM-Shared-Request-Type` headers + `usageMetadata.trafficType` + Gemini 4 `flex` exclusion on `google-vertex`, `gpt-6.2*` `flex` exclusion on `openai-direct` vs. `azure-openai` support, Bedrock `serviceTier.type` (excluding Claude), Fireworks `spot`, and Groq `flex` (`1.0×`) blocking.
  - **Same-checkpoint Foundry `-fast` bridge (`QST-DEPLOYMENT-ALIAS-RULE`)**: Centrally validated alias table for Foundry `claude-opus-5-5-fast`, `claude-fable-5-2-fast`, and `claude-mythos-5-2-fast`.
  - **Safety & freshness guards**: Rule expiry (`validUntil` → `unknown`, `gear-cache.json` expiring at `min(TTL, validUntil)`), `strict` > `spillover` precedence, `modelVersion` drift detection, missing telemetry classified as `unverified`, and dollar-threshold `cachePool` rebuild warnings (`~$0.50` default).
- **No-model-switching capability guard & JIT cache (`ADR-0002`)**: Refuses gears known unsupported by the active `(provider, modelId)` without ever suggesting a model switch, logs an 8-char RFC-4648 base32 incident code to `~/.pi/agent/gear-errors.jsonl`, and caches just-in-time OpenRouter `/endpoints` lookups in `~/.pi/agent/gear-cache.json`.
- **Uniform `strict` economy/SLA lock (`ADR-0003`)**: Supports `/gear <mode> strict`, `/slow strict`, `/fast strict`, `/async strict`, and `--strict` (disallowing OpenRouter fallbacks via `provider.allow_fallbacks: false` across all non-normal gears).
- **On-demand `/gear retry` (alias `probe`) & spillover UX (`ADR-0003`)**: Clarifies upstream capacity spillover in the footer (`slipped→1× (busy)` and conditional `retrying` via `/gear retry` / `--auto-retry`), shows a one-time explanatory spillover toast, and keeps `activeGear` armed across slipped turns.
- **Anthropic `fast` mode accuracy**: Updates Anthropic `speed: "fast"` eligibility (`claude-opus-5-5`, `claude-fable-5-2`, `claude-mythos-5-2`, `claude-opus-5` with `anthropic-beta: fast-mode-2026-02-01`), reads `usage.speed` in the telegraph, and drops invalid `service_tier: "priority"` / retired Opus 4.6–4.8 `fast` mappings.

## [0.1.0] - 2026-12-07

### Added
- **Universal four-gear taxonomy (`/gear`, `/slow`, `/fast`, `/async`, `--gear`)**: Translates vendor-neutral gears — `async` (batch/deferred, ~50% off), `slow` (`flex`, 50% off), `normal` (standard), `fast` (`priority` / `speed: "fast"`), and `ultrafast` — across OpenRouter, Anthropic, OpenAI, Google Gemini, and Vertex AI (`X-Vertex-AI-LLM-Shared-Request-Type`), with friendly aliases (`flex`, `economy`, `batch`, `deferred`, `priority`, `nitro`, `standard`, `default`, `off`).
- **Engine-order telegraph verification**: Inspects `provider_stream_event` chunks (`service_tier`) and `after_provider_response` headers (`x-gemini-service-tier`, `x-vertex-ai-llm-shared-request-type`) to report truthfully in the TUI footer whether a requested gear `engaged` or `gear slipped`.
- **OpenRouter `402` pre-authorization guard**: Caps runaway output limits (`max_tokens`, `max_completion_tokens`, `max_output_tokens` > `65536`) across all OpenRouter requests — including `normal` gear on 1M-output models such as `google/gemini-4-carbon` and `google/gemini-4-hydrogen` — and bounds unset token limits to `65536` on non-normal tiers to prevent upfront daily credit-cap rejections.
- **Live endpoint & pricing inspector (`/gear status`)**: Queries OpenRouter's `/api/v1/models/{id}/endpoints` catalog to display available service tiers and per-million-token (`$ / 1M`) input/output pricing for the active model.
- **Branch-aware session persistence**: Stores gear shifts in Pi `CustomEntry` (`pi-gear.state`) entries so active gears restore cleanly across `/resume`, `/tree`, and `/fork` without polluting LLM context.

[Unreleased]: https://github.com/lumbroso-commons/pi-gear/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/lumbroso-commons/pi-gear/compare/v0.8.2...v0.9.0
[0.8.2]: https://github.com/lumbroso-commons/pi-gear/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/lumbroso-commons/pi-gear/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/lumbroso-commons/pi-gear/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/lumbroso-commons/pi-gear/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/lumbroso-commons/pi-gear/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/lumbroso-commons/pi-gear/compare/v0.6.3...v0.7.0
[0.6.3]: https://github.com/lumbroso-commons/pi-gear/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/lumbroso-commons/pi-gear/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/lumbroso-commons/pi-gear/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/lumbroso-commons/pi-gear/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/lumbroso-commons/pi-gear/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/lumbroso-commons/pi-gear/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/lumbroso-commons/pi-gear/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/lumbroso-commons/pi-gear/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/lumbroso-commons/pi-gear/compare/v0.1.0...v0.4.0
[0.1.0]: https://github.com/lumbroso-commons/pi-gear/releases/tag/v0.1.0
