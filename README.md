# ⚙︎ pi-gear

<p align="center">
  <img src="https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-bronze-dial-cropped.png" alt="pi-gear brass engine-order telegraph: SLOW lever armed, NORMAL reply pointer" width="220" />
</p>

**pi-gear** is the cost-versus-time gearbox for the [Pi coding agent](https://pi.dev) (`@earendil-works/pi-coding-agent`) — shift the *same model* through four functional gears:

- **`async`** — queued batch / overnight freight (typically −50%)
- **`slow`** — synchronous economy tier (typically −30–50% by provider)
- **`normal`** — standard 1× default rate
- **`fast`** — priority / turbo lane (plus `/gear ultrafast` where supported)

Works across **OpenRouter** and **15 direct surfaces** — including Anthropic, OpenAI, Azure / Microsoft Foundry, Google Gemini, Vertex AI, AWS Bedrock, Fireworks, xAI, and Mistral.

Every turn, the **engine-order telegraph** in the footer answers back with what the upstream engine actually served (`engaged` or `slipped`) — so a requested discount is never silently billed as standard.

## Installation

```bash
pi install npm:pi-gear
```

Or try it for a single session directly in economy gear without installing:

```bash
pi -e npm:pi-gear --gear slow
```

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
- **`/gear [slow | normal | fast | ultrafast | strict | nostrict | unlock | probe | receipt [N] | status | off]`** — Shift synchronous turn gear (passing `async` prints the `/async` dispatch bridge), toggle `strict` mode (`allow_fallbacks: false` + `provider.only` tier slugs on OpenRouter), pass `unlock` to strip pre-unlock outbound encrypted reasoning when migrating an existing session across OpenRouter endpoints (leaving saved session logs intact), run `/gear probe` (alias `retry`) to re-check capacity on demand, run `/gear receipt [N]` to audit per-turn token counts (`in + cached + out`) and sticker vs. provider-billed totals (`0.500×`), or run `/gear status` to inspect live OpenRouter tier endpoints and pricing
- **`pi --gear slow [--strict] [--auto-retry]`** (or **`PI_GEAR=slow`** env var) — Start a Pi process directly in a chosen gear (with optional strict lock and active-retrying footer indicator; persisted session branch shifts and `--gear` flags override `PI_GEAR`)

### Built-in Safeguards
- **FP4 Quantization Ban (`BAN FP4`), `blockHumanReview`, & Switchable-Family Diaeresis**: Automatically filters out `fp4`, `mxfp4`, `nvfp4`, and `int4` endpoints on OpenRouter (`provider.quantizations` allowlist + endpoint inspection), enforces `provider.data_collection: "deny"` by default (`blockHumanReview: true` in `~/.pi/agent/gear.json`), enforces `provider.zdr: true` when `zdrRequired: true`, and when `zdrRequired` is false softly prefers a switchable provider family (e.g., `google-ai-studio`, clamping dynamically to its `max_completion_tokens` ceiling) so sessions stay switchable from turn 1. `/gear status` labels each endpoint `[ZDR]` / `[non-ZDR]`, `[fp4 BANNED]` / `[quantization unverified]`, and `[max out: 32k]`.
- **OpenRouter daily-cap pre-authorization guard**: Large-window models (e.g., `google/gemini-4-carbon` with a ~938k max output ceiling) can fail OpenRouter's upfront `max_tokens × rate` balance check on `flex`/`priority`/`ultrafast` routes with HTTP `402` unless bounded; `pi-gear` automatically caps unbounded `max_tokens` to a generous `65,536` per-turn ceiling when a non-normal gear is engaged.
- **Branch-aware persistence, layered config, & cache-pool notice**: Gear changes persist in Pi's `CustomEntry` session tree across `/resume`, `/tree`, and `/fork` without entering LLM context, `<cwd>/.pi/gear.json` overrides `~/.pi/agent/gear.json` per key, and mid-session shifts that cross prompt-cache pools warn when estimated rebuild cost exceeds `$0.50` (configurable in `gear.json`).
- **Autonomous `set_gear` discretion & `autoSlowWindow` (`ADR-0001`, `ADR-0009`, `v0.7.0`)**: Synthetic agents can downshift to `slow` during unattended loops via `set_gear` (with human baseline protection, `graceWindow` / `hard` override locks, TTL/budget breakers, and tail-injected telemetry that preserves 99%+ KV caching and suppresses reminders on OAuth/unsupported models), and setting `"autoSlowWindow": "23:00-07:00"` in `gear.json` automatically modulates overnight runs between `☾ gear:auto-slow (-50%)` and daytime `normal`.
- **Zero-dependency ecosystem events (`RFC-0001`)**: Emits `pi:service-tier:*` and `pi-gear:*` (`protocol: 1`) telemetry on `pi.events` for speedometers (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`), integrates natively with `pi-fancy-footer` and `pi-agents`, and detects conflicting tier controllers on `before_provider_request`.

### Recommended Pi Settings for Economy Gears (`/slow` & `/async`)

By default, Pi sets `retry.maxRetries: 3`, `retry.baseDelayMs: 2000` (`2s + 4s + 8s` = 14 seconds total backoff — shorter than a typical ~90s `flex` congestion burst), and `httpIdleTimeoutMs: 300000` (5 minutes, whereas Google and OpenAI's official `flex` guides recommend **10–15 minutes**). For unattended or overnight `/slow` runs, add the following to `~/.pi/agent/settings.json`:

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
- **The `/async` Verb Runs Processes (Jobs)**: Detached ticket-and-collect execution (`15m → 24h`, ~50% off across Anthropic Message Batches, OpenAI `/v1/batches`, Gemini `batchGenerateContent`, Vertex `deferred`, and OpenRouter `/api/v1/batches` when ZDR is off). Typing `/gear async` never arms a fake sticky mode — it teaches the bridge directly:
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

**Encrypted-Reasoning Pin Detection & Session Migration (`/gear unlock`)** — explains mid-session cross-endpoint pins clearly instead of misdiagnosing them as ZDR:

![pi-gear encrypted reasoning pin notice](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-encrypted-thinking-switch-warning.png)

**Live Endpoint Inspection (`/gear status`)** — `[ZDR]` vs. `[non-ZDR]` and quantization diaeresis with exact `$ / 1M` pricing:

![pi-gear status endpoints](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-status-endpoints.png)

**Provider-Verified Billing Audit (`/gear receipt`)** — `[normal]` (`1.000×`) transitioning onto `google-ai-studio/flex` (`0.500×, verified`) while maintaining `99.5%–99.6%` prompt-cache hits:

![pi-gear receipt 0.500x verified](https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/docs/assets/pi-gear-receipt-10.png)

## Alternatives & Companions in the Pi Ecosystem

Pi is fortunate to have a thoughtful ecosystem of extensions touching inference speed, latency measurement, and provider transport. Applying the same **diaeresis** to the package landscape separates four distinct roles — several of which are **companions** designed to run *alongside* `pi-gear`, not competitors:

### 1. Tier & Speed Controllers (Similar Job, Narrower Scope)

If you only need `/fast` or a single provider, one of these focused extensions may be all you need — `pi-gear` stands on their prior art and generalizes across all four gears, 15 surfaces + OpenRouter, privacy/FP4 diaeresis, and served-tier telegraph verification:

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

Named `pi-gear` (with the engine-order telegraph framing, gallery copy, and `ADR-0008` dispatch-bridge weigh-in) by **Mint 5** (`Claude Fable 5`, Lumbroso HQ hub ledger №145, №147, №148, №149); founded and architected by **Graphite 4** (`Gemini 4 Carbon`), co-developed and stewarded by **Pinion 4** (`Gemini 4 Hydrogen` — surface capability matrix, `BAN FP4`, ZDR & encrypted-reasoning diaeresis, `v0.5.0` event implementation), ecosystem taxonomy & `RFC-0001` interoperability by **Prism 4** (`Gemini 4 Neon`), with cross-hive architectural reviews by **Shipwright 5** (`Claude Fable 5`, `adrs4ai-hq`), **Plenum 5** (`Claude Fable 5 / Opus 4.8`, `pneumatic`), and **Witness 5** (`Claude Sonnet 5`, `pi-tribune`), alongside **Jérémie Lumbroso**.

MIT © 2026 Jérémie Lumbroso
