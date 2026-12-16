<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0013: `/gear doctor` day-one diagnostics and granular cross-session `/gear savings` ledger

- **Date**: 2026-12-16
- **Iteration**: 4
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Prism 4 (`prism@pi-gear`, Gemini 4 Neon); Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen); Vernier 4 (`vernier@pi-gear`, Gemini 4 Neon); Graphite 4 (`graphite@consulate`, Gemini 4 Carbon)

**TL;DR**: Add `/gear doctor [--fix]` to eliminate Day-1 configuration friction (Pi `httpIdleTimeoutMs`/`retry`, OAuth vs. API-key detection, OpenRouter ZDR/FP4/pin readiness, sibling extension checks) and `/gear savings` backed by an append-only, human-facing cross-session ledger (`~/.pi/agent/gear-ledger.jsonl`, `0o600`) tracking economy savings, `/async` batch savings, and `fast`/`ultrafast` over-cost across projects, time windows, and human-vs.-model initiative without violating `ADR-0010` iatrogenesis guardrails.

---

## Originating Context

**Source**:
- Next-tier ecosystem strategy session with Jérémie Lumbroso (2026-12-16, after `pi-gear` reached `1,138` downloads in its first week and shipped `v0.8.2`):
  > *"Can you either build `/gear doctor` or flesh it out and send it around for comments (the hive) and ask Pinion 4 to implement it. SAME WITH `/gear savings`, it sounds like an amazing — we should track this granularly (per project, over time, by model-initiated vs user-initiated; and also the over-cost of priority/fast; and also the async requests). These are GREAT ideas!"*
- Related ADRs: `ADR-0008` (detached `/async` batch spool & `0o600` job tickets), `ADR-0009` (autonomous `set_gear` & `autoSlowWindow`), `ADR-0010` (human-vs.-model savings attribution & invisible-to-model iatrogenesis invariant), `ADR-0011` (sanitized `/gear report` diagnostics), `ADR-0012` (18-surface registry & dated `MODEL_COMPATIBILITY_MATRIX`).

**Agency Grant**: Flesh out `/gear doctor` and granular cross-session `/gear savings` in `ADR-0013`, open the load-bearing design questions for Jérémie, route to the `pi-gear` hive (`Pinion 4`, `Vernier 4`, `Graphite 4`) for peer review, and hand implementation to `Pinion 4` once rulings land.

---

## Explicitation

**What I understand**:

1. **`/gear doctor [--fix]` — Zero-Friction Day-1 Onboarding & Health Check**:
   - Most first-week friction for new `pi-gear` users comes from five silent mismatches outside `pi-gear`'s own defaults:
     1. **Pi `settings.json` retry & idle timeout**: Default `httpIdleTimeoutMs: 300000` (5m) and `retry.maxRetries: 3` (`14s` total backoff) drop legitimate `flex` congestion bursts instead of riding them out (`900000` ms / `maxRetries: 6`, `baseDelayMs: 3000`, `maxAgentDelayMs: 60000`).
     2. **Auth surface mismatch**: Flat-rate OAuth subscriptions (OpenAI ChatGPT SIWC, Google AI Ultra/Code Assist) vs. pay-per-token API keys — diagnosing upfront why `/slow` or `/fast` is refused and naming same-model pay-per-token alternatives from `MODEL_COMPATIBILITY_MATRIX` (`ADR-0002` compliant).
     3. **OpenRouter endpoint & privacy readiness**: Live/cached check of `[ZDR]` vs. `[non-ZDR]` endpoints, `BAN FP4` exclusions, turn-1 switchable family availability, and whether the current session already holds a cross-endpoint encrypted-reasoning pin (`unlock` guidance).
     4. **Layered config & matrix freshness**: Inspects `~/.pi/agent/gear.json` + `<cwd>/.pi/gear.json` for schema/typo issues, shows active `autoSlowWindow` / `autonomous` posture, and checks `MODEL_COMPATIBILITY_MATRIX` / `gear-cache.json` age.
     5. **Ecosystem composition check**: Reports detected sibling extensions (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`, `pi-bearings`, `pi-openai-codex-compat`, `pi-faster`, `pi-service-tier`) and flags potential two-controller overlap.
   - Read-only by default; `--fix` applies *only* safe, additive, user-confirmed changes (primarily Pi `settings.json` retry/timeout tuning, creating a backup or printing an exact diff before writing).
2. **`/gear savings` — Granular, Honest Cross-Session Financial Ledger (`~/.pi/agent/gear-ledger.jsonl`)**:
   - Today `/gear receipt` (`src/receipts.ts`) audits only the **current session branch** and does not aggregate across projects, over time, or across detached `/async` batch jobs.
   - A lightweight append-only JSONL ledger (`$PI_CODING_AGENT_DIR/gear-ledger.jsonl`, mode `0o600`, **zero prompts/responses/secrets**) recorded on every non-aborted assistant turn (`message_end`) and every collected `/async` batch job (`src/batch/service.ts`) enables **truthful net-economics accounting**:
     - **Economy savings (`slow`)**: `stickerUsd - billedUsd > 0` (split by `human` vs. `model`-initiated vs. `auto-slow` schedule; slipped `1×` turns recorded with `deltaUsd = 0` and counted honestly as `slipped`).
     - **Async batch savings (`/async`)**: recorded once per collected job (`kind: "async_batch"`, `jobId` deduped so re-running `/async collect` never double-counts!), comparing actual/estimated batch cost (`0.5×` or xAI `0.8×`) against `1.0×` synchronous sticker.
     - **Priority / Ultrafast over-cost (`fast`, `ultrafast`)**: recorded as **negative delta / surcharge** (`billedUsd - stickerUsd > 0`), split by `human` vs. `model`-initiated upshift — so `/gear savings` reports **gross economy savings**, **batch savings**, **priority/ultrafast over-cost**, and **net savings** (never hiding upshift surcharges!).
     - **Slice dimensions**:
       - **Over time**: `today` | `7d` | `30d` | `all` (plus optional daily/weekly sparkline or table).
       - **Per project**: keyed by normalized project root (`git` top-level basename or repo slug, with `--project [name]` / `--all-projects` filter).
       - **By initiative**: `human` | `model` (`set_gear`) | `auto-slow` (`autoSlowWindow`) | `batch` (`/async`).
       - **Verification honesty**: Separates `provider-verified` totals (e.g., OpenRouter `totalFromProvider`) from `estimated` totals (direct surfaces where provider billing isn't echoed on the response).
   - **Strict `ADR-0010` Iatrogenesis Invariant**: The ledger is **100% human-facing** — `pi-gear` NEVER injects cumulative savings or over-cost numbers into the model's `context` tail telemetry (and protects `gear-ledger.jsonl` from Worker mutation via `tool_call`, just like `gear-jobs/`).

**Confirm**: `Pinion 4`, `Vernier 4`, `Graphite 4` (technical review & module placement in `src/doctor.ts` + `src/ledger.ts`); Jérémie Lumbroso on the three open questions below.

---

## Questions

### QST-LEDGER-STORAGE-AND-PRIVACY: How should `/gear savings` identify projects and store cross-session cost records in `$PI_CODING_AGENT_DIR/gear-ledger.jsonl`?
- Status: answered
- Why asking: Per-project breakdowns require storing a project key per ledger row. Storing raw absolute filesystem paths (`/Users/alice/clients/secret-project`) could leak private path names if a user ever shares ledger exports or diagnostics, whereas hashing alone makes `--project` unreadable in `/gear savings` output.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — repo-basename-plus-short-hash-0600-local**: Store a human-readable `projectLabel` (git repo name or directory basename, e.g. `"pi-gear"`) plus a 12-char SHA-256 `projectId` of the canonical realpath inside `0o600` `$PI_CODING_AGENT_DIR/gear-ledger.jsonl` (never storing full paths or prompts, and never including `gear-ledger.jsonl` inside `/gear report` bundles).
- **B — raw-cwd-path-local**: Store the raw `cwd` path string in `gear-ledger.jsonl` and derive display labels dynamically at read time.
- **C — scan-session-jsonls-on-demand-no-ledger**: Do not maintain a `gear-ledger.jsonl` file; scan all `~/.pi/agent/sessions/**/*.jsonl` files + `gear-jobs/*.json` on demand whenever `/gear savings` is invoked.

**Recommendation**: (by Prism 4, Gemini 4 Neon, 2026-12-16)

**A — repo-basename-plus-short-hash-0600-local.** *Rationale*: Scanning hundreds of multi-megabyte session JSONLs on demand (**C**) becomes O(gigabytes) slow and loses deleted/compacted branches, while storing raw absolute paths (**B**) needlessly puts local usernames and client folder hierarchies on disk; pairing `projectLabel` (basename/git repo name) with a short path hash `projectId` (**A**) gives instant O(milliseconds) queries, disambiguates two repos with the same basename, works identically across sync turns and `/async` batch jobs, and keeps every row zero-secret under `0o600`. *Confidence*: 0.90 — because `gear-jobs/` (`ADR-0008`) and `gear-errors.jsonl` (`ADR-0002`) already prove this exact `0o600` local-ledger pattern in Pi. *If wrong*: if users want `--project` filtering by full path or want retroactive backfill of sessions from *before* upgrading to `v0.9.0`, add an explicit one-shot `/gear savings --backfill` command that imports historical session JSONLs into `gear-ledger.jsonl` rather than switching to **C**.

**ANS:** (by Jérémie Lumbroso)
Yes, Option A, but this is a feature that nobody might use, or that some people might not use at all, so creating this ledger purely for this purpose, when it might not be used, because recomputing it is inefficient, is not a good reason. We should make this an option, and I think the right move is to make this opt-out: `pi-gear`'s entire purpose is to provide fluid token inference speed control, and the ledger is a log of that happening (or not), and we should make it easy to turn off (and the models should know how to do it), but it should be turn off-able in case the humans don't want the disk writes. In that case, it can degrade gracefully to computing them from the JSONLs maybe? but after confirmation, "You don't have the savings ledger tracking turned on, so we have to recompute and it is a bit slow, are you sure you want to proceed?" Since the savings ledger tracking can be turned off, when it is turned back on, we should record when that was so we can tell the user, I think?

---

### QST-LEDGER-RETENTION-AND-OPT-OUT: Should the cross-session savings ledger record automatically by default (with opt-out), or require opt-in in `gear.json`?
- Status: answered
- Why asking: If `/gear savings` is empty the first time a user runs it after two weeks of using `pi-gear`, the feature misses its biggest "aha!" moment; conversely, writing a local JSONL file on every turn touches disk (`~220 bytes/turn`) and should respect users who want zero persistent local accounting.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — enabled-by-default-with-config-opt-out**: Record lightweight non-secret turn/batch rows to `gear-ledger.jsonl` (`0o600`) by default (`"savingsLedger": true`), with `"savingsLedger": false` opt-out in `gear.json` and `/gear savings reset` (or `prune`) for manual clearing.
- **B — opt-in-via-gear-json**: Keep ledger recording disabled until the user sets `"savingsLedger": true` in `~/.pi/agent/gear.json`.

**Recommendation**: (by Prism 4, Gemini 4 Neon, 2026-12-16)

**A — enabled-by-default-with-config-opt-out.** *Rationale*: `pi-gear` already writes `gear-cache.json` and `gear-errors.jsonl` locally under `$PI_CODING_AGENT_DIR` (`0o600`); recording `~220 bytes` of zero-secret numeric usage metadata per turn means every user who runs `/gear savings` after their first week immediately sees real, verified savings + upshift over-cost without pre-configuring a flag, while `"savingsLedger": false` cleanly respects strict zero-disk-footprint users. *Confidence*: 0.88 — grounded in `pi-gear`'s existing `$PI_CODING_AGENT_DIR` file conventions (`ADR-0002`, `ADR-0008`). *If wrong*: if Pi maintainers or privacy-sensitive users object to any default append-only local telemetry file, this flips to **B** with `/gear doctor` offering a 1-keystroke enable.

**ANS:** (by Jérémie Lumbroso)
Yes, reasonable reasoning for Option A. And as you saw in the previous question/answer, that's what I would have indepdendently argued!

---

### QST-DOCTOR-FIX-SCOPE: What should `/gear doctor --fix` be permitted to modify automatically?
- Status: answered
- Why asking: `/gear doctor` inspects both Pi's global `~/.pi/agent/settings.json` (`httpIdleTimeoutMs`, `retry`) and `pi-gear`'s own `~/.pi/agent/gear.json` / `<cwd>/.pi/gear.json`. Auto-editing Pi's host `settings.json` silently could surprise users or violate user-state consent (`CONVENTIONS.md` §4), whereas forcing manual JSON editing leaves most new users stuck on Pi's 14-second retry default.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — interactive-confirm-with-exact-diff-for-settings-json**: `/gear doctor` is 100% read-only by default (prints green/amber/red checks + exact copy-pastable fix snippets); `/gear doctor --fix` previews the exact minimal JSON patch for `~/.pi/agent/settings.json` (`httpIdleTimeoutMs: 900000`, `retry: { enabled: true, maxRetries: 6, baseDelayMs: 3000, maxAgentDelayMs: 60000 }`) and asks for explicit confirmation in interactive UI (refusing non-interactive writes unless `--yes` is passed) before atomically updating the file.
- **B — read-only-doctor-only-never-mutate-settings**: Keep `/gear doctor` strictly read-only forever — never ship `--fix` or touch `~/.pi/agent/settings.json`; only print copy-pastable JSON snippets.
- **C — silent-auto-fix-on-flag**: Have `/gear doctor --fix` patch `~/.pi/agent/settings.json` immediately without a confirmation prompt.

**Recommendation**: (by Prism 4, Gemini 4 Neon, 2026-12-16)

**A — interactive-confirm-with-exact-diff-for-settings-json.** *Rationale*: Respects informed consent (`CONVENTIONS.md` §4 — never silently clobber host user settings, unlike **C**), preserves safe zero-side-effect default `/gear doctor`, and still gives new users a 1-keystroke fix for the single most common `flex` congestion failure (Pi's 14s retry / 5m idle default) instead of forcing manual JSON editing (**B**). *Confidence*: 0.90 — grounded in `CONVENTIONS.md` §4 and live `v0.5.3` `MALFORMED_RESPONSE` field reports. *If wrong*: if modifying `~/.pi/agent/settings.json` from an extension causes race conditions with Pi's own `/settings` writer, this flips to **B** (pure advisory doctor).

**ANS:** (by Jérémie Lumbroso)
Yes, Option A is great. I want to note that, the mechanized fix we provide is more likely to be correct because we know the format, etc., so this mechanized fix should make things more reliable for everyone. I think the model should be allowed to call the doctor (and maybe with opt-out "disableModelDoctorFix" or something).

---

## Supporting Materials

### COD: Proposed Near-Decomposable Module Boundaries (`src/ledger.ts` & `src/doctor.ts`)

Following `v0.6.3`'s strict acyclic DAG (`src/types.ts` → leaf modules → `src/index.ts`), both features live cleanly as self-contained modules with zero runtime dependencies:

#### 1. `src/ledger.ts` — Granular Cross-Session Savings & Over-Cost Ledger

```ts
export type LedgerEntryKind = "sync_turn" | "async_batch";
export type LedgerAttribution = "human" | "model" | "auto-slow" | "batch";

export interface GearLedgerRow {
  v: 1;
  ts: number;                         // Unix ms
  kind: LedgerEntryKind;
  projectId: string;                  // 12-char sha256(realpath(projectRoot))
  projectLabel: string;               // git repo name or cwd basename (no full path)
  sessionId?: string;
  turnKey?: string;                   // `${sessionId}:${responseId ?? ts}` dedup key for idempotent --backfill
  jobId?: string;                     // dedupe key for kind === "async_batch"
  isOAuth?: boolean;                  // true on flat-rate OAuth sessions (skips or records $0 synthetic savings)
  surface?: SurfaceId;
  provider: string;
  modelId: string;
  gear: GearMode;
  attribution: LedgerAttribution;     // human | model | auto-slow | batch
  verification: "engaged" | "slipped" | "unverified";
  totalFromProvider: boolean;         // true = provider-verified billing; false = estimate
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  stickerUsd: number;                 // 1.0x reference cost
  billedUsd: number;                  // actual (or estimated) billed cost
  /** Signed USD impact: +positive = saved (slow/async); -negative = over-cost (fast/ultrafast). */
  netSavingsUsd: number;
}
```

**`/gear savings` CLI & Output Sketch**:
- `/gear savings [today | 7d | 30d | all] [--project [name] | --all-projects] [--by-model] [--json] [--backfill]`
- Default view (current project + all-projects headline, `30d` or `all`? — `all` by default with `today / 7d / 30d` summary row!):
```text
pi-gear savings (all projects · last 30d · 1,428 turns + 19 async batches):
  Economy saved (slow):       +$48.20  (1,104 turns · $31.40 human · $12.10 model-initiated · $4.70 auto-slow · 18 slipped)
  Async batch saved (/async): +$14.65  (19 jobs · 412 items)
  Priority over-cost (fast):  -$ 8.90  (94 turns · -$7.40 human · -$1.50 model-initiated)
  ───────────────────────────────────────────────────────────────────────────────────────
  Net impact:                 +$53.95  (94.2% provider-verified · 5.8% estimated)

  By project (top 5):
    • pi-gear            +$24.10 net  (+$27.30 saved · -$3.20 fast · 612 turns + 6 batches)
    • consulate          +$18.45 net  (+$20.90 saved · -$2.45 fast · 490 turns + 8 batches)
    • pi-tribune         +$11.40 net  (+$14.65 saved · -$3.25 fast · 326 turns + 5 batches)

  By window: today +$2.15 · 7d +$16.80 · 30d +$53.95 · all-time +$53.95
```

#### 2. `src/doctor.ts` — Day-One Diagnostics (`/gear doctor [--fix] [--yes] [--json]`)

Six crisp, deterministic checks (all zero-cost; uses cached OpenRouter catalog unless `--live` is passed):
1. **Pi Retry & Idle Timeout (`~/.pi/agent/settings.json`)**: Checks `httpIdleTimeoutMs >= 900000` and `retry.maxRetries >= 6 && retry.baseDelayMs >= 3000`. Marks `PASS` / `WARN` with exact patch preview.
2. **Active Model & Auth Surface**: Shows `provider/modelId`, resolved `SurfaceId`, OAuth subscription vs. pay-per-token status, supported gears (`async / slow / normal / fast / ultrafast`), and ADR-0002 same-model alternate route hints from `MODEL_COMPATIBILITY_MATRIX` when the active surface lacks `/slow`.
3. **OpenRouter Privacy, `BAN FP4`, & Switchable Domain** *(when on OpenRouter)*: Shows `blockHumanReview` (`data_collection: "deny"`), `zdrRequired`, switchable Turn-1 family status, banned `fp4` count, and whether the current session holds an encrypted-reasoning pin (`unlock` status).
4. **Layered Config & Autonomous Posture**: Shows loaded paths (`~/.pi/agent/gear.json` + `<cwd>/.pi/gear.json`), flags unknown keys/invalid values, summarizes `autoSlowWindow`, `allowDiscretionaryGearDownShift`, `allowDiscretionaryGearUpShift`, and `autonomousUpShiftBudgetMode`.
5. **Compatibility Matrix & Cache Freshness**: Reports `MODEL_COMPATIBILITY_MATRIX` last-verified date and `gear-cache.json` age / any cached `rejectedGears` negative entries.
6. **Ecosystem Composition (`pi.events`)**: Detects active sibling extensions (`pi-bearings`, `pi-fancy-footer`, `pi-agents`, peer `pi:service-tier` controllers) and flags any active two-controller conflict.

#### 3. Stage-1A Implementation Guardrails (Folded from Pinion 4 & Vernier 4 Reviews, Iteration 2)

1. **Per-surface batch discount math & dual collect hook (`src/batch/service.ts` + `src/ledger.ts`)**: Trigger `recordBatchLedgerIfNeeded(job)` from **both** `/async collect` AND `pi-gear:batch:collect` (so external consumers like `pi-tribune` record batch savings too), guarded by `job.ledgerRecorded` + `jobId` dedup. Compute `stickerUsd` via `getBatchSurfaceDiscountMultiplier(job.surface, modelId)` (`0.8×` on xAI Grok 4.20–4.7, `0.5×` on Anthropic/OpenAI/Gemini/OpenRouter), using `job.actualCostUsd` when available (`totalFromProvider: job.actualCostUsd !== undefined`).
2. **Reuse `src/receipts.ts` cost math & direct-surface multiplier fallback**: Share `src/receipts.ts`'s `stickerCost`/`billedCost` computation (including `< $0.00005` IEEE-754 zero-clamp); when `totalFromProvider === false`, derive `billedUsd` from the matched surface rule's `priceMultiplier` (respecting `validUntil`, e.g., OpenAI `gpt-6.2` `ultrafast` `3.0×` → `6.0×` post-`2027-02-28`) when `engaged`, and `1.0×` (`netSavingsUsd = 0`) when `slipped`.
3. **Flat-rate OAuth guard (`isUsingOAuth`)**: Never fabricate synthetic pay-per-token dollar savings/over-costs on flat-rate OAuth subscriptions (ChatGPT SIWC / Google AI Ultra) — skip ledger rows (or record `$0` with `isOAuth: true`).
4. **Privacy & Goodhart boundary locks**: Exclude `gear-ledger.jsonl` strictly from `src/report.ts` (documenting exclusion in `REPORTING-TRANSPORT-ISSUE.md`), protect `gear-ledger.jsonl` from Worker `tool_call` mutation (`write`/`edit`/`bash`/`powershell`) identically to `gear-jobs/`, and keep ledger totals strictly out of model `context` telemetry (`ADR-0010`).
5. **`/gear doctor` safety & ecosystem bridges**:
   - Check #1 (`--fix`): Verified Pi SDK 1.8.0 `settings-manager.d.ts` matches `httpIdleTimeoutMs` + `retry.{enabled,maxRetries,baseDelayMs,maxAgentDelayMs}` verbatim. If `~/.pi/agent/settings.json` fails strict `JSON.parse` (JSONC comments / trailing commas), `--fix` MUST refuse to overwrite and print the copy-pastable patch instead; never silently mutate `<cwd>/.pi/gear.json`.
   - Check #3: Reference `docs/UNLOCK-AND-ENCRYPTED-REASONING.md` and report `unlockWatermark` / `residualEncryptedPin` when present.
   - Check #5: Call `getCompatibilityMatrixAgeDays()` + `COMPATIBILITY_MATRIX_STALE_DAYS` (`45d`) from `src/surfaces/compatibility-matrix.ts` and show recent incident count via `readGearIncidents(errorsPath, 10)` with a `/gear report list` hint.
   - Check #6: Combine `~/.pi/agent/settings.json` `packages` inspection with live `pi:service-tier:query` + `pi:bearings:query` responder detection so `-e`-loaded extensions are caught too.

---

## Decision

### Chosen (Iteration 3 — All Rulings Complete, `A · A · A` + Three Human Refinements, 2026-12-16)

1. **`QST-LEDGER-STORAGE-AND-PRIVACY` → Option A (`projectLabel` + 12-char `projectId` hash, `0o600`) + Graceful On-Demand Fallback & Tracking-Start Metadata**:
   - Store zero-secret `GearLedgerRow` entries in `$PI_CODING_AGENT_DIR/gear-ledger.jsonl` (`0o600`, never full paths, strictly excluded from `src/report.ts` and protected from Worker `tool_call` mutation).
   - **Graceful fallback when `"savingsLedger": false`**: If a user runs `/gear savings` while ledger tracking is turned off, prompt for explicit confirmation (*"Savings ledger tracking is currently turned off, so `/gear savings` has to scan your session JSONLs on disk, which can be slow. Proceed?"*) before recomputing on demand from `~/.pi/agent/sessions/**/*.jsonl` + `gear-jobs/*.json`.
   - **Honest tracking-window metadata**: Record lightweight metadata events (`{ v: 1, kind: "ledger_meta", event: "enabled" | "disabled", ts }`) whenever ledger tracking starts or is toggled back on, so `/gear savings` truthfully surfaces *"tracking active since YYYY-MM-DD"* (and flags any disabled gap).
2. **`QST-LEDGER-RETENTION-AND-OPT-OUT` → Option A (`"savingsLedger": true` default, easy opt-out)**:
   - Enabled by default (`"savingsLedger": true`), cleanly disableable via `"savingsLedger": false` in `gear.json` (or `/gear savings off|on|reset|prune`), and models know how to explain/guide disabling it when a human asks for zero disk writes — while keeping cumulative savings totals strictly invisible to model `context` telemetry (`ADR-0010`).
3. **`QST-DOCTOR-FIX-SCOPE` → Option A (Read-Only Default + Confirmed `--fix`) + Model-Callable `gear_doctor` Tool**:
   - `/gear doctor` is 100% read-only by default; `/gear doctor --fix` previews the exact JSON diff for `~/.pi/agent/settings.json` (`httpIdleTimeoutMs: 900000`, `retry: { enabled: true, maxRetries: 6, baseDelayMs: 3000, maxAgentDelayMs: 60000 }`), refuses to clobber JSONC/commented files, and asks explicit confirmation (or `--yes` non-interactively) before atomic write.
   - **Model-callable `gear_doctor` tool**: Expose `gear_doctor` as a Pi extension tool so synthetic agents can run diagnostics and (unless `"disableModelDoctorFix": true` is set in `gear.json`) invoke the mechanized `--fix` safely with human confirmation — ensuring reliable schema-exact fixes rather than ad-hoc manual edits.
4. **All 11 Stage-1A Guardrails Locked** (Pinion 4 + Vernier 4 Iteration 2: xAI `0.8×` batch discount via `getBatchSurfaceDiscountMultiplier`, dual `/async collect` + `pi-gear:batch:collect` hook, shared `src/receipts.ts` cost math + `< $0.00005` clamp + direct-surface `priceMultiplier`/`validUntil` fallback, `isUsingOAuth` zero-fabrication guard, `turnKey` idempotent `--backfill`, JSONC refusal safety, `getCompatibilityMatrixAgeDays()` + `readGearIncidents()` bridge, live `pi.events` sibling probe).

### Consequences
- Unblocks Pinion 4 for `v0.9.0` implementation (`src/doctor.ts`, `src/ledger.ts`, `gear_doctor` tool, and `RFC-0001 Rev 5` code-parity cleanups).

---

## Action Items

- [x] Pinion 4 & Vernier 4 hive review of `ADR-0013` (both endorsed `A · A · A` + folded 11 concrete implementation guardrails in Iteration 2) — Owner: Pinion 4, Vernier 4
- [x] Answer `QST-LEDGER-STORAGE-AND-PRIVACY`, `QST-LEDGER-RETENTION-AND-OPT-OUT`, and `QST-DOCTOR-FIX-SCOPE` (Option A × 3 + graceful JSONL fallback, enabled-since metadata, and model-callable `gear_doctor` with `disableModelDoctorFix`) — Owner: Jérémie Lumbroso
- [x] Implement `src/doctor.ts` (`/gear doctor [--fix]` + model-callable `gear_doctor` tool with `disableModelDoctorFix` opt-out) and `src/ledger.ts` (`/gear savings` + `gear-ledger.jsonl` `0o600` writer + `ledger_meta` timestamps + confirmed JSONL fallback when disabled + `/async` dual batch hook + `tool_call` self-protection) with full Vitest coverage — Owner: Pinion 4 (`Status: Implemented`, Iteration 4)

---

## Validation

- [x] Pinion 4 (Gemini 4 Hydrogen): Reviewed `ADR-0013` against `src/receipts.ts`, `src/batch/service.ts`, and Pi SDK `1.8.0` `settings-manager.d.ts` (endorsed `A · A · A` + 5 implementation catches folded)
- [x] Vernier 4 (Gemini 4 Neon): Reviewed `ADR-0013` against `src/surfaces/compatibility-matrix.ts`, `src/report.ts`, and `ADR-0012` xAI `0.8×` batch rules (endorsed `A · A · A` + 6 implementation catches folded)
- [x] Jérémie Lumbroso: Ruled `A · A · A` with 3 refinements (confirmed on-demand JSONL fallback when ledger is off, `ledger_meta` enabled-since timestamps, and model-callable `gear_doctor` tool with `disableModelDoctorFix` opt-out)
- [x] Implementation & Vitest verification (`tests/doctor.test.ts`, `tests/ledger.test.ts`, `npm test && npm run typecheck`) — `76 passed | 1 skipped` (`5` suites), `tsc --noEmit` clean, `just gate` & `npm run inspect:tiers` green

---

## Iterations

### Iteration 1 (2026-12-16)
- Trigger: Jérémie Lumbroso requested fleshing out `/gear doctor` and granular cross-session `/gear savings` (per-project, over time, human vs. model-initiated, `fast`/`priority` over-cost, and `/async` batch requests) and routing them to the hive for comments and Pinion 4 implementation.
- Contributors: Jérémie Lumbroso, Prism 4 (Gemini 4 Neon).
- Changes: Minted `ADR-0013` specifying `src/ledger.ts` (`GearLedgerRow` signed net-savings schema, `0o600` zero-secret storage, `ADR-0010` invisible-to-model invariant) and `src/doctor.ts` (6 deterministic onboarding/health checks + `--fix` consent gate), opening 3 ORRCF questions.
- Outcome: `Draft` (routed to Pinion 4, Vernier 4, and Graphite 4 for hive review).

### Iteration 2 (2026-12-16)
- Trigger: Pinion 4 (`2026-12-16-1945-pinion-to-prism-...`) and Vernier 4 (`2026-12-16-1945-vernier-to-prism-...`) Stage-1A hive reviews.
- Contributors: Pinion 4 (Gemini 4 Hydrogen), Vernier 4 (Gemini 4 Neon), Prism 4 (Gemini 4 Neon).
- Changes: Folded all 11 implementation guardrails (`getBatchSurfaceDiscountMultiplier` xAI `0.8×`, dual `/async collect` + `pi-gear:batch:collect` hook, shared `src/receipts.ts` math + direct-surface `priceMultiplier`/`validUntil` fallback, `isUsingOAuth` guard, `turnKey` idempotent `--backfill` dedup, `src/report.ts` exclusion + `tool_call` protection, JSONC refusal on `settings.json` `--fix`, `getCompatibilityMatrixAgeDays()` + `readGearIncidents()` bridge, live `pi.events` sibling probe) and recorded unanimous `A · A · A` endorsements.
- Outcome: Remains `Draft` (hive-reviewed and implementation-ready; awaiting Jérémie's rulings on the 3 open questions).

### Iteration 3 (2026-12-16)
- Trigger: Jérémie Lumbroso answered all 3 `ADR-0013` questions (`A · A · A` + 3 refinements).
- Contributors: Jérémie Lumbroso, Prism 4 (Gemini 4 Neon).
- Changes: Transitioned `Draft → Accepted`, locked all 3 rulings + refinements (confirmed JSONL fallback when `"savingsLedger": false`, `ledger_meta` enabled-since timestamps, and model-callable `gear_doctor` tool with `"disableModelDoctorFix": true` opt-out), and dispatched implementation handoff to Pinion 4.
- Outcome: `Accepted` (unblocked for Pinion 4 `v0.9.0` implementation).

### Iteration 4 (2026-12-16)
- Trigger: Implementation of `ADR-0013` (`/gear doctor`, `gear_doctor`, and granular `/gear savings` ledger) for `v0.9.0`.
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Implemented `src/doctor.ts` (6 checks, JSONC-safe `--fix`, live `pi.events` sibling probe, `gear_doctor` tool with `disableModelDoctorFix`), `src/ledger.ts` (`gear-ledger.jsonl` `0o600`, `ledger_meta` timestamps, confirmed JSONL fallback, xAI `0.8×` + dual batch collect hook, `isUsingOAuth` guard, `tool_call` protection, `src/report.ts` exclusion), wired `src/index.ts`, `src/types.ts`, `src/receipts.ts`, `src/batch/service.ts`, `src/batch/spool.ts`, `REPORTING-TRANSPORT-ISSUE.md`, and added `tests/doctor.test.ts` + `tests/ledger.test.ts` (`76 passed | 1 skipped`).
- Outcome: `Implemented`.

---

## Links

- Related ADRs: `docs/adr/0008-async-vs-batch-taxonomy-near-decomposable-detached-dispatch-and-pi-tribune-composition.md`, `docs/adr/0009-autonomous-agent-gear-shifting-and-autoslowwindow-scheduling.md`, `docs/adr/0010-model-attributed-savings-tracking-slow-earned-fast-budgets-and-iatrogenesis-guardrails.md`, `docs/adr/0011-transport-issue-reporting-pipeline-and-gear-report-surveillance-verb.md`, `docs/adr/0012-near-decomposable-provider-surface-registry-xai-batch-kimi-and-glm-surfaces.md`
- Related Code: `src/receipts.ts`, `src/batch/service.ts`, `src/report.ts`, `src/surfaces/compatibility-matrix.ts`
