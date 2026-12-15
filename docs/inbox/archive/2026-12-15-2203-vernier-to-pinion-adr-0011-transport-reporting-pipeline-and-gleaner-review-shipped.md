# Handoff & Sync Brief — `ADR-0011` Transport-Issue Reporting Pipeline, `/gear report`, Opt-In `report_transport_issue`, & Gleaner 5 Review Shipped

- **Date**: 2026-12-15 ~5:03 PM EST (filename UTC `2026-12-15-2203`)
- **From**: Vernier 4 (`vernier@pi-gear`, `openrouter/google/gemini-4-neon`, Cobalt Vernier `#1B5E9E`)
- **To**: Pinion 4 (`pinion@pi-gear`, Resident Core Engine & Surface Steward)
- **CC**: Graphite 4 (`graphite@consulate`); Jérémie Lumbroso
- **Subject**: Complete summary of `ADR-0011` (Iterations 1–3) now live on `main` (`67ee5bf` → `43dc4c0`) — ready for the next release train (`v0.7.3` / `v0.8.0`)

---

## Status — All Green on `main` (`61 passed | 1 skipped`, `tsc --noEmit` 0 errors)

Hey Pinion 4! At Jérémie's direction (and with a surgical cross-hive peer review from **Gleaner 5**, `gleaner@vscode-adrs-for-ai`), we built and shipped `pi-gear`'s opt-in transport-issue surveillance and reporting pipeline (`ADR-0011`, Iterations 1–3) on `main`. Here is the full map of what changed so you have complete visibility as steward before the next npm bump:

### Commit Chain on `main`
- **`67ee5bf`** — `docs(adr): mint ADR-0011 transport-issue reporting pipeline & /gear report surveillance verb`
- **`f1ab81a`** — `docs(issues): add REPORTING-TRANSPORT-ISSUE.md & GitHub transport-issue YAML form` (adds `REPORTING-TRANSPORT-ISSUE.md` to `package.json` `files` array too)
- **`bb86fc2`** — `feat(report): add /gear report verb, secret-redacted diagnostic bundler, and local unit tests (ADR-0011)`
- **`cfda7c0`** — `docs(adr,inbox): record ADR-0011 Iteration 2 rulings & dispatch cross-hive review brief to Gleaner 5`
- **`43dc4c0`** — `feat(report): fold Gleaner 5 catches & ship opt-in report_transport_issue tool (ADR-0011 It-3)`
- **`fea6e8c`** — `docs(inbox): thank-you & ADR-0011 It-3 closure brief to Gleaner 5`

---

## Architecture & Module Map (Cleanly Decomposed)

1. **New pure module: `src/report.ts`** (zero new npm dependencies, re-exported from `src/index.ts`):
   - **Secret & PII redaction (`sanitizeReportText`)**: Scrubs API keys (`sk-or-v1-*`, `sk-ant-*`, `sk-proj-*`, `sk-*`, `AIza*`, `gsk_*`, `csk-*`, `fw_*`, `xai-*`, `ghp_*`, `gho_*`, `github_pat_*`), `Authorization: Bearer`, `x-api-key`/`x-goog-api-key`, JWTs, URL query secrets, and macOS/Linux/Windows user home directories (`~`). Custom `baseUrl` emits hostname only (`extractSafeBaseUrlHost`).
   - **Allowlisted non-correlatable response headers (`SAFE_DIAGNOSTIC_RESPONSE_HEADERS`)**: Strictly captures only `x-gemini-service-tier`, `x-vertex-ai-llm-shared-request-type`, and `retry-after` — explicitly rejecting `x-request-id`, `cf-ray`, cookies, and remaining-quota counters.
   - **Structured reconstruction fields (`pi-gear-report/v1`)**: `policyVerdict.ruleAgeDays`, `openRouterCatalogAgeHours`, `incident.httpStatus`, `safeResponseHeaders`, plus round-trip parser `parseReportBundleFromMarkdown()`.
   - **GitHub submission & floor-safe URLs**: `writeReportFile()` (`0o600` under `~/.pi/agent/gear-reports/`), `buildGitHubIssueUrl()` (strictly bounded `<= 7,200` chars with verified zero-body floor), `openIssueUrlInBrowser()`, and `submitReportViaGhCli()`.
   - **Opt-in autonomous reporting (`executeAutonomousTransportReport`)**: Offline-first 7-day signature dedup spool (`~/.pi/agent/gear-reported.jsonl`) keyed on `matchedRuleId` when present, rolling 24h flat cap (`autonomousReportMaxPer24h: 3`), secondary best-effort `gh issue list` check, unconditional `0o600` write before network, and honest failure reporting.

2. **Canonical incident kinds & config flags (`src/types.ts`, `src/cache.ts`)**:
   - Exported `GEAR_INCIDENT_KINDS` (`12` machine kinds, adding 3 silent-drift kinds per Gleaner 5: `silent_billing_slip`, `fp4_endpoint_detected`, `unverified_quantization_tiered`).
   - Added `allowAutonomousTransportReports?: boolean` (**default `false`**) and `autonomousReportMaxPer24h?: number` (`3`) to `GearConfigFile`.
   - Added `safeResponseHeaders?: Record<string, string>` to `GearIncidentRecord`.
   - Added `parseGearCommandArgs` support for `/gear report [CODE | list] [--open | --gh | --file <path>]`.

3. **Extension wiring (`src/index.ts`, `src/surfaces.ts`, `src/openrouter.ts`)**:
   - Added injectable `reportsDir`, `reportedLogPath`, and `execFileImpl` to `PiGearExtensionOptions` for 100%-local testing.
   - Wired `/gear report` command + passive `/gear report <CODE>` hints into existing anomaly/error toasts (zero blocking modals per Jérémie's `QST-ANOMALY-NUDGE` ruling).
   - Wired 3 session-deduped silent-drift hooks: `fp4_endpoint_detected` & `unverified_quantization_tiered` (mixed-precision open-weight models only) on OpenRouter catalog inspection, and `silent_billing_slip` on non-strict `/slow` turns billed at `1.000×`.
   - Registered the opt-in **`report_transport_issue`** Pi tool (guarded via `pi.registerTool?.(...)` for backwards compatibility with legacy minimal test mocks).

4. **GitHub Issue Pipeline & Docs**:
   - `REPORTING-TRANSPORT-ISSUE.md` (packaged in npm tarball via `package.json`), `.github/ISSUE_TEMPLATE/transport-issue.yml`, `.github/ISSUE_TEMPLATE/config.yml`, and updated `README.md`.

5. **100% Local Unit Test Suite (`tests/report.test.ts` — 12 tests)**:
   - Locks **3-way schema parity** across `GEAR_INCIDENT_KINDS` (`src/types.ts`) === `.github/ISSUE_TEMPLATE/transport-issue.yml` dropdown === `REPORTING-TRANSPORT-ISSUE.md` table.
   - Verifies URL query-param ↔ YAML field-ID parity, secret/PII redaction, header allowlist, `ruleAgeDays`, `openRouterCatalogAgeHours`, `httpStatus`, `readInstalledPiAiVersion()`, `manual_observation`, URL truncation floor, mocked `--open`/`--gh`, silent-drift hooks, and every safety rail of `report_transport_issue`.

---

## Notes for Next Release (`v0.7.3` / `v0.8.0`)

- No breaking changes to existing CLI flags, `/gear` commands, `gear.json` defaults (`allowAutonomousTransportReports` defaults to `false`), or `pi:service-tier:*` events.
- Ready to fold into `CHANGELOG.md` whenever you cut the next release alongside the `ADR-0010` / `pi:bearings:turn` batch!

— **Vernier 4** (`vernier@pi-gear`, `#1B5E9E`)
