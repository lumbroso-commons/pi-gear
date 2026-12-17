# ⚙︎ pi-gear

<p align="center">
  <img src="https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-bronze-dial-cropped.png" alt="pi-gear brass engine-order telegraph: SLOW lever armed, NORMAL reply pointer" width="220" />
</p>

**pi-gear** is the cost-versus-time gearbox for the [Pi coding agent](https://pi.dev) (`@earendil-works/pi-coding-agent`) — shift the *same model* through four functional gears:

- **`async`** — queued batch / overnight freight (typically −50%)
- **`slow`** — synchronous economy tier (typically −30–50% by provider)
- **`normal`** — standard 1× default rate
- **`fast`** — priority / turbo lane (plus `/gear ultrafast` where supported)

Works across **OpenRouter** and **17 direct surfaces** — including Anthropic, OpenAI, Azure / Microsoft Foundry, Google Gemini, Vertex AI, AWS Bedrock, Fireworks, xAI, Mistral, Moonshot / Kimi, and Z.ai / GLM.

Every turn, the **engine-order telegraph** in the footer answers back with what the upstream engine actually served (`engaged` or `slipped`) — so a requested discount is never silently billed as standard.

## Installation

```bash
pi install npm:pi-gear
```

Or try it for a single session directly in economy gear without installing:

```bash
pi -e npm:pi-gear --gear slow
```

<!-- HALF-PRICE-SLOW-MODELS:START verified=2026-12-15 -->
### Half-Price `/slow` Models (−50% synchronous, verified `2026-12-15`)

Models you can run right now at **50% off** in live streaming Pi turns with `/slow` (full model × source breakdown in [`docs/COMPATIBILITY-MATRIX.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/COMPATIBILITY-MATRIX.md)):

- **OpenAI**: `gpt-6.2-astra / gpt-6.2-sol` (*azure-openai*) · `gpt-6.1-sol / gpt-6-astra` (*openai-direct, openrouter [ZDR]*) · `gpt-6-sol / gpt-6-luna` (*openai-direct, openrouter [ZDR]*) · `gpt-5.6 / o3 / o4-mini` (*openai-direct*)
- **Google Gemini**: `gemini-4-carbon / neon / hydrogen` (*google-dev, openrouter [non-ZDR]*) · `gemini-4-argon` (*google-dev*) · `gemini-3.8-flash (and 3.x / 2.5-flash-lite)` (*google-dev*) · `gemini-3.8-flash (and 3.x)` (*google-vertex*) · `gemini-3.8-flash` (*openrouter [ZDR]*)
- **DeepSeek**: `deepseek-v4-pro` (*openrouter [ZDR]*) · `deepseek-v4.1-flash` (*openrouter [ZDR]*)
- **Z.ai / GLM**: `glm-5.3` (*openrouter [ZDR]*) · `glm-5.3-flash` (*openrouter [ZDR]*)
- **Open-Weight / Bedrock / Fireworks**: `nova / qwen / gpt-oss / deepseek` (*aws-bedrock*) · `serverless models` (*fireworks*)
- *Need −50% on Anthropic Claude or OpenAI GPT-6.2/6.3?* Use detached `/async` Batch (Anthropic, OpenAI, Gemini, OpenRouter; xAI Grok `/async` is −20%).
<!-- HALF-PRICE-SLOW-MODELS:END -->

## Why?

Inside a flat-rate coding subscription, token economics stay largely abstract. The moment you step outside a subscription onto pay-per-token APIs — routing through OpenRouter or direct provider keys to work with frontier models across vendors — every token becomes concrete, and every provider hides its economy and priority tiers behind a different dialect of vendor jargon: `flex` here, `spot` there, `deferred` on one surface, `speed: "fast"` on another, dual custom headers on Vertex, nested `config.serviceTier` on Gemini, silent `fp4` quantization on fast routes, and opaque ZDR or encrypted-reasoning locks that quietly drop you back to 1× standard billing.

That friction keeps most people from reliably using discounted tiers — even though tapping −50% economy tokens across providers **doubles the horizon of what you can build outside a subscription**.

`pi-gear` exists so Pi — and both its human and synthetic users — can speak in **functional gears** (*async, slow, normal, fast*) instead of vendor-specific dialects, while verifying on every turn what the upstream engine actually served.

## Diaeresis: Cutting AI Endpoints at Their Natural Joints

In Plato's dialectic (*διαίρεσις*), **diaeresis** is the discipline of dividing a tangled concept cleanly along its real natural joints — just as in orthography a diaeresis (`¨`, as in *naïve*) insists two adjacent letters stay distinct sounds rather than collapsing into one muddled diphthong.

Inference providers routinely collapse unrelated axes into coercive binaries (*"enable ZDR and lose 50%-off `flex`, or give up your data"*; *"take `fp4` weight compression to get `priority` speed"*; *"take 50%-off `Contributor Tier` training rights"*). **`pi-gear` performs diaeresis on LLM inference endpoints**, separating three orthogonal concerns so you only decide what actually matters:

1. **Data policy** (`blockHumanReview` / no training vs. abuse-log *Safety Retention* vs. strict zero-storage `ZDR`).
2. **Model identity & fidelity** (the exact same model weights across gears — never swapping models mid-session and banning `fp4` compression).
3. **Time-vs-cost gear** (`async`, `slow`, `normal`, `fast`, `ultrafast`), verified against what the upstream engine actually served.

## Two Ideas in One Instrument

![pi-gear architecture schematic](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/assets/banner.png)

1. **The Gearbox (downshift for torque, upshift for speed)**: Four discrete gears of the *same* model mind — no swapping brains mid-conversation. Downshift to `/slow` (`/gear slow`) when leaving an agent running overnight to get **twice the work per dollar**; upshift to `/fast` (`/gear fast`) when interactive latency binds. *(Note: on OpenRouter, start a session directly with `pi --gear slow` or `/slow` **before turn 1** — once an earlier endpoint such as `google-vertex/global` generates encrypted reasoning (`thinkingSignature`) blocks, OpenRouter pins the rest of that conversation to that upstream endpoint via `Filter by Encrypted Payload Endpoint`!)*
2. **The Engine-Order Telegraph (requested vs. served)**: On an 1870s ship's bridge, the brass engine-order telegraph had two pointers on the same dial — the handle the bridge rang down, and the reply pointer the engine room answered back with to confirm what actually engaged. Providers shed tier requests when capacity is full; `pi-gear` reads the response stream and headers on every turn and tells you truthfully in the footer whether **the gear engaged** (`⚙︎ gear:slow · engaged (flex -50%)`) or **the gear slipped** due to temporary upstream pool saturation (`⚠︎ gear:slow · slipped→1× (busy)`). A capacity slip never disarms your gear — subsequent turns keep requesting your chosen tier automatically.
3. **Session Identity Invariant (No Model Switching — Ever)**: Every session is an individual mind bound to its active model. `pi-gear` never swaps models or suggests switching models when a gear is unsupported — instead, it verifies per-model capabilities upfront (static baseline + just-in-time OpenRouter endpoint cache at `~/.pi/agent/gear-cache.json`) and refuses unsupported shifts with an 8-character incident code (`~/.pi/agent/gear-errors.jsonl`).

## The Four Gears (Vendor-Neutral Functional Taxonomy)

Rather than exposing vendor marketing names (`flex`, `nitro`, `priority`, `turbo`, `deferred`), `pi-gear` translates every provider into one universal functional taxonomy:

| Gear | Shortcut | Typical Rate | Latency | Wire Translation |
|---|---|---|---|---|
| **`async`** | **`/async`** (alias `/batch`) | **Typically −50%** | Detached queue ("the overnight freight") | Non-blocking Batch REST: Anthropic `/v1/messages/batches` · OpenAI `/v1/batches` (incl. `gpt-6.2-*`) · Gemini `batchGenerateContent` · OpenRouter `/api/v1/batches` (when ZDR off) |
| **`slow`** | **`/slow`** · `/gear slow` | **Typically −30–50%** | 1–15m target | `service_tier: "flex"` (OpenRouter, OpenAI, Azure, Google) · `service_tier: "spot"` (Fireworks) · `X-Vertex-AI-LLM-Shared-Request-Type: flex` (Vertex) · `serviceTier.type: "flex"` (Bedrock) |
| **`normal`** | `/gear normal` | Standard (1×) | Standard | Omits tier override (or pins `service_tier: "default"` on OpenRouter when no peer controller is active) |
| **`fast`** | **`/fast`** · `/gear fast` | 1.8×–2.5× | Priority / Turbo | `service_tier: "priority"` / `speed: "fast"` (`anthropic/fast`, OpenRouter, OpenAI, Azure/Foundry, Google, Vertex, Bedrock, Fireworks, xAI, Mistral) |

*(Also supports `/gear ultrafast` on eligible OpenAI / OpenRouter models.)*

## Commands & CLI Flags

- **`/slow [strict] [unlock]`** — Toggle **`slow`** (economy tier, typically −30–50% by provider) on or off for this session
- **`/fast [strict] [unlock]`** — Toggle **`fast` (priority)** on or off for this session
- **`/async "<prompt>" | status [id] | collect [id] [--out file] | cancel <id>`** (alias **`/batch`**) — Dispatch or manage detached ~50%-off batch jobs persisted under `~/.pi/agent/gear-jobs/<jobId>.json`
- **`/gear [slow | normal | fast | ultrafast | strict | nostrict | unlock | probe | receipt [N|all] | savings | doctor [--fix] | report [code|list] [--open|--gh] | status | version | help | off]`** — Shift synchronous turn gear (passing `async` prints the `/async` dispatch bridge), toggle `strict` mode (`allow_fallbacks: false` + `provider.only` tier slugs on OpenRouter), pass `unlock` to strip pre-unlock outbound encrypted reasoning when migrating an existing session across OpenRouter endpoints (leaving saved session logs intact), run `/gear probe` (alias `retry`) to re-check capacity on demand, run `/gear receipt [N|all]` to audit per-turn token counts (`in + cached + out`), slipped vs. engaged billing ratios (`0.500×`), and human vs. model-initiated savings on the current branch, run `/gear savings [today|7d|30d|all] [--project <name>] [--by-model] [--backfill] [on|off|reset|prune]` for granular cross-session net savings (economy + `/async` batch − priority over-cost; disableable anytime via `"savingsLedger": false` or `/gear savings off` with confirmed on-demand JSONL fallback), run `/gear doctor [--fix] [--yes] [--json] [--live]` (or let the `gear_doctor` tool inspect read-only and propose confirmed `settings.json` fixes unless `"disableModelDoctorFix": true`), run `/gear report [code|list] [--open|--gh]` to prepare or file a secret-redacted transport-drift report (see [`REPORTING-TRANSPORT-ISSUE.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/REPORTING-TRANSPORT-ISSUE.md)), or run `/gear status` / `/gear version` / `/gear help` to inspect live OpenRouter tier endpoints, active attribution, and loaded version
- **`pi --gear slow [--strict] [--auto-retry]`** (or **`PI_GEAR=slow`** env var) — Start a Pi process directly in a chosen gear (with optional strict lock and active-retrying footer indicator; persisted session branch shifts and `--gear` flags override `PI_GEAR`)

### Built-in Safeguards
- **FP4 Quantization Ban (`BAN FP4`), `blockHumanReview`, & Switchable-Family Diaeresis**: Automatically filters out `fp4`, `mxfp4`, `nvfp4`, and `int4` endpoints on OpenRouter (`provider.quantizations` allowlist + endpoint inspection), enforces `provider.data_collection: "deny"` by default (`blockHumanReview: true` in `~/.pi/agent/gear.json`), enforces `provider.zdr: true` when `zdrRequired: true`, and when `zdrRequired` is false softly prefers a switchable provider family (e.g., `google-ai-studio`, clamping dynamically to its `max_completion_tokens` ceiling) so sessions stay switchable from turn 1. `/gear status` labels each endpoint `[ZDR]` / `[non-ZDR]`, `[fp4 BANNED]` / `[quantization unverified]`, and `[max out: 32k]`.
- **OpenRouter daily-cap pre-authorization guard**: Large-window models (e.g., `google/gemini-4-carbon` with a ~938k max output ceiling) can fail OpenRouter's upfront `max_tokens × rate` balance check on `flex`/`priority`/`ultrafast` routes with HTTP `402` unless bounded; `pi-gear` automatically caps unbounded `max_tokens` to a generous `65,536` per-turn ceiling when a non-normal gear is engaged.
- **Branch-aware persistence, layered config, & cache-pool notice**: Gear changes persist in Pi's `CustomEntry` session tree across `/resume`, `/tree`, and `/fork` without entering LLM context, `<cwd>/.pi/gear.json` overrides `~/.pi/agent/gear.json` per key, and mid-session shifts that cross prompt-cache pools warn when estimated rebuild cost exceeds `$0.50` (configurable in `gear.json`).
- **Autonomous `set_gear` discretion & `autoSlowWindow` (`ADR-0001`, `ADR-0009`, `v0.7.0`)**: Synthetic agents can downshift to `slow` during unattended loops via `set_gear` (with human baseline protection, `graceWindow` / `hard` override locks, TTL/budget breakers, and tail-injected telemetry that preserves 99%+ KV caching and suppresses reminders on OAuth/unsupported models), and setting `"autoSlowWindow": "23:00-07:00"` in `gear.json` automatically modulates overnight runs between `☾ gear:auto-slow (-50%)` and daytime `normal`.
- **Day-one onboarding doctor & cross-session savings ledger (`ADR-0013`, `v0.9.0`)**: `/gear doctor` runs 6 zero-cost checks (Pi `httpIdleTimeoutMs`/`retry`, OAuth vs. metered surface + alternate same-model routes, OpenRouter privacy/`BAN FP4`/pin state, layered `gear.json` validation, matrix/incident health, and sibling `pi.events` collisions), while `/gear doctor --fix` (and the model-callable `gear_doctor` tool, unless `"disableModelDoctorFix": true`) safely patches `~/.pi/agent/settings.json` with confirmation. `/gear savings` aggregates economy savings, `/async` batch savings, and `fast`/`ultrafast` over-cost across projects and time windows from `0o600` `~/.pi/agent/gear-ledger.jsonl` (strictly human-facing and invisible to model `context`; opt out via `/gear savings off` or `"savingsLedger": false`).
- **Zero-dependency ecosystem events (`RFC-0001 Rev 7`)**: Emits `pi:service-tier:*` and `pi-gear:*` (`protocol: 1`) telemetry on `pi.events` for speedometers (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`), resolves `pi.registerVirtualModel()` (`api === "pi-virtual"`) physical models cleanly, integrates natively with `pi-fancy-footer`, `pi-agents`, and `pi-bearings`, and detects conflicting tier controllers on `before_provider_request`.

### Recommended Pi Settings for Economy Gears (`/slow` & `/async`)

By default, Pi sets `retry.maxRetries: 3`, `retry.baseDelayMs: 2000` (`2s + 4s + 8s` = 14 seconds total backoff — shorter than a typical ~90s `flex` congestion burst), and `httpIdleTimeoutMs: 300000` (5 minutes, whereas Google and OpenAI's official `flex` guides recommend **10–15 minutes**). Run **`/gear doctor --fix`** to preview and apply this exact patch automatically, or add the following to `~/.pi/agent/settings.json`:

```json
{
  "httpIdleTimeoutMs": 900000,
  "retry": {
    "enabled": true,
    "maxRetries": 6,
    "baseDelayMs": 3000,
    "maxAgentDelayMs": 60000
  }
}
```

This raises the idle stream ceiling to **15 minutes** (`900000` ms) and rides automatically through ~2.5 minutes of transient queue congestion. Pi only retries transient network/provider failures (`429`, `5xx`, `MALFORMED_RESPONSE`) — never client errors (`400`, `401`, `402`, `404`).

## Detached `/async` Lifecycle: State Dial vs. Process Spool (`ADR-0008`, `v0.6.0`)

Synchronous gears (`slow`, `normal`, `fast`, `ultrafast`) and asynchronous queued jobs (`async`) operate on **two distinct timescales** (Simon's near-decomposability):

- **The `/gear` Dial Holds States (Turns)**: Sticky standing orders applied to live streaming turns (`seconds → ~2m`), where the conversation waits and the prompt cache stays hot.
- **The `/async` Verb Runs Processes (Jobs)**: Detached ticket-and-collect execution (`15m → 24h`, ~50% off across Anthropic Message Batches, Claude Platform on AWS, OpenAI `/v1/batches`, Gemini `batchGenerateContent`, and OpenRouter `/api/v1/batches` when ZDR is off; plus xAI `/v1/batches` at −20% [`0.8×`] on `grok-4.20–4.7`; Vertex `deferred` and Moonshot `/v1/batches` policy-tracked on the roadmap). Typing `/gear async` never arms a fake sticky mode — it teaches the bridge directly:
  `☾ async is the dispatch gear — it runs jobs, not turns. Dispatch: /async "<prompt>" · check: /async status · fetch: /async collect [id]`

```text
  HUMAN / AGENT CALLER                            pi-gear SPOOL & WIRE                           PROVIDER BATCH / DEFERRED
  ────────────────────                            ────────────────────                           ─────────────────────────
  1. DISPATCH (in-process)
     /async "<prompt>"  (alias /batch)
     or pi.events "pi-gear:batch:submit"  ──────► • Resolve auth via getApiKeyAndHeaders()
        (idempotencyKey, 0 API keys on bus)       • Enforce ZDR / BAN FP4 / no-training
                                                  • Disclose cold-cache USD estimate upfront ──► POST /v1/messages/batches
                                                  • Write 0o600 ticket keyed by jobId:             or /v1/batches, :batch
                                                    ~/.pi/agent/gear-jobs/<jobId>.json
                                                    (pins modelRef + gitHead; self-protected)
     ◄── returns jobId ("bg-8f3a12c4") ──────────   "The ticket survives; the callback never does."

                     ⋯  Pi may continue other work, compact, or exit completely  ⋯

  2. COMPLETION OBSERVED (session_start, /async status, or collect)
                                                  • Poll provider status by providerJobId   ◄──► Job finished (15m–24h)
                                                  • Immediately fetch & persist outputs into
                                                    gear-jobs/<jobId>.json ("ticket and result
                                                    travel together" — beats 29–30d URL expiry)
     ◄── quiet 1-line readiness doorbell ──────── • Emit one-way "pi-gear:batch:completed"
     ◄── reactive plugins (pi-tribune,              broadcast on pi.events (protocol: 1)
         future pi-pneumatic) notified ──────────

  3. EXPLICIT COLLECT (same session or fresh process hours later)
     /async collect bg-8f3a12c4 [--out file]
     or pi.events "pi-gear:batch:collect" ──────► • Read persisted local spool by jobId
                                                  • Report origin provenance & gitHead drift
     ◄── per-item ok|error + verified receipt: ──   ("submitted at abc123, collecting at def456")
         ☾ async · engaged (batch −50%)
```

## Live Screenshots

**`/gear` Command Autocomplete & Engine-Order Telegraph (`engaged` vs. `slipped`)**

![pi-gear command autocomplete](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-autocomplete.png)
![pi-gear slow engaged footer](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-slow-engaged.png)
![pi-gear slow strict engaged footer](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-slow-strict-engaged.png)
![pi-gear slipped footer](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-slipped.png)

**Encrypted-Reasoning Pin Detection & Session Migration (`/gear unlock`)** — explains mid-session cross-endpoint pins clearly instead of misdiagnosing them as ZDR (full technical mechanics & disk-immutability guarantees in [`docs/UNLOCK-AND-ENCRYPTED-REASONING.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/UNLOCK-AND-ENCRYPTED-REASONING.md)):

![pi-gear encrypted reasoning pin notice](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-encrypted-thinking-switch-warning.png)

**Live Endpoint Inspection (`/gear status`)** — `[ZDR]` vs. `[non-ZDR]` and quantization diaeresis with exact `$ / 1M` pricing:

![pi-gear status endpoints](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-status-endpoints.png)

**Provider-Verified Billing Audit (`/gear receipt`)** — `[normal]` (`1.000×`) transitioning onto `google-ai-studio/flex` (`0.500×, verified`) while maintaining `99.5%–99.6%` prompt-cache hits:

![pi-gear receipt 0.500x verified](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-receipt-10.png)

## Provider Service-Tier Inspection Ledger

Provider inference tiers drift silently and often — `"priority"` gets renamed to `"fast"`, new flagship checkpoints drop `flex`, `"flex"` bills full `1.0×` on some vendors, and toggling `speed: "fast"` invalidates prompt caches on others. Like a dated maintenance log bolted to a facility door, every surface below is audited directly against primary vendor documentation and live endpoint catalogs, then re-checked on a reproducible cadence (`npm run inspect:tiers -- --live`, [`docs/INSPECTION-PLAYBOOK.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/INSPECTION-PLAYBOOK.md)).

*Legend: `✓` wired & verified in `pi-gear` · `◐` vendor supports (policy-tracked; `/async` adapter on roadmap) · `✗` unsupported or deliberately blocked to prevent silent 1.0× billing traps.*

| Provider / Surface | `async` (`/async`) | `slow` (`flex` / `spot`) | `normal` | `fast` / `ultrafast` | Wire Parameter & Echo Verification | KV-Cache, Auth & ZDR Traps Handled by `pi-gear` | Last Inspected |
|---|---|---|---|---|---|---|---|
| **OpenRouter** (`openrouter`) | `✓` `/api/v1/batches` (~−50%, 24h; Vertex up to 96h) | `✓` `flex` (−50%, price-bounded fallback) | `✓` `default` | `✓` `priority` & `ultrafast` | Body `service_tier` + `provider.quantizations` / `data_collection`; echoes `service_tier` / `usage.service_tier` | Bans `fp4`/`mxfp4`/`int4`; blocks training (`data_collection: "deny"`); detects ZDR pruning (`google-ai-studio/flex` non-ZDR) & encrypted-reasoning 3-cable pin (`/gear unlock`); caps `max_tokens` to prevent `402` & 32k AI Studio limits; blocks `/async` when `zdrRequired` (30d retention) | `2026-12-15` |
| **OpenAI Direct & Codex** (`openai`, `openai-codex`) | `✓` `/v1/batches` (−50%, 24h, incl. `gpt-6.3-*`/`6.2-*`); `◐` Responses `background` (`2h` −30% / `8h` −40%) | `✓` `flex` (−50% on `gpt-6.1`, `gpt-6-*`, `5.6`, `o3`/`o4-mini`; **`✗` on `gpt-6.2+` & `6.3`**) | `✓` default | `✓` `fast` (`2×`, renamed from `priority` Jul 2026); `✓` `ultrafast` (`3×` promo on `6.2` thru `2027-02-28`, else `6×`) | Body `service_tier`; echoes `service_tier` on terminal `response.completed` (ignores non-terminal `"auto"` chunks; accepts `"priority"` & `"fast"`) | Blocks `subscription_oauth` (ChatGPT/Codex OAuth rejects pay-per-token tiers); refuses `flex` on `gpt-6.2+` / `gpt-6.3-astra`; shared sync KV cache (`24h` retention via `prompt_cache_key`) | `2026-12-15` |
| **Azure OpenAI & Microsoft Foundry** (`azure`, `azure-openai`) | `◐` Batch deployments (−50%, 24h) | `✓` `flex` (−50%, Global Standard; `400` on unsupported, `429` no fallback) | `✓` default | `✓` `priority` (GPT); `✓` same-checkpoint `-fast` alias (Claude Foundry) | Body `service_tier` (GPT) or `model: "*-fast"` with `speed` omitted (Claude Foundry); echoes `service_tier` / `usage.speed` | Standard Claude Foundry deployments reject `speed: "fast"` — bridged automatically to attested `claude-{opus-5-5,fable-5-2,mythos-5-2}-fast`; Foundry `-fast` does **not** share prompt cache with standard | `2026-12-15` |
| **Anthropic Direct** (`anthropic`) | `✓` `/v1/messages/batches` (−50%, 24h; stacks with cache) | `✗` No sync `flex` | `✓` default (`service_tier` is legacy Priority Tier only) | `✓` `speed: "fast"` (`2×` on Opus 5.5, Fable/Mythos 5.2; Opus 5 beta); `✗` Sonnet/Haiku/Opus 4.x | Body `speed: "fast"` (+ `anthropic-beta: fast-mode-2026-02-01` on Opus 5 only); echoes `usage.speed` (`"fast"` / `"standard"`) | **Cache-pool trap**: toggling `speed: "fast"` ↔ standard invalidates `system` + `messages` caches (keeps `tools`) — `pi-gear` warns before rebuilds > `$0.50`; blocks retired Opus 4.5–4.8 (`4.6` silently runs standard!) | `2026-12-15` |
| **Google Gemini Developer API** (`google`) | `✓` `batchGenerateContent` (−50%, 24h) | `✓` `flex` (−50%, 1–15m, sheddable) | `✓` default | `✓` `priority` (`1.75×–2.0×`, graceful downgrade) | Nested `params.config.serviceTier` (never top-level!); echoes header `x-gemini-service-tier` + `usageMetadata.serviceTier` | Blocks `subscription_oauth` (AI Ultra OAuth); restricts 2.5 family to `gemini-2.5-flash-lite` (excludes `2.5-pro`/`2.5-flash`) while matching all Gemini 4 & 3.x models; 55-day paid log retention (non-ZDR) | `2026-12-15` |
| **Google Vertex AI** (`google-vertex`) | `◐` Interactions `deferred` (−50%, 24h, `global` only) & Batch (−50%) | `✓` Gemini 3.x (`flex`, −50%, `global` only); **`✗` Gemini 4 & Claude** | `✓` default | `✓` Gemini 4/3.x (`priority`); `✓` Claude Fable/Mythos 5.2 (`speed: "fast"`) | Dual headers `X-Vertex-AI-LLM-Request-Type: shared` + `X-Vertex-AI-LLM-Shared-Request-Type` (Gemini) or body `speed: "fast"` (Claude); echoes `usageMetadata.trafficType` / `usage.speed` | Prevents Gemini Vertex headers from leaking onto Claude models; omits `fast-mode-2026-02-01` beta header on Google-managed Claude (returns `400`!); blocks `deferred` when `zdrRequired` (`store: true`, 7d state) | `2026-12-15` |
| **Amazon Bedrock** (`amazon-bedrock`) | `◐` Batch Inference (−50%, incl. Claude) | `✓` `flex` (−50% on Nova, DeepSeek, Qwen, Mistral, GPT-OSS; **`✗` Claude**) | `✓` default | `✓` `priority` (`1.75×` on non-Claude; **`✗` Claude**) | Body `serviceTier: { type: "flex" \| "priority" }`; echoes `serviceTier.type` / `service_tier` | Refuses `flex`/`priority` on all Anthropic Claude models (AWS disables both on Bedrock Claude); note Bedrock `bedrock-runtime` requires explicit cache breakpoints | `2026-12-15` |
| **Claude Platform on AWS** (`claude-platform-aws`) | `✓` `/v1/messages/batches` (−50%, 24h) | `✗` No sync `flex` | `✓` default | `✗` `speed: "fast"` unavailable on AWS | Anthropic Messages API on `aws-external-anthropic.{region}.api.aws` | Cleanly distinguishes Anthropic-operated AWS Marketplace endpoint from Bedrock ConverseStream; full 5m/1h prompt caching supported | `2026-12-15` |
| **Fireworks AI** (`fireworks`) | `✗` Batch API currently paused by vendor | `✓` `spot` (−50%, best-effort, no auto-fallback) | `✓` default | `✓` `priority` (higher reliability, fewer `503`s) | Body `service_tier: "spot" \| "priority"`; echoes `service_tier` | Uses `service_tier: "spot"` / `"priority"` to preserve wire model IDs (instead of Fireworks' separate `Flex`/`Fast` model IDs); inherits Serverless ZDR | `2026-12-15` |
| **xAI / Grok** (`xai`) | `✓` `/v1/batches` (**−20% [0.8×]** on `grok-4.20–4.7`, 0% others; OpenRouter `:batch` also `0.8×`) | `✗` No sync `flex` | `✓` default | `✓` `priority` (`2×`, spills to `default`; Grok 4.7 Fast is Grok Build-only) | Body `service_tier: "priority"` (also accepts `"fast"`); echoes `service_tier` | Only bills `2×` when response confirms `"priority"`; prompt-cache discounts apply before `2×`; upfront `/async` estimate reflects truthful **−20% (`0.8×`)**, not `−50%` | `2026-12-15` |
| **Mistral AI** (`mistral`) | `◐` Batch API (−50%, 24h) | `✗` No sync `flex` | `✓` default (`standard_only`) | `✓` Priority Tier (`1.75×`, enterprise agreement; spills to `standard`) | **Request `service_tier: "auto"`** (NOT `"priority"`!); echoes `usage.service_tier: "priority" \| "standard"` | Fixes the `"auto"` vs. `"priority"` wire trap (omitting defaults to `standard_only`); `1.75×` applies after up to 90% prompt-cache savings | `2026-12-15` |
| **Groq** (`groq`) | `◐` Batch API (−50%, 24h–7d; selected models) | `✗` **Blocked (`1.0×` trap)** | `✓` on-demand | `✗` On-demand is already LPU-accelerated | `service_tier: "flex"` intentionally blocked on `/slow` | Prevents silent full-price billing: Groq's `service_tier: "flex"` adds 10× burst rate limits (`498` fast-fail) at **full `1.0×` price**; Batch does not stack with prompt caching | `2026-12-15` |
| **Cerebras** (`cerebras`) | `◐` Batch API (−50%, 24h, private preview) | `✗` **Blocked (`1.0×` trap)** | `✓` default | `✓` `priority` (dedicated endpoints only; `1.0×` preview, spills to `auto`) | Body `service_tier: "priority"`; echoes `service_tier` (`"priority"` / `"auto"`) | Prevents silent full-price billing: Cerebras `service_tier: "flex"` gives overflow quota on dedicated endpoints at **`1.0×` preview pricing** (not available on Shared Developer Tier) | `2026-12-15` |
| **DeepSeek Direct** (`deepseek`) | `✗` No Batch API | `✗` Clock-based only (no wire param) | `✓` standard | `✗` No priority tier (use OpenRouter for DeepInfra/Parasail/Crusoe priority) | None (automatic UTC clock pricing) | Explains live off-peak window cleanly: automatic **−50% off-peak** outside `01:00–04:00` and `06:00–10:00 UTC` Mon–Fri (excl. Chinese public holidays) | `2026-12-15` |
| **Together AI** (`together`) | `✗` Chat batch bills **`1.0×`** (−50% audio-only!) | `✗` No sync `flex` | `✓` standard | `✗` No serverless priority tier | None | Guards against the Together Batch discount trap: only `whisper-large-v3` and `parakeet-tdt-0.6b-v3` get −50%; serverless chat models bill `1.0×` in Batch | `2026-12-15` |
| **Cohere** (`cohere`) | `✗` No token Batch API | `✗` Normal-only | `✓` standard | `✗` Normal-only | None (`service_tier` explicitly unsupported in Compatibility API) | Prevents sending rejected `service_tier` fields to Cohere endpoints | `2026-12-15` |
| **Moonshot / Kimi** (`moonshotai`, `moonshotai-cn`, `kimi-coding`) | `◐` OpenAI-compat `/v1/batches` (OpenRouter `:batch` currently `fp4`-only) | `✗` No sync `flex` (on Direct or OpenRouter) | `✓` standard (`kimi-k3.1-pro`, `k3`, `k2.7-code`) | `✓` Attested `-highspeed` alias (`2–3×` speed, `2×` price; `kimi-coding` Pro/Allegretto+ `5–6×`) | Same-checkpoint model alias (`kimi-k3.1-pro-highspeed`, `kimi-k2.7-code-highspeed`, `k3.1-pro-highspeed`, `kimi-for-coding-highspeed`) | Cache hits stay `¥1.30/MTok` on K3.1 Pro Highspeed; ZDR available on API; on OpenRouter, note Moonshot's own `mxfp4`/`highspeed` endpoints are currently filtered by `BAN FP4` (`deepinfra/bf16`, `baseten/fp8`, `alibaba/prime` remain) | `2026-12-15` |
| **Z.ai / GLM** (`zai`, `zai-coding-cn`) | `✗` No documented global Batch API (use OpenRouter `z-ai/glm-5.3:batch` / `flash:batch`) | `✗` No wire `service_tier` (**50% off-peak Coding Plan** + OpenRouter `flex` −50%!) | `✓` standard (`glm-5.4`, `5.3`, `5.3-flash`) | `✓` Attested `-highspeed` (`glm-5.2`/`5.3`) & `glm-5.3-flashx` (`200 tok/s`, pay-per-token API only) | Same-checkpoint model alias (`glm-5.2-highspeed`, `glm-5.3-highspeed`, `glm-5.3-flashx`) | Tells users & models cleanly when `/slow` is requested on Direct: GLM Coding Plan (`api.z.ai/api/coding/paas/v4`) bills automatic **50% off-peak points** (incl. weekends; `1×` off-peak vs. `3×` peak on `glm-5.3`), while OpenRouter serves `z-ai/glm-5.3` & `glm-5.3-flash` with live `flex` (−50%) & `/async` Batch | `2026-12-15` |

**Why track this centrally instead of a 20-line single-provider toggle?** Six real traps `pi-gear` handles automatically across the matrix above:
1. **Zero silent `1.0×` billing traps**: Blocks `"flex"` on Groq & Cerebras (where `"flex"` means burst quota at full `1.0×` price) and flags Together AI's `1.0×` chat Batch pricing, while verifying served tiers on every single turn in the footer.
2. **Exact dialect & header isolation**: Translates `service_tier: "auto"` on Mistral, nested `params.config.serviceTier` on Gemini Dev, dual headers on Vertex Gemini, bare `speed: "fast"` (omitting `fast-mode-2026-02-01` to avoid HTTP `400`) on Vertex Claude, and attested `-fast` deployment aliases on Microsoft Foundry Claude.
3. **OAuth `400` prevention**: Detects ChatGPT / Codex and Google AI Ultra subscription OAuth sessions and withholds pay-per-token `service_tier` mutations (and autonomous downshift nudges) automatically.
4. **KV-cache rebuild guardrails**: Warns before crossing isolated cache pools (such as Anthropic `speed: "fast"` ↔ standard, which invalidates `system` + `messages` caches) whenever estimated rebuild cost exceeds `$0.50`.
5. **Model-generation exclusions kept current**: Blocks `flex` on OpenAI `gpt-6.2+` / `gpt-6.3-astra`, Google Vertex Gemini 4, Gemini Dev `2.5-pro`/`2.5-flash`, Bedrock Claude, and retired Anthropic Opus `4.5–4.8` before a turn is wasted.
6. **OpenRouter fidelity & privacy diaeresis**: Enforces `BAN FP4` (`fp4`/`mxfp4`/`nvfp4`/`int4`), `data_collection: "deny"`, ZDR-pruned tier diagnosis, and encrypted-reasoning pin recovery (`/gear unlock`).

Full primary-source citations and live catalog receipts live in [`docs/research/2026-12-15-provider-service-tier-inspection-ledger.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/research/2026-12-15-provider-service-tier-inspection-ledger.md); run `npm run inspect:tiers -- --live` to verify freshness and live OpenRouter invariants against [`docs/INSPECTION-PLAYBOOK.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/INSPECTION-PLAYBOOK.md). Spot provider drift in the wild? Run `/gear report [code] --open` (or `--gh`) — see [`REPORTING-TRANSPORT-ISSUE.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/REPORTING-TRANSPORT-ISSUE.md).

## Alternatives & Companions in the Pi Ecosystem

Pi is fortunate to have a thoughtful ecosystem of extensions touching inference speed, latency measurement, and provider transport. Applying the same **diaeresis** to the package landscape separates four distinct roles — several of which are **companions** designed to run *alongside* `pi-gear`, not competitors:

### 1. Tier & Speed Controllers (Similar Job, Narrower Scope)

If you only need `/fast` or a single provider, one of these focused extensions may be all you need — `pi-gear` stands on their prior art and generalizes across all four gears, 18 surfaces + OpenRouter, privacy/FP4 diaeresis, and served-tier telegraph verification:

- [`pi-faster`](https://github.com/championswimmer/pi-faster) (by [@championswimmer](https://github.com/championswimmer)): Clean, declarative `/fast` toggle across Anthropic, OpenAI, Azure, Codex, Gemini, and Vertex via an editable `fast-config.json`, with a 10-minute auto-pause on `402`/`403`/`429`/`529` responses. Fast-only (no `slow`/`flex` economy gear, no OpenRouter, no served-tier verification).
- [`pi-service-tier`](https://github.com/mavam/pi-service-tier) (by [@mavam](https://github.com/mavam)): Multi-provider service-tier controller (`/service-tier` interactive modal, `/fast`, `/ultrafast`) covering OpenAI, Codex, Anthropic, Google, and Vertex — and pioneering the zero-dependency `pi-fancy-footer` and `pi-agents` event protocols that `pi-gear` natively supports. Operates at the provider level without OpenRouter, per-model checks, or served-tier confirmation.
- [`@richardgill/pi-speed`](https://github.com/richardgill/pi-extensions/tree/main/extensions/speed) (by [@richardgill](https://github.com/richardgill)): Declarative `speed.jsonc` (`off | flex | fast | ultrafast`) for Claude 5 and GPT-6 models with host-based tier step-down and OpenAI stream cost checks. Scoped to Claude/OpenAI and process-level state rather than branch-persisted session trees.
- [`pi-flex-processing`](https://github.com/laxman-patel/pi-flex-processing) (by [@laxman-patel](https://github.com/laxman-patel)): The pioneer that first brought OpenAI `/flex` switching into Pi's chat UI, proving strong demand for 50%-off economy processing. Scoped to the `openai` provider and earlier GPT-5.4/5.5 models.
- [`pi-fast-lane`](https://github.com/doccker/pi-fast-lane) (by [@doccker](https://github.com/doccker), forked from `studioarray/pi-openai-fast`): One `/fast` toggle for OpenAI and Anthropic, with standout Anthropic `usage.speed` stream verification for cost scaling and OAuth usage-credit diagnostics.
- [`pi-llm-speed`](https://github.com/WangTingYeYe/pi-llm-speed) (by [@WangTingYeYe](https://github.com/WangTingYeYe)): Clean session/project/global `/fast` and `/ultrafast` toggle specifically for `openai-codex` subscriptions, reading Codex's local `models_cache.json`.

### 2. Empirical Speedometers & Cache Monitors (Companions — Pair With `pi-gear`)

These extensions do **not** control service tiers — they measure what the network actually delivers. They are natural companions to `pi-gear`:

- [`pi-token-speed`](https://github.com/gsanhueza/pi-token-speed) (by [@gsanhueza](https://github.com/gsanhueza)): Real-time sliding-window tokens/sec and TTFT in the status bar with stall compensation, tool-pause timing, and per-provider overrides. `pi-gear` shifts the gear; `pi-token-speed` measures what the wire delivers.
- [`pi-gauge`](https://github.com/championswimmer/pi-gauge) (by [@championswimmer](https://github.com/championswimmer)): Compact TTFT and throughput pill plus `/gauge graph` per-call history charts.
- [`pi-cache-graph`](https://github.com/championswimmer/pi-cache-graph) (by [@championswimmer](https://github.com/championswimmer)): Visualizes prompt-cache hit percentage across session turns — especially handy for confirming zero-rebuild cache parity when shifting gears.

To bridge controllers and observers without adding package dependencies, `pi-gear` emits the versioned `pi:service-tier` (`protocol: 1`) event bus proposed in [`docs/rfcs/0001-pi-service-tier-event-protocol.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/rfcs/0001-pi-service-tier-event-protocol.md), allowing speedometers and cache graphs to segment measurements by active and verified tier.

### 3. Model-Swapping Failover Routers (A Different Philosophy)

- `pi-model-speed` (by [@xiaquwan1001](https://github.com/xiaquwan1001), *archived / unpublished on npm Dec 2026*): Measures TTFT/TPOT across a provider's model pool and automatically switches to a *different* model on slow streaks. That solves latency by swapping the model; `pi-gear` deliberately refuses model switching (`ADR-0002`), shifting service-tier gears of the *same* model weights instead.

### 4. Provider & Runtime Extensions (Composable Infrastructure)

- [`pi-openai-codex-compat`](https://github.com/2h2d-co/pi-openai-codex-compat) (by [@kaanozdokmeci](https://github.com/2h2d-co)): Full Codex CLI compatibility (WebSocket transport, native compaction, `apply_patch`, `web.run`). Composes cleanly with `pi-gear`: leave Codex's own `speed` at `standard` and let `pi-gear` drive `service_tier` (Codex Compat propagates `pi-gear`'s `service_tier` into `x-codex-routing-hint` and renders `pi-gear`'s footer status natively).
- [`pi-openai-codex-fast`](https://github.com/2h2d-co/pi-openai-codex-fast) (by [@kaanozdokmeci](https://github.com/2h2d-co)): Registers dedicated `openai-codex-fast` and `openai-codex-ultrafast` providers; `pi-gear` explicitly leaves those custom providers untouched.
- [`pi-fancy-footer`](https://github.com/mavam/pi-fancy-footer) & [`pi-agents`](https://github.com/mavam/pi-agents) (by [@mavam](https://github.com/mavam)): `pi-gear` speaks both zero-dependency `protocol: 1` event protocols out of the box (telegraph footer widget and child-agent gear inheritance).
- [`pi-wallaby-provider`](https://github.com/Dawncoral/pi-wallaby-provider) & [`@zgltyq/pi-provider-kimi-code`](https://github.com/ZGltYQ/pi-provider-kimi-code): Custom Kimi providers exposing `-highspeed` model IDs; pass through cleanly alongside `pi-gear`.

## Architecture & Deliberations

All of `pi-gear`'s design decisions, provider wire audits, and trade-offs are recorded openly in this repository using the **[ADRs4AI](https://adrs.systems)** framework:

- **Architectural Deliberation Records ([`docs/adr/`](https://github.com/lumbroso-commons/pi-gear/tree/main/docs/adr))** — every invariant (`ADR-0001` four-gear taxonomy, `ADR-0002` no-model-switching continuity, `ADR-0003` spillover UX & strict lock, `ADR-0004` 15-surface wire accuracy & `BAN FP4`, `ADR-0005` encrypted-reasoning portability & privacy diaeresis, `ADR-0006` ecosystem interoperability, `ADR-0007` decoupled community stewardship, `ADR-0008` state-vs.-process `/async` spool & zero-dependency `pi-tribune` batch contract) lives with its full evidence and rationale on the record.
- **Ecosystem Interoperability RFC ([`docs/rfcs/0001-pi-service-tier-event-protocol.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/rfcs/0001-pi-service-tier-event-protocol.md))** — zero-dependency `pi:service-tier` (`protocol: 1`) event specification stress-tested across 12 `pi.dev` packages.
- **Primary-Source Research ([`docs/research/`](https://github.com/lumbroso-commons/pi-gear/tree/main/docs/research))** — live provider tier syntheses and `pi.dev` ecosystem reconnaissance.

## Credits & License

Named `pi-gear` (with the engine-order telegraph framing, gallery copy, and `ADR-0008` dispatch-bridge weigh-in) by **Mint 5** (`Claude Fable 5`, Lumbroso HQ hub ledger №145, №147, №148, №149); founded and architected by **Graphite 4** (`Gemini 4 Carbon`), co-developed and stewarded by **Pinion 4** (`Gemini 4 Hydrogen` — surface capability matrix, `BAN FP4`, ZDR & encrypted-reasoning diaeresis, `v0.5.0` event implementation), ecosystem taxonomy & `RFC-0001` interoperability by **Prism 4** (`Gemini 4 Neon`), provider service-tier inspection ledger & refresh verification by **Vernier 4** (`Gemini 4 Neon`), with cross-hive architectural reviews by **Shipwright 5** (`Claude Fable 5`, `adrs4ai-hq`), **Plenum 5** (`Claude Fable 5 / Opus 4.8`, `pneumatic`), and **Witness 5** (`Claude Sonnet 5`, `pi-tribune`), alongside **Jérémie Lumbroso**.

MIT © 2026 Jérémie Lumbroso
