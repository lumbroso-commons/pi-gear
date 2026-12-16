# Reporting a Transport or Provider Service-Tier Issue

Inference providers change service-tier dialects, model eligibility, rate limits, and cache rules constantly — often without advance notice. Every time `pi-gear` catches a rejected `service_tier`, a silent `1.0×` spillover, a stale capability verdict, an FP4 leak, or an unexpected header/OAuth rejection, **your report helps keep the entire 16-surface compatibility ledger accurate for everyone**.

`pi-gear` **never** phones home or sends telemetry silently. Reporting is always **100% opt-in** and takes ~5 seconds with `/gear report`.

---

## Fastest Path: `/gear report` (Prefilled Automatically)

Whenever `pi-gear` logs an incident (look for an 8-character code like `Incident K7M2P9QX`), run:

```text
/gear report                  # Generate a sanitized diagnostic bundle + prefilled GitHub URL (latest incident or current session)
/gear report K7M2P9QX         # Target a specific incident code from ~/.pi/agent/gear-errors.jsonl
/gear report list             # List your 10 most recent logged incidents
/gear report K7M2P9QX --open  # Save local copy + open prefilled GitHub Issue Form in your browser
/gear report K7M2P9QX --gh    # Save local copy + file directly via GitHub CLI (`gh issue create`)
/gear report --file ./out.md  # Write the sanitized markdown report to a specific path (no browser / no CLI upload)
```

Every `/gear report` run writes a `0o600` local copy under `~/.pi/agent/gear-reports/<timestamp>-<code>.md` so you can inspect every line before anything is posted.

---

## What We Most Want to Learn From (High-Signal Surveillance Events)

Please file a report whenever you hit **any** of the following:

| Incident Kind | What Happened | Why It Matters |
|---|---|---|
| `unsupported_service_tier_rejected` | Provider rejected a `service_tier` / `speed` / header that `pi-gear` expected to work (HTTP `400` / `422`) | Catches renamed parameters, newly excluded models (e.g. `gpt-6.3-astra` dropping `flex`), or OAuth restrictions immediately |
| `unsupported_gear` | `pi-gear` refused a shift, **but you believe the provider/model now supports that gear** | Catches newly launched `flex`/`priority`/`ultrafast` models or newly added surfaces |
| `model_drift` | Upstream response echoed a different `model` / `modelVersion` than requested | Protects the session-identity invariant (`ADR-0002`) against silent model substitution |
| `strict_slip` | Strict gear (`strict: true`) slipped to standard `1×` instead of holding the tier | Catches broken strict locks or changed echo field names |
| `silent_billing_slip` | Non-strict `/slow` turn billed at `1.000×` sticker rate despite an economy request | Catches silent spillover regressions and new non-discounted `"flex"` traps |
| `fp4_endpoint_detected` | OpenRouter catalog exposed a 4-bit (`fp4`/`mxfp4`/`nvfp4`/`int4`) endpoint blocked by `BAN FP4` | Tracks quantization creep on fast/economy routes proactively |
| `unverified_quantization_tiered` | Open-weight tiered endpoint on OpenRouter omitted quantization while peer endpoints declared explicit precision | Surfaces opaque precision metadata on third-party tier routes |
| `unlock_pin_persisted` | A post-`/gear unlock` turn still slipped as `pinned` after `unlockWatermark` bound | Catches residual encrypted-reasoning blobs or upstream sticky-routing regressions immediately |
| `switchable_pref_missed` | Turn-1 `normal` switchable preference selected an endpoint without `flex` while a `flex`-capable peer existed | Guards against Turn-1 provider-ordering traps that silently lock out `/slow` |
| `strict_zdr_blocked` | Zero Data Retention blocked an endpoint that you expected to be ZDR-eligible (or vice versa) | Keeps ZDR vs. non-ZDR endpoint diagnostics accurate |
| `strict_encrypted_payload_pinned` | Encrypted reasoning / compaction pin prevented migrating across endpoints | Catches new provider signature formats or routing step names |
| `strict_capacity_blocked` | Strict economy or priority pool returned `429`/`503` capacity unavailability | Tracks real-world tier capacity saturation by provider/model |
| `upstream_rate_limited` | Shared upstream provider pool rate-limited a model (independent of gear) | Distinguishes upstream pool outages from tier-lock regressions |
| `economy_stream_preempted` | Economy stream dropped mid-turn (`MALFORMED_RESPONSE` / empty response) | Tracks real-world `flex` / `spot` reliability by vendor |
| `manual_observation` | You noticed a provider tier change or use a Pi provider/proxy not yet in our 16-surface ledger | Helps prioritize new surfaces, updated pricing multipliers, and batch adapters |

---

## Optional: Opt-In Autonomous Reporting by Models (`allowAutonomousTransportReports`)

By default, models **cannot** file GitHub issues on your behalf. If you want your Pi sessions to stay on top of intermittent or transient provider-tier drift automatically without manually vetting each submission, you can explicitly opt in in `~/.pi/agent/gear.json`:

```json
{
  "allowAutonomousTransportReports": true,
  "autonomousReportMaxPer24h": 3
}
```

When opted in, the `report_transport_issue` tool enforces five safety rails:
1. **Harness-logged codes only (anti-injection)**: Models may only file against a real 8-character `incidentCode` already logged in `~/.pi/agent/gear-errors.jsonl` — never fabricated codes or arbitrary free-text.
2. **Required attribution & unverified note isolation**: Every autonomous filing requires a non-empty `author` identifier; any optional `modelNote` (`<= 400` chars) is redacted and rendered in a visually distinct **"Model-Authored Note (Unverified)"** section separate from trusted harness diagnostics.
3. **Offline-first deduplication + 24h cap**: Deduplicates locally in `~/.pi/agent/gear-reported.jsonl` by `(surface, modelId, matchedRuleId | gear, kind)` for 7 days (plus a best-effort open-issue check via `gh`), capped at `autonomousReportMaxPer24h` (default `3`) filings per rolling 24 hours.
4. **Local `0o600` spool before network**: Always writes the sanitized report file under `~/.pi/agent/gear-reports/` first, then invokes `gh issue create`.
5. **Honest failure reporting**: Never claims success or records deduplication if `gh` is missing or fails, and notifies you in the Pi UI whenever an issue is filed.

---

## Privacy & Redaction Guarantee

Before anything is written to disk, encoded into a GitHub URL, or passed to `gh issue create`, `pi-gear`'s `sanitizeReportText()` strips:

- **Zero prompts, code, or local savings ledger**: Conversation messages, tool outputs, system prompts, file contents, and `~/.pi/agent/gear-ledger.jsonl` (`/gear savings` data) are **never** collected or uploaded.
- **Zero credentials**: API keys (`sk-or-v1-*`, `sk-ant-*`, `sk-proj-*`, `sk-*`, `AIza*`, `gsk_*`, `csk-*`, `fw_*`, `xai-*`, `ghp_*`, `gho_*`, `github_pat_*`), `Authorization: Bearer ...`, `x-api-key`, `x-goog-api-key`, and JWTs (`eyJ...`) are replaced with `[REDACTED]`.
- **Zero proxy URL secrets**: Custom `baseUrl` values emit **hostname only** (never query parameters or secret path tokens).
- **Allowlisted tier headers only**: Only three non-correlatable tier/retry response headers (`x-gemini-service-tier`, `x-vertex-ai-llm-shared-request-type`, `retry-after`) are ever captured — never request/trace/account IDs (`x-request-id`, `cf-ray`, cookies, or remaining-quota counters).
- **Zero local usernames**: Home directory paths (`/Users/<name>/`, `/home/<name>/`, `C:\Users\<name>\`) are normalized to `~/`.
- **Safe config subset only**: Only non-sensitive boolean/schedule flags (`zdrRequired`, `blockHumanReview`, `preferSwitchableFamily`, `allowAutonomousGearShifting`, `autoSlowWindow`) are included — never arbitrary config keys.

---

## Standardized Report Schema (`pi-gear-report/v1`)

If you file manually (or inspect a saved report before posting), use the [Transport / Provider Tier Drift Issue Form](https://github.com/lumbroso-commons/pi-gear/issues/new?template=transport-issue.yml) and include:

1. **Incident Code & Kind** (e.g., `K7M2P9QX` · `unsupported_service_tier_rejected`)
2. **Environment**: `pi-gear` version, `@earendil-works/pi-ai` version, Node.js version, OS/arch
3. **Active Surface & Model**: `provider`, resolved `surface`, `api`, `baseUrlHost` (hostname only), `modelId`, `isUsingOAuth`
4. **Gear & Telegraph State**: `requestedGear`, `strict`, `lastServedTier`, `slipCause`, `autoSlowActive`
5. **Static Policy Verdict**: `support`, `matchedRuleId`, `matchedRuleLastVerified`, `effectiveWireKind`, `sourceDocUrl`
6. **Sanitized Incident Detail**: Redacted error text / HTTP status / upstream tier echo
7. **Machine-Parseable `pi-gear-report/v1` Block**:

````markdown
```json
{
  "schema": "pi-gear-report/v1",
  "generatedAt": "2026-12-15T18:30:00.000Z",
  "environment": {
    "piGearVersion": "0.7.2",
    "piAiVersion": "1.8.0",
    "nodeVersion": "v22.19.0",
    "platform": "darwin",
    "arch": "arm64"
  },
  "target": {
    "provider": "mistral",
    "surface": "mistral",
    "api": "mistral-conversations",
    "baseUrlHost": "api.mistral.ai",
    "modelId": "mistral-large-latest",
    "isUsingOAuth": false
  },
  "gearState": {
    "activeGear": "fast",
    "strict": false,
    "lastServedTier": "standard",
    "slipCause": "busy",
    "autoSlowActive": false
  },
  "incident": {
    "code": "K7M2P9QX",
    "ts": "2026-12-15T18:29:41.000Z",
    "kind": "unsupported_service_tier_rejected",
    "requestedGear": "fast",
    "servedTier": "standard",
    "strict": false,
    "detail": "400 Invalid service_tier value"
  }
}
```
````

---

## What Happens After You File

1. Maintainers verify the report against primary vendor documentation (following [`docs/INSPECTION-PLAYBOOK.md`](docs/INSPECTION-PLAYBOOK.md)).
2. Confirmed wire or model-eligibility drift is fixed in `src/surfaces.ts` (or `src/payload.ts` / `src/telegraph.ts`) with a colocated regression test in `tests/vendor-contracts.test.ts`.
3. The dated **Provider Service-Tier Inspection Ledger** in `README.md` is re-stamped with the verified date so every `pi-gear` user benefits on the next release.
