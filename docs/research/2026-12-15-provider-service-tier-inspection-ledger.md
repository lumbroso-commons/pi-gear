# Provider Service-Tier Inspection Ledger — Live December 2026 Audit

- **Inspection Date**: `2026-12-15`
- **Inspector**: Vernier 4 (`vernier@pi-gear`, `openrouter/google/gemini-4-neon`)
- **Codebase Audited**: `pi-gear` v0.7.1 (`src/surfaces.ts`, `src/openrouter.ts`, `src/payload.ts`, `src/telegraph.ts`, `src/batch/adapters.ts`, `src/types.ts`) & `@earendil-works/pi-ai` v1.8.0
- **Methodology**: Primary vendor documentation fetched live/cached on `2026-12-15`, live unauthenticated OpenRouter `/api/v1/models/<id>/endpoints` & `/api/v1/endpoints/zdr` catalog queries across 13 flagship models, and `@earendil-works/pi-ai` v1.8.0 runtime inspection. Every cell distinguishes **verified primary-source facts** from **unverified/undocumented vendor areas**.

---

## Executive Summary of Catches

Auditing all **16 surfaces** (OpenRouter + 15 direct vendor surfaces) against December 2026 primary documentation uncovered **6 concrete wire/policy bugs fixed in this cycle** and **4 architectural/roadmap items routed to the core engine crew**:

### Fixed in `src/surfaces.ts`, `src/types.ts`, & `src/telegraph.ts` (with regression tests)

1. **Mistral `fast` wire dialect bug (Critical)**: `src/surfaces.ts` previously sent `service_tier: "priority"` with `fallbackBehavior: "hard-error"` and `strictSupported: true`. Mistral's official Priority Tier documentation (`https://docs.mistral.ai/inference/priority-tier`, fetched `2026-12-15`) specifies that the **request** parameter only accepts `"auto"` (attempt Priority Tier, fall back to Standard when unavailable/over custom limits) or `"standard_only"` (default when omitted). Only the **response** (`usage.service_tier`) returns `"priority"` or `"standard"`. Fixed to send `service_tier: "auto"`, `fallbackBehavior: "spillover"`, `strictSupported: false`.
2. **OpenAI Direct `slow` (`flex`) model regex drift (High)**: OpenAI's official Background & Pricing docs (`2026-12-15`) confirm **`gpt-6.3-astra`** is live and excluded from `flex` (*"Starting with GPT-6.2 Astra and Sol, new models launch without Flex processing"*), while **`gpt-6-sol`** *does* support `flex`. Previously `oai-flex-deny-62` (`^gpt-6[.-]2`) missed `gpt-6.3-astra` and `oai-flex-eligible` missed `gpt-6-sol`. Expanded deny pattern to `^(gpt-6[.-][2-9]|gpt-[7-9])` and added `sol` to `gpt-6-(astra|sol|luna)`.
3. **Google Gemini Developer API model regex bugs (Medium)**: Previously `^gemini-(4|3\.|2\.5)` simultaneously **missed** `gemini-3-flash-preview` (hyphen after `3`, not dot) and **over-matched** `gemini-2.5-pro` / `gemini-2.5-flash` (Google's official Flex & Priority tables list all four Gemini 4 models, Gemini 3.x models, and **only `gemini-2.5-flash-lite`** from 2.5). Tightened supported pattern to `^gemini-(4|3(\.|-|$)|2\.5-flash-lite)` with an explicit deny rule for `^gemini-2\.5-(pro|flash($|-))`, and noted Priority pricing is `1.75×–2.0×` (`+75–100%`).
4. **Google Vertex AI Claude `fast` & `slow` header-leak guard (Medium-High)**: `google-vertex` previously matched only `gemini-` models, so a Claude model on `google-vertex` fell through to `"unknown"` and could inherit Gemini's `X-Vertex-AI-LLM-Shared-Request-Type` headers in `buildHeaderPatch`. Added explicit `google-vertex` Claude rules: `slow` unsupported; `fast` supports `claude-fable-5-2` / `claude-mythos-5-2` via body `speed: "fast"` **without** `anthropic-beta: fast-mode-2026-02-01` (which Anthropic explicitly documents returns HTTP `400` on Google-managed Claude on Google Cloud), and denies unsupported Claude models cleanly.
5. **Cerebras missing surface & 1.0× `flex` billing-trap guard (Medium)**: `cerebras` is a built-in Pi provider (`@earendil-works/pi-ai` v1.8.0) and now documents `service_tier: "priority" | "default" | "auto" | "flex"` (published `2026-11-17`, dedicated endpoints only). Crucially, during preview **all Cerebras tiers bill identically at `1.0×`** (`flex` grants higher overflow rate limits and optional `queue_threshold` header, NOT a discount). Added `"cerebras"` surface to `src/types.ts` & `src/surfaces.ts`, blocking `slow` (same 1.0× trap protection as Groq) and wiring `fast` (`service_tier: "priority"`, spillover to `"auto"`).
6. **DeepSeek Direct missing policy rows + updated UTC off-peak schedule (Medium)**: `"deepseek-direct"` existed in `SurfaceId` and `resolveSurfaceId` with zero rows in `SURFACE_GEAR_POLICIES`. Added explicit `slow` and `fast` unsupported rules documenting DeepSeek's live December 2026 automatic clock-based 50% off-peak schedule (peak is `01:00–04:00` and `06:00–10:00 UTC` Mon–Fri excluding Chinese public holidays; all other hours are 50% off automatically with no `service_tier` field). Also added `serviceTier.type` extraction in `src/telegraph.ts` for AWS Bedrock ConverseStream metadata compatibility.

### Routed to Core Engine Crew (Pinion 4 & Graphite 4) via `docs/inbox/`

1. **`google-vertex` `/async` Deferred adapter gap**: `src/surfaces.ts` marks `google-vertex` `async` (`mode: "deferred"`, `endpoint: "interactions"`) as `supported`, but `src/batch/adapters.ts` only implements 5 surfaces (`openrouter`, `anthropic-direct`, `claude-platform-aws`, `openai-direct`, `google-dev`). `README.md` has been aligned to state clearly which 5 `/async` adapters are live today vs. policy-tracked roadmap.
2. **OpenAI Responses API Background Completion Windows (`2h` −30% / `8h` −40%)**: Public beta on `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna` via `background: true`, `service_tier: "default"`, `background_options.completion_window: "2h" | "8h"`. Candidate for `/async --window 2h|8h` as OpenAI winds down `flex`.
3. **Additional `/async` batch adapters & discount traps**: Mistral (`/v1/batch`, −50%), Groq (Batch API, −50%, does not stack with prompt caching), AWS Bedrock (Batch Inference, −50%, supported on Claude), Azure OpenAI (Batch deployments, −50%), and xAI (`/v1/batches`, **−20% only** on `grok-4.7`/`4.6`/`4.5`/`4.3`/`4.20-*`, 0% on other models). Together AI's Batch API runs chat models at **1.0× standard rates** (50% discount applies only to `whisper-large-v3` and `parakeet-tdt-0.6b-v3`).
4. **Anthropic-managed Claude on Google Cloud**: Distinct from Google-managed Vertex `:rawPredict`, supports `speed: "fast"` on `claude-opus-5-5`, `claude-fable-5-2`, and `claude-mythos-5-2`. Worth evaluating a dedicated base-URL matcher if Pi adds a first-party provider entry for it.

---

## Provider-by-Provider Audit Receipts (`2026-12-15`)

### 1. OpenRouter (`openrouter`)
- **Primary Docs**:
  - `https://openrouter.ai/docs/guides/features/service-tiers.md` (fetched `2026-12-15`)
  - `https://openrouter.ai/docs/guides/features/batch-api` (fetched `2026-12-15`)
  - Live API probes: `GET /api/v1/models/<id>/endpoints` & `GET /api/v1/endpoints/zdr` (`2026-12-15`)
- **Tiers & Wire**:
  - `async`: `POST /api/v1/batches` (~50% off, 24h target on most providers, up to 96h on Google Vertex; inline JSON requests, 200 MB cap, 30-day artifact retention; batch endpoints never train on data; **incompatible with `zdrRequired`**).
  - `slow`: `service_tier: "flex"`. OpenRouter tries `flex` endpoints first sorted by price; **price-bounded fallback** only falls back to endpoints whose input and output prices are both ≤ a flex endpoint's (otherwise capacity errors surface). `:floor` variant mixes default + flex sorted by price.
  - `normal`: `service_tier: "default"` (disables `:nitro`/`:floor` tier admission while preserving standard tier).
  - `fast`: `service_tier: "priority"` (or `"fast"` accepted equivalently). Priority endpoints first sorted by throughput, falls back to default endpoints (billed at actual served endpoint's rate). `:nitro` mixes default + priority sorted by throughput.
  - `ultrafast`: `service_tier: "ultrafast"` (ultrafast → priority → default fallback).
- **Echo Verification**: Top-level `service_tier` (Responses & Chat Completions) or `usage.service_tier`. Normalizes base labels to `"default"`, except Anthropic Messages API which preserves `"standard"`.
- **KV-Cache, Auth & ZDR Traps**:
  - **FP4 quantization traps (verified live `2026-12-15`)**: `openai/gpt-oss-120b` serves `parasail/fast` (`priority`) at `fp4`; `deepseek/deepseek-v4.1-flash` serves `relace/prime` (`priority`) at `fp4` and `wafer/us` at `mxfp4`. `pi-gear` bans `fp4`/`mxfp4`/`nvfp4`/`int4` via `provider.quantizations` allowlist + endpoint filtering.
  - **ZDR pruning**: On Gemini 4 Carbon/Neon/Hydrogen, `google-ai-studio/flex` is `[non-ZDR]` while `google-vertex/global` is `[ZDR]` (so account-level Google ZDR silently prunes `flex`). On Claude Opus 5.5 / Fable 5.2, `anthropic/fast` is `[non-ZDR]`. On OpenAI `gpt-6.1-sol` / `gpt-6.2-sol`, `openai/flex`, `openai/fast`, and `openai/ultrafast` are `[ZDR]`. On `x-ai/grok-4.7`, `xai/zdr/priority` is `[ZDR]`.
  - **Encrypted-reasoning 3-cable pin**: Once an earlier endpoint generates `reasoning.encrypted` / `thinkingSignature` blocks, OpenRouter's `Filter by Encrypted Payload Endpoint` pins the session to that slug. `pi-gear` avoids this via turn-1 `preferSwitchableFamily` (and dynamically clamps `max_tokens` to `google-ai-studio`'s `32,768` cap on Gemini 4 Carbon) and provides `/gear unlock` for mid-session migration.
  - **Pre-authorization `402` guard**: Unbounded `max_tokens` on 943k-output models triggers upfront balance checks; `pi-gear` bounds non-normal gears to `65,536` (or the endpoint's lower cap).

#### Live OpenRouter Catalog Snapshot (`2026-12-15`)

| Model | `flex` (`slow`) | `priority` (`fast`) | `ultrafast` | Notable ZDR / FP4 / Cap Receipts |
|---|---|---|---|---|
| `google/gemini-4-carbon` | `google-ai-studio/flex` (`$2/$10`, 0.5×, non-ZDR) | `google-vertex/global/priority` (ZDR) & `google-ai-studio/priority` (`$7.20/$36`, 1.8×) | — | `google-ai-studio` std `maxOut=32,768` |
| `google/gemini-4-neon` | `google-ai-studio/flex` (`$1.50/$7.50`, 0.5×, non-ZDR) | `google-vertex/global/priority` (ZDR) & `google-ai-studio/priority` (`$5.40/$27`, 1.8×) | — | `google-ai-studio` std `maxOut=65,536` |
| `google/gemini-4-hydrogen` | `google-ai-studio/flex` (`$0.75/$3.75`, 0.5×, non-ZDR) | `google-vertex/global/priority` (ZDR) & `google-ai-studio/priority` (`$2.70/$13.50`, 1.8×) | — | `google-ai-studio` std `maxOut=65,536` |
| `google/gemini-4-argon` | — (Vertex only on OR) | `google-vertex/global/priority` (`$7.20/$36`, 1.8×, ZDR) | — | No `google-ai-studio/flex` on OR yet |
| `anthropic/claude-opus-5.5` | — | `anthropic/fast` (`$8/$40`, 2.0×, non-ZDR) | — | `amazon-bedrock` & `google-vertex/global` std ZDR |
| `anthropic/claude-fable-5.2` | — | `anthropic/fast` (`$16/$80`, 2.0×, non-ZDR) | — | All 4 endpoints currently non-ZDR |
| `openai/gpt-6.3-astra` | — | `openai/fast` (`priority`) | — | No `flex` or `ultrafast` |
| `openai/gpt-6.2-sol` | — | `openai/fast` (`$4/$20`, 2.0×, ZDR) | `openai/ultrafast` (`$6/$30`, 3.0× promo, ZDR) | `flex` excluded per OpenAI policy |
| `openai/gpt-6.1-sol` | `openai/flex` (`$1/$5`, 0.5×, ZDR) | `openai/fast` (`$4/$20`, 2.0×, ZDR) | `openai/ultrafast` (`$12/$60`, 6.0×, ZDR) | Full 3-tier ZDR coverage |
| `openai/gpt-oss-120b` | — | `parasail/fast` (`q=fp4` **BANNED**) | — | 7 of 20 endpoints are `fp4` |
| `deepseek/deepseek-v4.1-flash` | `deepinfra/fp8/flex`, `fireworks/spot`, `fireworks/us/spot` | `deepinfra/fp8/priority`, `parasail/fast` (`fp8`), `crusoe/fp8/fast`, `relace/prime` (`fp4` **BANNED**) | — | `wafer/mxfp4` & `relace/prime` (`fp4`) filtered by `BAN FP4` |
| `deepseek/deepseek-v4-pro` | `deepinfra/fp8/flex` (`fp8`) | `deepinfra/fp8/priority` (`fp8`) | — | `relace/fp4` filtered by `BAN FP4` |
| `x-ai/grok-4.7` | — | `xai/zdr/priority` (ZDR, `$4/$12`, 2.0×), `xai/priority` (non-ZDR) | — | Both ZDR and non-ZDR priority available |

---

### 2. OpenAI Direct & Codex (`openai-direct` — `openai`, `openai-codex`)
- **Primary Docs**:
  - `https://developers.openai.com/api/docs/guides/fast-mode` (fetched `2026-12-15`)
  - `https://developers.openai.com/api/docs/guides/flex-processing` (fetched `2026-12-15`)
  - `https://developers.openai.com/api/docs/guides/ultrafast-mode` (fetched `2026-12-15`)
  - `https://developers.openai.com/api/docs/guides/background` (fetched `2026-12-15`)
  - `https://developers.openai.com/api/docs/guides/batch` (fetched `2026-12-15`)
  - `https://developers.openai.com/api/docs/pricing` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: `/v1/batches` (24h, −50%, up to 50k requests / 200 MB, covers `gpt-6.3-astra`, `gpt-6.2-*`, `gpt-6.1-*`, `gpt-6-*`). **New in public beta**: Responses API `background: true` + `background_options.completion_window: "2h"` (−30%) or `"8h"` (−40%) with `service_tier: "default"` on `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna` (supports multi-turn continuations; shares Batch/Background rate limits).
  - `slow`: `service_tier: "flex"` (−50%, 15-minute recommended client timeout). **Beta winding down**: excluded on `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, and all future models; eligible on `gpt-6.1-*`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-*`, `o3`, `o4-mini`.
  - `normal`: Omit or `service_tier: "default"`.
  - `fast`: Priority processing was **renamed Fast mode on July 30, 2026**. Both `service_tier: "fast"` and `service_tier: "priority"` are accepted identically (2.0× standard; up to 2.5× speed; silently downgrades on rapid ramp spikes).
  - `ultrafast`: `service_tier: "ultrafast"` on `gpt-6.2-astra`, `gpt-6.2-sol` (**3.0× promotional pricing through `2027-02-28` PT**, reverting to **6.0× on `2027-03-01`**), `gpt-6-astra`, and `gpt-6.1-sol` (6.0×). Not listed for `gpt-6.3-astra` yet.
- **Echo Verification**: Top-level `service_tier` on terminal `response.completed` / `response.incomplete` event (non-terminal SSE lifecycle events echo `"auto"` placeholders — `pi-gear` ignores `response.created`/`in_progress`/`queued`). GPT-5.6 and earlier echo `"priority"` whether `"priority"` or `"fast"` was sent; `pi-gear` accepts both `["priority", "fast"]`.
- **KV-Cache, Auth & ZDR Traps**:
  - **ChatGPT / Codex Subscription OAuth (`isUsingOAuth`)**: Subscription sign-in runs under OpenAI's managed `"auto"` quota scheduler and rejects pay-per-token `service_tier: "flex"` (and ignores API priority/ultrafast). `pi-gear` blocks tier injection on `subscription_oauth` to avoid `400`s and suppresses unfollowable downshift reminders.
  - **Shared sync KV cache**: Prompt caching (`in_memory` 5–10m and `24h` retention via `prompt_cache_key`) applies across `default`/`flex`/`fast`; cached input discounts apply before tier multipliers.

---

### 3. Azure OpenAI & Microsoft Foundry (`azure-openai`)
- **Primary Docs**:
  - `https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/flex-processing` (updated `2026-12-03`, fetched `2026-12-15`)
  - `https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/priority-processing` (updated `2026-11-24`, fetched `2026-12-15`)
  - `https://platform.claude.com/docs/en/build-with-claude/fast-mode` (fetched `2026-12-14`)
- **Tiers & Wire**:
  - `async`: Azure Batch deployments (24h, −50%; separate deployment type, not yet wired in `src/batch/adapters.ts`).
  - `slow`: `service_tier: "flex"` (−50%, Global Standard deployments only). Beginning Sept 25, 2026, unsupported models return HTTP `400` `invalid_request_error` and capacity exhaustion returns `429` with **no automatic fallback to Standard**.
  - `normal`: Omit or `service_tier: "default"`.
  - `fast`: `service_tier: "priority"` on GPT models (Global Standard / Data Zone Standard; defined TPS latency targets e.g. `99% > 80 TPS` on `gpt-6-sol`). **For Claude on Microsoft Foundry**: Fast mode uses dedicated same-checkpoint deployment IDs (`claude-opus-5-5-fast`, `claude-fable-5-2-fast`, `claude-mythos-5-2-fast`) and requires **omitting `speed`** (standard deployments reject `speed: "fast"`). `pi-gear` handles this via `VERIFIED_SAME_CHECKPOINT_ALIASES`.
- **KV-Cache, Auth & ZDR Traps**:
  - Foundry Claude `-fast` deployments **do not share prompt caches** with standard deployments (`ai.azure.com/catalog/models/claude-opus-5-5-fast`).

---

### 4. Anthropic Direct (`anthropic-direct`)
- **Primary Docs**:
  - `https://platform.claude.com/docs/en/build-with-claude/fast-mode` (fetched `2026-12-14`)
  - `https://platform.claude.com/docs/en/build-with-claude/prompt-caching` (fetched `2026-12-15`)
  - `https://platform.claude.com/docs/en/api/service-tiers` (fetched `2026-12-15`)
  - `https://platform.claude.com/docs/en/build-with-claude/batch-processing` (fetched `2026-12-15`)
  - `https://platform.claude.com/docs/en/release-notes/overview` (updated `2026-12-15`)
- **Tiers & Wire**:
  - `async`: `POST /v1/messages/batches` (−50%, 24h target; stacks with prompt caching; optional `output-300k-2026-03-24` beta header raises `max_tokens` to 300k). Incompatible with `speed: "fast"`, `stream`, `fallbacks`, and `max_tokens: 0`.
  - `slow`: **Unsupported** — Anthropic has no synchronous `flex` tier.
  - `normal`: Standard default (note: `service_tier: "auto" | "standard_only"` is solely for legacy committed Priority Tier agreements, which are deprecated for new purchase and exclude all Claude 5 / 5.5 models).
  - `fast`: `speed: "fast"` on `/v1/messages` (2.0× standard, up to 2.5× output tokens/sec).
    - **GA (no beta header)**: `claude-fable-5-2` (`$16/$80`), `claude-mythos-5-2` (`$16/$80`), `claude-opus-5-5` (`$8/$40`).
    - **Research preview (requires `anthropic-beta: fast-mode-2026-02-01`)**: `claude-opus-5` (`$10/$50`).
    - **Excluded / Retired**: `claude-opus-4-8` (removed Nov 30, 2026 → returns error), `claude-opus-4-7` (removed → returns error), `claude-opus-4-6` (removed → silently runs at `"standard"` if beta header sent!), all Sonnet (`sonnet-5-5`) and Haiku (`haiku-5-5`) models, and pre-5.2 Fable/Mythos.
  - `ultrafast`: **Unsupported**.
- **Echo Verification**: `usage.speed` (`"fast"` | `"standard"`).
- **KV-Cache, Auth & ZDR Traps**:
  - **CRITICAL KV-CACHE TRAP**: Anthropic's official cache invalidation table confirms toggling `speed` between `"fast"` and `"standard"` **leaves `tools` cached (✓) but invalidates `system` (✘) and `messages` (✘)**, triggering a full uncached prefix rewrite. `pi-gear` warns before mid-session pool shifts when estimated rebuild cost exceeds `cacheWarningMinUsd` (`$0.50` default).
  - **Priority Tier commitment conflict**: Fast mode is unavailable on accounts with an active Priority Tier commitment.
  - **Preserved-thinking prefix checks**: Mutating anything ahead of preserved `thinking` blocks fails cryptographic verification with HTTP `400`.

---

### 5. Google Gemini Developer API (`google-dev` — `google`)
- **Primary Docs**:
  - `https://ai.google.dev/gemini-api/docs/flex-inference` (fetched `2026-12-15`)
  - `https://ai.google.dev/gemini-api/docs/priority-inference` (fetched `2026-12-15`)
  - `https://ai.google.dev/gemini-api/docs/batch-api` (fetched `2026-12-14`)
  - `https://ai.google.dev/gemini-api/docs/logs-datasets` & `interactions-overview` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: `POST /v1beta/models/<model>:batchGenerateContent` (−50%, 24h target, inline or JSONL file; `generateContent` API only).
  - `slow`: `params.config.serviceTier = "flex"` in `@google/genai` (verified in installed `@google/genai` `generateContentConfigToMldev` serializer; `service_tier: "flex"` in Interactions REST). −50% cost, 1–15m target latency, sheddable best-effort capacity.
  - `normal`: Omit (`standard`).
  - `fast`: `params.config.serviceTier = "priority"` (**1.75×–2.0×**, documented as "+75–100% more than Standard"; graceful server-side downgrade to `standard` when dynamic limits are exceeded).
- **Exact Supported Models (11 models, identical for Flex & Priority)**: `gemini-4-carbon`, `gemini-4-argon`, `gemini-4-neon`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.1-pro-preview`, `gemini-3-flash-preview`, and **`gemini-2.5-flash-lite` ONLY** from 2.5 (excludes `gemini-2.5-pro` & `gemini-2.5-flash`).
- **Echo Verification**: `x-gemini-service-tier` response header + `usageMetadata.serviceTier`.
- **KV-Cache, Auth & ZDR Traps**:
  - **OAuth / AI Ultra subscription**: Included plan quota does not support pay-per-token `flex`/`priority`; `pi-gear` blocks tier overrides when `isUsingOAuth` is true.
  - **Data retention**: Paid tier retains logs/interactions for 55 days by default (configurable 7/14/28/55d; free tier 1d); not strict ZDR (contrast Vertex AI ZDR).

---

### 6. Google Vertex AI (`google-vertex` — Gemini & Claude on Google Cloud)
- **Primary Docs**:
  - `https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/flex-paygo` (fetched live `2026-12-15`)
  - `https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/priority-paygo` (fetched live `2026-12-15`)
  - `https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier` (fetched `2026-12-14`)
  - `https://platform.claude.com/docs/en/build-with-claude/claude-on-vertex-ai` & `fast-mode` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: Vertex Interactions **Deferred Tier** (`service_tier: "deferred"`, `background: true`, `store: true`, `locations/global` ONLY, −50%, 24h target, 7-day state retention, shares Flex RPM quota of 3,000 RPM) supports all Gemini 4 models (`neon`, `hydrogen`, `carbon`, `argon` + cyber-permissive) & Gemini 3.x. Also Vertex Batch Prediction (−50%). *(Note: `src/batch/adapters.ts` does not yet implement the Vertex Interactions adapter; tracked as roadmap.)*
  - `slow` (Gemini): Dual headers `X-Vertex-AI-LLM-Request-Type: shared` + `X-Vertex-AI-LLM-Shared-Request-Type: flex` (`global` endpoint ONLY, −50%). **Still excludes Gemini 4** as of `2026-12-15`! Exact 12-model list is capped at `gemini-3.8-flash` / `gemini-3.8-flash-cyber` down to `gemini-3-flash-preview`.
  - `slow` (Claude on Vertex): **Unsupported**.
  - `fast` (Gemini): Dual headers `X-Vertex-AI-LLM-Request-Type: shared` + `X-Vertex-AI-LLM-Shared-Request-Type: priority` (supports all Gemini 4 models + Gemini 3.x; downgrades to `ON_DEMAND` if capacity unavailable).
  - `fast` (Claude on Google Cloud): Body `speed: "fast"` on `claude-fable-5-2` / `claude-mythos-5-2` (Google-managed `:rawPredict`) and also `claude-opus-5-5` on Anthropic-managed Google Cloud. **TRAP**: Sending `anthropic-beta: fast-mode-2026-02-01` returns HTTP `400` on Google-managed Claude — `pi-gear` omits it.
- **Echo Verification**: Gemini echoes `usageMetadata.trafficType` (`ON_DEMAND_FLEX` | `ON_DEMAND_PRIORITY` | `ON_DEMAND`); Claude echoes `usage.speed` (`"fast"` | `"standard"`).
- **KV-Cache, Auth & ZDR Traps**:
  - Vertex Deferred Tier requires `store: true` (7-day state retention) and is **incompatible with `zdrRequired`** (blocked by `pi-gear`).
  - Regional/multi-regional endpoints reject `flex` and `deferred` with `400` — `global` endpoint is required.

---

### 7. Amazon Bedrock (`aws-bedrock`) & Claude Platform on AWS (`claude-platform-aws`)
- **Primary Docs**:
  - `https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html` (fetched `2026-12-15`)
  - `https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5.md` (fetched `2026-12-15`)
  - `https://docs.aws.amazon.com/bedrock/latest/userguide/batch-inference.html` (fetched `2026-12-15`)
  - `https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - **Amazon Bedrock (`bedrock-runtime` / ConverseStream)**: `serviceTier: { type: "flex" | "priority" | "default" }` (also account-level `"reserved"`). Flex (−50%) and Priority (~1.75×) are supported on Nova, DeepSeek, Qwen, Mistral, and GPT-OSS models, **but explicitly disabled on Anthropic Claude models** (confirmed on live Claude Opus 5 model card: Standard ✓, Priority ✗, Flex ✗, Reserved ✗, Batch ✓). Note: Bedrock `bedrock-runtime` rejects top-level automatic `cache_control` with `400` (explicit breakpoints required).
  - **Claude Platform on AWS (`aws-external-anthropic.{region}.api.aws`)**: Anthropic-operated Messages API billed via AWS Marketplace. Supports `/v1/messages/batches` (−50%, wired in `pi-gear` `/async`) and full prompt caching; **Fast mode (`speed: "fast"`) and Flex are NOT available**.

---

### 8. Fireworks AI (`fireworks`)
- **Primary Docs**:
  - `https://docs.fireworks.ai/serverless/serverless-modes` (published `2026-12-11`, fetched `2026-12-15`)
  - `https://docs.fireworks.ai/guides/batch-inference.md` (live fetched `2026-12-15`, `Last-Modified: Tue, 15 Dec 2026 17:37:31 GMT`)
- **Tiers & Wire**:
  - `async`: **Batch API is STILL PAUSED** (*"Batch is paused. We're moving to a more secure way of running Batch jobs."*). `pi-gear` correctly refuses `async` on Fireworks.
  - `slow`: `service_tier: "spot"` (−50%, preserves exact wire model ID, best-effort, no automatic fallback to Standard). *(Note: Fireworks also offers separate `Flex`, `Fast`, and `Ultra-fast` model IDs; `pi-gear` uses `service_tier: "spot"` and `"priority"` to preserve `ADR-0002` model-ID invariance.)*
  - `fast`: `service_tier: "priority"` (prioritized above Standard, less likely to `503` load-shed).
- **Echo Verification**: Top-level `service_tier` (`"spot"` | `"priority"` | `"default"`).
- **ZDR**: Serverless Spot/Flex inherit Standard Serverless ZDR policy.

---

### 9. xAI / Grok (`xai`)
- **Primary Docs**:
  - `https://docs.x.ai/developers/advanced-api-usage/priority-processing` (`docs.grok.com`, updated `2026-12-11`, fetched `2026-12-15`)
  - `https://docs.grok.com/developers/pricing.md` (updated `2026-12-10`)
  - `https://docs.grok.com/openapi.json` (updated `2026-12-03`)
  - `https://docs.grok.com/developers/advanced-api-usage/batch-api` (updated `2026-12-10`)
- **Tiers & Wire**:
  - `async`: `POST https://api.x.ai/v1/batches` (24h target). **TRAP**: Discount is **20% off (0.8×)** — NOT 50% off — and applies **only** to `grok-4.7`, `grok-4.6`, `grok-4.5`, `grok-4.3`, `grok-4.20-multi-agent-0309`, `grok-4.20-0309-reasoning`, `grok-4.20-0309-non-reasoning` (other models run at 1.0×). *(Not yet wired in `src/batch/adapters.ts`.)*
  - `slow`: **Unsupported** (no synchronous flex tier).
  - `fast`: `service_tier: "priority"` (OpenAPI also accepts `"fast"` interchangeably; 2.0× across all token types; prompt-cache discounts apply **before** the 2× multiplier).
- **Echo Verification**: Top-level `service_tier` (`"priority"` or `"default"` on fallback; xAI only bills 2× when `"priority"` is echoed).

---

### 10. Mistral AI (`mistral`)
- **Primary Docs**:
  - `https://docs.mistral.ai/inference/priority-tier` (fetched full markdown `2026-12-15`)
  - `https://docs.mistral.ai/inference/batch-processing` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: Mistral Batch API (−50%, 24h window; not yet wired in `src/batch/adapters.ts`).
  - `slow`: **Unsupported** (no synchronous flex tier).
  - `normal`: Omit or `service_tier: "standard_only"`.
  - `fast`: **`service_tier: "auto"`** (NOT `"priority"`! Fixed in `src/surfaces.ts`!). Requests Priority Tier when the organization has an active Priority Tier agreement and is within model-specific custom limits; **spills over to Standard Tier** when limits/capacity are exceeded. Billed at **1.75×** standard list pricing (applied after up to 90% prompt-cache discount).
- **Echo Verification**: `usage.service_tier` (`"priority"` | `"standard"`).

---

### 11. Groq (`groq`)
- **Primary Docs**:
  - `https://console.groq.com/docs/flex-processing` (fetched `2026-12-14`)
  - `https://console.groq.com/docs/batch` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: Groq Batch API (−50%, 24h–7d window on `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`, `meta-llama/llama-guard-4-12b`; **TRAP**: batch discount does **not** stack with prompt-caching discounts). *(Not yet wired in `src/batch/adapters.ts`.)*
  - `slow`: **Blocked by `pi-gear` (`1.0×` billing trap!)** — Groq's `service_tier: "flex"` offers 10× higher rate limits (paid customers only, fails fast with HTTP `498 capacity_exceeded`) **at full 1.0× on-demand pricing** (zero discount!).
  - `fast`: Standard on-demand is already LPU-accelerated; no discounted/premium speed tier.

---

### 12. Cerebras (`cerebras`) — *Newly Added Surface*
- **Primary Docs**:
  - `https://inference-docs.cerebras.ai/capabilities/service-tiers` (published `2026-11-17`, fetched `2026-12-14`)
  - `https://inference-docs.cerebras.ai/capabilities/batch` (published `2026-11-17`, fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: Batch API (24h guaranteed completion, ~50% savings, Private Preview / REST-only).
  - `slow`: **Blocked by `pi-gear` (`1.0×` preview billing trap!)** — Cerebras `service_tier: "flex"` provides separate overflow rate limits and optional `queue_threshold` (`50–20000ms`) on **dedicated endpoints only**, **but bills identically at 1.0× during preview** (no discount).
  - `fast`: `service_tier: "priority"` (dedicated endpoints only; not available on Shared Inference Developer Tier; 1.0× during preview; retries at standard priority if unavailable).
- **Echo Verification**: Top-level `service_tier` (`"priority"` when served at high priority; `"auto"` when retried at standard priority).

---

### 13. DeepSeek Direct (`deepseek-direct`)
- **Primary Docs**:
  - `https://api-docs.deepseek.com/quick_start/pricing` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - **No per-request `service_tier` parameter** (`slow` and `fast` explicitly `unsupported` in `src/surfaces.ts`).
  - **Automatic clock-based 50% off-peak pricing (ACTIVE as of `2026-12-15`)**:
    - **Peak hours (1.0×)**: `01:00–04:00 UTC` and `06:00–10:00 UTC`, Monday–Friday (excluding Chinese public holidays).
    - **Off-peak hours (0.5×)**: All other hours automatically, including weekends and Chinese public holidays in full (`deepseek-flash` [DeepSeek-V4.1-Flash-1214]: `$0.15/$0.60` off-peak vs `$0.30/$1.20` peak; `deepseek-v4-pro`: `$0.66/$1.98` off-peak vs `$1.32/$3.96` peak).
  - *(For per-request synchronous `flex` or `priority` on DeepSeek V4.1 Flash / V4 Pro at any hour, route through OpenRouter where DeepInfra `fp8/flex`, Fireworks `spot`, and DeepInfra `fp8/priority` are live.)*

---

### 14. Together AI (`together`)
- **Primary Docs**:
  - `https://docs.together.ai/docs/inference/batch/overview` (published `2026-12-01`, fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: Batch API (24h window, 50k requests / 100 MB, separate rate-limit pool). **CRITICAL DISCOUNT TRAP**: 50% off applies **ONLY** to two audio models (`openai/whisper-large-v3` and `nvidia/parakeet-tdt-0.6b-v3`); **all chat/LLM models in Together Batch run at 1.0× standard rates!**
  - `slow` / `fast`: **Unsupported** (no synchronous `flex` or `priority` tier on serverless chat models).

---

### 15. Cohere (`cohere`)
- **Primary Docs**:
  - `https://docs.cohere.com/docs/compatibility-api` (updated `2026-12-07`)
  - `https://cohere.com/pricing` (updated `2026-12-15`)
- **Tiers & Wire**:
  - Compatibility API explicitly lists **`service_tier` under Unsupported parameters**. Token-billed Command models are normal-only (`slow`, `fast`, `async` unsupported; hourly GPU Model Vault is separate dedicated hosting).

---

### 16. Moonshot / Kimi (`moonshotai` — `moonshotai`, `moonshotai-cn`, `kimi-coding`) — *Added in `ADR-0012`*
- **Primary Docs**:
  - `https://platform.kimi.com/docs/openapi.json` (fetched `2026-12-15`)
  - `https://www.kimi.com/en/blog/kimi-k3-1-pro` (fetched `2026-12-15`)
  - `https://www.kimi.com/membership/pricing?tab=api` (updated `2026-12-15`)
  - `https://www.kimi.com/code/docs/en/kimi-code/whats-new.html` (updated `2026-12-11`)
- **Tiers & Wire**:
  - `async`: OpenAI-compatible `/v1/files` (`purpose="batch"`) + `/v1/batches` documented in `openapi.json` (policy-tracked roadmap for direct adapter).
  - `slow`: **Unsupported** (no synchronous `flex` tier on Direct or OpenRouter).
  - `fast`: Attested same-checkpoint `-highspeed` aliases (`kimi-k3.1-pro` → `kimi-k3.1-pro-highspeed`, `kimi-k2.7-code` → `kimi-k2.7-code-highspeed`, `k3.1-pro` → `k3.1-pro-highspeed`, `kimi-for-coding` → `kimi-for-coding-highspeed`; 2–3× speed at 2.0× input/output [`¥26/¥136` vs. `¥13/¥68`], cache hit stays `¥1.30/MTok`; Kimi Code HighSpeed 5–6× on Pro/Allegretto+).
- **OpenRouter `BAN FP4` Watchlist (`ADR-0012` `QST-NATIVE-MXFP4-ALLOWLIST`)**: On OpenRouter, `moonshotai/kimi-k3.1-pro` lists 42 endpoints where Moonshot's own `moonshotai/mxfp4` and `moonshotai/highspeed` report `quantization: "mxfp4"` alongside `deepinfra/bf16`, `baseten/fp8`, and `alibaba/prime` (`q=unknown`).

---

### 17. Z.ai / GLM (`zai` — `zai`, `zai-coding-cn`) — *Added in `ADR-0012`*
- **Primary Docs**:
  - `https://docs.z.ai/guides/overview/pricing` (updated `2026-12-15`)
  - `https://docs.z.ai/devpack/overview.md` (updated `2026-12-11`)
  - `https://docs.z.ai/guides/vlm/glm-5.3-flash` (fetched `2026-12-15`)
- **Tiers & Wire**:
  - `async`: Not documented on global `docs.z.ai` (OpenRouter serves `z-ai/glm-5.3:batch` and `z-ai/glm-5.3-flash:batch` via `together`).
  - `slow`: **No wire `service_tier` on Direct** — `pi-gear` informs both human and model cleanly that GLM Coding Plan (`api.z.ai/api/coding/paas/v4`) bills automatic **50% off-peak points** (incl. all day weekends, `1×` off-peak vs. `3×` peak on `glm-5.3`), while OpenRouter serves `z-ai/glm-5.3` and `z-ai/glm-5.3-flash` with live synchronous `flex` (−50% via `fireworks/spot/flex` / `fireworks/flex`).
  - `fast`: Attested same-checkpoint aliases (`glm-5.2` → `glm-5.2-highspeed`, `glm-5.3` → `glm-5.3-highspeed`, `glm-5.3-flash` → `glm-5.3-flashx` [`200 tok/s`, `$0.37/$1.25` vs. `$0.15/$0.50`, pay-per-token API only]). On OpenRouter, `z-ai/glm-5.3` also exposes non-FP4 `baseten/fast` (`fp8`, `$2.10/$6.60`, `1.5×`).

---

## Unverified / Watchlist Items (Catchability Ledger)

1. **Azure OpenAI Flex exact model list**: `flex-processing.md` (`2026-12-03`) confirms `service_tier: "flex"` (−50%, Global Standard only, HTTP `400` on unsupported models since Sept 25, 2026) and shows `gpt-5.6-sol` in code examples, delegating the exact per-model matrix to the Azure portal / model catalog. If Microsoft removes `gpt-6.2-*` from Azure Flex parity, `az-flex-gpt62` will need updating (flagged for next monthly check).
2. **OpenAI ChatGPT / Codex OAuth official API docs**: OpenAI's public API docs do not formally document ChatGPT Subscription OAuth `service_tier` rejections; `pi-gear`'s `subscription_oauth` guard is empirically verified from Pi runtime behavior (`ADR-0005` / `v0.6.2`).
3. **Anthropic Direct OAuth vs. API-key fast mode**: Claude Code supports `/fast` on subscriptions billed against extra-usage credits; pure API keys bill API balance. Currently `pi-gear` does not block Anthropic `fast` on OAuth (unlike OpenAI/Google OAuth) — flagged to verify if non-credit OAuth sessions need runtime rejection caching (which `rejectedGears` already handles automatically on HTTP `400`!).
