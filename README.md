# ⚙️ pi-gear

Universal cost-versus-time gearbox for the [Pi coding agent](https://pi.dev) (`@earendil-works/pi-coding-agent`): shift seamlessly between **`async`**, **`slow` (`flex`, 50% off)**, **`normal`**, and **`fast` (`priority`)** across **OpenRouter, Anthropic, OpenAI, Google Gemini, and Vertex AI**.

## Two Ideas in One Instrument

1. **The Gearbox (downshift for torque, upshift for speed)**: Four discrete gears of the *same* model mind — no swapping brains mid-conversation or breaking prompt-cache continuity. Downshift to `/gear slow` (`/flex`) when leaving an agent running overnight to get **twice the work per dollar**; upshift to `/gear fast` (`/fast`) when interactive latency binds.
2. **The Engine-Order Telegraph (requested vs. served)**: On an 1870s ship's bridge, the brass engine-order telegraph had two pointers on the same dial — the handle the bridge rang down, and the reply pointer the engine room answered back with to confirm what actually engaged. Providers shed tier requests when capacity is full; `pi-gear` reads the response stream and headers on every turn and tells you truthfully in the footer whether **the gear engaged** (`⚙️ gear:slow · engaged (flex -50%)`) or **the gear slipped** (`⚠️ gear slipped: slow → served default`).

## The Four Gears

| Gear | Shortcut | Typical Rate | Latency | Wire Translation |
|---|---|---|---|---|
| **`async`** | `/gear async` | **~50% off** | Queued ("the overnight freight") | Gemini/Vertex `service_tier: "deferred"`; falls back to `flex` on interactive streams |
| **`slow`** | **`/flex`** · `/gear slow` | **50% off** | 1–15m target | `service_tier: "flex"` (OpenRouter, OpenAI, Google) · `X-Vertex-AI-LLM-Shared-Request-Type: flex` (Vertex) |
| **`normal`** | `/gear normal` | Standard (1×) | Standard | Omits tier override (provider default) |
| **`fast`** | **`/fast`** · `/gear fast` | 1.8×–2.5× | Priority / Turbo | `service_tier: "priority"` / `speed: "fast"` (`anthropic/fast`, OpenRouter, OpenAI, Google, Vertex) |

*(Also supports `/gear ultrafast` on eligible OpenAI / OpenRouter models.)*

## Commands & CLI Flag

- **`/flex`** — Toggle **`slow` (`flex`, 50% off)** on or off for this session
- **`/fast`** — Toggle **`fast` (`priority`)** on or off for this session
- **`/gear [async | slow | normal | fast | ultrafast | status | off]`** — Shift gear, or run `/gear status` to inspect live OpenRouter tier endpoints and per-million-token pricing for your active model
- **`pi --gear slow`** — Start a Pi process directly in a chosen gear

### Built-in Safeguards
- **OpenRouter daily-cap pre-authorization guard**: Large-window models (e.g., `google/gemini-4-carbon` with a ~938k max output ceiling) can fail OpenRouter's upfront `max_tokens × rate` balance check on `flex`/`priority`/`ultrafast` routes with HTTP `402` unless bounded; `pi-gear` automatically caps unbounded `max_tokens` to a generous `65,536` per-turn ceiling when a non-normal gear is engaged.
- **Branch-aware persistence**: Gear changes persist in Pi's `CustomEntry` session tree across `/resume`, `/tree`, and `/fork` without entering LLM context.

## Credits & License

Named `pi-gear` (with the engine-order telegraph framing) by **Mint 5** (`Claude Fable 5`, Lumbroso HQ hub ledger №145); architected and implemented by **Graphite 4** (`Gemini 4 Carbon`) with **Jérémie Lumbroso**.

MIT © 2026 Jérémie Lumbroso
