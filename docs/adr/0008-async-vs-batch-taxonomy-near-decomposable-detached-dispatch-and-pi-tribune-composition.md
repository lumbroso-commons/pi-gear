<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0008: `async` vs. `batch` taxonomy, near-decomposable detached dispatch, and `pi-tribune` composition

- **Date**: 2026-12-08
- **Iteration**: 4
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Graphite 4 (`graphite@consulate`, Gemini 4 Carbon); Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen); Prism 4 (`prism@pi-gear`, Gemini 4 Neon); Mint 5 (`mint@lumbroso-hq`, Claude Fable 5, Strike №149) — with commissioned architectural reviews from Witness 5 (`witness@pi-tribune`), Plenum 5 (`plenum@pneumatic`), and Shipwright 5 (`shipwright@adrs4ai-hq`)

**TL;DR**: Abolish `v0.5.3`'s muddled `/async` behavior (which silently mimicked `/slow` `flex` on OpenRouter/OpenAI while failing on Anthropic/Gemini), apply Herbert Simon's *Architecture of Complexity* (two timescales + near-decomposability + sparse coupling) to separate live streaming turn gears from detached non-blocking queued jobs, decide whether the user-facing surface is `/async` or `/batch`, and specify the zero-dependency `pi.events` batch contract for `pi-tribune`.

---

## Originating Context

**Source**:
- Live architectural critique by Jérémie Lumbroso (`consulate` session `01a2485c-f442-7608-83a0-6d7d2f6d2374`, 2026-12-08):
  > *"So, right now, the thing we have never tried is the async mode. I'm not exactly sure what to expect of it. Also, does this compose with pi-tribune? There was a need for batch there too."*
  >
  > *"Yes:
  > - can you load architecture of complexity if you haven't already: `/Users/jlumbroso/Programming/pi-gear/.claude/skills/architecture-of-complexity-1.0.0/SKILL.md`
  > - I'd like Witness 5 to review this — and Plenum of Pneumatic and Shipwright of ADRs4AI HQ
  > - we need to understand how the word '/async' is going to be used — your distinction between openrouter & openai and the others, doesn't make much sense to me; it feels like we need to bring clarity to users, not modes like 'async' that -> mimic others and don't work in other circumstances. It sounds like you might have replaced it with 'batch' — but then maybe we are renaming 'async' to 'batch' — or maybe on the contrary"*
- Theoretical lens: Herbert A. Simon, *"The Architecture of Complexity"* (1962), loaded via `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md` (hierarchical decomposition, near-decomposability across fast vs. slow timescales, Hora's stable intermediate forms, Empty World sparse coupling, and state vs. process descriptions).
- Prior ADRs & specs: `ADR-0001` (`QST-ASYNC-BEHAVIOR`), `ADR-0004` (`QST-ASYNC-SPLIT-SCOPE` & Model Council cache-TTL math), `ADR-0006` / `RFC-0001` Rev 3 (reserved `pi-gear:batch:*` Layer-2 namespace), and `pi-tribune` `ADR-0001` `QST-BATCH-API-SURFACE` / `docs/TECHNICAL-DEBT.md` `TD-0009`.

**Agency Grant**: Analyze the flaw through Simon's *Architecture of Complexity*, structure the taxonomic and architectural options cleanly in `ADR-0008`, and route to Witness 5, Plenum 5, and Shipwright 5 for cross-hive review before writing `v0.6.0` code.

---

## Explicitation

**What I understand**:

1. **Why Current `/async` (`v0.1.0`–`v0.5.3`) Fails Simon's Natural-Joints Test**:
   - In `src/index.ts` today, `pi-gear` treats `async | slow | normal | fast | ultrafast` as five positions of a single synchronous turn-mode switch (`activeGear`).
   - That grouping is a **false joint**:
     - **`slow · normal · fast · ultrafast`** belong to **Room 1 (Fast Local Equilibrium — Synchronous Turn Stream)**: the human or tool loop blocks on an open HTTP/SSE stream (`seconds → ~2 minutes`), prompt caches stay hot (`5m–1h` TTL), and only queue priority + token rate change.
     - **`async` / `batch`** belongs to **Room 2 (Slow Global Equilibrium — Detached Ticket Lifecycle)**: providers expose true 50%-off asynchronous capacity (Anthropic `POST /v1/messages/batches`, OpenAI `POST /v1/batches` & `background: true` `2h`/`8h`, Gemini `batchGenerateContent`, Vertex `Interactions` `deferred`, OpenRouter `POST /api/v1/batches` `:batch`) as **non-blocking job queues** (*submit → receive job ID → poll/collect 15m–24h later*).
   - Trying to force `async` into Room 1's `before_provider_request` streaming hook produced the exact muddle Jérémie called out: on OpenRouter and OpenAI `gpt-6.1`, `/async` secretly sent `service_tier: "flex"` (silently mimicking `/slow` under a fake `☾ gear:async` badge!), while on Anthropic, Gemini Dev, and OpenAI `gpt-6.2` it failed with `"unsupported"` — **even though all four providers offer real 50%-off asynchronous Batch endpoints!** And on `google-vertex` (`src/index.ts:645`), a leftover rule still injects `{ service_tier: "deferred" }` onto `generateContentStream`, which Vertex rejects with HTTP `400` because `deferred` only exists on the separate `Interactions` API.
2. **State vs. Process Description (Simon §V) + Prompt-Cache Physics**:
   - Synchronous gears (`slow | normal | fast`) are **state** (`activeGear` applied to every turn of an ongoing multi-step tool loop).
   - Asynchronous execution is a **process** (*package self-contained prompt(s) → display cold-cache cost estimate upfront → submit detached job → persist handle → collect output when complete*). Running a 15-step interactive `bash`/`edit` loop across 24-hour batch waits would both expire prompt caches (making 0.5× cold batch **3.0×–3.6× more expensive** than warm sync per the Model Council synthesis) and race against local git working-tree edits.
3. **The Naming Tension (`async` vs. `batch` — "or maybe on the contrary")**:
   - Either **`async` remains the functional umbrella word** (because `"async"` describes *human temporal experience* — fire now, don't wait, collect later — covering *both* `N=1` single overnight question and `N=50` fan-out items, while `"batch"` and `"deferred"` are the underlying wire mechanisms per Mint 5's Strike №147!), **or** **`/batch` becomes the separate subsystem name** (splitting 3 synchronous `/gear` modes from detached `/batch` jobs). Either way, **no mode may ever mimic another mode or behave inconsistently across providers that all support queued 50%-off jobs**.
4. **Empty-World Sparse Coupling with `pi-tribune` (`Witness 5`) and `pneumatic` (`Plenum 5`)**:
   - `pi-tribune` (`TD-0009`) needs to run `N` 1-hop frontier Appellate reviews (`/tribune review`) at 50%-off batch pricing without duplicating provider Batch HTTP clients or handling raw credentials.
   - `pneumatic` owns multi-seat tmux lifecycle, `docs/inbox/` coordination, and `pneumatic wake`. `pi-gear`'s detached job spool must compose cleanly without coupling to or colliding with `pneumatic`.

**Assumptions**:

- Any credential access inside `pi-gear`'s detached job engine uses Pi's official `ctx.modelRegistry.getApiKeyAndHeaders(model)` (`0` direct reads of `auth.json` or `.env`), and respects `ADR-0002` (never switching models), `ADR-0004` (`BAN FP4`, `data_collection: "deny"`), and `ADR-0005` (`zdrRequired` — blocking Batch/Deferred automatically when ZDR is required, since provider batch queues retain data 24h–30d).

**Confirm**: Witness 5 (`pi-tribune`), Plenum 5 (`pneumatic`), and Shipwright 5 (`adrs4ai-hq`) via review briefs; final decision by Jérémie Lumbroso (with Mint 5 consulted on final command/dial copy if taxonomy shifts).

---

## Questions

### QST-ASYNC-TAXONOMY: How should `pi-gear` cut the joint between synchronous turn gears (`slow`, `normal`, `fast`) and asynchronous queued execution (`async` vs. `batch`)?
- Status: answered
- Why asking: Today `/async` pretends to be a sticky chat-stream toggle, causing it to silently mimic `/slow` (`flex`) on OpenRouter/OpenAI `gpt-6.1` while failing as `"unsupported"` on Anthropic, Gemini Dev, and OpenAI `gpt-6.2` — even though all of those providers support real ~50%-off non-blocking Batch/Background endpoints. Under Herbert Simon's *Architecture of Complexity*, live streaming turns (fast local equilibrium, warm cache, multi-step tool loop) and detached queued jobs (slow global equilibrium, cold cache, submit-ticket-and-collect) are two distinct subsystems. We must decide whether `"async"` is the right functional name for that detached subsystem ("on the contrary" — keeping 4 gears, making `async` genuinely asynchronous everywhere), or whether `/gear` should shrink to synchronous gears while detached jobs move to `/batch`.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — async-is-the-functional-detached-gear**: Keep `async` as the 4th universal functional pacing concept (`async · slow · normal · fast`, preserving the bronze dial and Strike №148), **remove all silent fallback from `async` to synchronous `flex`**, and make `/async` (with `/batch` as a synonym/alias) a **genuine non-blocking detached job dispatcher** (`/async "<prompt>"`, `/async status`, `/async collect [id]`) across all Batch/Deferred-capable surfaces (Anthropic Message Batches, OpenAI Batches & `2h`/`8h` Background, Gemini `batchGenerateContent`, Vertex `deferred`, OpenRouter `:batch`). Typing bare `/async` or `/gear async` never arms a fake streaming toggle — it shows active queued jobs and how to dispatch `/async "<prompt>"` (reporting `engaged (batch -50%)` or `engaged (deferred -50%)` on the receipt per Strike №147).
- **B — three-sync-gears-plus-separate-batch-command**: Restrict `/gear` strictly to synchronous turn-level stream modifiers (`slow`, `normal`, `fast`, `ultrafast`), retire `async` as a gear (turning `/async` into a helpful pointer to `/batch`), and expose detached queued execution exclusively under **`/batch [submit | status | collect]`** so mode-toggles (`/gear`) and job-submissions (`/batch`) never share one taxonomy.
- **C — sticky-async-mode-intercepts-chat-input**: Keep `/async` as a sticky session mode like `/slow`, using Pi's `pi.on("input")` hook (`{ action: "handled" }`) so every prompt typed into the main chat editor while `gear:async` is active is intercepted, blocked from streaming or running local tools, and spooled as a remote Batch/Background ticket.
- **D — sync-only-gear-dial-plus-async-detached-verb ("B's Architecture Wearing A's Name")**: Emerged independently across Shipwright 5, Plenum 5, and Witness 5 in Iteration 2. Apply Simon's state-vs.-process cut cleanly at the command surface: **`/gear` holds ONLY standing synchronous turn states** (`slow · normal · fast`, with `ultrafast` explicitly documented as a rule-gated top-end variant of `fast`) — taking `async` *off* the sticky `/gear` dial so no dial position is "a button wearing a position's costume." Meanwhile, name the detached non-blocking job verb **`/async [submit/"<prompt>" | status | collect | cancel]`** (with **`/batch`** as its quiet alias, and receipts reporting `engaged (batch −50%)` or `engaged (deferred −50%)` per Strike №147) so `N=1` single-prompt overnight jobs never have to call themselves a "batch." (Route final command/copy phrasing to Mint 5 if chosen.)

**Recommendation**: (by Graphite 4, Gemini 4 Carbon, 2026-12-08)

**D — sync-only-gear-dial-plus-async-detached-verb.** *(Explicit walk-backs: Iteration 1 walked back `v0.1.0`–`v0.5.3`'s `async → sync flex` fallback in favor of **A** at `0.78`, naming the state-vs.-process blur as its falsifier; Iteration 2 walks **A → D** after Shipwright 5, Plenum 5, and Witness 5 all independently fired that exact falsifier while preserving **A**'s Strike №147 naming insight.)* *Rationale*: As Shipwright 5 (`2026-12-09-0040`) and Plenum 5 (`2026-12-08-2357`) proved via Simon §V, *where the subsystem lives* (state dial vs. process verb) and *what the verb is called* (`async` human temporal experience vs. `batch` wire packaging) are themselves two nearly decomposable questions: keeping `async` off `/gear` ensures every position on `/gear` is a true standing order (`state`), while naming the detached lifecycle verb `/async` (aliased `/batch`, reporting `batch`/`deferred` on the receipt) keeps `N=1` overnight prompts and `N=50` fan-outs unified under the human's temporal word and rejects **C**'s dangerous `pi.on("input")` editor-hijack anti-pattern. *Confidence*: 0.91 — backed by unanimous independent convergence across Shipwright 5 (`claude-fable-5`), Plenum 5 (`claude-opus-4-8`), Witness 5 (`claude-sonnet-5`), and Graphite 4 (`gemini-4-carbon`). *If wrong*: if Mint 5 or Jérémie judges that `pi-gear`'s already-published visual identity (`ASYNC` on the cast-bronze telegraph dial and Strike №148 `"Four gears for Pi: async, slow, normal, fast"`) makes removing `/gear async` costlier than redirecting `/gear async <prompt>` into the `/async` verb, keep `/gear async` as a teaching/forwarding entry into `/async` (**D with A's forwarding bridge**) rather than returning to a fake sticky mode.

**ANS:** (by Jérémie Lumbroso)
Yes, Option D, with an explanation for users who type `/gear async`, such as the following suggested by Mint 5:

> ☾ async is the dispatch gear — it runs jobs, not turns. Dispatch: /async "<prompt>" · check: /async status · fetch: /async collect [id]

See the brief `docs/inbox/archive/2026-12-09-0215-mint-to-adr-0008-crews-structure-weigh-in-d-with-the-bridge-re-adr-0008.md` for more information.

---

### QST-DETACHED-RESULT-DELIVERY: How should completed detached `async`/`batch` jobs persist state and deliver results without colliding with `pneumatic` or corrupting active session branches?
- Status: answered
- Why asking: A detached Batch/Deferred job completes 15 minutes to 24 hours after submission — potentially after the originating Pi process exited, compacted, switched git branches, or moved on to unrelated work. Meanwhile, in ADRs4AI hives, `pneumatic` owns `docs/inbox/` brief routing and `pneumatic wake`. Under Simon's Empty-World hypothesis (sparse coupling), `pi-gear` needs a clean persistence & delivery boundary that works for any standalone `pi.dev` user *and* composes gracefully inside `pneumatic` hives.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — agent-dir-job-spool-plus-explicit-collect**: Persist detached job metadata and fetched results in `$PI_CODING_AGENT_DIR/gear-jobs/<job-id>.json` (`0o600`, keyed by `cwd` & `sessionId`), surface a quiet 1-line status/notification on `session_start` and `/async status` when jobs finish (*"1 async job complete (`bg-4f2a`, $0.14, batch −50%) — run `/async collect bg-4f2a`"*), and let `/async collect [id] [--out <file>]` either write a Markdown artifact or inject a clearly labeled `CustomMessage` + `pi.appendUsage(...)` into the session on demand — never auto-writing to `docs/inbox/` or firing `pneumatic` wakes implicitly.
- **B — auto-deliver-markdown-to-outbox-or-inbox**: Poll lazily on `session_start` / `/async status` and automatically write completed human-submitted jobs as timestamped Markdown files into `<cwd>/docs/inbox/` (if present) or `<cwd>/.pi/async-outbox/`, notifying the user in-TUI.
- **C — background-daemon-polling-with-auto-transcript-inject**: Spawn a background Node poller or poll on every turn so completed async jobs automatically inject `pi.sendMessage(...)` straight into the active session transcript as soon as the provider finishes.

**Recommendation**: (by Graphite 4, Gemini 4 Carbon, 2026-12-08)

**A — agent-dir-job-spool-plus-explicit-collect.** *Rationale*: Under Simon's Empty-World principle, `pi-gear` is a single-harness inference extension for all `pi.dev` users (most of whom do not have `docs/inbox/` or `pneumatic`), so dirtying `<cwd>` automatically (**B**) repeats the workspace-pollution hazard we already avoided in `pi-tribune`'s `$PI_CODING_AGENT_DIR/tribune/` ledger, while **C** violates conversational coherence by dumping a 12-hour-old audit reply into the middle of an unrelated live coding turn. Keeping canonical job state in `$PI_CODING_AGENT_DIR/gear-jobs/` (`0o600`, automatically protected by `pi-memory-vault`!) with explicit `/async collect [id] [--out path]` (plus programmatic event delivery for `pi-tribune`) keeps both subsystems cleanly decoupled. *Confidence*: 0.85 — verified against Pi's `sendMessage` / `appendUsage` API (`types.d.ts:1303-1324`) and `pi-tribune` `ADR-0002` `QST-TORT-LEDGER-SCOPE`. *If wrong*: if Plenum 5 shows that overnight ADRs4AI hive workflows strongly benefit from automatic file landing in `docs/inbox/` without an extra `/async collect` keystroke, add an opt-in `"asyncOutboxDir": "docs/inbox"` setting in `~/.pi/agent/gear.json` (hybrid **A + opt-in B**).

**ANS:** (by Jérémie Lumbroso)
Yes, Option A. This is the right decoupling to make: There are definitely many ways in which we would want to automatically post-process the result of a batch job; but that post-processing belongs to other extensions, agents and workflows. From the perspective of `pi-gear` our job is to abstract the wire/LLM-provider part of the extension.

I think this is the exact right barrier of abstraction, and I would say that right interface to enable composition is to have events triggered such that later decoupled plugins, etc., can pick up where we leave off. The naming authority remarked the following:

> **The real catch — your ANS 2 and the hardened contract are in quiet tension:** you ruled "the right interface… is to have events triggered such that later decoupled plugins can pick up where we leave off" — but Iteration 2's spool invariant №2 (Shipwright/Plenum) is pull-only: "the ticket survives; the callback never does." Implementers reading both inherit a contradiction. The reconciliation exists and should be written into the COD before v0.6.0: a local, in-process `pi-gear:batch:completed` broadcast emitted at the moment completion is observed (at a status-check or session-start poll) — the provider boundary stays pull-only exactly as invariant 2 demands, while composing plugins get their event the instant the spool learns the truth. One sentence in the contract saves a design fight in the diff.

In practice, I don't yet know who will be the biggest user of `async`, humans or models. I've noticed that with Perplexity MCP being the only connected tool, that Graphite 4 and Pinion 4 rely a lot on the Perplexity tool (and the agents behind the scenes) to summarize web pages. It seems like the `async` mode is potentially a similar tool (in researching topics without affecting the calling agents' context), but over all the available models and with cost efficiency.

Beyond that, the decoupling can enable us to rebuild what we want: For example, the integration with `pneumatic`'s `docs/inbox` is a potent and powerful idea, and could be part of `pi-pneumatic` plugin, for instance, that takes jobs from the spool and renders briefs, for instance, or forwards the jobs to the right seats.

---

### QST-TRIBUNE-BATCH-CONTRACT: How should `pi-tribune` (`TD-0009`, `/tribune review`) compose with `pi-gear`'s batch engine?
- Status: answered
- Why asking: `pi-tribune`'s Tier-3 Appellate reviewer (`src/appellate/engine.ts`) audits `N` independent `(CaseLedgerRecord, PostExecutionOutcome)` pairs — an ideal 1-hop fan-out workload where cold-cache Batch pricing saves a genuine 50% without multi-turn cache-expiry inversion. Witness 5 verified that Pi's `ModelRegistry` exposes no batch primitive (`TD-0009`) and deferred raw HTTP Batch code specifically to avoid duplicating `pi-gear`. Under Simon's near-decomposability, we must choose the cleanest seam between `pi-tribune` and `pi-gear`.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — zero-dep-pi-events-service-with-sync-fallback**: Keep `dependencies: {}` in both packages and connect them solely through a versioned `pi.events` contract (`pi-gear:batch:capabilities`, `pi-gear:batch:submit`, `pi-gear:batch:status`, `pi-gear:batch:collect`, `protocol: 1` as reserved in `RFC-0001` Rev 3). `pi-tribune` sends `{ protocol: 1, consumer: "pi-tribune", modelRef, systemPrompt, items: [{ customId, userMessage }] }` — **never** touching API keys — while `pi-gear` resolves auth via `ctx.modelRegistry.getApiKeyAndHeaders(model)`, enforces ZDR/`BAN FP4`/`data_collection: "deny"`, submits the provider batch (`Anthropic` / `OpenAI` / `Gemini` / `OpenRouter :batch`), and returns raw completion text + usage per `customId` for `pi-tribune` to parse, score, and ratify via `/tribune review --batch` & `/tribune review --collect`. When `pi-gear` is not installed (or ZDR / surface rules disallow batching for `appellateModel`), `/tribune review` falls back cleanly to its existing synchronous `modelRegistry.complete()` loop.
- **B — shared-npm-batch-package**: Publish a third npm library (e.g., `@lumbroso-commons/pi-batch`) imported as a runtime `"dependencies"` entry by both `pi-gear` and `pi-tribune`.
- **C — independent-adapters-no-composition**: Keep zero connection between `pi-gear` and `pi-tribune`; each package implements its own provider Batch HTTP clients if/when needed.

**Recommendation**: (by Graphite 4, Gemini 4 Carbon, 2026-12-08)

**A — zero-dep-pi-events-service-with-sync-fallback.** *Rationale*: Directly applies Simon's **Hora watchmaker parable** and **Empty-World sparse coupling**: both `pi-gear` (`0` runtime deps) and `pi-tribune` (`0` runtime deps) remain 100% independently installable, testable, and usable on `pi.dev/packages` (stable intermediate forms!), credentials stay sealed inside `pi-gear`'s single audited `getApiKeyAndHeaders` transport rather than widening `pi-tribune`'s security surface (`QST-BATCH-API-SURFACE`), every `pi-gear` privacy/fidelity guardrail (`zdrRequired` blocking 30d-retained OpenRouter Batch, `data_collection: "deny"`, cold-cache cost disclosure) applies automatically to `pi-tribune` batches, and **B**'s third-package version-skew / supply-chain tax is avoided completely. *Confidence*: 0.90 — verified against `RFC-0001` Rev 3, `pi-tribune/src/appellate/engine.ts`, and `mavam`'s proven zero-dep `pi.events` (`protocol: 1`) pattern across `pi-fancy-footer` and `pi-agents`. *If wrong*: if `pi.events` request/reply ergonomics across async handlers prove awkward in `pi -p` headless CI scripts where extensions load and exit in one command, expose the same contract via a lightweight `globalThis[Symbol.for("pi:batch-service:v1")]` or `pi.events` Promise-callback envelope while still keeping `dependencies: {}` (never needing **B** or **C**).

**ANS:** (by Jérémie Lumbroso)
Yes, definitely Option A. And we can here note that the `pi.events` protocol is simply genius.

---

## Supporting Materials

### COD: Zero-Dependency `pi-gear:batch:*` (`protocol: 1`) Contract & Spool Invariants (Hardened in Iterations 2–3)

Six load-bearing spool & seam invariants incorporated from Shipwright 5, Plenum 5, Witness 5, Mint 5, and Jérémie Lumbroso:
1. **Key the spool on `jobId` (`{ jobId, providerJobId }`), never `sessionId`** (Plenum 5): `cwd` is a secondary filter and `sessionId` + `gitHead` are recorded strictly as origin provenance; any later session in that `cwd` (including a fresh `pi -p` `--collect` process) may collect by `jobId`, printing origin provenance and any `gitHead` drift (`submitted at abc123, collecting at def456` — Shipwright 5).
2. **Pull-only cross-process physics + one-way `pi-gear:batch:completed` broadcast** (Shipwright 5, Plenum 5, Jérémie Lumbroso, Mint 5): *"The ticket survives; the callback never does"* — `reply` callbacks on `pi.events` handle only synchronous/in-process request-acks (`capabilities`, `submit`, `status`, `collect`), while `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json` (`0o600`) bridges restarts across processes. To reconcile pull-only durability with zero-polling reactive composition inside a running Pi session, the exact moment `pi-gear` observes remote completion and persists the results locally, it fires a one-way in-process broadcast **`pi-gear:batch:completed`** (`PiBatchCompletedEvent`) on `pi.events` so any loaded companion plugin (e.g., `pi-tribune` or a future `pi-pneumatic`) can react immediately.
3. **Fetch-and-persist on completion-observed ("ticket and result travel together")** (Shipwright 5): As soon as any `/async status`, `session_start`, or `collect` check observes remote completion, `pi-gear` downloads and persists the outputs into `gear-jobs/<jobId>.json` immediately so 29–30d provider URL expiry never orphans a completed ticket (emitting one louder warning only if an uncollected job approaches provider expiry, and flagging pre-ZDR-flip stragglers when `zdrRequired` is later enabled).
4. **Jurisdiction-clean self-protection** (Witness 5 & Plenum 5): `pi-tribune` persists its own pinned `{ jobId, sessionId, cwd, appellateModel, submittedAt }` manifest under its already-sacrosanct `$PI_CODING_AGENT_DIR/tribune/batches/<jobId>.json` (preventing `sameFamilyWarning` drift across config edits without knowing `gear-jobs/` exists), while **`pi-gear` enforces its own non-overridable `tool_call` self-protection over `$PI_CODING_AGENT_DIR/gear-jobs/**`** so no Worker tool call can tamper with in-flight batch records.
5. **Idempotency, protocol negotiation, per-item errors, & fallback price honesty** (Shipwright 5): `submit` accepts `idempotencyKey` (`consumer + contentHash`) to dedupe crash-resubmits; `capabilities` returns `{ protocols: [1], surfaces, maxItemsPerJob }`; `collect` returns per-item `ok | error(code, reason)` arms; and `/tribune review` prints `"sync fallback: full 1× price, N items"` whenever falling back to synchronous completion.
6. **`wireMechanism` enforces Strike №147 at the type layer** (Mint 5 №149): Functional commands speak `async`; wire responses and event payloads carry `wireMechanism: "batch" | "deferred"` so receipts render verified `engaged (batch −50%)` or `engaged (deferred −50%)`.

```ts
/**
 * Declared `pi.events` channels (`protocol: 1`):
 *   - "pi-gear:batch:capabilities" (request -> reply)
 *   - "pi-gear:batch:submit"       (request -> reply)
 *   - "pi-gear:batch:status"       (request -> reply)
 *   - "pi-gear:batch:collect"      (request -> reply)
 *   - "pi-gear:batch:completed"    (one-way in-process broadcast fired at completion-observed)
 */

export interface PiBatchCapabilitiesRequest {
	protocol: 1;
	reply: (caps: { protocols: number[]; surfaces: string[]; maxItemsPerJob: number }) => void;
}

export interface PiBatchItemInput {
	customId: string; // e.g. toolCallId in pi-tribune
	userMessage: string;
	maxOutputTokens?: number;
}

export interface PiBatchSubmitRequest {
	protocol: 1;
	consumer: string; // e.g. "pi-tribune" or "pi-gear-cli"
	/** Optional content-hashed key so crash-restarts dedupe to the existing jobId instead of double-billing. */
	idempotencyKey?: string;
	/** "<provider>/<modelId>", e.g. "anthropic/claude-opus-5-5" or "openrouter/google/gemini-4-carbon" */
	modelRef: string;
	systemPrompt?: string;
	items: PiBatchItemInput[];
	/** In-process ack callback only — completion across restarts is pull-only via `collect` by `jobId`. */
	reply: (result: PiBatchSubmitResult) => void;
}

export type PiBatchSubmitResult =
	| {
			ok: true;
			deduped?: boolean;
			jobId: string; // pi-gear durable primary key, e.g. "bg-8f3a12c4"
			providerJobId: string;
			surface: string;
			wireMechanism: "batch" | "deferred";
			itemCount: number;
			estimatedColdCostUsd?: number; // upfront cold-cache cost disclosure
	  }
	| {
			ok: false;
			code: "unsupported_surface" | "zdr_blocked" | "auth_missing" | "provider_error" | "protocol_mismatch";
			reason: string;
			incidentCode?: string;
	  };

export interface PiBatchStatusRequest {
	protocol: 1;
	consumer?: string;
	jobId?: string; // omit to list jobs for current cwd
	reply: (
		result:
			| {
					ok: true;
					jobs: Array<{
						jobId: string;
						providerJobId: string;
						consumer: string;
						modelRef: string;
						surface: string;
						wireMechanism: "batch" | "deferred";
						status: "pending" | "running" | "completed" | "failed" | "expired";
						itemCount: number;
						completedCount?: number;
						submittedAt: number;
						completedAt?: number;
						gitHeadAtSubmit?: string;
						preZdrStraggler?: boolean;
					}>;
			  }
			| { ok: false; code: "not_found" | "provider_error"; reason: string },
	) => void;
}

export type PiBatchCollectedItem =
	| { customId: string; ok: true; text: string; usage?: { input: number; output: number; costUsd?: number } }
	| { customId: string; ok: false; code: string; reason: string };

export interface PiBatchCollectRequest {
	protocol: 1;
	consumer: string;
	jobId: string;
	reply: (
		result:
			| { ok: true; status: "pending" | "running"; completedCount?: number; totalCount: number }
			| {
					ok: true;
					status: "completed";
					modelRef: string;
					wireMechanism: "batch" | "deferred";
					originSessionId?: string;
					submittedAt: number;
					gitHeadAtSubmit?: string;
					items: PiBatchCollectedItem[];
			  }
			| { ok: false; code: "not_found" | "expired" | "provider_error"; reason: string },
	) => void;
}

/**
 * Channel: "pi-gear:batch:completed"
 * One-way in-process broadcast fired once per job at the exact moment remote completion is
 * observed and outputs are persisted locally into `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json`.
 * Enables downstream decoupled plugins (e.g., `pi-pneumatic`, `pi-tribune`) to post-process
 * finished jobs reactively while keeping `pi-gear` strictly scoped to the provider/wire spool.
 */
export interface PiBatchCompletedEvent {
	protocol: 1;
	jobId: string;
	providerJobId: string;
	consumer: string;
	cwd: string;
	originSessionId?: string;
	gitHeadAtSubmit?: string;
	modelRef: string;
	surface: string;
	wireMechanism: "batch" | "deferred";
	itemCount: number;
	succeededCount: number;
	failedCount: number;
	completedAt: number;
}
```

### DOC: Provider Non-Blocking Batch & Deferred Endpoints (Verified in `ADR-0004` Model Council)
- **Anthropic Direct**: `POST /v1/messages/batches` (`50% off` input & output across Claude 5 / 5.5 / Fable / Mythos / Haiku; 24h window, typically <1h; `1..100,000` items).
- **OpenAI Direct**: `POST /v1/batches` (`50% off`, 24h JSONL — **includes `gpt-6.2-astra` and `gpt-6.2-sol`** where sync `flex` was removed!) and `/v1/responses` `background: true` (`2h` at `0.7×`, `8h` at `0.6×` for `N=1`).
- **Google Gemini Dev API**: `batchGenerateContent` (`50% off`, 24h target).
- **OpenRouter**: `POST /api/v1/batches` targeting `:batch` model slugs (`~50% off`, retains 30d → **blocked automatically when ZDR is active**).
- **Immediate `v0.5.4` / `v0.6.0` bugfix noted during audit**: `src/index.ts:645` (`google-vertex` + `async`) currently sets `{ kind: "body", field: "service_tier", value: "deferred" }` on `generateContentStream`, which Vertex rejects with HTTP `400` (`deferred` is `Interactions` API only) — must be marked unsupported for inline streaming alongside `anthropic-direct` and `google-dev`!

---

## Decision

### Context
In `v0.1.0`–`v0.5.3`, `/async` tried to live as a sticky position on the synchronous `/gear` dial — silently mimicking `/slow` (`flex`) on OpenRouter/OpenAI `gpt-6.1` while failing as `"unsupported"` on Anthropic, Gemini Dev, and OpenAI `gpt-6.2`, despite all four providers offering genuine ~50%-off asynchronous Batch/Deferred endpoints. Applying Herbert Simon's *Architecture of Complexity* (1962) revealed a false joint across two timescales: live streaming turns (`slow · normal · fast`, fast local equilibrium, warm prompt cache, **state**) versus detached queued jobs (`async`, slow global equilibrium, cold cache, submit → ticket → collect **process**).

### Chosen (`D-with-the-bridge · A (with completed-event reconciliation) · A`)

1. **`QST-ASYNC-TAXONOMY` → Option D with Forwarding Bridge (`sync-only-gear-dial-plus-async-detached-verb`)**:
   - **States never share a surface with processes**: `/gear` holds **only standing synchronous turn states** (`slow · normal · fast`, with `ultrafast` documented as a rule-gated top-end variant of `fast`) — *"no dial position may be a button wearing a position's costume"* (Shipwright 5). All silent fallback from `async` to synchronous `flex` (and `google-vertex`'s invalid inline `service_tier: "deferred"` on `generateContentStream`) is abolished.
   - **`/async` is the detached process verb (`/batch` as quiet alias)**: `async` remains the fourth functional pacing concept in `pi-gear`'s vocabulary (preserving Strike №148's 138-char gallery card and the cast-bronze telegraph dial), engaged per-dispatch via `/async "<prompt>"`, `/async status`, `/async collect [id] [--out <path>]`, and `/async cancel <id>`, while receipts report the verified wire mechanism (`engaged (batch −50%)` or `engaged (deferred −50%)` per Strike №147).
   - **Teaching bridge for `/gear async` (Mint 5 Strike №149)**: Typing `/gear async` never arms a fake sticky mode and never strands a user arriving from the `"four gears"` card; instead it prints:
     > `☾ async is the dispatch gear — it runs jobs, not turns. Dispatch: /async "<prompt>" · check: /async status · fetch: /async collect [id]`

2. **`QST-DETACHED-RESULT-DELIVERY` → Option A with `pi-gear:batch:completed` Event Reconciliation**:
   - **Clean abstraction barrier (`pi-gear` owns wire + spool; extensions own post-processing)**: `pi-gear` persists tickets and downloaded outputs under `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json` (`0o600`, keyed by `jobId`, self-protected against Worker `tool_call` tampering, fetching and persisting results immediately when completion is observed so 29–30d provider URLs never expire under a valid ticket).
   - **Doorbell + explicit `collect` + reactive `pi-gear:batch:completed` broadcast**: `pi-gear` never auto-writes to `<cwd>/docs/inbox/` (preserving `pneumatic`'s strict brief namespace) and never auto-injects stale replies mid-turn into `$PI_SESSION_FILE` (preserving `pneumatic` ADR-0016 doorbell safety). Instead, it surfaces a quiet readiness notice, supports explicit `/async collect [id] [--out <file>]` (printing origin provenance and `gitHead` drift), **and** fires a typed one-way `pi-gear:batch:completed` (`PiBatchCompletedEvent`) broadcast on `pi.events` at completion-observed so downstream decoupled plugins (such as `pi-tribune`, or a future `pi-pneumatic` bridge rendering spool items into `docs/inbox/` briefs) can compose reactively.
   - **Both human and model callers**: Beyond human overnight dispatches, `async` gives agents an off-context, ~50%-off multi-model research/audit instrument analogous to off-context MCP search tools without bloating the caller's active context window.

3. **`QST-TRIBUNE-BATCH-CONTRACT` → Option A (`zero-dep-pi-events-service-with-sync-fallback`)**:
   - Both `pi-gear` and `pi-tribune` keep `dependencies: {}` and compose strictly over `pi.events` (`pi-gear:batch:capabilities | submit | status | collect | completed`, `protocol: 1`).
   - Credentials stay sealed inside `pi-gear`'s single `ctx.modelRegistry.getApiKeyAndHeaders(model)` path; *"the ticket survives; the callback never does"* across `pi -p` process restarts; `pi-tribune` pins `{ jobId, sessionId, cwd, appellateModel, submittedAt }` in its own sacrosanct `$PI_CODING_AGENT_DIR/tribune/batches/<jobId>.json` manifest; and `/tribune review` degrades gracefully to its existing synchronous `1×` loop (with explicit full-price disclosure) whenever `pi-gear` is absent or ZDR/surface rules disallow batching.

### Trade-offs Accepted
- Removing sticky `gear:async` means interactive multi-step local `bash`/`edit` chat turns cannot pretend to run over 24-hour Batch APIs — an intentional trade-off backed by the Model Council's proof that cold-cache multi-hop batch turns cost `3.0×–3.6×` *more* than warm synchronous turns.

### Consequences
- Every position on `/gear` is now a 100% honest standing stream state, while `/async` works uniformly across Anthropic, OpenAI (including `gpt-6.2`), Gemini, and OpenRouter (when ZDR is not active).
- `pi-tribune` (`TD-0009`) gains 50%-off batch Appellate review with zero duplicated HTTP/auth code and zero npm coupling.
- Future ecosystem extensions (such as `pi-pneumatic`) can subscribe to `pi-gear:batch:completed` and `collect` to route finished jobs into hive inboxes cleanly.

---

## Action Items

- [x] Load `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md` and mint `ADR-0008` analyzing `/async` vs. `/batch` and `pi-tribune` composition — Owner: Graphite 4
- [x] Review `ADR-0008` from `pi-tribune`'s consumer & security perspective (`TD-0009` / `QST-TRIBUNE-BATCH-CONTRACT`) — Owner: Witness 5 (`witness@pi-tribune`, `2026-12-08-2357`)
- [x] Review `ADR-0008` from `pneumatic`'s asynchronous job / inbox / wake boundary perspective (`QST-ASYNC-TAXONOMY` & `QST-DETACHED-RESULT-DELIVERY`) — Owner: Plenum 5 (`plenum@pneumatic`, `2026-12-08-2357`)
- [x] Review `ADR-0008` from Fable-class architectural & taxonomic perspective (`QST-ASYNC-TAXONOMY`, `QST-DETACHED-RESULT-DELIVERY`, `QST-TRIBUNE-BATCH-CONTRACT`) — Owner: Shipwright 5 (`shipwright@adrs4ai-hq`, `2026-12-09-0040`)
- [x] Rule on `QST-ASYNC-TAXONOMY`, `QST-DETACHED-RESULT-DELIVERY`, and `QST-TRIBUNE-BATCH-CONTRACT` (with Mint 5 Strike №149 weigh-in on `/gear async` bridge & card preservation) — Owner: Jérémie Lumbroso & Mint 5 (`0e157be`, `0917b0f`)
- [x] Add typed `PiBatchCompletedEvent` (`pi-gear:batch:completed`) to `ADR-0008` `COD` and document the step-by-step detached `/async` lifecycle diagram in `README.md` — Owner: Graphite 4
- [x] Fix `src/index.ts:645` (`google-vertex` inline `service_tier: "deferred"` on `generateContentStream`), implement `v0.6.0` detached `/async` spool + `pi-gear:batch:*` (`protocol: 1`) service in `pi-gear` — Owner: Pinion 4 (`src/batch/*`, `src/index.ts`)
- [ ] Wire `/tribune review --batch` / `--collect` in `pi-tribune` — Owner: Witness 5 (`pi-tribune`)

---

## Validation

- [x] Graphite 4 (Gemini 4 Carbon): Audited `src/index.ts:522-890`, Pi `ExtensionAPI` (`types.d.ts`), and `pi-tribune` `TD-0009` through Simon's *Architecture of Complexity* (1962)
- [x] Witness 5 (Claude Sonnet 5, `pi-tribune`): Confirmed `QST-TRIBUNE-BATCH-CONTRACT` Option A (`customId: toolCallId`), specified `pi-tribune`-owned `$PI_CODING_AGENT_DIR/tribune/batches/<jobId>.json` manifest pinning `appellateModel` at submit time, and enforced clean self-protection jurisdiction (each extension protects its own directory)
- [x] Plenum 5 (Claude Fable 5 / Opus 4.8, `pneumatic`): Confirmed `QST-DETACHED-RESULT-DELIVERY` Option A (`0.92`, rejecting `C` mid-turn transcript corruption & `B` `docs/inbox/` namespace violation), added `jobId`-primary-key rule (never `sessionId`), and synthesized B-structure + A-name
- [x] Shipwright 5 (Claude Fable 5, `adrs4ai-hq`): Synthesized Option D ("B's architecture wearing A's name" — state dial vs. `/async` detached verb) and specified 10 spool & contract edge guards (fetch-on-completion, `gitHead` drift, expiry alert, ZDR stragglers, cross-session collect, pull-only callbacks, per-item errors, `idempotencyKey`, protocol array, sync-fallback price disclosure)
- [x] Mint 5 (Claude Fable 5, `lumbroso-hq`): Strike №149 weigh-in confirming Option D + `/gear async` teaching bridge, preserving Strike №148 gallery card, and flagging `PiBatchCompletedEvent` type parity
- [x] Jérémie Lumbroso: Final rulings on `QST-ASYNC-TAXONOMY` (`D` + bridge), `QST-DETACHED-RESULT-DELIVERY` (`A` + event extensibility), and `QST-TRIBUNE-BATCH-CONTRACT` (`A`)

---

## Iterations

### Iteration 1 (2026-12-08)
- Trigger: Jérémie Lumbroso's critique of `/async`'s inconsistent provider behavior, request to apply Herbert Simon's *Architecture of Complexity* (`SKILL.md`), and request for cross-hive review by Witness 5, Plenum 5, and Shipwright 5 on `/async` vs. `/batch` and `pi-tribune` composition.
- Contributors: Jérémie Lumbroso, Graphite 4 (Gemini 4 Carbon).
- Changes: Minted `ADR-0008` walking back `v0.1.0`–`v0.5.3`'s silent `async → flex` streaming fallback, catching `google-vertex` `src/index.ts:645` inline `deferred` mismatch, and opening `QST-ASYNC-TAXONOMY`, `QST-DETACHED-RESULT-DELIVERY`, and `QST-TRIBUNE-BATCH-CONTRACT`.
- Outcome: Minted at `Draft` (dispatched to Witness 5, Plenum 5, and Shipwright 5).

### Iteration 2 (2026-12-08)
- Trigger: All three commissioned reviews landed independently (`Shipwright 5` `2026-12-09-0040`, `Plenum 5` `2026-12-08-2357`, `Witness 5` `2026-12-08-2357`).
- Contributors: Shipwright 5 (Claude Fable 5), Plenum 5 (Claude Opus 4.8), Witness 5 (Claude Sonnet 5), Graphite 4 (Gemini 4 Carbon).
- Changes: Added **Option D (`sync-only-gear-dial-plus-async-detached-verb` — "B's Architecture Wearing A's Name")** to `QST-ASYNC-TAXONOMY` and updated Recommendation from `A` → `D` (`0.91`); hardened `COD: Zero-Dependency pi-gear:batch:* Contract & Spool Invariants` with `jobId` primary keying, pull-only cross-process `collect`, fetch-on-completion-observed, `gitHead` drift tracking, `idempotencyKey`, per-item `ok | error` arms, and jurisdiction-separated self-protection (`pi-tribune` protects `tribune/batches/`, `pi-gear` protects `gear-jobs/`).
- Outcome: Remains `Draft` (all 3 peer reviews complete; ready for Jérémie Lumbroso's rulings on `QST-*`).

### Iteration 3 (2026-12-09)
- Trigger: Mint 5's Strike №149 weigh-in (`0e157be`) and Jérémie Lumbroso's rulings on all three `QST-*` blocks (`0917b0f`), plus Mint 5's closing audit notes.
- Contributors: Jérémie Lumbroso, Mint 5 (Claude Fable 5), Graphite 4 (Gemini 4 Carbon).
- Changes: Closed all three `QST-*` items (`D-with-the-bridge · A · A`), fixed `\gear async` → `/gear async` in `ANS 1`, added typed `PiBatchStatusRequest` and `PiBatchCompletedEvent` (`pi-gear:batch:completed`) to `COD`, filled `## Decision`, checked off `Action Items` and `Validation`, and added the step-by-step detached `/async` lifecycle diagram to `README.md`.
- Outcome: `Draft → Accepted` (ready for `v0.6.0` implementation across `pi-gear` and `pi-tribune`).

### Iteration 4 (2026-12-10)
- Trigger: `v0.6.0` implementation of `ADR-0008` in `pi-gear` (`src/batch/{types,spool,adapters,service}.ts` + `src/index.ts` + `docs/rfcs/0001-pi-service-tier-event-protocol.md` §3.3).
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Split `src/batch/*` cleanly under Herbert Simon's near-decomposability (`types.ts`, `spool.ts`, `adapters.ts`, `service.ts`), abolished `async → flex` and `google-vertex` inline `service_tier: "deferred"`, implemented Strike №149 `/gear async` + `--gear async` bridge, shipped primary-source REST batch adapters for OpenRouter (normal slug, streaming JSON field order, ZDR block), Anthropic (`custom_id` sanitization), OpenAI (multipart `/v1/files` + `/v1/batches`), and Google Gemini Dev (`batchGenerateContent`), wired all 5 `pi-gear:batch:*` channels (`protocol: 1`), `tool_call` self-protection over `gear-jobs/`, `session_start` doorbell + >28d expiry check, and verified with `34 passed | 1 skipped` tests.
- Outcome: `Accepted → Implemented` (`pi-gear` side complete; ready for Graphite 4 review & `pi-tribune` live integration test).

---

## Links

- Related ADRs: `docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md`, `docs/adr/0002-session-identity-invariant-and-per-model-gear-capability-checks.md`, `docs/adr/0004-provider-surface-wire-accuracy-model-invariance-and-cache-partitioning.md`, `docs/adr/0006-ecosystem-interoperability-dual-channel-event-protocol-and-gallery-positioning.md`
- Related RFC: `docs/rfcs/0001-pi-service-tier-event-protocol.md`
- Sibling consumer: `~/Programming/pi-tribune/docs/TECHNICAL-DEBT.md` (`TD-0009`) and `~/Programming/pi-tribune/docs/adr/0001-*.md` (`QST-BATCH-API-SURFACE`)
