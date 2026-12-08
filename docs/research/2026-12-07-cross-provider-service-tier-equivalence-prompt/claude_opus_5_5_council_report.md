# pi-gear: how service tiers actually work across providers (research as of 7 Dec 2026)

**Council member:** Claude Opus. I looked hardest at three things: (a) whether the gear you ask for is the gear you get, (b) how prompt caches are split by tier, which turns out to decide async economics, and (c) the 2026 move away from synchronous flex and toward stateful deferred multi-turn tiers. That move changes what pi-gear's `slow` and `async` gears should mean.

> Note: all model names and prices below come from vendor docs I fetched on 2026-12-07 (GPT-6.x, Claude 5.x, Gemini 4.x, and so on). The landscape shifted substantially in 2026: OpenAI renamed priority to "Fast" and added "Ultrafast", and is winding down Flex. Anthropic retired Priority Tier sales. Vertex deprecated Flex PayGo for Gemini 4 in favour of a "Deferred" tier. Treat any memory of 2025-era behaviour as stale.

---

## 0. The main findings (TL;DR for the synthesizer)

1. **`slow` (synchronous discounted flex) is shrinking.**
   - OpenAI says Flex "is unavailable on GPT-6.2 Astra and GPT-6.2 Sol, and we won't be adding it to future models" ([OpenAI Flex guide](https://platform.openai.com/docs/guides/flex-processing)).
   - Vertex says Flex PayGo "is not supported in newer Gemini models such as Gemini 4 Argon" and points users to Batch or the new Deferred tier ([Vertex Flex PayGo](https://cloud.google.com/vertex-ai/generative-ai/docs/flex-paygo)).
   - Anthropic has no synchronous flex on its direct API. Its tiers are Priority (legacy), Standard and Batch ([Anthropic service tiers](https://docs.claude.com/en/api/service-tiers)).
   - Bedrock model cards for every Claude model I checked show **Flex ✗ and Priority ✗**. Examples: [Opus 5.5 card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5-5.md) and [Opus 4.6 card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-4-6.md).
   - Gemini Developer API flex survives: 50% off, 1–15 min target ([Gemini Flex](https://ai.google.dev/gemini-api/docs/flex-inference)).
2. **`async` now splits into two different things:**
   - **(i) Stateless batch:** JSONL or inline fan-out, about 50% off, 24h window, one hop per item.
   - **(ii) Stateful deferred turns,** built for multi-hop agents:
     - OpenAI Responses background mode with `background_options.completion_window: "2h"|"8h"` (−30% / −40%) and a `continuation_id` that gives follow-ups "higher queue priority" ([OpenAI Background mode](https://platform.openai.com/docs/guides/background)).
     - Vertex `service_tier="deferred"` (−50%), with a `requires_action` status for tool calls and `previous_interaction_id` chaining ([Vertex Deferred tier](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier)).
   - pi-gear's `async` should be split into `async:batch` and `async:deferred(window)`.
3. **The served tier is often not the requested tier, and providers disagree on what happens.**
   - OpenAI Fast downgrades to `default` under ramp limits.
   - Gemini Priority and Vertex Priority downgrade "gracefully" to standard.
   - Anthropic fast never downgrades; it errors (429/529).
   - Gemini Flex never upgrades.
   - Vertex Deferred "never spill[s] over".
   - Anthropic Opus 4.6 with the fast beta header **silently runs standard**.
   - A pi-gear ledger must record `requested_gear`, `served_gear` and `billed_gear` separately (§1 and §2 have the details).
4. **Changing gear invalidates the prompt cache.**
   - Anthropic: "Requests at different speeds do not share cached prefixes" ([Anthropic Fast mode](https://docs.claude.com/en/docs/build-with-claude/fast-mode)).
   - OpenAI: "Standard requests outside the discounted completion windows can't reuse prompt cache entries created by `2h` or `8h` background requests" ([OpenAI Background mode](https://platform.openai.com/docs/guides/background)).
   - In a coding agent, input tokens dominate, so **a mid-session gear change can cost more than the gear saves.** pi-gear should model a gear-switch cost equal to re-prefilling the whole context.
5. **Async gears often break Zero Data Retention (ZDR).**
   - Vertex Deferred rejects `store=false` with HTTP 400 ([Vertex Deferred](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier)).
   - OpenAI background mode "temporarily stores response data even when you set `store` to `false` or use Zero Data Retention" ([OpenAI Background](https://platform.openai.com/docs/guides/background)).
   - OpenRouter Batch "cannot run when your privacy settings require ZDR" ([OpenRouter Batch](https://openrouter.ai/docs/guides/features/batch-api)).
   - Anthropic fast mode, by contrast, is ZDR-eligible ([Anthropic Fast mode](https://docs.claude.com/en/docs/build-with-claude/fast-mode)).

---

## 1. Provider × gear capability and wire table

Key: `async` = batch or deferred; `slow` = synchronous discounted; `normal` = standard; `fast` = priority/turbo. Multipliers are relative to standard per-token rates.

### 1a. OpenAI (direct API)

| Gear | Request | Served-tier verification | Price | Model eligibility (Dec 2026) | Gotchas |
|---|---|---|---|---|---|
| async:batch | `POST /v1/batches` with a JSONL file; `completion_window` "can only be set to `24h`" ([Batch guide](https://platform.openai.com/docs/guides/batch)) | Batch `status`; per-line `custom_id` | 0.5× (e.g. gpt-6.2-sol $1/$5 vs $2/$10) ([Pricing](https://platform.openai.com/docs/pricing)) | "Most models"; includes `/v1/responses`, chat, embeddings, images ([Batch guide](https://platform.openai.com/docs/guides/batch)) | Max 50k requests / 200 MB; one model per file; shares the "Batch/Background Rate Limit" with 2h/8h background requests |
| async:deferred | `/v1/responses` with `background:true`, `service_tier:"default"`, `background_options.completion_window: "2h"\|"8h"`, optional `background_options.continuation_id`; `stream` must be unset/false ([Background](https://platform.openai.com/docs/guides/background)) | Response `status` (`queued`/`in_progress`/terminal) plus webhook `response.completed` | 2h = 0.7×, 8h = 0.6×; "applies to every eligible request, including follow-ups" ([Flex guide](https://platform.openai.com/docs/guides/flex-processing)) | Public beta on GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra, GPT-6 Luna ([Background](https://platform.openai.com/docs/guides/background)) | With `service_tier:"auto"` the request "qualifies only if the API selects Standard". The 2h/8h cache is partitioned from standard requests. Data is stored even under ZDR |
| slow | `service_tier:"flex"` | Top-level `service_tier` in the response | "Tokens are priced at Batch API rates" (0.5×) ([Flex guide](https://platform.openai.com/docs/guides/flex-processing)) | Flex price table lists only gpt-6-astra, gpt-6.1-sol, gpt-6.1-terra, gpt-6-luna; **not GPT-6.2** ([Pricing](https://platform.openai.com/docs/pricing)) | `429 Resource Unavailable` is "not charged". SDK default timeout is 10 min, so raise it to ~15 min. Retirement date pending |
| normal | omit, or `service_tier:"default"`/`"auto"` | `service_tier:"default"` | 1× | all | A project-level default tier can silently change what "omitted" means ([Fast mode](https://platform.openai.com/docs/guides/priority-processing)) |
| fast | `service_tier:"fast"` or `"priority"` (renamed 30 Jul 2026) | `service_tier`; "For GPT-5.6 and earlier models, the response returns `priority`" even if you sent `fast` ([Fast mode](https://platform.openai.com/docs/guides/priority-processing)) | 2× (gpt-6.2-sol $4/$20; gpt-6-astra $20/$100) ([Pricing](https://platform.openai.com/docs/pricing)) | Flagships gpt-6.2-astra/sol, gpt-6-astra, gpt-6.1-sol plus healthcare variants; "doesn't support fine-tuned models or embeddings" ([Fast mode](https://platform.openai.com/docs/guides/priority-processing)) | **Ramp-rate downgrade:** above ~1M TPM, growing more than 50% per 15 min gets downgraded to `service_tier:"default"` at standard price. GPT-6 Astra Fast has "no latency SLA" |
| fast+ (ultrafast) | `service_tier:"ultrafast"`; WebSockets "strongly recommend[ed]" ([Ultrafast](https://platform.openai.com/docs/guides/ultrafast-mode)) | `service_tier` | gpt-6-astra and gpt-6.1-sol at 6×. GPT-6.2 at **3× through 28 Feb 2027, then 6×** ([Pricing](https://platform.openai.com/docs/pricing)) | GPT-6.2 Astra, GPT-6.2 Sol, GPT-6 Astra, GPT-6.1 Sol | Separate rate limits. GPT-6.2 Ultrafast data residency is US-only |

**OpenAI eligibility is not nested.** gpt-6-astra and gpt-6.1-sol have Flex but no discounted windows. GPT-6.2 has windows but no Flex. Terra and Luna have both. A per-`(model, gear)` capability record is required; a per-provider flag is not enough.

### 1b. Anthropic: direct, Bedrock, Google Cloud, Foundry

| Gear | Request | Verification | Price | Eligibility | Gotchas |
|---|---|---|---|---|---|
| async | `POST /v1/messages/batches` | Batch `processing_status`; per-result `custom_id` | 0.5× on input and output; stacks with caching ([Batch](https://docs.claude.com/en/docs/build-with-claude/batch-processing)) | "All active models" on Claude API, Claude Platform on AWS, Google Cloud (Anthropic-managed). **Bedrock:** Opus 5 card shows Batch ✓; Opus 5.5, Sonnet 5.5 and Haiku 5.5 cards show Batch ✗ ([Opus 5](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5.md), [Opus 5.5](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5-5.md)) | `speed`, `stream`, `fallbacks` and `max_tokens:0` are rejected inside a batch. "Most batches finish in less than 1 hour"; 24h expiry |
| slow | **none** | — | — | No synchronous flex on direct. Bedrock Claude cards: Flex ✗ | Map `slow` to unsupported. Do not fake it with batch |
| normal | default; `service_tier:"standard_only"` to avoid burning legacy Priority capacity | `usage.service_tier` | 1× | all | `service_tier:"auto"` is the default and uses Priority Tier capacity if the org has a legacy commitment ([Service tiers](https://docs.claude.com/en/api/service-tiers)) |
| fast | `speed:"fast"` (Messages API); `{"id":"claude-opus-5-5","speed":"fast"}` (Managed Agents); Opus 5 also needs beta header `fast-mode-2026-02-01`. **Foundry:** separate `-fast` model IDs; omit `speed` ([Fast mode](https://docs.claude.com/en/docs/build-with-claude/fast-mode)) | **`usage.speed`** = `"fast"`/`"standard"` (not `service_tier`). Rate-limit headers `anthropic-fast-{input,output}-tokens-{limit,remaining,reset}` | 2× across the board: Opus 5.5 $8/$40 (vs $4/$20); Fable 5.2 and Mythos 5.2 $16/$80 (vs $8/$40); Opus 5 $10/$50 ([Pricing](https://docs.claude.com/en/docs/about-claude/pricing)) | Fable 5.2, Mythos 5.2, Opus 5.5 (default limits on Start/Build/Scale; not the Evaluation tier). Opus 5 is research preview plus waitlist. Not on Bedrock | Never downgrades: over limit gives 429 with `retry-after`, or 529. Changing speed is a cache miss. "Not available with a Priority Tier commitment" |
| (legacy priority) | `service_tier:"auto"` + commitment | `usage.service_tier:"priority"`; `anthropic-priority-*` headers | contract | "No longer available for purchase"; excluded on Fable 5.x, Mythos 5.x, Opus 5/5.5, Sonnet 5/5.5, Haiku 5.5 ([Service tiers](https://docs.claude.com/en/api/service-tiers)) | Ignore for new builds |

### 1c. Google: Gemini Developer API and Vertex (Gemini Enterprise Agent Platform)

| Gear | Dev API request | Vertex request | Verification | Price | Eligibility | Gotchas |
|---|---|---|---|---|---|---|
| async:batch | Batch API (inline or JSONL up to 2 GB) | Batch prediction | job state | 0.5× ([Optimization](https://ai.google.dev/gemini-api/docs/optimization)) | broad | 24h target; `cached_content` supported in batch ([Batch](https://ai.google.dev/gemini-api/docs/batch-mode)) |
| async:deferred | — (I found no Dev API "deferred" docs; ADK requires "Google Cloud for Gemini Interactions API") | `interactions.create` with `service_tier="deferred"`, `background=true`, `store=true`; **`global` endpoint only** ([Deferred](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier)) | Interaction `status`: `queued`, `in_progress`, `requires_action`, `requires_continuation`, `completed`, … | 0.5× on input, output and thinking; stacks with implicit caching; **never falls back to standard** | Gemini 4 Neon/Hydrogen/Carbon/Argon, 3.8/3.7/3.6/3.5 Flash, 3.5/3.1 Flash-Lite, 3.1 Pro | 95% of turns within 24h, with no SLA credits. State kept 7 days. **No ZDR** (`store=false` gives 400), no CMEK, no data residency. Shares the Flex quota (3,000 RPM) |
| slow | `service_tier:"flex"` (REST body `serviceTier`) ([Flex](https://ai.google.dev/gemini-api/docs/flex-inference)) | Header `X-Vertex-AI-LLM-Shared-Request-Type: flex` (+ `X-Vertex-AI-LLM-Request-Type: shared` to skip Provisioned Throughput) ([Flex PayGo](https://cloud.google.com/vertex-ai/generative-ai/docs/flex-paygo)) | Dev: response header **`x-gemini-service-tier`** ([Google blog](https://blog.google/innovation-and-ai/technology/developers-tools/introducing-flex-and-priority-inference/)). Vertex: **`usageMetadata.trafficType: "ON_DEMAND_FLEX"`** | 0.5× (same as batch) | Dev: Gemini 4 ×4, 3.8/3.6 Flash, 3.5/3.1 Flash-Lite, 3.1 Pro Preview, 3 Flash Preview, 2.5 Flash-Lite. Vertex: Gemini ≤3.8 only (not Gemini 4), global endpoint only | Sheddable (503/429); "No server-side fallback"; counts toward normal rate limits. Vertex: 30-min max timeout, 20 MB inline payload. **Vertex rejects body `service_tier` with 400**; use the header ([LiteLLM](https://docs.litellm.ai/docs/providers/gemini)) |
| normal | omit / `standard` | omit | `x-gemini-service-tier: standard` / `trafficType: ON_DEMAND` | 1× | — | — |
| fast | `service_tier:"priority"` ([Priority](https://ai.google.dev/gemini-api/docs/priority-inference)) | `X-Vertex-AI-LLM-Shared-Request-Type: priority` ([Priority PayGo](https://cloud.google.com/vertex-ai/generative-ai/docs/priority-paygo)) | Dev: `x-gemini-service-tier`. Vertex: `trafficType: ON_DEMAND_PRIORITY` (downgraded = `ON_DEMAND`) | Dev: +75–100% (1.75–2×) | Dev: same list as flex. Vertex list includes 2.5 Pro/Flash and ≤3.8 Flash | **Graceful downgrade**, billed at standard. Dev Priority rate limit is 0.3× of standard. Dev Priority requires Tier 2/3 paid projects ([Google blog](https://blog.google/innovation-and-ai/technology/developers-tools/introducing-flex-and-priority-inference/)) |

**Flex vs batch pricing:** on Gemini both are 0.5× ([Optimization](https://ai.google.dev/gemini-api/docs/optimization)). On OpenAI, Flex = Batch = 0.5×, but the new deferred windows are less generous (0.6×/0.7×).

### 1d. OpenRouter

- **Request:** `service_tier: "default"|"flex"|"priority"|"fast"|"ultrafast"`, or `speed:"fast"`, or variants `:nitro` (admits priority endpoints into a throughput sort) and `:floor` (admits flex into a price sort). Tier slugs can go in `provider.only`/`order`, e.g. `openai/fast`, `google-vertex/global/flex`, `baseten/fp4/us/priority` ([OpenRouter Service Tiers](https://openrouter.ai/docs/features/service-tiers)).
- **Verification:**
  - Top-level `service_tier` on Responses and Chat; `usage.service_tier` on Messages (base label `standard`).
  - It is "always … `priority`, never `fast`".
  - For Anthropic models, OpenRouter reports `priority` where Anthropic's own API would echo `standard`. **Normalisation differs from upstream.**
- **Discovery:** `GET /api/v1/models/{author}/{slug}/endpoints`. Each tier is its own endpoint with `service_tier` (`priority`/`flex`/`ultrafast`/`null`), a tier-suffixed `tag`, and `pricing` "with the tier multiplier already applied" ([OpenRouter Service Tiers](https://openrouter.ai/docs/features/service-tiers), [Endpoints API](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model)).
- **Fallback semantics:** `priority` falls back to default (billed at default). `flex` falls back only to endpoints priced at or below flex on both input and output, otherwise a capacity error. `ultrafast` → priority → default.
- **Gotcha 1: priority endpoints of open-weight models join default routing.** A `normal` request can be served, and billed, at priority unless you pin `service_tier:"default"`.
- **Gotcha 2: tier slugs can carry a quantization segment** (`fp4`). Gearing an open-weight model through OpenRouter can change numerics, which breaks pi-gear's "same model" invariant unless provider and quantization are pinned.
- **Pre-authorization:** OpenRouter holds an estimate of "input tokens plus the completion tokens allowed by `max_tokens`" against an in-flight spending budget. It returns `402` with `limit_source: openrouter_in_flight_budget` (transient, has `Retry-After`) or `openrouter_credits` ([OpenRouter limits](https://openrouter.ai/docs/api_reference/limits)). At ultrafast prices, the default output limit "can fail that check, so the request falls back to priority". **pi-gear should always set `max_output_tokens` when gearing up.**
- **Batch:** `POST /api/v1/batches`, inline JSON, typically 0.5×, "within 24 hours" (Vertex up to 96h); not ZDR-compatible; text and embeddings only ([OpenRouter Batch](https://openrouter.ai/docs/guides/features/batch-api)).
- **Workspace controls:** admins can set a default tier and an allow-list; a disallowed explicit tier returns `403`.

### 1e. Amazon Bedrock (non-Anthropic-direct)

- **Request:** `service_tier: "reserved"|"priority"|"default"|"flex"`.
- **Verification:** "visible in API response and AWS CloudTrail", plus CloudWatch `ResolvedServiceTier` ([Bedrock service tiers](https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html)).
- **Capacity:** Priority gives "up to 25% better output tokens per second" ([AWS](https://aws.amazon.com/bedrock/service-tiers/)). Quota is shared across priority, default and flex.
- **Claude models are Standard-only** (some also have Reserved, and Opus 5 has Batch) per model cards ([Opus 4.6](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-4-6.md), [Fable 5.2](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-fable-5-2.md)).

### 1f. Other providers

| Provider | async | slow | fast | Notes |
|---|---|---|---|---|
| DeepSeek | — | **Time-of-day:** off-peak = 0.5× of peak. Peak is 01:00–04:00 and 06:00–10:00 UTC Mon–Fri; all other hours are off-peak ([DeepSeek pricing](https://api-docs.deepseek.com/quick_start/pricing)) | — | A client-side scheduling gear: defer the dispatch, no wire flag. Peak windows were redefined in 2026, so don't hard-code older 16:30–00:30 UTC rules |
| xAI | Batch: **0.8×** (20% off) only for grok-4.7/4.6/4.5/4.3/4.20 family; image and video batch at standard rates ([xAI pricing](https://docs.x.ai/developers/pricing)) | — | Priority **2×**, "only billed at the priority rate when the response confirms `\"service_tier\": \"priority\"`"; chat and responses only | "Grok 4.7 Fast" is not on the public API |
| Groq | Batch API, which "does **not** accept the `service_tier` parameter" ([Groq tiers](https://console.groq.com/docs/service-tiers)) | `flex` is **not discounted**: "same pricing as on-demand" with 10× rate limits, best-effort ([Groq Flex](https://console.groq.com/docs/flex-processing)) | `performance` (enterprise) | **Do not map Groq `flex` to `slow`**: it is a throughput/availability tier, not a price tier |
| Fireworks | Batch **paused** ([Fireworks Batch](https://docs.fireworks.ai/guides/batch-inference)) | Two distinct cheap modes ([Fireworks pricing](https://fireworks.ai/pricing)): **Spot** (0.5×, "give up availability, not speed", 429 under load) and **Flex** (0.5×, "give up speed, not reliability", not preempted). Each is on a few models | Priority ≈1.25–1.5× (e.g. Kimi K3 $3→$3.75); Fast; Ultra-fast (3–6× OTPS) | Spot vs Flex is the cleanest public split of the two meanings of "slow" |
| Together | Batch 0.5× on "selected" serverless models; 24h fixed; separate rate pool ([Together Batch](https://docs.together.ai/docs/inference/batch/overview)) | — | — | Discount doesn't apply to dedicated endpoints |
| Mistral | Batch 0.5×, "available for all models" ([Mistral Batch](https://docs.mistral.ai/inference/batch-processing)) | — | "Priority Tier … ahead of standard traffic, backed by an uptime SLA" (on request) ([Mistral](https://mistral.ai/cloud/inference/)) | Regional endpoints +10% |
| Cohere | Batches / Embed Jobs APIs exist | — | — | I found **no primary-source** flex, priority or batch-discount pricing; treat as unsupported until verified |

---

## 2. Anthropic and OpenAI eligibility in detail (2025–2026 changes)

### Anthropic

- **No synchronous discount anywhere.**
  - The 50% discount is only Message Batches. The direct API's tiers are Priority (legacy), Standard and Batch ([Service tiers](https://docs.claude.com/en/api/service-tiers)).
  - Bedrock, the one platform with a generic `flex` flag, doesn't enable it for any Claude model I checked ([Opus 5.5 card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5-5.md)).
  - Claude Managed Agents: "Sessions are stateful and interactive. There is no batch mode" ([Pricing](https://docs.claude.com/en/docs/about-claude/pricing)).
- **Fast mode is a model-specific speed setting, not a service tier.**
  - It is `speed` (not `service_tier`), reported in `usage.speed`.
  - It has its own rate-limit and ramp-limit pool.
  - Anthropic describes it as "the same model with a faster inference configuration. There is no change to intelligence" ([Fast mode](https://docs.claude.com/en/docs/build-with-claude/fast-mode)).
  - The gains are in output tokens per second, "not time to first token". This matters for tool loops dominated by short outputs: **fast helps long generations (edits, diffs) far more than short tool-call turns.**
- **Which models, and how availability has changed:**
  - **Feb 2026:** launched as a research preview on **Opus 4.6 at 6× ($30/$150)**, with a temporary 50% promo ([Simon Willison](https://simonwillison.net/2026/Feb/7/claude-fast-mode/)).
  - **Today, Opus 4.6 is no longer supported.** On the Claude API, a request with the beta header "succeeds but runs at standard speed, and `usage.speed` shows `"standard"`". On Google Cloud (Anthropic-managed) the same request returns a 400 ([Fast mode](https://docs.claude.com/en/docs/build-with-claude/fast-mode)). That is the clearest example of why pi-gear must verify after every call.
  - **Current models:** Fable 5.2, Mythos 5.2 and Opus 5.5 are supported; Opus 5 is research preview with a waitlist. Pricing has settled at **2×** ([Pricing](https://docs.claude.com/en/docs/about-claude/pricing)).
  - **Platforms:** Claude API and Google Cloud (Anthropic-managed) for all three. Google-managed Vertex for Fable/Mythos 5.2 only, at Google's prices. Foundry via `-fast` deployments: Opus 5.5 on Azure-hosted, Fable/Mythos 5.2 on Anthropic-hosted. **Not on Bedrock.**
  - **Managed Agents:** fast only on Opus 5.5 and Opus 5.
  - On Foundry the gear needs a deployment/model-ID switch. pi-gear should treat `claude-opus-5-5` ↔ `claude-opus-5-5-fast` as one weight set with two endpoints, not a model change.
  - **Why the list is narrow:** the docs only say that fast mode has "a dedicated rate limit that is separate from standard rate limits" plus ramp limits. My inference: it is backed by a separately provisioned, capacity-limited serving pool. That explains the small model list and the churn (Opus 4.6 → removed, Opus 5 → waitlist). Make no assumption that a future model inherits fast mode.
- **Stacking rules:**
  - Fast × cache multipliers × `inference_geo:"us"` (1.1×) all stack.
  - Fast is incompatible with Batch and with Priority Tier commitments.
  - Changing `speed` "invalidates system and message caches" ([Prompt caching](https://docs.claude.com/en/docs/build-with-claude/prompt-caching)).

### OpenAI

- **Renames:** Priority became "Fast mode" on **30 Jul 2026**; `"priority"` and `"fast"` both work. "Ultrafast" (WebSocket-first) was added above it ([Fast mode](https://platform.openai.com/docs/guides/priority-processing), [Ultrafast](https://platform.openai.com/docs/guides/ultrafast-mode)).
- **Flex is being retired.** It is not on GPT-6.2 and won't be on future models. Its replacement is background completion windows (2h −30%, 8h −40%), which are **less discounted than Flex/Batch (−50%)** but stateful and multi-turn-aware ([Flex](https://platform.openai.com/docs/guides/flex-processing), [Background](https://platform.openai.com/docs/guides/background)).
- **Eligibility is per snapshot, not by reasoning vs non-reasoning.** Current docs gate by model family. Fast excludes fine-tuned models and embeddings. GPT-6 Astra Fast has no latency SLA. Data residency varies by tier (e.g. no EU residency for GPT-6 Astra Fast; US-only for GPT-6.2 Ultrafast).
- **Price escalation is scheduled:** GPT-6.2 Ultrafast goes from 3× to 6× on 1 Mar 2027 ([Pricing](https://platform.openai.com/docs/pricing)). Capability records need `valid_from`/`valid_until` dates.
- **Verification quirks:**
  - GPT-5.6 and earlier echo `priority` for `fast`.
  - Ramp-limit downgrades show as `service_tier:"default"`.
  - The project-level "Project Service Tier" setting changes what an omitted field means.

---

## 3. One-hop vs multi-hop batch sub-agents

### What is technically possible now

| Mechanism | Hop model | Per-hop latency | Cache across hops | Fit |
|---|---|---|---|---|
| OpenAI `/v1/batches`, Anthropic Message Batches, Gemini Batch, xAI, Mistral, Together, OpenRouter Batch | Stateless; each item is one model turn | Minutes up to 24h (Anthropic: "most … less than 1 hour") | Best-effort; Anthropic quotes 30–98% hit rates and recommends the 1h TTL ([Batch](https://docs.claude.com/en/docs/build-with-claude/batch-processing)) | **1-hop fan-out** |
| **Anthropic batch + server-side tools** | The batch worker "runs the same server-side agentic loop" for web search, code execution, MCP connectors and others, and "can run **more iterations in a turn**" than synchronous requests; `pause_turn` continues ([Batch](https://docs.claude.com/en/docs/build-with-claude/batch-processing)) | one queue wait for many hops | within turn | Multi-hop **only if the tools run server-side**. Pi's local `read`/`edit`/`bash` can't run there |
| **OpenAI background `2h`/`8h` + `continuation_id`** | Stateful; client runs tools and sends `function_call_output` with `previous_response_id`; reusing the window, continuation ID, model and project gives "higher queue priority" ([Background](https://platform.openai.com/docs/guides/background)) | Target applies to the initial response; follow-ups have no documented SLA | Window-partitioned (standard can't reuse 2h/8h entries); 12h TTL available | **k-hop deferred agents** (first-class) |
| **Vertex `deferred`** | `requires_action` on function call → new turn with `previous_interaction_id`; tools/system prompt must be re-sent each turn | 95% of turns < 24h, per turn | "Chained turns remain eligible for implicit context caching, though cached prefixes might expire across multi-hour queue waits" ([Deferred](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier)) | k-hop, with latency adding up |
| Gemini Dev `flex` (synchronous) | Normal loop | 1–15 min target | normal implicit caching | Google calls it ideal for "sequential API chains where the next request depends on the output of the previous one" ([Flex](https://ai.google.dev/gemini-api/docs/flex-inference)) |

**Latency adds up linearly.** Google's ADK states it directly: "every turn creates its own interaction, so total latency is the sum of every turn's queue wait" ([ADK deferred](https://adk.dev/agents/models/google-gemini/deferred-schedule/)). A 20-hop `read→edit→bash→read` loop at even 30 min per hop is a 10-hour task. With Anthropic batches at up to an hour per hop and 24h expiry per batch, long chains risk expiry between hops.

### How cache lifetime and queue wait interact

Coding-agent hops re-send a large, growing prefix with small outputs, so **the input cache rate dominates.** The worked example below assumes:
- 100k-token cached prefix
- 3k new input tokens per hop (tool results) written to cache
- 2k output tokens per hop
- that the window and batch discounts apply to the cache rates as well. Anthropic says multipliers "stack with … the Batch API discount" ([Pricing](https://docs.claude.com/en/docs/about-claude/pricing)). OpenAI says the discount applies to "model token rates on each eligible request", so stacking there is my assumption.

**Claude Opus 5.5** ($4 in / $20 out; cache hit 0.05× = $0.20; 5m write $5; 1h write $8; batch 0.5×):
- Synchronous standard, warm cache: $0.020 + $0.015 + $0.040 = **$0.075/hop**
- Batch, cache expired between hops: 103k × $2 + 2k × $10 = **$0.226/hop (≈3× worse)**
- Batch, 1h cache still warm: $0.010 + $0.012 + $0.020 = **$0.042/hop (≈44% cheaper)**
- Fast, warm cache: ≈ **$0.150/hop**

**OpenAI gpt-6.2-sol** ($2 / $10; cached $0.10; 30m write $2.50; 12h write $5; 8h window 0.6×):
- Synchronous standard, warm: **$0.0375/hop**
- 8h window, cold: **$0.136/hop (≈3.6× worse)**
- 8h window with a 12h-TTL prefix warm: **$0.027/hop (≈28% cheaper)**

**Rule for pi-gear:** async multi-hop is cheaper only if the gap between hops is shorter than the cache TTL. Otherwise a 50% discount becomes a 3× surcharge.
- The only documented TTLs that span multi-hour waits are OpenAI's 12h write (2.5× write cost) ([OpenAI prompt caching](https://platform.openai.com/docs/guides/prompt-caching)) and Anthropic's 1h.
- Anthropic bans cache pre-warming (`max_tokens:0`) inside batches "because an ephemeral cache entry written during batch processing would likely expire before the follow-up request runs" ([Batch](https://docs.claude.com/en/docs/build-with-claude/batch-processing)).

### Recommended architecture

1. **`async:batch` = 1-hop DAG only:**
   - parallel reviews, lint triage, test synthesis, adversarial critiques
   - each job gets a pre-packed context bundle: the harness runs `read`/`grep` synchronously first and inlines the results
   - results go to an inbox
   - put a shared 1h (Anthropic) or 12h (OpenAI) cache breakpoint on the common repo prefix across all fan-out items
2. **`async:deferred(k≤K)` for genuinely sequential sub-agents** on OpenAI windows or Vertex deferred:
   - cap hops (e.g. K≈3–5)
   - instruct the model to batch independent tool calls per turn (hop-collapsing)
   - reuse `continuation_id`
   - pin the 12h TTL on the prefix
3. **Never change gear mid-chain.** It cold-starts the cache (Anthropic speed partition, OpenAI window partition). Treat the gear as a property of the sub-agent session, consistent with pi-gear's "never switch models" rule.
4. **Use server tools for multi-hop inside one batch item** (Anthropic code execution or web fetch) when the work doesn't need the local workspace.

---

## 4. Tiers in other modalities: scheduling gears vs compute knobs

**Proposed invariance test:** a control is a **gear** iff, for a fixed `(weights, decoding params, input)`, the output distribution is unchanged and only latency, availability or price changes. If it changes forward passes, tokens, steps, weights or precision, it is a **compute knob** or a **model switch**.

| Category | Examples (with evidence) | Belongs in pi-gear? |
|---|---|---|
| **Queue/SLA gears** (same compute, different priority or scheduling) | OpenAI Batch for images, 50% off gpt-image ([Pricing](https://platform.openai.com/docs/pricing)); Gemini Batch for Nano Banana images ([Batch](https://ai.google.dev/gemini-api/docs/batch-mode)); Vertex Flex PayGo covers image models such as `gemini-3-pro-image` ([Flex PayGo](https://cloud.google.com/vertex-ai/generative-ai/docs/flex-paygo)); Mistral batch covers audio transcription and OCR ([Mistral](https://docs.mistral.ai/inference/batch-processing)); Together batch runs Whisper ([Together](https://docs.together.ai/docs/inference/batch/overview)); DeepSeek off-peak; xAI batch accepts image/video but bills them at standard rates ([xAI](https://docs.x.ai/developers/pricing)) | **Yes** |
| **Hardware/serving-config gears** (same weights, faster stack) | Anthropic fast ("same model … faster inference configuration"); xAI "Grok 4.7 Fast is the same Grok 4.7 model served on faster infrastructure" ([xAI](https://docs.x.ai/developers/pricing)); Bedrock Priority ("more compute resources") | **Yes** (`fast`), but verify per call |
| **Precision/quantization variants** | OpenRouter endpoint slugs like `baseten/fp4/...` ([OpenRouter](https://openrouter.ai/docs/features/service-tiers)) | **No.** This silently changes numerics; pin quantization |
| **Compute-effort knobs** (same weights, different amount of computation) | Reasoning effort and thinking budget; OpenAI image `complexity` (low/medium/high: "how much the image model plans before rendering", "no separate fee") vs `quality` ([OpenAI images](https://developers.openai.com/api/docs/guides/image-generation)); FLUX.1 [dev] priced by step count ([Prodia](https://docs.prodia.com/reference/pricing/)) | **No.** Expose as a separate axis (`effort`), not a gear |
| **Distilled or different-model "speed" variants** | Veo 3.1 Standard/Fast/Lite ($0.40/$0.10/$0.05 per second at 720p; secondary source [veopricing.com](https://www.veopricing.com/)); FLUX.1 [schnell] at 1–4 steps ([fal](https://fal.ai/explore/ai-image-generator-apis)); Runway Gen-4 Turbo vs Gen-4 ([Runway API pricing](https://docs.dev.runwayml.com/guides/pricing/)); ElevenLabs Flash ("faster model, 50% lower price") ([ElevenLabs](https://elevenlabs.io/docs/overview/models)) | **No.** These are model switches and violate pi-gear's invariant |
| Unstable targets | Suno has no official public API (third-party wrappers only) ([apiframe](https://apiframe.ai/guides/suno-api-guide)); Sora API "shut down on September 24, 2026" ([OpenAI](https://developers.openai.com/api/docs/models/sora-2-pro)) | Out of scope |

**Where the boundary sits:** a service tier changes when and on what hardware pool the same computation runs. Reasoning effort, thinking budget, diffusion steps and `complexity` change what is computed.

Two caveats:
- (a) "Speed" products that are distilled models (Veo Fast, Flash TTS, schnell) look like gears in pricing pages but are model switches.
- (b) Even true hardware gears can differ in TTFT vs OTPS. Anthropic fast improves output tokens per second, not time to first token. pi-gear's `fast` should declare which latency component it improves.

---

## 5. Suggested capability record for pi-gear

```jsonc
{ "provider":"anthropic", "model":"claude-opus-5-5", "gear":"fast",
  "request_patch": {"speed":"fast"}, "headers": {},
  "verify": {"path":"usage.speed", "expect":"fast"},
  "on_unavailable": "error",          // openai-fast: "downgrade"; gemini-priority: "downgrade"; gemini-flex: "error"; vertex-deferred: "wait"
  "price_multiplier": {"in":2.0,"out":2.0}, "stacks_with_cache": true,
  "cache_partition": "speed",         // switching gear = cold cache
  "zdr_compatible": true, "streaming": true,
  "improves": "otps",                 // vs "ttft" | "availability" | "price"
  "valid_from": "2026-12-07", "source": "https://docs.claude.com/en/docs/build-with-claude/fast-mode" }
```

Ledger every call as `(requested_gear, served_gear, billed_gear)`. Examples:
- OpenAI fast under a ramp limit → `(fast, normal, normal)`
- Anthropic Opus 4.6 with the beta header → `(fast, normal, normal)`, with no error raised
- OpenRouter priority on an open-weight model with no tier specified → `(normal, fast, fast)`
