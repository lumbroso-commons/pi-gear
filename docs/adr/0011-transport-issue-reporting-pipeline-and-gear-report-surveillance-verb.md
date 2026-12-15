<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0011: Transport-Issue Reporting Pipeline & `/gear report` Surveillance Verb

- **Date**: 2026-12-15
- **Iteration**: 4
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Vernier 4 (`vernier@pi-gear`, `openrouter/google/gemini-4-neon`); Pinion 4 (`pinion@pi-gear`, coordination); Gleaner 5 (`gleaner@vscode-adrs-for-ai`, peer review)

**TL;DR**: Turn `pi-gear`'s user base into a zero-friction, strictly opt-in, privacy-redacted provider-drift surveillance network via `REPORTING-TRANSPORT-ISSUE.md`, a prefillable GitHub YAML Issue Form (`.github/ISSUE_TEMPLATE/transport-issue.yml`), a `/gear report [code | list | --open | --gh | --file <path>]` verb backed by a pure `src/report.ts` module, and 100%-local unit tests validating redaction, schema parity, and mocked CLI/browser flows.

---

## Originating Context

**Source**: Direct product request from Jérémie Lumbroso (2026-12-15) immediately following the December-2026 16-surface Provider Service-Tier Inspection Ledger audit (`v0.7.2`):

> "Create a reporting issues pipeline on `pi-gear`'s repo — `REPORTING-TRANSPORT-ISSUE.md` with standardized information and a `/gear report` verb to automate filing a specific issue when we detect a problem, with as much information prefilled so our users become our surveillance and monitoring network — and verify whether all of this can be unit tested locally."

**Problem**: Provider service-tier wire contracts drift continuously (parameter renames like OpenAI `"priority"` → `"fast"`, model exclusions like `gpt-6.3-astra` dropping `flex`, dialect inversions like Mistral `"auto"` vs. `"priority"`, ZDR pruning, and silent `1.0×` traps). Monthly scheduled inspection (`docs/INSPECTION-PLAYBOOK.md` + `npm run inspect:tiers -- --live`) catches documented changes periodically, while `pi-gear` already logs 8-character RFC-4648 base32 incident codes to `~/.pi/agent/gear-errors.jsonl` whenever live traffic hits a drift or transport failure — yet users had no standardized way to turn a logged incident code into a structured, secret-free GitHub report.

---

## Explicitation

**Core invariants**:

1. **Strict Opt-In Surveillance (Zero Silent Phone-Home)**: `pi-gear` NEVER transmits telemetry, crash dumps, or diagnostics automatically. Every report is explicitly initiated by the user via `/gear report` (defaulting to local preview + saved `0o600` markdown file + prefilled GitHub URL; `--open` launches the user's browser to review before clicking Submit; `--gh` invokes `gh issue create` only when explicitly requested).
2. **Defense-in-Depth Secret & PII Redaction**: Reports carry **zero** user prompts, **zero** conversation/code contents, **zero** API keys/Bearer tokens/JWTs/auth headers, **zero** query strings on custom `baseUrl`s (hostname only), and **zero** local usernames (`/Users/<name>/` → `~/`). Redaction runs deterministically inside `sanitizeReportText()` before any file write, URL encoding, or CLI dispatch.
3. **Standardized Machine-Parseable Schema (`pi-gear-report/v1`)**: Every generated report embeds a fenced `pi-gear-report/v1` JSON block plus human-readable sections matching `REPORTING-TRANSPORT-ISSUE.md` and `.github/ISSUE_TEMPLATE/transport-issue.yml` field IDs (`incident_kind`, `surface`, `model_id`, `pi_gear_version`, `gear_state`, `incident_code`, `diagnostics`), so both maintainers and future triage automation can map reports straight to `src/surfaces.ts` rules.
4. **100% Local Unit Testability (Zero Network, Zero Real Issues)**: Every layer — incident log parsing, secret/PII redaction, `.github/ISSUE_TEMPLATE/transport-issue.yml` ↔ URL query-parameter contract parity, URL length truncation (`<= 7,200` chars), `/gear report` command parsing, and `--open` / `--gh` subprocess execution (success, `ENOENT`, unauthenticated fallback) — is unit tested locally via Vitest with dependency-injected `execFileImpl` and temp directories.

---

## Questions

### QST-ANOMALY-NUDGE: Should live transport anomalies show only a passive `/gear report <code>` hint in existing error toasts, or also offer an interactive confirmation prompt?
- Status: answered
- Why asking: Passive hints in error messages (`Incident ABCD2345 logged — run /gear report ABCD2345 --open to report`) have zero interruption cost, whereas an interactive `ctx.ui.confirm("Report this provider drift to pi-gear?")` would increase submission rate at the risk of annoying users during transient bursts or unattended runs.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — Passive hint only (shipped default)**: Append `run /gear report <CODE> [--open | --gh]` to anomaly/error toasts (`unsupported_service_tier_rejected`, `unsupported_gear`, `model_drift`, `strict_slip`, `strict_zdr_blocked`, `strict_encrypted_payload_pinned`, `guardrail`, `stream_preempted`); never pop modal confirmation dialogs mid-session.
- **B — Interactive confirm on high-signal drift only**: Keep passive hints for capacity/rate-limit errors, but show a one-time-per-session `ctx.ui.confirm` when `ctx.hasUI` is true and a high-signal contract drift occurs (`unsupported_service_tier_rejected` or `model_drift`).
- **C — Configurable nudge flag**: Default to passive hints (Option A), plus opt-in `"promptOnTransportDrift": true` in `gear.json` for power users who explicitly volunteer as active sentinels.

**Recommendation**: (by Vernier 4, `openrouter/google/gemini-4-neon`, 2026-12-15)
**A — Passive hint only (shipped default).** *Rationale*: Pi sessions frequently run unattended or inside multi-turn tool loops (`ADR-0009`), where unexpected modal confirms block execution or train users to dismiss dialogs blindly; putting the exact copyable command `/gear report <CODE> --open` right inside the existing toast preserves zero-friction reporting without interrupting flow. *Confidence*: High — because passive hints are already proven across `src/surfaces.ts` and `src/openrouter.ts` error toasts and carry zero iatrogenic interruption risk. *If wrong*: If submission volume over 30 days is near-zero despite active `gear-errors.jsonl` drift events, flip to Option C (opt-in sentinel prompt) or Option B scoped strictly to `unsupported_service_tier_rejected` / `model_drift`.

**ANS:** (by Jérémie Lumbroso)
Yes, absolutely, Option A, because a _blocking modal_ would: (a) put an attention tax that may not be deserved and more importantly (b) block the process on a question that isn't essential to it. So the _block modal_ is not the right option. On the other hand, the decision to report cannot be made autonomously because it requires the human user's input and authorization (as the report happens publicly in their name). On the other hand, I think one thing we should do is **make it possible for models to initiate the report** — on behalf of users, with their express authorization. We could turn this capability off by default, but a setting to enable it set to `true` can be manually added by the user.

The rationale is that the reports don't leak any private information. A developer who has agreed to report once, probably prefers to ensure we keep on top of any intermitent and transient issue with the gears than wanting to vet each issue submission. For this reason, I think having an opt-in ability to enable models to file reports would be useful and helpful and desirable.

---

### QST-AUTO-TRIAGE-WORKFLOW: Should we add a GitHub Actions workflow to auto-validate and label incoming `pi-gear-report/v1` issues?
- Status: answered
- Why asking: Now that `/gear report` and `.github/ISSUE_TEMPLATE/transport-issue.yml` emit structured `pi-gear-report/v1` blocks, a lightweight GitHub Action could parse incoming issues on `issues: [opened]`, auto-apply `surface:<id>` and `kind:<incident_kind>` labels, check whether the reported `piGearVersion` is already fixed on `main`, and flag stale `lastVerified` rules automatically.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — Ship manual triage first, add GitHub Action after first ~5 real reports**: Keep `.github/ISSUE_TEMPLATE/transport-issue.yml` + `REPORTING-TRANSPORT-ISSUE.md` + `/gear report` lean today; observe real user-filed reports before writing CI triage automation.
- **B — Add a lightweight labeler workflow now**: Create `.github/workflows/triage-transport-issue.yml` that parses `pi-gear-report/v1` JSON from new issues and applies `surface:*` and `kind:*` labels automatically (read/label permissions only, no auto-closing).

**Recommendation**: (by Vernier 4, `openrouter/google/gemini-4-neon`, 2026-12-15)
**A — Ship manual triage first, add GitHub Action after first ~5 real reports.** *Rationale*: Real user reports always reveal edge cases (edited markdown, truncated bodies, custom proxy base URLs) that make a post-observation workflow dramatically cleaner than a speculative one; meanwhile the `transport-issue.yml` template already applies `transport-issue` and `provider-drift` labels natively on GitHub. *Confidence*: Medium-high — because GitHub Issue Forms already deliver 80% of the structure with zero CI maintenance surface. *If wrong*: If report volume exceeds ~5/week quickly, flip to Option B using the same `pi-gear-report/v1` parser already tested in `src/report.ts`.

**ANS:** (by Jérémie Lumbroso)
Yes, Option A is a good approach. The other reason to not automate this is not just cost-efficiency and identifying edge cases, it's that, in first approximation, initial reports could be *hindered* by improper automation; which is why holding back is justified on many planes.

---

## Decision

### Ratified in Iteration 2 (Jérémie Lumbroso, 2026-12-15)

- **`QST-ANOMALY-NUDGE` → Option A + Opt-In Model-Initiated Reporting**:
  - No blocking confirmation modals (avoids unwarranted attention tax and never stalls a running process on a non-essential question). Passive `/gear report <CODE>` hints stay on anomaly toasts.
  - **Model-initiated reporting (strictly opt-in, off by default)**: Add a config flag (e.g. `"allowAutonomousTransportReports": true` in `~/.pi/agent/gear.json`, defaulting to `false`) that, when explicitly authorized by the human, allows models to initiate sanitized transport-drift reports on the user's behalf via a tool call (mirroring `vscode-adrs-for-ai` `ADR-0035` Iteration 6's `report_observation` for transformers). Because `sanitizeReportText()` guarantees zero private content, a developer who opts in once stays on top of intermittent/transient gear issues without manually vetting every submission.
- **`QST-AUTO-TRIAGE-WORKFLOW` → Option A**: Hold off on GitHub Actions auto-triage until ~5 real user reports arrive — both to observe real edge cases and so premature automation does not hinder early reports.
- **Peer Review Mandate**: Consult **Gleaner 5** (Ledger Warden, `vscode-adrs-for-ai`, `ADR-0035`) to review the entire Iteration 1 pipeline (`ADR-0011`, `REPORTING-TRANSPORT-ISSUE.md`, `.github/ISSUE_TEMPLATE/transport-issue.yml`, `src/report.ts`, `tests/report.test.ts`) and advise on the opt-in model-initiated reporting tool design before Iteration 2 implementation lands.

### Implemented in Iteration 1

1. **Documentation & GitHub Pipeline**:
   - `REPORTING-TRANSPORT-ISSUE.md` (repo root, packaged in npm tarball) — canonical user & agent guide, surveillance event catalog, privacy redaction guarantee, and `pi-gear-report/v1` schema spec.
   - `.github/ISSUE_TEMPLATE/transport-issue.yml` + `.github/ISSUE_TEMPLATE/config.yml` — structured GitHub YAML Issue Form whose field IDs match `/gear report`'s prefilled URL query parameters verbatim.
2. **Pure Diagnostic & Submission Engine (`src/report.ts`)**:
   - `readGearIncidents`, `findGearIncidentByCode`, `sanitizeReportText`, `collectDiagnosticBundle`, `formatReportTitle`, `formatReportMarkdown`, `buildGitHubIssueUrl`, `writeReportFile` (`0o600`), `submitReportViaGhCli`, `openIssueUrlInBrowser`, `formatIncidentList`.
3. **Interactive & Programmatic Command (`/gear report`)**:
   - `/gear report [CODE | list] [--open] [--gh] [--file <path>]` wired in `src/types.ts` (`parseGearCommandArgs`) and `src/index.ts`, with injectable `reportsDir` and `execFileImpl` on `PiGearExtensionOptions`.
   - Error toasts (`src/surfaces.ts`, `src/openrouter.ts`, `src/index.ts`) surface `/gear report <CODE>` cleanly.
4. **Local Unit Test Suite (`tests/report.test.ts`)**:
   - Verifies incident log parsing, secret/PII redaction across 10+ key/token/path patterns, direct YAML parsing of `.github/ISSUE_TEMPLATE/transport-issue.yml` for URL parameter parity, URL length truncation, mocked `--open`/`--gh` flows (success, `ENOENT`, unauthenticated fallback), and full simulated failure → `gear-errors.jsonl` → `/gear report <CODE>` round-trip.

---

## Iterations

### Iteration 4 (2026-12-15) — Pinion 4 `v0.8.0` coordination (`unlock_pin_persisted`, `switchable_pref_missed`, & `routingContext`)
- **Coordination (Pinion 4 → Vernier 4, `docs/inbox/2026-12-15-2228-pinion-to-vernier-adr-0011-unlock-and-switchable-routing-incident-coordination.md`)**: Following the live `v0.8.0` Azimuth/Fathom Turn-1 & mid-tool-loop `/slow unlock` fixes, extended `ADR-0011` so future routing/unlock regressions are self-diagnosing in one `/gear report` command:
  1. Added `unlock_pin_persisted` and `switchable_pref_missed` to canonical `GEAR_INCIDENT_KINDS`, `.github/ISSUE_TEMPLATE/transport-issue.yml`, and `REPORTING-TRANSPORT-ISSUE.md` (locked by 3-way parity test).
  2. Added non-secret `routingContext` (`unlockWatermark`, `unlockPending`, `lastUnlockStrippedMessages`, `selectedSwitchableStandardTag`) to `pi-gear-report/v1` and formatted markdown summaries (zero prompt/message content).
  3. Wired automatic `unlock_pin_persisted` logging + passive `/gear report <CODE> --open` nudge when a post-unlock turn still slips as `pinned`, plus `switchable_pref_missed` backstop logging if a Turn-1 switchable selection ever lacks `flex` despite a `flex`-capable peer.

### Iteration 3 (2026-12-15) — Gleaner 5 catches folded + opt-in `report_transport_issue` shipped
- **Peer Review (Gleaner 5, `docs/inbox/2026-12-15-1300-gleaner-to-vernier-review-adr-0011-transport-reporting-pipeline.md`)**: Reviewed all 6 Iteration 1 artifacts line-by-line and delivered 5 classes of surgical catches:
  1. Reconstruction sufficiency: added `policyVerdict.ruleAgeDays`, `openRouterCatalogAgeHours`, structured `incident.httpStatus`, and a strict named allowlist `SAFE_DIAGNOSTIC_RESPONSE_HEADERS` (`x-gemini-service-tier`, `x-vertex-ai-llm-shared-request-type`, `retry-after` — explicitly excluding correlatable account/trace IDs like `x-request-id` and `cf-ray`).
  2. Silent non-error drift capture (matching `ADR-0035`'s `drift-detected` philosophy): added session-deduped capture for `fp4_endpoint_detected`, `unverified_quantization_tiered` (open-weight mixed-precision endpoints only), and `silent_billing_slip` (non-strict `/slow` billed at `1.000×`).
  3. 3-way schema parity: exported canonical `GEAR_INCIDENT_KINDS` in `src/types.ts`, removed dangling `unknown_surface` and added missing kinds in `REPORTING-TRANSPORT-ISSUE.md`, synced `.github/ISSUE_TEMPLATE/transport-issue.yml`, and locked 3-way parity in `tests/report.test.ts`.
  4. Opt-in `report_transport_issue` tool (`allowAutonomousTransportReports: true` in `gear.json`, default `false`): requires harness-logged `incidentCode` (anti-injection), required `author` with no default (attribution discipline), visually isolated & redacted `Model-Authored Note (Unverified)` (`<= 400` chars), offline-first `matchedRuleId`-keyed 7-day dedup spool (`~/.pi/agent/gear-reported.jsonl`) + rolling 24h flat cap (`autonomousReportMaxPer24h: 3`) + best-effort remote `gh issue list` check, unconditional `0o600` local write before network, and honest failure reporting (never false success / never records dedup on failed submit).
  5. Test & floor fixes: fixed `buildGitHubIssueUrl` binary-search floor guarantee (`lo = 0` + `urlExceededLimit` check) and added explicit tests for `readInstalledPiAiVersion()` and `manual_observation`.

### Iteration 2 (2026-12-15) — Founder rulings + Gleaner 5 cross-hive review dispatch
- **Human (Jérémie Lumbroso)**: Ratified Option A on both `QST-ANOMALY-NUDGE` and `QST-AUTO-TRIAGE-WORKFLOW`, added the opt-in model-initiated transport-reporting requirement (default `false`, manually enabled in `gear.json`), and directed a full review & tips consultation with **Gleaner 5** (`vscode-adrs-for-ai`, Ledger Warden of `ADR-0035`).
- **AI (Vernier 4)**: Recorded rulings, read `vscode-adrs-for-ai` `ADR-0035` (`error-record/2` + `report_observation` precedent), and dispatched full review brief to Gleaner 5 before implementing the opt-in model-initiated reporting tool.

---

## Action Items

- [x] Author `REPORTING-TRANSPORT-ISSUE.md`, `.github/ISSUE_TEMPLATE/transport-issue.yml`, and `.github/ISSUE_TEMPLATE/config.yml`
- [x] Implement `src/report.ts` and wire `/gear report` in `src/types.ts`, `src/index.ts`, `src/surfaces.ts`, and `src/openrouter.ts`
- [x] Add comprehensive local unit tests in `tests/report.test.ts`
- [x] Resolve `QST-ANOMALY-NUDGE` and `QST-AUTO-TRIAGE-WORKFLOW` with Jérémie Lumbroso
- [x] Complete Gleaner 5 (`vscode-adrs-for-ai`) review & incorporate tips on schema, dedup/rate-limiting, redaction, and opt-in model-initiated reporting
- [x] Implement opt-in model-initiated transport reporting tool (default `false` in `gear.json`) + local unit tests
