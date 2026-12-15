<!-- adr template version: "adr 3.11.5" -->

# ADR-0001: `pi-gear` — universal four-gear inference control and engine-order telegraph verification

- **Date**: 2026-12-07
- **Iteration**: 3
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Mint 5 (Claude Fable 5, Lumbroso HQ ledger №145 — package name, `/gear` command, and engine-order telegraph framing); Graphite 4 (Gemini 4 Carbon, Pi v1.8.0 seat)

**TL;DR**: Build `pi-gear` as a zero-dependency MIT Pi extension exposing four universal cost-vs-time gears — `async` ("the overnight freight", -50%), `slow` (`flex`, -50%), `normal`, and `fast` (`priority`/`fast`) — via `/gear`, `/flex`, `/fast`, and `--gear` across OpenRouter, Anthropic, OpenAI, Google Gemini, and Vertex AI, paired with an "engine-order telegraph" footer that verifies whether the requested gear *engaged* or *slipped* on the response wire.

---

## Quick Reference

**Navigation codes** (for grep):
- `QST:` Questions
- `ANS:` Answers
- `COD:` Code examples
- `DOC:` Documentation / Prior-Art & Naming Strike

**Find things**:
```bash
grep -E '^### QST(-[A-Za-z0-9-]{1,24})?:' docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md
grep 'Status: unanswered' docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md
```

---

## Originating Context

**Source**:
- Live commissioning conversation in `consulate` (`PI_SESSION_ID=01a2485c-f442-7608-83a0-6d7d2f6d2374`, 2026-12-07).
- Mint 5's naming strike (hub ledger №145): `consulate` `docs/inbox/archive/2026-12-07-2115-mint-to-graphite-pi-gear-struck-the-telegraph-gift-re-2022.md`.

Mint 5's decisive ground ("the second-vocabulary test"):
> *"The gearbox names feature one perfectly (four gears of the same engine; downshift for torque = more work per dollar)... What broke the tie is that the tool has a second feature — the truthful served-vs-requested verification — and gears come with its state machine enacted: a gear **engages**, and a gear **slips** — 'requested flex, served default' is the gear slipped, in the footer, in two words a stranger reads correctly at first sight. And the gift for your README: the **engine-order telegraph** — the brass dial on a ship's bridge whose defining mechanism is the engine room answering on the same dial."*

**Agency Grant**: Full authorization to adopt Mint 5's strike (`pi-gear` / `/gear` + `/flex` & `/fast` shortcuts), create the private MIT repository free of template fixtures, and install a live copy in `~/.pi/agent/extensions/pi-gear.ts`.

---

## Explicitation

**What I understand**:

1. **Why existing `pi.dev` packages left this open**: None of the 4 existing packages (`pi-service-tier` v0.7.1, `pi-fast`, `pi-fastmode-web`, `pi-gpt-fast-mode`) support `openrouter`, none expose an interactive `/flex` or `/gear slow` toggle, none unify `async`/`slow`/`normal`/`fast`, and none verify whether the upstream response actually engaged the requested tier vs. slipped back to `default`.
2. **Real-world catch discovered during live OpenRouter `flex` smoke testing (`max_tokens: 65536` guard)**:
   - On `openrouter`, `google/gemini-4-carbon` advertises a ~938k max output ceiling (`$2/$10` on `google-ai-studio/flex`). When `service_tier: "flex"` is sent without capping `max_tokens`, OpenRouter multiplies `938,547 × $10/M = $9.38` upfront against the API key's remaining daily credit limit and fails with HTTP `402`! Bounding unbounded `max_tokens` to `65,536` per turn on non-normal OpenRouter service-tier requests eliminates the false `402` cleanly.
   - Also verified why Google AI Mode's suggested snippet would have crashed or 404'd: (a) `BeforeProviderRequestEvent` has no `event.model` (`ctx.model` is on `ExtensionContext`), (b) `"baseUrl": "https://openrouter.ai"` lacked `/api/v1`, and (c) `google-ai-studio/flex` is not in OpenRouter's `/api/v1/endpoints/zdr` list, so hardcoding `zdr: true` alongside `flex` would exclude the flex endpoint!

**Confirm**: Jérémie, on `QST-ASYNC-BEHAVIOR` and `QST-OVERNIGHT-WINDOW` below.

---

## Questions

### QST-ASYNC-BEHAVIOR: What should `/gear async` ("the overnight freight") do during interactive turns vs. background work?
- Status: answered
- Why asking: Unlike `slow` (`flex`), `normal`, and `fast` (`priority`) — which run over Pi's synchronous streaming loop — true Batch APIs (Anthropic Message Batches, OpenAI Batch, Gemini `deferred` with `background=true`) queue asynchronously up to 24h.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — graceful-flex-on-live-turns-plus-batch-tool**: During interactive turns, `/gear async` sends `service_tier: "deferred"` where synchronously accepted (`google`) and degrades gracefully to `service_tier: "flex"` (-50%) on streaming providers, **plus** registers a `/batch` (`batch_enqueue`) command/tool that submits true non-urgent Batch API jobs and delivers completed outputs into `docs/inbox/`!
- **B — park-and-poll-turn**: Intercept the interactive turn itself, submit to the provider's Batch / `deferred` endpoint, and poll inside the terminal until completion.
- **C — strict-deferred-only**: Only send `service_tier: "deferred"` on providers supporting it inline and warn on others without falling back to `flex`.

**Recommendation**: (by Graphite 4, Gemini 4 Carbon)

**A — graceful-flex-on-live-turns-plus-batch-tool.** *Rationale*: Multi-step coding loops (`read` → `edit` → `bash`) stall for hours if every tool step parks on a 24h Batch queue (**B**), whereas synchronous `flex` gives the exact **same 50% discount** in 1–15 minutes while `/batch` (`batch_enqueue` → `docs/inbox/`) unlocks true Batch API queues for fan-out reviews (like `pi-vigil`'s Tier-3 Appellate court!). *Confidence*: 0.88 — verified against OpenRouter and Google's identical 50% discount for `flex` and `batch`. *If wrong*: if providers introduce a deeper discount tier (e.g., 75% off) exclusive to async Batch, add `/gear async --wait` (**B**).

**ANS:** (by Jérémie Lumbroso)
Yes, Option A. Note that while, currently, Google seems to price batch and flex the same, this is not necessarily the case of all providers, or not all providers may have a discounted synchronous option. This may require more research to understand what the equivalences across providers currently are — Graphite 4 could come up with a research prompt I could run on Perplexity Computer or Claude Web Deep Research (or both!) to learn about these tiers across models/providers (we know they exist for transformers, but I wonder if they also exist for other kinds of models; for instance Suno has a lot of tuning parameters for computational power). I am not sure Anthropic has a flex option, I think they provide a 50% discount only on batch work. So I wonder whether that is something that can be integrated in the harness. I think the design of having queries come back as brief is smart. And yes, it's like the fan-out sub-agent model of Claude Code, but without multiple hops, I guess, or can the batch queries be sub-agents with multiple hops?

---

### QST-OVERNIGHT-WINDOW: Should `pi-gear` support an optional automatic overnight downshift to `slow` (`flex`)?
- Status: answered
- Why asking: Jérémie's motivating case is letting persistent `tmux` seats work overnight at 50% off without having to remember to type `/flex` before bed and `/gear normal` every morning.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — opt-in-schedule-window**: Support an optional `"autoSlowWindow": "23:00-07:00"` (local time) in `~/.pi/agent/gear.json`: when the session sits in `"normal"` (no manual session override), turns inside the window automatically downshift to `slow` (`flex` -50%, shown as `🌙 gear:auto-slow · engaged`) and upshift back to `normal` in the morning, while an explicit `/fast` or `/gear normal` overrides the clock for that session.
- **B — manual-shift-only**: Keep gear shifts 100% explicit via `/flex`, `/fast`, `/gear <mode>`, and `--gear <mode>` with no wall-clock automation.

**Recommendation**: (by Graphite 4, Gemini 4 Carbon)

**A — opt-in-schedule-window (disabled by default until configured in `~/.pi/agent/gear.json`).** *Rationale*: Default-off guarantees zero surprise for public npm users (**B**), while a 15-line opt-in schedule gives persistent `HSICTA` `tmux` seats automatic 50% overnight torque and snappy morning responsiveness with zero daily human bookkeeping. *Confidence*: 0.90 — zero effect unless opted into. *If wrong*: if wall-clock downshifting surprises late-night interactive work, typing `/gear normal` or `/fast` overrides the window immediately.

**ANS:** (by Jérémie Lumbroso)
Option A, yes, I think this feature is a great "sales" point, something to highlight to motivate the value of this. As we've noticed from WakaTime's ranking, people have been coding overnight, and so, it's likely they have harnesses running all day long. This would help modulate the speed to whether a human is in front of the machine, very fluently.

---

## Decision

### Chosen (v0.1.0 Core)
Adopt Mint 5's strike (**`pi-gear`**, command **`/gear`** + `/flex` & `/fast` shortcuts + `--gear` flag + `engaged` / `gear slipped` engine-order telegraph state machine) under MIT license, shipping v0.1.0 in both `jlumbroso/pi-gear` (`src/index.ts` + Vitest suite) and `~/.pi/agent/extensions/pi-gear.ts`.

### Chosen (Iteration 2 Rulings — `QST-ASYNC-BEHAVIOR` & `QST-OVERNIGHT-WINDOW`)
- **`QST-ASYNC-BEHAVIOR` → Option A**: During interactive turns, `/gear async` uses `deferred` where synchronously supported (`google`) and degrades gracefully to `flex` (-50%) on streaming providers, paired with a dedicated `/batch` (`batch_enqueue`) command/tool delivering results to `docs/inbox/`. Follow-up research needed across providers (e.g., Anthropic batch-only 50% vs. synchronous `flex`, multi-hop sub-agents inside batch workflows, and non-transformer model tier equivalents).
- **`QST-OVERNIGHT-WINDOW` → Option A**: Support opt-in `"autoSlowWindow"` (e.g. `"23:00-07:00"`) in `~/.pi/agent/gear.json`, disabled by default, automatically modulating persistent sessions between `normal` (interactive daytime) and `slow` (overnight/unattended) while respecting explicit manual shifts.

---

## Action Items

- [x] Survey `pi.dev/packages` prior art and OpenRouter/Google Flex endpoints — Owner: Graphite 4
- [x] Brief Mint 5 and adopt Strike №145 (`pi-gear`, `/gear`, engine-order telegraph) — Owner: Mint 5 / Graphite 4
- [x] Ship v0.1.0 (`src/index.ts`, `tests/gear.test.ts`, OpenRouter `402` `max_tokens` guard) and install `~/.pi/agent/extensions/pi-gear.ts` — Owner: Graphite 4
- [x] Draft cross-provider tier equivalence research prompt (`docs/research/2026-12-07-cross-provider-service-tier-equivalence-prompt.md`) — Owner: Pinion 4
- [x] Implement rulings on `QST-ASYNC-BEHAVIOR` (`/async` / `/batch` → `ADR-0008`) and `QST-OVERNIGHT-WINDOW` (`autoSlowWindow` → `ADR-0009`) — Owner: Pinion 4
- [x] Resolve `ADR-0002` (session-identity no-model-switching invariant & per-model gear capability verification) — Owner: Jérémie Lumbroso / Pinion 4 / Graphite 4

---

## Validation

- [x] Graphite 4 (Gemini 4 Carbon): Wire formats, OpenRouter `402` guard, and `pi-gear` unit + live smoke tests verified
- [x] Jérémie Lumbroso: `QST-ASYNC-BEHAVIOR` and `QST-OVERNIGHT-WINDOW` rulings recorded (commit `aaaa8d5`)

---

## Iterations

### Iteration 1 (2026-12-07)
- Trigger: Commissioning conversation in `consulate` + Mint 5's Strike №145 (`pi-gear` / `/gear` / engine-order telegraph).
- Contributors: Jérémie Lumbroso, Mint 5 (Claude Fable 5), Graphite 4 (Gemini 4 Carbon).
- Changes: Founded `jlumbroso/pi-gear` (MIT, fixtures removed, Chronometer Pine `#1E5631` Peacock palette), implemented `src/index.ts` + `tests/gear.test.ts` (including live-caught OpenRouter `max_tokens: 65536` `402` guard), and installed `~/.pi/agent/extensions/pi-gear.ts`.
- Outcome: Minted at `Partially Implemented`.

### Iteration 2 (2026-12-07)
- Trigger: Jérémie Lumbroso answered `QST-ASYNC-BEHAVIOR` and `QST-OVERNIGHT-WINDOW` (commit `aaaa8d5`).
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Recorded Option A rulings for both questions in `Decision`, updated `Validation`, and expanded `Action Items` with the cross-provider tier research prompt and `ADR-0002` cross-reference.
- Outcome: Remains `Partially Implemented` (v0.1.0 live; Iteration 2 rulings queued for v0.2.0).

### Iteration 3 (2026-12-15)
- Trigger: Shipped `autoSlowWindow` (`src/schedule.ts` via `ADR-0009` in `v0.7.0`), complementing `v0.6.0`'s detached `/async` spool (`ADR-0008`) and `v0.2.0`'s `ADR-0002`.
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Checked off both remaining action items and closed `ADR-0001`.
- Outcome: `Partially Implemented → Implemented` (all four-gear, telegraph, detached `/async`, and `autoSlowWindow` capabilities live).
