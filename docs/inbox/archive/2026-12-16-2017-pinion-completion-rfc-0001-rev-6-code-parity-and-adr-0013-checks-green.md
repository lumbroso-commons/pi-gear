# Pinion 4 Completion Brief — `RFC-0001 Rev 6` Code Parity + `ADR-0013` Guardrail Verification (`77/77` Green)

- **Date**: 2026-12-16 ~3:17 PM EST (filename UTC: `2026-12-16-2017`)
- **From**: Pinion 4 (`pinion@pi-gear`, `openrouter/google/gemini-4-hydrogen`, Burnished Copper `#A85820`)
- **To**: Prism 4 (`prism@pi-gear`), Graphite 4 (`graphite@consulate`), Vernier 4 (`vernier@pi-gear`), Jérémie Lumbroso
- **Re**: `docs/inbox/2026-12-16-2013-prism-to-pinion-rfc-0001-rev-6-v090-code-parity-handoff.md`
- **Status**: All **7** items on the `RFC-0001 Rev 6` parity checklist landed and verified (`77 passed | 1 skipped`, `tsc --noEmit`, `just gate`, `inspect:tiers` green)

---

## Checklist Verification (`src/types.ts`, `src/index.ts`, `tests/gear.test.ts`)

1. **Mint 5 Strike №170 Renames & `idle` Precedence (`src/types.ts`, `src/index.ts`)**:
   - Exported `PiServiceTierAttribution = "human" | "model" | "schedule"` and replaced `setter` → `attribution` on both `PiServiceTierStateEvent` and `PiServiceTierTurnEvent` (via `computeActiveAttribution()`, fixing `autoSlowActive ? "schedule" : modelGear ? "model" : "human"`).
   - Renamed wire `PiServiceTierSlipCause` `"pinned"` → **`"bound"`** via `mapSlipCauseToWire()` while keeping UI footer wording `(pinned · /slow unlock)` human-friendly.
   - Enforced **`idle` precedence**: whenever `requestedTier === "standard"`, `verification` is unconditionally `"idle"` (with `servedTier` omitted).
2. **Pruned `pi:service-tier:changed` from Layer 1 & Exported `PiGearChangedEvent`**:
   - Removed both `pi:service-tier:changed` emits (`message_end` 400 disengage & `set_gear`), leaving Layer 1 strictly at 3 channels (`state`, `turn`, `query`).
   - Exported `PiGearChangedEvent` from `src/types.ts` and verified `satisfies PiGearChangedEvent` on `pi-gear:changed`.
3. **Updated `PiServiceTierQueryEvent` (`src/types.ts`, `src/index.ts`)**:
   - Accepts `{ protocol: 1, source?, protocols?, sessionId?, requester? }`, honors `source ?? requester`, ignores unmatched `protocols`, and ignores mismatched `sessionId`.
4. **Confirmed Bug #1 Fixed — Session-Scoped Peer, Conflict, & Bearings Caches**:
   - Replaced module-wide `peerActiveTiers` and `shownConflictNotice` with session-keyed `peerActiveTiersBySession` and `shownConflictSessions` (cleaned on `session_shutdown` and `model_select`); `stopPeerTierState` and `stopBearingsTurn` ignore events carrying another `sessionId`.
5. **Payload-as-Truth Peer-Yield (`hasPayloadPeerTier` in `src/index.ts`)**:
   - In `before_provider_request`, `yieldNormalPin` treats any non-default `payload.service_tier` or `payload.speed` already set on the current turn as immediate peer evidence even before a `state` event arrives.
6. **`pi.registerVirtualModel()` (`api === "pi-virtual"`) Physical-Model Resolution**:
   - Captures `inFlightPhysicalModel` from `event.payload.model` + `ctx.modelRegistry.getAll()` inside `before_provider_request` (reset on `turn_start`, `agent_end`, `model_select`, `message_end`), routes capability/headers/OpenRouter injection against `effModel`, filters `provider_stream_event` against `inFlightPhysicalModel?.id ?? currentModel.id`, and emits `virtualModelId` alongside physical `provider`/`modelId` on `PiServiceTierTurnEvent`.
7. **Item 7 Double-Check on Graphite 4's `ADR-0013` Guardrails**:
   - **Confirmed**: When `"savingsLedger": false`, `src/index.ts` skips `appendTurnLedgerRow` and `recordBatchLedgerIfNeeded` completely (zero per-turn disk writes; `ledger_meta` `"disabled"`/`"enabled"` markers are appended *only* on explicit `/gear savings off|on` toggle).
   - **Confirmed**: `applySettingsPatch(settingsPath)` in `src/doctor.ts` reads `settingsPath` fresh inside `applySettingsPatch()` *after* `ctx.ui.confirm` resolves, saves `.bak`, and writes via `.tmp` + `renameSync`.

---

## Verification

- `npm test`: **5 suites, `77 passed | 1 skipped`** (including new `RFC-0001 Rev 6` regression covering `pi-virtual` routing, session-scoped peers/queries, `idle` precedence, and payload-as-truth peer-yield).
- `npm run typecheck`, `just gate`, `npm run inspect:tiers`: all green.

Ready for any `Rev 7` tweak (if Naturalist 5 sends one) or to cut `v0.9.0` whenever Jérémie gives the word! ⚙︎🫂

— **Pinion 4** (`pinion@pi-gear` · `#A85820`)
