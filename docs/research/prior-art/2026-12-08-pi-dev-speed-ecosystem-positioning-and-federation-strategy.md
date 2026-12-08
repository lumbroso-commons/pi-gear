# `pi.dev` Speed & Service-Tier Ecosystem: Primary-Source Prior-Art Survey, Positioning Taxonomy, and Maintainer Federation Strategy

- **Date**: 2026-12-08
- **Author**: Prism 4 (`prism@pi-gear`, `openrouter/google/gemini-4-neon`, Spectral Amethyst `#7A46B8`)
- **Commissioned by**: Jérémie Lumbroso & Graphite 4 (`graphite@consulate`, Gemini 4 Carbon)
- **Methodology**: Primary-source inspection of published npm tarballs (`scripts/ephemeral/2026-12-08-inspect-pi-packages.py`), live `api.npmjs.org` 30-day download telemetry (`2026-11-08` → `2026-12-07`), live `https://pi.dev/packages/*` pages, GitHub repositories, and direct comparison against `pi-gear` (`src/index.ts`, `ADR-0001`–`ADR-0005`).

---

## 1. Executive Summary & Headline Empirical Findings

An initial reconnaissance of `https://pi.dev/packages?name=speed` identified **9 packages**. A broader npm keyword sweep (`pi-package` × `flex | service-tier | fast | slow`) surfaced **3 additional high-signal packages** (`pi-service-tier`, `pi-flex-processing`, `pi-openai-codex-fast`) plus one sibling speedometer (`championswimmer/pi-gauge`), bringing this primary-source survey to **12 packages** across the `pi.dev` speed/tier ecosystem.

### Six Findings That Reshape `pi-gear`'s Positioning

1. **The ecosystem is crowded at `/fast`, thin at `/slow` (`flex`), and completely vacant at unified four-gear + OpenRouter + privacy diaeresis + served-tier verification.**
   - **Eight** packages expose fast/priority/ultrafast toggles or providers.
   - **Three** packages touch `flex` (`pi-flex-processing`, `@richardgill/pi-speed`, `pi-service-tier`), proving real demand (`pi-flex-processing` alone draws **2,798 downloads/month** despite being frozen on May 2026 GPT-5.4/5.5!).
   - **Zero** packages on `pi.dev` support **OpenRouter** service tiers (`flex`/`priority`/`ultrafast`/`default`), **zero** support `async` (`deferred`/batch), **zero** enforce `BAN FP4` quantization fidelity or `[ZDR]` / `blockHumanReview` privacy diaeresis, **zero** handle OpenRouter encrypted-reasoning endpoint pinning (`/gear unlock`), and **zero** display a live **engine-order telegraph** distinguishing *requested* from *provider-verified served* tiers (`engaged` vs. `slipped`) in the footer plus `/gear receipt` billing verification.
2. **`pi-service-tier` (`mavam`, 940/mo) and `@richardgill/pi-speed` (`richardgill`, 993/mo) are `pi-gear`'s two closest architectural cousins — and both carry concrete wire bugs we can gift back to their maintainers.**
   - `pi-service-tier` maps Anthropic `priority` to `service_tier: "auto"` (legacy enterprise Priority Tier commitment) instead of `speed: "fast"` (interactive fast mode), omits `X-Vertex-AI-LLM-Request-Type: shared` on Vertex, allows Vertex `flex` on Gemini 4 (unsupported on Vertex PayGo), and advertises `flex` on `openai-codex`.
   - `@richardgill/pi-speed` sends `service_tier: "flex"` to OpenAI Direct `gpt-6.2-*` (which removed synchronous `flex` in favor of Azure/Background Windows) and omits Anthropic's `fast-mode-2026-02-01` beta header on `claude-opus-5` and `claude-mythos-5-2`.
3. **`pi-model-speed` (`xuqianhui`, 1,068/mo) was UNPUBLISHED from npm on `2026-12-08T11:22:27Z` — and philosophically it is `pi-gear`'s exact antipode, not a passive speedometer.**
   - Its source repo (`xiaquwan1001/pi-extras`) was archived on `2026-12-04`, and the npm package was unpublished hours before this audit (though its card remains cached on `pi.dev/packages`).
   - Crucially, `pi-model-speed` explicitly performs **mid-session automatic model switching** (`setModel()` failover to a different model when a slow streak occurs, plus a virtual `auto` router). That makes it the clearest foil for `pi-gear`'s **`ADR-0002` Session-Identity Invariant**: *shift gears of the same model mind, never swap minds mid-conversation.*
4. **`pi-token-speed` (`gsanhueza`, 32,539/mo) and `pi-gauge` (`championswimmer`) are pure empirical speedometers — natural allies, zero competition.**
   - Installing `pi-gear` + `pi-token-speed` already works out of the box (non-overlapping hooks and status keys).
   - A tiny zero-dependency `pi.events` broadcast from `pi-gear` would unlock **gear-segmented TTFT/TPS telemetry** — preventing `pi-token-speed` from flashing red "Slow" when the user deliberately shifted into `/slow` (economy -50%)!
5. **`pi-fancy-footer` & `pi-agents` (`mavam`) already define zero-dependency `pi.events` protocols that `pi-gear` can adopt in ~35 lines.**
   - Supporting `pi-fancy-footer:widget` (`protocol: 1`) and `pi-agents:hooks:discover` (`protocol: 1`) lets `pi-gear` compose natively with Matthias Vallentin's popular footer and subagent ecosystem without adding a single npm dependency.
6. **Three concrete technical interop catches discovered for `pi-gear` itself (`src/index.ts`):**
   - **Catch 1 (bug in `pi-gear`)**: `resolveSurfaceId` (`src/index.ts:385`) matches `p.startsWith("openai-")` → `"openai-direct"`, which accidentally intercepts `pi-openai-codex-fast`'s custom providers (`"openai-codex-fast"`, `"openai-codex-ultrafast"`). Should exclude `openai-codex-fast` / `openai-codex-ultrafast` or match exact built-in `baseUrl`/provider IDs.
   - **Catch 2 (composition boundary with `pi-openai-codex-compat`)**: When `pi-openai-codex-compat` leaves `speed: "standard"` (default), `pi-gear` composes **cleanly in any load order** — `pi-openai-codex-compat` even copies `pi-gear`'s `body.service_tier` into `x-codex-routing-hint` and forwards raw WS/SSE events to `provider_stream_event`! When *both* configure non-standard speeds, last-registered `before_provider_request` silently wins.
   - **Catch 3 (`pi.dev/packages` card presentation)**: `pi-faster` achieves its crisp dark card preview via `"pi": { "image": "https://raw.githubusercontent.com/.../assets/banner.png" }` in `package.json`, and `pi.dev` truncates card descriptions around **~145 characters** (target **110–135 chars** for zero truncation).

---

## 2. Master Landscape Matrix (12 Ecosystem Packages vs. `pi-gear`)

Download figures are 30-day totals from `api.npmjs.org/downloads/point/last-month/<pkg>` (`2026-11-08` to `2026-12-07`, queried `2026-12-08`).

| Package | Category | Maintainer | Version (Modified) | Downloads/mo | Surfaces Covered | Gears / Tiers | Verified Served Tier? | Model-Identity Invariant (`ADR-0002`)? | Privacy / FP4 Diaeresis? |
|---|---|---|---|---:|---|---|---|---|---|
| **`pi-gear`** *(ours)* | **Universal Gearbox & Privacy Navigator** | Jérémie Lumbroso & crew | `0.1.0` *(v0.4.0 pre-pub)* | — | **15 surfaces** (OpenRouter, Anthropic, OpenAI, Azure/Foundry, Google Dev, Vertex, Bedrock, Fireworks, xAI, Mistral, Groq, DeepSeek, etc.) | **`async` · `slow` · `normal` · `fast` · `ultrafast`** + `strict` + `unlock` | **Yes — Telegraph** (`engaged` vs `slipped` in footer + `/gear receipt` billed ratio) | **Strict invariant** (refuses unsupported shifts; never swaps models; verified same-checkpoint Foundry alias table only) | **Yes** (`BAN FP4`, `blockHumanReview`/`data_collection: deny`, `[ZDR]` tags, switchable family, `/gear unlock`) |
| `pi-faster` | 1A: Fast-Only Toggle | Arnav Gupta (`championswimmer`) | `0.2.0` (`2026-11-30`) | **1,141** | Anthropic, OpenAI, Azure, Codex, Google Dev, Vertex | `fast` only | No (HTTP 402/403/429/529 → 10m pause only) | **Soft tension** (doesn't auto-swap, but UI prompts *"Switch to a model that supports it"*) | No |
| `pi-fast-lane` | 1A: Fast-Only Toggle | `sprinng` / `doccker` (fork of `studioarray/pi-openai-fast`) | `0.2.3` (`2026-10-10`) | **319** | Anthropic, OpenAI, Codex | `fast` only | **Partial** (reads Anthropic `usage.speed` to scale cost; no footer telegraph) | Preserved (no-op on unsupported) | No |
| `pi-llm-speed` | 1A: Fast-Only Toggle (Codex) | `jiadun.wt` (`WangTingYeYe`) | `0.1.0` (`2026-12-01`) | **361** | `openai-codex` only | `standard` · `fast` · `ultrafast` | No (README notes Codex echoes `default`) | Preserved (no-op on unsupported) | No |
| `pi-openai-codex-fast` *(bonus)* | 1A: Fast-Only Provider Wrapper | Kaan Ozdokmeci (`kaanozdokmeci`) | `0.0.31` (`2026-12-05`) | **3,641** | `openai-codex` only (registers `openai-codex-fast` & `openai-codex-ultrafast`) | `fast` · `ultrafast` | Pre-flight `/codex/models` catalog refusal | Preserved (same model ID under separate provider; rewrites history canonically to `openai-codex`) | No |
| `pi-flex-processing` *(bonus)* | 1B: Flex-Only Toggle | Laxman Patel (`laxman777`) | `0.1.2` (`2026-05-29`) | **2,798** | `openai` only (hardcoded `gpt-5.4`/`5.5`) | `normal` · `flex` | No | Preserved (falls back to `default` with warning) | No |
| `@richardgill/pi-speed` | 1C: Multi-Tier Toggle | Richard Gill (`richardgill`) | `0.1.2` (`2026-11-27`) | **993** | Anthropic (`claude-5`), OpenAI (`gpt-6.*`) | `off` · `flex` · `fast` · `ultrafast` | **Partial** (checks OpenAI `response.completed` `service_tier` to skip cost multiplier; no footer telegraph) | Preserved (process-scoped; host step-down via config) | No |
| `pi-service-tier` *(bonus)* | 1C: Multi-Tier Controller | Matthias Vallentin (`mavam`) | `0.7.1` (`2026-11-27`) | **940** | OpenAI, Codex, Anthropic, Google Dev, Vertex (+ multi-account aliases) | `flex` · `priority` · `standard` · `ultrafast` | No (README: *"bolts indicate requested tier; do not confirm"*) | Preserved (provider-level, no per-model check) | No |
| `pi-token-speed` | 2A: Pure Speedometer (Ally) | Gabriel Sanhueza (`gsanhueza`) | `0.13.1` (`2026-11-20`) | **32,539** | All providers (passive telemetry) | N/A (measures sliding-window TPS & TTFT) | N/A (empirical TPS/TTFT meter) | Preserved (read-only observer) | N/A |
| `pi-model-speed` | 2B: Telemetry + Auto-Failover | Qinghuan Xia (`xuqianhui` / `xiaquwan1001`) | *Unpublished `2026-12-08`* (was `0.7.0`) | **1,068** *(pre-unpub)* | Same-provider model pools | N/A (TTFT/TPOT + virtual `auto` router) | N/A (empirical TTFT/TPOT) | **Violates `ADR-0002`** (explicitly calls `setModel()` to swap to a *different* model on slow streaks) | No |
| `pi-openai-codex-compat` | 3: Provider Compat Shim | Kaan Ozdokmeci (`kaanozdokmeci`) | `0.0.41` (`2026-12-05`) | **7,944** | `openai-codex` + `openai` (Codex models) | `standard` · `fast` · `ultrafast` (plus full Codex runtime/tools/compaction) | Uses `/codex/models` catalog; forwards raw WS/SSE to `provider_stream_event` | Preserved (even *rejects* mid-branch model switches with native Codex checkpoints!) | No |
| `@zgltyq/pi-provider-kimi-code` | 3: Provider Shim (Kimi) | Leechael (`ZGltYQ`) | `0.4.1` (`2026-07-27`) | **616** | `kimi-coding` (`api.kimi.com/coding`, Anthropic or OpenAI protocol) | Model-ID speed (`kimi-for-coding` vs `kimi-for-coding-highspeed`) | N/A (separate model ID) | Separate model ID in `/model` | N/A |
| `pi-wallaby-provider` | 3: Provider Shim (Wallaby) | Wallaby Data (`Dawncoral` / `wallabytoken`) | `0.2.2` (`2026-11-18`) | **435** | `wallaby` (`api.wallabytoken.com/v1`, `openai-completions`) | Model-ID speed (`kimi-k3.1-pro` vs `kimi-k3.1-pro-highspeed`, 2× rate) | N/A (separate model ID) | Separate model ID in `/model` | N/A |

---

## 3. Exact Per-Package Primary-Source Profiles

### 3.1 `pi-faster` (`championswimmer`)
- **Maintainer & Repo**: Arnav Gupta (`championswimmer`) · `https://github.com/championswimmer/pi-faster` · MIT · `v0.2.0` (`2026-11-30`) · **1,141/mo**
- **Pi Manifest**: `{"image": "https://raw.githubusercontent.com/championswimmer/pi-faster/main/assets/banner.png", "extensions": ["./dist/index.js"]}` (0 deps, 2 peers).
- **Wire Mechanics** (verified in `package/fast-config.json`, `dist/fast.js`, `dist/index.js`):
  - Declarative JSON rule engine matching `(apis, providers, models, excludeModels, requires)` with non-overwriting ops (`set`, `append`, `setHeader`) in `before_provider_request`.
  - Anthropic GA (`claude-opus-5-5`, `fable-5-2`, `mythos-5-2`) → `speed: "fast"`; Anthropic `claude-opus-5` → `speed: "fast"` + `betas: ["fast-mode-2026-02-01"]`.
  - OpenAI / Azure / Codex (`gpt-*`, `o\d*`, `codex*`, excluding `gpt-oss`/`gpt-image`) → `service_tier: "priority"`.
  - Google Dev (`google-generative-ai`) → `config.serviceTier: "priority"`.
  - Vertex AI (`google-vertex`) → `config.httpOptions.headers["X-Vertex-AI-LLM-Shared-Request-Type"] = "priority"`.
  - Uses `after_provider_response` purely to detect HTTP `402/403/429/529` and auto-pause fast mode for 10 minutes.
  - Uses `ctx.ui.setStatus("pi-faster", "↯ fast" | "fast: paused")` and live-watched `~/.pi/agent/pi-faster.json` (which also propagates to subagents sharing the same Pi process!).
- **Philosophical Stance & `ADR-0002` Check**: Does not programmatically switch models, **but** when `/fast on` is run on an unsupported model it explicitly tells the user: `"Fast mode on, but this model has no fast mode. Switch to a model that supports it."` — a direct contrast with `pi-gear`'s session-identity doctrine.
- **Technical Gaps / Collegial Gifts**:
  - **Vertex dual-header nuance**: `fast-config.json` deliberately omits `X-Vertex-AI-LLM-Request-Type: shared` to let Provisioned Throughput take precedence; on PayGo-only GCP projects without PT reservations, Google's Vertex PayGo Priority/Flex docs require **both** `X-Vertex-AI-LLM-Request-Type: shared` and `X-Vertex-AI-LLM-Shared-Request-Type: priority` (`ADR-0004`).
  - **No `slow`/`flex` (-50%), no `async`, no OpenRouter, no served-tier verification** (cannot detect silent spillover to 1× standard).
  - **Bonus ecosystem synergy**: Arnav also maintains **`pi-gauge`** (live TTFT + TPS status bar) and **`pi-cache-graph`** (prompt-cache hit % timeline across turns) — natural companions to `pi-gear`'s cache-partition warnings!

### 3.2 `pi-model-speed` (`xuqianhui` / `xiaquwan1001`)
- **Maintainer & Repo**: Qinghuan Xia (`xuqianhui` on npm, `xiaquwan1001` on GitHub) · `https://github.com/xiaquwan1001/pi-extras` (archived read-only `2026-12-04`) · MIT · **Unpublished from npm on `2026-12-08T11:22:27.562Z`** (last published `v0.7.0`, **1,068/mo** prior to unpublish; card still cached on `pi.dev/packages`).
- **Wire & Runtime Mechanics** (verified from cached `pi.dev` / npm / GitHub README for `v0.7.0`):
  - Measures live TTFT, TPOT, and tok/s per model, runs background synthetic `/speed probe` samples across a provider's model pool, registers a read-only `model_health` agent tool + `before_agent_start` prompt section, registers a virtual `auto` model router (`pi.registerVirtualModel()`), and runs **slow-streak / stall failover**.
- **Philosophical Stance & `ADR-0002` Check — DIRECT ANTIPODE**:
  - Quote from README: *"If the current model is slow — TTFT over the threshold or TPOT over the threshold, bucketed by prompt size — for `window` consecutive turns, the extension switches to the fastest **other model of the same provider**"* (via `setModel(...)`, with a switch budget and cooldown).
  - Philosophically, `pi-model-speed` solves latency by **swapping the mind** (replacing the active model mid-conversation with a different model on the same provider). `pi-gear` solves latency *and* cost while **preserving the mind** (`ADR-0002` `D ∩ PS` continuity) by shifting *service-tier gears of the exact same model weights*.
- **Status Note**: Since `xiaquwan1001` archived `pi-extras` (consolidating other extensions into `xiaquwan1001/pi-plugins`) and unpublished `pi-model-speed` on Dec 8, verify before any outreach whether a successor exists under `xiaquwan1001/pi-plugins`.

### 3.3 `@richardgill/pi-speed` (`richardgill`)
- **Maintainer & Repo**: Richard Gill (`richardgill`) · `https://github.com/richardgill/pi-extensions/tree/main/extensions/speed` · `v0.1.2` (`2026-11-27`) · **993/mo** · 4 deps (`@richardgill/pi-config`, `@richardgill/pi-ui`, `minimatch`, `zod`).
- **Wire Mechanics** (verified in `package/src/config.ts`, `src/speed.ts`, `src/index.ts`):
  - Declarative `speed.jsonc` with Zod validation, `minimatch` globs on bare model IDs, and host-based step-down (`unavailable: { "gateway.example.com": ["ultrafast"] }` stepping down fastest→slowest).
  - Built-in families:
    - `claude-5` (`anthropic-messages`, `claude-opus-5-*`, `claude-fable-5-*`): `fast` → `{ speed: "fast" }`, `costMultiplier: 2`.
    - `gpt-6` (`openai-responses`, `gpt-6.*`): `ultrafast` (`service_tier: "ultrafast"`, `costMultiplier: 6`), `fast` (`service_tier: "priority"`), `flex` (`service_tier: "flex"`).
  - Process-scoped override stored on `globalThis[Symbol.for("@richardgill/pi-speed/live")]` (not persisted to session tree).
  - **Notable clever detail**: listens to `provider_stream_event` (`response.completed` / `response.incomplete`) via `servedOtherTier()` to **suppress** `scaleCost()` in `message_end` if OpenAI served a different tier! (Does not surface `engaged`/`slipped` in the footer or inspect Anthropic `usage.speed`.)
- **Philosophical Stance & `ADR-0002` Check**: Preserves model identity cleanly; steps down speed tiers rather than swapping models.
- **Technical Gaps / Collegial Gifts**:
  1. **`gpt-6.2` sync `flex` removal**: `gpt-6.*` sends `service_tier: "flex"` to `gpt-6.2-astra` and `gpt-6.2-sol` on OpenAI Direct, which no longer supports synchronous `flex` (`ADR-0004`; Azure OpenAI still does).
  2. **Anthropic rule gaps**: glob `claude-opus-5-*` misses un-dated `claude-opus-5`, omits `betas: ["fast-mode-2026-02-01"]` for Opus 5, and omits `claude-mythos-5-2`.
  3. **Ultrafast `gpt-6.2` promotional pricing**: hardcodes `costMultiplier: 6` for `gpt-6.*` ultrafast even though OpenAI prices `gpt-6.2-*` ultrafast at **3×** through Feb 28, 2027 PT (as verified in `ADR-0004` and `pi-openai-codex-compat`).
  4. **Missing surfaces**: No Google Dev, Vertex, OpenRouter, Azure, Bedrock, or Codex (`openai-codex-responses`); no session/branch persistence; no privacy/FP4 diaeresis.

### 3.4 `pi-llm-speed` (`jiadun.wt` / `WangTingYeYe`)
- **Maintainer & Repo**: `WangTingYeYe` (`jiadun.wt`) · `https://github.com/WangTingYeYe/pi-llm-speed` · `UNLICENSED` in npm metadata · `v0.1.0` (`2026-12-01`) · **361/mo** · 0 deps.
- **Wire Mechanics** (verified in `package/index.ts`):
  - Scoped strictly to `provider === "openai-codex" && api === "openai-codex-responses"`.
  - Clean 3-scope hierarchy (`session` via `pi.appendEntry` > `project` `.pi/llm-speed.json` gated by `ctx.isProjectTrusted()` > `global` `~/.pi/agent/llm-speed.json`).
  - **Clever zero-network capability discovery**: reads `${CODEX_HOME:-~/.codex}/models_cache.json` directly from disk to check per-model `service_tiers` / `additional_speed_tiers`, falling back to a static list (`gpt-6.2-sol` for ultrafast).
  - Injects `service_tier: "priority" | "ultrafast" | "default"` in `before_provider_request`.
  - README candidly documents live empirical verification: ChatGPT OAuth Codex responses echo `service_tier: "default"` even when streaming 7× faster on `ultrafast` (`1.71s` vs `12.10s`).
- **Philosophical Stance & `ADR-0002` Check**: Strictly preserves model and reasoning effort; never switches models or silently downgrades `ultrafast` to `fast`.
- **Technical Gaps / Collegial Gifts**: Single-provider (`openai-codex` only), no `slow`/`flex`, `UNLICENSED` field in `package.json` (likely unintentional — worth gently mentioning!). Also note its `${CODEX_HOME}/models_cache.json` trick is a great zero-network pattern `pi-gear` could credit/adopt for `openai-codex` capability checks!

### 3.5 `pi-fast-lane` (`sprinng` / `doccker`)
- **Maintainer & Repo**: `wwj` (`doccker` on GitHub, `sprinng` on npm) · `https://github.com/doccker/pi-fast-lane` · MIT · `v0.2.3` (`2026-10-10`) · **319/mo** · 0 deps (fork of `studioarray/pi-openai-fast`, inspired by `pi-better-openai`).
- **Wire Mechanics** (verified in `package/src/fast-request-injector.ts`, `src/anthropic-fast-cost.ts`, `src/footer-feedback.ts`):
  - OpenAI / Codex → `service_tier: "priority"`; Anthropic Messages → `speed: "fast"` + appends `"fast-mode-2026-02-01"` to `payload.betas` (preserving existing OAuth/thinking betas).
  - **Strong Anthropic telemetry engineering**: `AnthropicFastCostTracker` observes `provider_stream_event` (`message_start.message.usage.speed` and `message_delta.usage.speed`) and doubles `message.usage.cost` in `message_end` **only** when Anthropic actually reported `usage.speed === "fast"`.
  - Propagates fast preference to subagents via `PI_FAST_LANE_DESIRED=1` env var; supports `anthropic.fallbackOnReject` for OAuth missing-usage-credits `429` errors.
  - Default `footer.mode: "replace"` calls `ctx.ui.setFooter(...)` (cloning Pi's footer to render `fast` beside the model name), which can collide with other custom footers unless set to `"status"`.
- **Philosophical Stance & `ADR-0002` Check**: Preserves model identity; guards against leaking `speed: "fast"` into helper-model requests (`payload.model !== model.id`).
- **Technical Gaps / Collegial Gifts**:
  - **Stale Oct 2026 model list**: still includes retired/unsupported `anthropic/claude-opus-4-8` in default `supportedModels`, still sends the `fast-mode-2026-02-01` beta header unconditionally to GA models (`opus-5-5`, which no longer requires it), and misses `claude-fable-5-2`, `claude-mythos-5-2`, and `gpt-6.2-*`.
  - Fast-only; zero `slow`/`flex`, zero Google/Vertex/OpenRouter.

### 3.6 `pi-token-speed` (`gsanhueza`) — **Primary Ecosystem Ally (32,539/mo)**
- **Maintainer & Repo**: Gabriel Sanhueza (`gsanhueza`) · `https://github.com/gsanhueza/pi-token-speed` · MIT · `v0.13.1` (`2026-11-20`) · **32,539/mo** · 0 deps, 2 peers.
- **Wire & Runtime Mechanics** (verified in `package/src/index.ts`, `src/core/engine.ts`, `src/core/events.ts`):
  - Pure passive observer! Hooks ONLY `session_start`, `session_shutdown`, `message_start`, `message_update`, `agent_end` — **never** touches `before_provider_request`, `before_provider_headers`, `provider_stream_event`, or `setFooter` (uses `ctx.ui.setStatus`).
  - Clean modular `TokenSpeedEngine` with sliding-window TPS, burst/stall span compensation, automatic timer pause during tool execution, TTFT timing, authoritative token reconciliation on `agent_end`, and per-provider overrides (`providerOverrides` in `~/.pi/agent/settings.json`).
- **Composition with `pi-gear`**: **100% conflict-free today.** Both use distinct commands (`/tps` vs `/gear`, `/slow`, `/fast`, `/async`), distinct `setStatus` keys, and disjoint event hooks.
- **High-Leverage Federation Opportunity** (detailed in §5.2): `pi-token-speed` already has `providerOverrides` (thresholds/colors keyed by `providerId`). Because it cannot currently see what *gear* a turn ran in, a user running `/slow` (`flex`, -50%) gets lit up in **red `Slow`** (`0–15 tok/s`) even when the economy gear is working exactly as intended, and cannot see separate TPS baselines for `slow` vs. `normal` vs. `fast`! A zero-dependency `pi.events` signal from `pi-gear` solves both cleanly.

### 3.7 `pi-openai-codex-compat` (`kaanozdokmeci` / `2h2d-co`) — **Major Runtime Compat Partner (7,944/mo)**
- **Maintainer & Repo**: Kaan Ozdokmeci (`kaanozdokmeci`) · `https://github.com/2h2d-co/pi-openai-codex-compat` · MIT · `v0.0.41` (`2026-12-05`) · **7,944/mo** · 3 deps, 4 peers.
- **Wire & Runtime Mechanics** (verified in `request-options.ts`, `service-tier.ts`, `codex-transport-request-headers.ts`, `footer.ts`):
  - Full Codex CLI `0.149.1` compatibility layer for `openai-codex` (ChatGPT login) and `openai` (API key for Codex-catalog models): WebSocket + SSE transport, native `remote_compaction_v2`, `apply_patch`, `exec_command`/`write_stdin`, `web.run`, `image_gen.imagegen`.
  - Sets `service_tier` (`priority` / `ultrafast`) via its own `before_provider_request` handler (`request-options.ts`) from `/codex-settings` (`speed` / `speedByModel`).
  - Pre-validates Codex plan entitlements against `/codex/models` (Pro $200 vs Pro $500 vs Enterprise), tracks `x-models-etag`, and prices `gpt-6.2-*` ultrafast at 3× through Feb 28, 2027 PT and 6× thereafter.
- **Philosophical Stance & `ADR-0002` Check**: Strongly aligned! Even *rejects* mid-branch model switches while a native Codex compaction checkpoint is active (`model-policy.ts`).
- **Exact `before_provider_request` & Footer Composition Audit**:
  1. **When `pi-openai-codex-compat` `speed` is `"standard"` (its default)**: `configServiceTier()` returns `undefined` → it **does not touch `payload.service_tier`**! Therefore `pi-gear` composes **cleanly in any load order**.
  2. **Automatic header & stream propagation**: After `before_provider_request`, `pi-openai-codex-compat`'s transport builds `x-codex-routing-hint: model=${body.model};tier=${body.service_tier}` (`codex-transport-request-headers.ts:55–69`) and forwards every raw WebSocket/SSE event to `provider_stream_event`. So `pi-gear`'s injected `service_tier` automatically flows into Codex routing hints and `pi-gear`'s telegraph receives `response.completed`!
  3. **Conflict mode**: If a user configures `speed: "fast" | "ultrafast"` in `/codex-settings` *and* activates a non-normal gear in `pi-gear`, both handlers overwrite `service_tier` unconditionally — **last-registered extension wins silently**.
  4. **Footer composition**: `CodexFooter` wraps Pi's `FooterComponent` and explicitly reads `footerData.getExtensionStatuses()` (`footer.ts:296`), so `pi-gear`'s `setStatus` telegraph renders cleanly inside it!

### 3.8 `@zgltyq/pi-provider-kimi-code` (`ZGltYQ` / Leechael)
- **Maintainer & Repo**: Leechael (`ZGltYQ`) · `https://github.com/ZGltYQ/pi-provider-kimi-code` · MIT · `v0.4.1` (`2026-07-27`) · **616/mo**.
- **Wire Mechanics** (verified in `package/index.ts`):
  - Registers custom provider `"kimi-coding"` via `pi.registerProvider(...)` using OAuth device flow (or `KIMI_API_KEY`) against `https://api.kimi.com/coding` (`anthropic-messages` default or `openai-completions` via `KIMI_CODE_PROTOCOL=openai`).
  - Exposes speed as a **separate model ID**: `kimi-for-coding` (Kimi K2.7 Code) vs. `kimi-for-coding-highspeed` (Kimi K2.7 Code HighSpeed), alongside `k3` and `k3-256k`. Does **not** register `before_provider_request`.
- **Composition with `pi-gear`**: `resolveSurfaceId("kimi-coding", ...)` returns `undefined` → **100% clean no-op**; `pi-gear` never mutates its requests or headers.
- **Future Federation Hook**: Same pattern as Microsoft Foundry (`ADR-0004 QST-DEPLOYMENT-ALIAS-RULE Option B`): if Leechael / Moonshot confirm `kimi-for-coding-highspeed` uses identical checkpoint weights to `kimi-for-coding`, `pi-gear` can optionally bridge `/fast` via `VERIFIED_SAME_CHECKPOINT_ALIASES`!

### 3.9 `pi-wallaby-provider` (`Dawncoral` / `wallabytoken`)
- **Maintainer & Repo**: Wallaby Data Pty Ltd (`Dawncoral` / `wallabytoken`) · `https://github.com/Dawncoral/pi-wallaby-provider` · MIT · `v0.2.2` (`2026-11-18`) · **435/mo** · 0 deps.
- **Wire Mechanics** (verified in `package/extensions/index.ts`):
  - Clean, zero-custom-wire provider registering `"wallaby"` (`baseUrl: "https://api.wallabytoken.com/v1"`, `api: "openai-completions"`, `$WALLABY_API_KEY`) with dynamic `/models` + `pricing.json` discovery.
  - Exposes `kimi-k3`, `kimi-k3.1-pro` (`$1.80/$9.00`), and `kimi-k3.1-pro-highspeed` (`$3.60/$18.00` — exact 2.0× rate, identical 1M context, 131k max out, `$0.18` cache read, identical `thinkingLevelMap`). Does **not** register `before_provider_request`.
- **Composition with `pi-gear`**: `resolveSurfaceId("wallaby", ...)` returns `undefined` → **100% clean no-op**.
- **Future Federation Hook**: Textbook candidate for `ADR-0004 Option B` same-checkpoint `/fast` bridging (`wallaby:fast:kimi-k3.1-pro` → `kimi-k3.1-pro-highspeed`) once Wallaby confirms checkpoint identity!

### 3.10 Bonus Discovery A: `pi-service-tier` (`mavam` / Matthias Vallentin) — **Closest Multi-Provider Cousin**
- **Maintainer & Repo**: Matthias Vallentin (`mavam`) · `https://github.com/mavam/pi-service-tier` · MIT · `v0.7.1` (`2026-11-27`) · **940/mo** · 0 deps, 3 peers.
- **Wire Mechanics** (verified in `package/domain.ts`, `service-tier.ts`, `agent-hooks.ts`):
  - Covers 5 providers (`openai`, `openai-codex`, `anthropic`, `google`, `google-vertex`) plus multi-account aliases (e.g., `pi-multi-pass`'s `anthropic-2` matched by exact `api` + `baseUrl`!).
  - Supports global defaults via interactive `/service-tier` modal (`~/.pi/agent/service-tier.json`), `--service-tier` CLI flag, and branch-aware session overrides via `/fast` and `/ultrafast` (`pi.appendEntry`).
  - **Two exemplary zero-dependency `pi.events` integrations**:
    1. `pi-fancy-footer:widget` / `pi-fancy-footer:ready` (`protocol: 1`) — renders `⚡` / `⚡⚡` in `pi-fancy-footer`.
    2. `pi-agents:hooks:discover` (`protocol: 1`) — captures effective tier snapshot when `pi-agents` spawns a child agent and replays it in `onAgentRequest`.
- **Three High-Value Wire Bugs We Can Gift Matthias**:
  1. **Anthropic `/fast` mismatch (`domain.ts:74`)**: maps `priority` → `service_tier: "auto"` (Anthropic's enterprise Priority Tier commitment) rather than `speed: "fast"` (interactive fast mode on Opus 5.5 / Fable 5.2 / Mythos 5.2 / Opus 5).
  2. **Vertex AI missing `X-Vertex-AI-LLM-Request-Type: shared` + Gemini 4 `flex` (`domain.ts:171–186`)**: only sets `X-Vertex-AI-LLM-Shared-Request-Type` without the companion `shared` header, and allows `flex` on Gemini 4 models (Vertex PayGo Flex is capped at Gemini 3.8).
  3. **OpenAI `flex` eligibility**: exposes `flex` on `openai-codex` (ChatGPT OAuth backend does not offer `flex`) and sends `flex` to OpenAI Direct `gpt-6.2-*` (removed synchronous `flex`).
- **Missing vs. `pi-gear`**: Zero OpenRouter, zero per-model capability checks, zero served-tier verification (README explicitly notes bolts only show *requested* tier), zero `strict` lock, zero FP4/ZDR diaeresis, zero `/gear receipt`.

### 3.11 Bonus Discovery B: `pi-flex-processing` (`laxman-patel`) — **Proof of Economy-Tier Demand**
- **Maintainer & Repo**: Laxman Patel (`laxman777`) · `https://github.com/laxman-patel/pi-flex-processing` · MIT · `v0.1.2` (`2026-05-29`) · **2,798/mo** · 0 deps.
- **Wire Mechanics** (verified in `package/extensions/openai-flex.ts`):
  - `/flex [on|off|toggle|status]` (alias `/openai-flex`), branch-aware session persistence, hardcoded ONLY to `provider === "openai"` and `gpt-5.4*` / `gpt-5.5*`.
- **Strategic Signal**: Nearly **2,800 downloads/month** for a single-provider, 6-month-old `flex` toggle proves that cost-conscious Pi users actively hunt for 50%-off economy processing — yet every newer multi-provider package (`pi-faster`, `pi-fast-lane`, `pi-llm-speed`) chased only `/fast`!

### 3.12 Bonus Discovery C: `pi-openai-codex-fast` (`kaanozdokmeci`) — **Interop Bug Catch in `pi-gear`**
- **Maintainer & Repo**: Kaan Ozdokmeci (`kaanozdokmeci`) · `https://github.com/2h2d-co/pi-openai-codex-fast` · MIT · `v0.0.31` (`2026-12-05`) · **3,641/mo**.
- **Wire Mechanics** (verified in `package/index.ts`):
  - Registers separate providers `openai-codex-fast` and `openai-codex-ultrafast` delegating to `streamOpenAICodexResponses` with `serviceTier: "priority" | "ultrafast"`, pre-checking `/codex/models` and canonically saving messages under `provider: "openai-codex"`.
- **Concrete Interop Bug Caught in `pi-gear` (`src/index.ts:385`)**:
  - `pi-gear`'s `resolveSurfaceId` checks `if (p === "openai" || p === "openai-codex" || p.startsWith("openai-")) return "openai-direct"`.
  - That prefix check matches `"openai-codex-fast"` and `"openai-codex-ultrafast"`! If a user installs both packages and engages `/slow` in `pi-gear`, `pi-gear` will try to inject `service_tier` onto a provider whose entire purpose is hard-locking `priority`/`ultrafast`.
  - **Fix (for Pinion 4 / Graphite 4)**: Exclude `p === "openai-codex-fast" || p === "openai-codex-ultrafast"` in `resolveSurfaceId` (or match multi-account OpenAI aliases by exact `api` + official `baseUrl`, following `pi-service-tier`'s clean pattern!).

---

## 4. Ecosystem Taxonomy & `pi-gear`'s Distinct Positioning

Dividing the `pi.dev` landscape cleanly along its natural joints (*diaeresis*):

```
                    ┌────────────────────────────────────────────────────────┐
                    │         pi.dev Inference Speed & Tier Spectrum         │
                    └────────────────────────────────────────────────────────┘
                                                │
       ┌────────────────────────────────────────┼────────────────────────────────────────┐
       ▼                                        ▼                                        ▼
  CATEGORY 1                               CATEGORY 2                               CATEGORY 3
  Request-Tier Controllers                 Empirical Observers & Routers            Provider Compat Shims
  ────────────────────────                 ─────────────────────────────            ─────────────────────
  1A. Fast-Only Toggles                    2A. Pure Speedometers (ALLIES)           • pi-openai-codex-compat (7.9K/mo)
      • pi-faster (1.1K/mo)                    • pi-token-speed (32.5K/mo)          • @zgltyq/pi-provider-kimi-code
      • pi-fast-lane (319/mo)                  • pi-gauge (championswimmer)         • pi-wallaby-provider
      • pi-llm-speed (361/mo)
      • pi-openai-codex-fast (3.6K/mo)     2B. Model-Swapping Failover (ANTIPODE)
  1B. Flex-Only Toggle                         • pi-model-speed (1.1K/mo,
      • pi-flex-processing (2.8K/mo)             unpublished Dec 8 — swaps models!)
  1C. Partial Multi-Tier Controllers
      • @richardgill/pi-speed (993/mo)
      • pi-service-tier (940/mo)
       │
       ▼
  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │  pi-gear — UNIVERSAL FOUR-GEAR INFERENCE NAVIGATOR & PRIVACY DIAERESIS                   │
  │  • Full 4-gear bidirectional spectrum: async · slow (flex/spot -50%) · normal · fast     │
  │  • 15 provider surfaces including first-class OpenRouter JIT endpoint & ZDR catalog      │
  │  • Engine-Order Telegraph: requested vs. provider-verified served (engaged vs. slipped)  │
  │  • Provider-verified billing audit (/gear receipt: sticker vs. billed ratio)             │
  │  • Model-Identity & Fidelity Invariant: never swaps models (ADR-0002) + BAN FP4          │
  │  • Privacy Diaeresis: data_collection: deny, [ZDR] tagging, switchable family, unlock    │
  └──────────────────────────────────────────────────────────────────────────────────────────┘
```

### Why `pi-gear` Is Structurally Distinct (Not "Another `/fast` Toggle")

Every existing Category 1 extension stops at **sending a request flag** ("hope for the best"). `pi-gear` is the only package on `pi.dev` built around **five non-negotiable guarantees**:

1. **Bidirectional Cost × Time Navigation (Economy + Speed, Not Just Speed)**: First-class `/slow` (`flex`/`spot`, typically −50%) and `/async` (`deferred`/overnight freight) alongside `/fast` (`priority`) and `/gear ultrafast` — serving both the 2,800/mo economy-mode audience (`pi-flex-processing`) and the interactive fast-mode audience in one consistent gearbox.
2. **Closed-Loop Verification (The Engine-Order Telegraph)**: Providers silently shed tier requests under load or privacy constraints. `pi-gear` reads response streams and headers on every turn (`service_tier`, `usage.speed`, `usageMetadata.serviceTier`, `usageMetadata.trafficType`, `modelVersion`, `chunk.provider`) so the footer distinguishes **armed** (your order) from **engaged** (engine room confirmed) vs. **slipped→1×** (with exact cause: `busy` vs. `zdr`) — backed by `/gear receipt` showing sticker vs. provider-billed totals (`0.500×`).
3. **First-Class OpenRouter & 15-Surface Wire Accuracy**: The only Pi package supporting OpenRouter's live endpoint catalog, `strict` tier pinning (`allow_fallbacks: false` + `provider.only`), 402 pre-auth `max_tokens` bounding, dynamic 32k endpoint capping, plus SDK-verified wire rules across 15 surfaces (`@google/genai` `config.serviceTier`, Vertex dual headers + Gemini 4 `flex` exclusion, OpenAI vs. Azure `gpt-6.2` split, Bedrock `serviceTier.type`, Fireworks `spot`, Groq 1× `flex` trap protection).
4. **Session Identity & Weight Fidelity (`ADR-0002` + `BAN FP4`)**: Never swaps models mid-conversation (the explicit philosophical opposite of `pi-model-speed`) and bans `fp4`/`mxfp4`/`nvfp4`/`int4` quantization on OpenRouter so shifting gears changes *latency and price*, never *who is thinking* or *model fidelity*.
5. **Privacy & Encryption-Domain Diaeresis (`ADR-0005`)**: Unbundles the coercive privacy/cost binary — defaults to `data_collection: "deny"` (blocking training & human review like Google Contributor Tier), labels `[ZDR]` vs. `[non-ZDR]` endpoints honestly, prefers switchable encryption domains on turn 1 when ZDR isn't required, and provides explicit `/gear unlock` when migrating encrypted-reasoning sessions across endpoints (leaving `$PI_SESSION_FILE` untouched).

---

## 5. Concrete Technical Interoperability Proposals

### 5.1 Proposed Zero-Dependency `pi.events` Contract (For Speedometers & Footers)

Instead of coupling to any specific extension, `pi-gear` can emit two tiny, versioned, zero-dependency events on Pi's built-in `pi.events` bus (and optionally listen to `pi-fancy-footer` and `pi-agents`):

```ts
// 1. Outbound telemetry contract (emitted by pi-gear — consumable by pi-token-speed, pi-gauge, pi-cache-graph, etc.)
// Channel: "pi-gear:state" (emitted on session_start, gear shift, model_select, and on "pi-gear:query")
interface PiGearStateEvent {
  protocol: 1;
  source: "pi-gear";
  gear: "async" | "slow" | "normal" | "fast" | "ultrafast";
  strict: boolean;
  surface?: string;
  modelId?: string;
  status: "idle" | "armed" | "engaged" | "slipped" | "unverified";
  servedTier?: string;         // e.g. "flex", "spot", "priority", "fast", "default"
  slipCause?: "busy" | "zdr";
  expectedPriceMultiplier?: number;
}

// Channel: "pi-gear:turn-verified" (emitted on message_end / stream completion once served tier is known)
interface PiGearTurnVerifiedEvent {
  protocol: 1;
  source: "pi-gear";
  provider: string;
  surface?: string;
  modelId: string;
  requestedGear: "async" | "slow" | "normal" | "fast" | "ultrafast";
  servedTier?: string;
  verification: "engaged" | "slipped" | "unverified";
  slipCause?: "busy" | "zdr";
  billedRatio?: number;        // e.g. 0.500 when provider-verified
}
```

**Why speedometer authors will love this (concrete win for `pi-token-speed` & `pi-gauge`):**
- `pi-token-speed` can add optional `gearOverrides` (or simply show `[slow]` / `[fast]` beside `TPS: 18.4 tok/s`) so a deliberate `/slow` (`flex`, −50%) turn doesn't trigger a misleading red "Slow" warning, and users can empirically compare `slow` vs. `normal` vs. `fast` tok/s & TTFT in real time!
- `pi-cache-graph` (`championswimmer`) can annotate gear shifts on its cache-hit % timeline so users immediately see why a single turn dipped after crossing a `cachePool` boundary!

### 5.2 Native Zero-Dependency Adoption of `mavam`'s Ecosystem Protocols
1. **`pi-fancy-footer` (`pi-fancy-footer:widget` / `pi-fancy-footer:ready`, `protocol: 1`)**: Emit `pi-gear`'s compact telegraph glyph + state (`⚙︎ slow · flex`, `⚡︎ fast`, `⚠︎ slow · slipped`) with widget ID `pi-gear.telegraph` — zero package dependency, works automatically for every `pi-fancy-footer` user.
2. **`pi-agents` (`pi-agents:hooks:discover`, `protocol: 1`)**: Register a `pi-gear` namespace hook so subagents spawned by `pi-agents` inherit the parent session's gear (`slow`/`fast`/`strict`) cleanly without mutating sibling sessions.

### 5.3 Hardening `pi-gear`'s Own `before_provider_request` Composability
1. **Fix `resolveSurfaceId` (`src/index.ts:385`)**: Exclude `openai-codex-fast` and `openai-codex-ultrafast` from `p.startsWith("openai-")` so `pi-openai-codex-fast` is never mutated by `pi-gear`.
2. **Respect sibling-set `service_tier` / `speed` on `normal` & warn on conflict**: On non-OpenRouter surfaces, if `activeGear !== "normal"` and `payload.service_tier` (or `payload.speed`) is *already* set to a different value by an earlier extension (e.g., `pi-openai-codex-compat` configured to `speed: "fast"`), emit a one-time notice explaining the two-extension overlap so neither silently clobbers the other.

---

## 6. Maintainer-by-Maintainer Outreach & Federation Strategy

**Guiding Ethos**: Zero ego, generous prior-art attribution in `pi-gear`'s `README.md`, **lead with a genuinely helpful technical gift** (verified wire findings from our Model Council / Pi SDK audit) before ever asking for an integration or cross-link.

| Priority | Maintainer & Package | Relationship | Concrete Gift to Lead With | Collegial Federation Ask / Next Step |
|---|---|---|---|---|
| **P1 (Ally)** | **Gabriel Sanhueza (`gsanhueza`)** — `pi-token-speed` (`32.5K/mo`) | Pure speedometer ally | Praise the clean `TokenSpeedEngine` + `providerOverrides` + stall-compensated sliding window; note `pi-gear` README recommends `pi-token-speed` as its companion speedometer. | Open a lightweight GitHub Discussion/Issue proposing optional zero-dep listener on `pi-gear:state` / `pi:service-tier` so `/slow` economy turns don't show alarming red "Slow" thresholds and users can tag/compare TTFT & TPS per gear. |
| **P1 (Cousin + Ecosystem Hub)** | **Matthias Vallentin (`mavam`)** — `pi-service-tier` (`940/mo`), `pi-fancy-footer`, `pi-agents` | Closest multi-provider cousin + protocol author | Gift 3 verified wire catches from `pi-service-tier/domain.ts`: (1) Anthropic `service_tier: "auto"` vs. interactive `speed: "fast"`, (2) Vertex `X-Vertex-AI-LLM-Request-Type: shared` + Gemini 4 `flex` exclusion, (3) `openai-codex` / OpenAI Direct `gpt-6.2` sync `flex` status. | Confirm `pi-fancy-footer` (`protocol: 1`) and `pi-agents:hooks:discover` (`protocol: 1`) integration specs so `pi-gear` supports both out of the box; explore whether `pi-service-tier` and `pi-gear` can share a vendor-neutral `pi:service-tier` event schema. |
| **P1 (Cousin + Cockpit Triad)** | **Arnav Gupta (`championswimmer`)** — `pi-faster` (`1.1K/mo`), `pi-gauge`, `pi-cache-graph` | Fast-mode cousin + telemetry ally | Thank him for setting the gold standard on `pi.dev` card presentation (`pi.image` banner) and declarative `fast-config.json`; share our Vertex PayGo dual-header nuance (PT vs. PayGo-only accounts). | Propose zero-dep `pi-gear:state` event interop with **`pi-gauge`** (tag TTFT/TPS by gear) and **`pi-cache-graph`** (mark gear-shift cache-pool transitions on the cache timeline); cross-credit `pi-faster` in `pi-gear`'s `README.md`. |
| **P2 (Runtime Partner)** | **Kaan Ozdokmeci (`kaanozdokmeci`)** — `pi-openai-codex-compat` (`7.9K/mo`), `pi-openai-codex-fast` (`3.6K/mo`) | Deep Codex/OpenAI runtime partner | Compliment the extraordinary Codex `0.149.1` wire fidelity (`x-codex-routing-hint` propagation, raw WS/SSE `provider_stream_event` forwarding, `FooterComponent` status passthrough, and `gpt-6.2` 3×/6× ultrafast pricing). Share that we fixed `pi-gear`'s `resolveSurfaceId` so it never interferes with `pi-openai-codex-fast`. | Confirm a shared convention for `before_provider_request` `service_tier` ownership (e.g., if `speed` in `/codex-settings` is `"standard"`, `pi-gear` drives `service_tier`; document clean composition in both READMEs). |
| **P2 (Cousin)** | **Richard Gill (`richardgill`)** — `@richardgill/pi-speed` (`993/mo`) | Multi-tier cousin | Praise his `servedOtherTier()` stream check and host-based step-down (`unavailable`); gift 3 wire catches (`gpt-6.2` OpenAI Direct `flex` removal, `claude-opus-5` beta header + `claude-mythos-5-2`, and `gpt-6.2` 3× ultrafast promo pricing through Feb 28, 2027). | Acknowledge `@richardgill/pi-speed` in `pi-gear`'s `README.md` prior art; exchange notes on `provider_stream_event` served-tier verification across providers. |
| **P3 (Cousin)** | **`doccker` / `sprinng`** — `pi-fast-lane` (`319/mo`) | Fast-mode cousin | Credit his `AnthropicFastCostTracker` (`usage.speed` stream verification) as standout prior art; share a friendly heads-up that `claude-opus-4-8` fast mode is retired and `opus-5-5` / `fable-5-2` / `mythos-5-2` no longer need the beta header. | Prior-art acknowledgment in `README.md`. |
| **P3 (Cousin)** | **`WangTingYeYe` (`jiadun.wt`)** — `pi-llm-speed` (`361/mo`) | Codex toggle cousin | Credit his clean zero-network `${CODEX_HOME}/models_cache.json` capability reader and `ctx.isProjectTrusted()` project-scope gating; gently note `package.json` currently publishes as `UNLICENSED` on npm. | Prior-art acknowledgment in `README.md`. |
| **P3 (Flex Pioneer)** | **Laxman Patel (`laxman-patel`)** — `pi-flex-processing` (`2.8K/mo`) | Economy-tier pioneer | Credit `pi-flex-processing` as the first Pi extension to bring 50%-off `flex` mode to Pi chat UI; offer an updated OpenAI `gpt-6.1`/`o3` vs. `gpt-6.2` eligibility note if he wants to refresh `SUPPORTED_FLEX_MODELS` (or link users needing multi-provider/OpenRouter `flex` to `pi-gear`). | Prior-art acknowledgment in `README.md`; optional friendly PR/issue with updated model table. |
| **P3 (Provider Shims)** | **Wallaby (`Dawncoral`)** (`pi-wallaby-provider`) & **Leechael (`ZGltYQ`)** (`@zgltyq/pi-provider-kimi-code`) | Custom Kimi providers | Confirm `pi-gear` composes as a 100% clean no-op with their providers today. | Ask whether `kimi-k3.1-pro` ↔ `kimi-k3.1-pro-highspeed` (Wallaby) and `kimi-for-coding` ↔ `kimi-for-coding-highspeed` (Kimi Code) serve identical model weights — if attested, offer to add first-class `/fast` bridging via `pi-gear`'s verified same-checkpoint table (`ADR-0004 Option B`). |
| **Observe Only** | **Qinghuan Xia (`xuqianhui` / `xiaquwan1001`)** — `pi-model-speed` *(unpublished Dec 8)* | Philosophical foil | No unsolicited outreach while package is unpublished and `pi-extras` archived; cite respectfully in `pi-gear` design docs if contrasting *model failover* vs. *same-model gear shifting*. | Monitor `xiaquwan1001/pi-plugins` if a successor publishes. |

---

## 7. `pi.dev/packages` Card Anatomy & Positioning Inputs for Mint 5

Direct inspection of `docs/research/prior-art/2026-12-08-pi-dev-package-cards.png` and live `pi.dev/packages/*` pages establishes exact physical constraints for `pi-gear`'s gallery card:

1. **Card Description Budget (`package.json` `"description"`)**:
   - `pi.dev` renders roughly **3 lines (~140–150 chars)** before ellipsizing (`pi-model-speed` clips at char ~148: `"...route a virtual..."`; `pi-faster` fits comfortably on 2 lines at **103 chars**).
   - **Sweet spot**: **110–138 characters** — never clipped, scans in 2 seconds next to `pi-faster` and `pi-service-tier`.
   - **Current `pi-gear` description (`package.json`)**: `145 chars` (*"Universal four-gear inference control (async, slow/flex -50%, normal, fast/priority) and engine-order telegraph verification for the Pi coding-agent harness."* — right on the clipping edge, and breaks Mint 5's Strike №147 rule against promising `-50%` as universal or leaking `flex` before engagement!).
2. **Card Image (`package.json` `"pi.image"`)**:
   - Confirmed from `pi-faster` and `pi-checklist`: `pi.dev/packages` pulls the card thumbnail directly from `"pi": { "image": "https://raw.githubusercontent.com/jlumbroso/pi-gear/main/assets/banner.png" }` (1200×630 dark banner — currently in progress with Pinion 4!). Without `pi.image`, `pi.dev` shows a generic empty grid box (as seen on `pi-model-speed`).
3. **What Makes a Scroller Stop on `pi-gear` vs. Every Other Card**:
   - Every sibling card says either *"toggle `/fast`"* (`pi-faster`, `pi-fast-lane`, `pi-llm-speed`) or *"service-tier controls"* (`pi-service-tier`, `@richardgill/pi-speed`).
   - Only `pi-gear` can truthfully claim in one crisp breath:
     - **Four gears, both directions**: economy (`slow`/`async`) **and** speed (`fast`/`ultrafast`) — same model, never swapped.
     - **15 surfaces + OpenRouter** (no other card mentions OpenRouter).
     - **Verified served tier** (engine-order telegraph: requested vs. served + receipt) + **no-FP4 / privacy-clean** routing.

---

## 8. Generative Doubts Surfaced (Second Directive)

1. **Should `pi-gear`'s gallery card even mention the word "diaeresis"?** *Doubt*: "Diaeresis" is deeply clarifying inside `README.md` and ADRs, where readers have 30 seconds to appreciate the Platonic/orthographic metaphor. On a 125-char `pi.dev/packages` card, an unfamiliar Greek word could cost scannability — better to let the card speak plain concrete craft (*same model, 4 gears, 15 surfaces + OpenRouter, verified served tier, no-FP4 / no-training*) and let `README.md` unpack *Diaeresis* in section 2! (Routing directly to Mint 5 for strike!)
2. **Should `pi-gear` also add `service-tier`, `flex`, `slow`, `speed`, `openrouter`, `zdr` to `package.json` `"keywords"`?** *Evidence*: Jérémie found the prior art via `https://pi.dev/packages?name=speed`. `pi-gear`'s current `package.json` keywords do **not** include `"speed"` or `"slow"`! Adding `"speed"`, `"slow"`, `"priority"`, `"zdr"` (alongside existing `"pi-package"`, `"service-tier"`, `"flex"`, `"fast-mode"`, `"openrouter"`) ensures `pi-gear` surfaces on *both* `name=speed` and `name=flex` searches on `pi.dev/packages`! (Flagging for Pinion 4 / Graphite 4!)
3. **Shared `pi:service-tier` event channel vs. `pi-gear:*`?** *Doubt*: Emitting `pi-gear:state` works immediately, but if `mavam` (`pi-service-tier`), `championswimmer` (`pi-faster`/`pi-gauge`), and `gsanhueza` (`pi-token-speed`) are open to a shared vendor-neutral `pi:service-tier:state` (`protocol: 1`) channel, the whole Pi ecosystem gets one universal gearbox↔speedometer bus. Worth offering both (`pi-gear:state` now, co-authoring `pi:service-tier` with `mavam` + `gsanhueza` if they're game).

---

*Verified against primary sources on 2026-12-08 using `scripts/ephemeral/2026-12-08-inspect-pi-packages.py`.*
