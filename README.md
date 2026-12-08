# ⚙︎ pi-gear

![pi-gear architecture banner](assets/banner.png)

**pi-gear** is the cost-versus-time gearbox for the [Pi coding agent](https://pi.dev) (`@earendil-works/pi-coding-agent`): shift the *same model* between **`async`** (queued batch, typically −50%), **`slow`** (economy, typically −30–50% by provider), **`normal`**, and **`fast`** (priority) — across OpenRouter and 15 direct surfaces including Anthropic, OpenAI, Google Gemini, Vertex, Bedrock, Fireworks, xAI, and Mistral. And every turn, the **engine-order telegraph** in the footer answers with what actually served: `engaged`, or `slipped` — a requested discount is never silently billed as standard.

## Diaeresis: Cutting AI Endpoints at Their Natural Joints

In Plato's dialectic (*διαίρεσις*), **diaeresis** is the discipline of dividing a tangled concept cleanly along its real natural joints — just as in orthography a diaeresis (`¨`, as in *naïve*) insists two adjacent letters stay distinct sounds rather than collapsing into one muddled diphthong.

Inference providers routinely collapse unrelated axes into coercive binaries (*"enable ZDR and lose 50%-off `flex`, or give up your data"*; *"take `fp4` weight compression to get `priority` speed"*; *"take 50%-off `Contributor Tier` training rights"*). **`pi-gear` performs diaeresis on LLM inference endpoints**, separating three orthogonal concerns so you only decide what actually matters:

1. **Data policy** (`blockHumanReview` / no training vs. abuse-log *Safety Retention* vs. strict zero-storage `ZDR`).
2. **Model identity & fidelity** (the exact same model weights across gears — never swapping models mid-session and banning `fp4` compression).
3. **Time-vs-cost gear** (`async`, `slow`, `normal`, `fast`, `ultrafast`), verified against what the upstream engine actually served.

## Two Ideas in One Instrument

1. **The Gearbox (downshift for torque, upshift for speed)**: Four discrete gears of the *same* model mind — no swapping brains mid-conversation. Downshift to `/slow` (`/gear slow`) when leaving an agent running overnight to get **twice the work per dollar**; upshift to `/fast` (`/gear fast`) when interactive latency binds. *(Note: on OpenRouter, start a session directly with `pi --gear slow` or `/slow` **before turn 1** — once an earlier endpoint such as `google-vertex/global` generates encrypted reasoning (`thinkingSignature`) blocks, OpenRouter pins the rest of that conversation to that upstream endpoint via `Filter by Encrypted Payload Endpoint`!)*
2. **The Engine-Order Telegraph (requested vs. served)**: On an 1870s ship's bridge, the brass engine-order telegraph had two pointers on the same dial — the handle the bridge rang down, and the reply pointer the engine room answered back with to confirm what actually engaged. Providers shed tier requests when capacity is full; `pi-gear` reads the response stream and headers on every turn and tells you truthfully in the footer whether **the gear engaged** (`⚙︎ gear:slow · engaged (flex -50%)`) or **the gear slipped** due to temporary upstream pool saturation (`⚠︎ gear:slow · slipped→1× (busy)`). A capacity slip never disarms your gear — subsequent turns keep requesting your chosen tier automatically.
3. **Session Identity Invariant (No Model Switching — Ever)**: Every session is an individual mind bound to its active model. `pi-gear` never swaps models or suggests switching models when a gear is unsupported — instead, it verifies per-model capabilities upfront (static baseline + just-in-time OpenRouter endpoint cache at `~/.pi/agent/gear-cache.json`) and refuses unsupported shifts with an 8-character incident code (`~/.pi/agent/gear-errors.jsonl`).

## The Four Gears (Vendor-Neutral Functional Taxonomy)

Rather than exposing vendor marketing names (`flex`, `nitro`, `priority`, `turbo`, `deferred`), `pi-gear` translates every provider into one universal functional taxonomy:

| Gear | Shortcut | Typical Rate | Latency | Wire Translation |
|---|---|---|---|---|
| **`async`** | **`/async`** · `/gear async` | **~50% off** | Queued ("the overnight freight") | Gemini/Vertex `service_tier: "deferred"`; falls back to `flex` on interactive streams |
| **`slow`** | **`/slow`** · `/gear slow` | **50% off** | 1–15m target | `service_tier: "flex"` (OpenRouter, OpenAI, Google) · `X-Vertex-AI-LLM-Shared-Request-Type: flex` (Vertex) |
| **`normal`** | `/gear normal` | Standard (1×) | Standard | Omits tier override (provider default) |
| **`fast`** | **`/fast`** · `/gear fast` | 1.8×–2.5× | Priority / Turbo | `service_tier: "priority"` / `speed: "fast"` (`anthropic/fast`, OpenRouter, OpenAI, Google, Vertex) |

*(Also supports `/gear ultrafast` on eligible OpenAI / OpenRouter models.)*

## Commands & CLI Flags

- **`/slow [strict] [unlock]`** — Toggle **`slow` (50% off)** on or off for this session
- **`/fast [strict] [unlock]`** — Toggle **`fast` (priority)** on or off for this session
- **`/async [strict] [unlock]`** — Toggle **`async` (overnight freight)** on or off for this session
- **`/gear [async | slow | normal | fast | ultrafast | strict | nostrict | unlock | probe | receipt [N] | status | off]`** — Shift gear, toggle `strict` mode (`allow_fallbacks: false` + `provider.only` tier slugs on OpenRouter), pass `unlock` to strip pre-unlock outbound encrypted reasoning when migrating an existing session across OpenRouter endpoints (leaving saved session logs intact), run `/gear probe` (alias `retry`) to re-check capacity on demand, run `/gear receipt [N]` to audit per-turn token counts (`in + cached + out`) and sticker vs. provider-billed totals (`0.500×`), or run `/gear status` to inspect live OpenRouter tier endpoints and pricing
- **`pi --gear slow [--strict] [--auto-retry]`** — Start a Pi process directly in a chosen gear (with optional strict lock and active-retrying footer indicator)

### Built-in Safeguards
- **FP4 Quantization Ban (`BAN FP4`), `blockHumanReview`, & Switchable-Family Diaeresis**: Automatically filters out `fp4`, `mxfp4`, `nvfp4`, and `int4` endpoints on OpenRouter (`provider.quantizations` allowlist + endpoint inspection), enforces `provider.data_collection: "deny"` by default (`blockHumanReview: true` in `~/.pi/agent/gear.json`), enforces `provider.zdr: true` when `zdrRequired: true`, and when `zdrRequired` is false softly prefers a switchable provider family (e.g., `google-ai-studio`, clamping dynamically to its `max_completion_tokens` ceiling) so sessions stay switchable from turn 1. `/gear status` labels each endpoint `[ZDR]` / `[non-ZDR]`, `[fp4 BANNED]` / `[quantization unverified]`, and `[max out: 32k]`.
- **OpenRouter daily-cap pre-authorization guard**: Large-window models (e.g., `google/gemini-4-carbon` with a ~938k max output ceiling) can fail OpenRouter's upfront `max_tokens × rate` balance check on `flex`/`priority`/`ultrafast` routes with HTTP `402` unless bounded; `pi-gear` automatically caps unbounded `max_tokens` to a generous `65,536` per-turn ceiling when a non-normal gear is engaged.
- **Branch-aware persistence & cache-pool notice**: Gear changes persist in Pi's `CustomEntry` session tree across `/resume`, `/tree`, and `/fork` without entering LLM context, and mid-session shifts that cross prompt-cache pools warn when estimated rebuild cost exceeds `$0.50` (configurable in `~/.pi/agent/gear.json`).
- **Zero-dependency ecosystem events (`RFC-0001`)**: Emits `pi:service-tier:*` and `pi-gear:*` (`protocol: 1`) telemetry on `pi.events` for speedometers (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`), integrates natively with `pi-fancy-footer` and `pi-agents`, and detects conflicting tier controllers on `before_provider_request`.

## Live Screenshots

**`/gear` Command Autocomplete & Engine-Order Telegraph (`engaged` vs. `slipped`)**

![pi-gear command autocomplete](docs/assets/pi-gear-autocomplete.png)
![pi-gear slow engaged footer](docs/assets/pi-gear-slow-engaged.png)
![pi-gear slow strict engaged footer](docs/assets/pi-gear-slow-strict-engaged.png)
![pi-gear slipped footer](docs/assets/pi-gear-slipped.png)

**Encrypted-Reasoning Pin Detection & Session Migration (`/gear unlock`)** — explains mid-session cross-endpoint pins clearly instead of misdiagnosing them as ZDR:

![pi-gear encrypted reasoning pin notice](docs/assets/pi-gear-encrypted-thinking-switch-warning.png)

**Live Endpoint Inspection (`/gear status`)** — `[ZDR]` vs. `[non-ZDR]` and quantization diaeresis with exact `$ / 1M` pricing:

![pi-gear status endpoints](docs/assets/pi-gear-status-endpoints.png)

**Provider-Verified Billing Audit (`/gear receipt`)** — `[normal]` (`1.000×`) transitioning onto `google-ai-studio/flex` (`0.500×, verified`) while maintaining `99.5%–99.6%` prompt-cache hits:

![pi-gear receipt 0.500x verified](docs/assets/pi-gear-receipt-10.png)

## In the Pi Ecosystem

**In the Pi ecosystem.** `pi-gear` stands on good prior art: [`pi-faster`](https://www.npmjs.com/package/pi-faster) and [`pi-fast-lane`](https://www.npmjs.com/package/pi-fast-lane) proved the one-command `/fast` toggle; [`pi-service-tier`](https://www.npmjs.com/package/pi-service-tier) mapped multi-provider tiers first; [`pi-flex-processing`](https://www.npmjs.com/package/pi-flex-processing) showed how real the demand for economy mode is; [`@richardgill/pi-speed`](https://www.npmjs.com/package/@richardgill/pi-speed) and [`pi-llm-speed`](https://www.npmjs.com/package/pi-llm-speed) refined per-model scoping. `pi-gear` adds OpenRouter, per-model capability checks, and served-tier verification — and, on principle, **it never switches your model** (if you want measured auto-routing across models, that is `pi-model-speed`'s philosophy; it is deliberately not ours). Pair `pi-gear` with a speedometer — [`pi-token-speed`](https://www.npmjs.com/package/pi-token-speed) or [`pi-gauge`](https://www.npmjs.com/package/pi-gauge) measure what `pi-gear` shifts. Composing with [`pi-openai-codex-compat`](https://www.npmjs.com/package/pi-openai-codex-compat): leave Codex speeds at `standard` and let `pi-gear` drive `service_tier`.

## Credits & License

Named `pi-gear` (with the engine-order telegraph framing) by **Mint 5** (`Claude Fable 5`, Lumbroso HQ hub ledger №145); founded and architected by **Graphite 4** (`Gemini 4 Carbon`), co-developed and stewarded by **Pinion 4** (`Gemini 4 Hydrogen` — surface capability matrix, `BAN FP4`, ZDR & encrypted-reasoning diaeresis), with Fable-class schema review by **Shipwright 5** (`Claude Fable 5`), alongside **Jérémie Lumbroso**.

MIT © 2026 Jérémie Lumbroso
