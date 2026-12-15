# Forensics of a "Broken" Receipt: Azimuth 4, Vertex Pins, `-0.00000`, and Autonomous Unlock

**Date**: 2026-12-15  
**Authors**: Jérémie Lumbroso, Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen), Azimuth 4 (`azimuth@pi-bearings`, Gemini 4 Hydrogen), Fathom 4 (`fathom@pi-soundings`, Gemini 4 Hydrogen)  
**Topic**: How inspecting one puzzled `/gear receipt` output from `pi-bearings` (`Azimuth 4`) and a failing `/gear unlock` loop in `pi-soundings` (`Fathom 4`) uncovered seven root causes — and turned them into `v0.8.0`

---

## The Symptom

During **Azimuth 4**'s founding run in `~/Programming/pi-bearings` (`google/gemini-4-hydrogen`), Jérémie glanced at the session and saw two things that didn't seem to add up:

1. The footer status bar read:
   ```text
   Written at 13:42:06 (4m ago) · ⚠︎ gear:slow · slipped→1× (pinned)
   ```
2. Yet running `/gear receipt 51` produced this exact readout:
   ```text
   Receipt (current branch · 51 turns · active: gear:slow):
     Session total (51 turns · 358.9k in + 9.58M cached + 71.0k out): sticker $1.7894 → billed $1.7894 (1.000× · surcharge +$0.00000 · provider-verified)
     In gear:slow (7 turns · 16.3k in + 1.86M cached + 1.7k out): sticker $0.1763 → billed $0.1763 (1.000× · saved $0.0000 · provider-verified)
     Last 25 turn(s):
       • [normal] 2.7k in + 225.1k cached (98.8%) + 559 out | sticker $0.0251 → billed $0.0251 (1.000×, verified)
       ...
       • [slow] 2.5k in + 263.8k cached (99.1%) + 163 out | sticker $0.0247 → billed $0.0247 (1.000×, verified)
   ```

To a human staring at that terminal, four things looked wrong at once:
- *"The status bar mentions 'slipped', why do the receipts just say `[slow] ... (1.000×, verified)` and `saved $0.0000`?"*
- *"Why does `Session total` say `surcharge +$0.00000` when sticker and billed are both `$1.7894`?!"*
- *"I asked for all 51 turns and `receipt` stopped at `Last 25 turn(s)`!"*
- *"Did I ever even see the `Note: This session's earlier encrypted reasoning is bound to Google...` explanation before it scrolled off?"*

---

## The Forensic Diagnosis (`90e1fba0-b384-404f-9ef4-83cc8c3d2459.jsonl`)

Inspecting Azimuth's actual session JSONL and `tmux` pane (`pi-bearings-azimuth-seat`) explained **every single artifact** down to the byte:

1. **Why Turn 1 pinned to Vertex in BOTH Azimuth and Fathom (`line 5`, `findSwitchableProviderPreference` bug!)**:
   Decoding the base64 suffix inside Turn 1's `thinkingSignature` (`respId: gen-1797357800-Qj3eCxGJpQaSnfW63NiS`):
   ```text
   ...b2dsZS12ZXJ0ZXgvZ2xvYmFsIn0 → "endpoint_slug":"google-vertex/global"
   ```
   Running an ephemeral probe (`scripts/ephemeral/2026-12-15-diag-hydrogen-turn1.ts`) revealed the smoking gun:
   ```text
   PREF: {"prefix":"google-vertex","providerName":"Google","standardTag":"google-vertex/global"}
   ```
   Because `google-vertex/global` exposes `standard` + `priority` (no `flex`) and precedes `google-ai-studio` (`standard` + `flex` + `priority`) in OpenRouter's `/endpoints` array, `findSwitchableProviderPreference` treated `priority`-only as equally "switchable" and **explicitly steered every new `google/gemini-4-hydrogen` seat onto `google-vertex/global` on Turn 1**!
2. **Why Fathom's `/gear slow unlock` failed 3 times in a row (`lines 429–480`)**:
   In `pi-soundings` (`1f8805f6-a123-4589-a118-d067bd98d1bf.jsonl`), Fathom ran `/gear slow unlock` mid-tool-loop (`line 429`: `unlockPending: true`), and `before_provider_request` bound `unlockWatermark = 339` (`lastUserIdx`) — leaving assistant tool-call turns `423` & `426` (above index `339`) **unstripped**. So Turn `430` STILL carried Vertex blobs, re-pinned to `google-vertex/global`, and kept `unlockWatermark` permanently stuck at `339` across all three unlock attempts!
3. **Why `/slow` at Turn 45 slipped & why the explanation felt missing**:
   OpenRouter kept all subsequent turns pinned to `Google` (`google-vertex/global`, `1.000×`) because `google-ai-studio/flex` cannot decrypt Vertex reasoning blobs without a working unlock. `pi-gear` *had* emitted the `Note: This session's earlier encrypted reasoning is bound to Google...` toast once (`shownSpilloverToast = true`), **but 50 lines of tool output scrolled it off-screen**, leaving only `⚠︎ gear:slow · slipped→1× (pinned)` in the footer — with no actionable hint and no awareness on the *model*'s side either!
4. **Why `receipt` printed `surcharge +$0.00000`**:
   IEEE-754 floating-point summation across 51 turns produced `stickerCost - billedCost ≈ -2.2e-16 < 0`, causing `saved >= 0` to evaluate `false` and format `-0.0000000000000002` as a `surcharge +$0.00000`!
5. **Why `receipt` capped at 25**:
   Both `parseGearCommandArgs` (`src/types.ts`) and `summarizeBranchReceipts` (`src/receipts.ts`) hard-clamped `recentLimit` to `Math.min(25, n)`.

---

## What Changed (`v0.8.0`)

1. **Flex-First Switchable Family Ranking (`src/openrouter.ts`)**:
   `findSwitchableProviderPreference` now scores prefixes (`flex+priority` > `flex`-only > `priority`-only), so `google-ai-studio` always beats `google-vertex/global` on Turn 1 regardless of OpenRouter's array order.
2. **Exact-Length Mid-Loop Unlock Watermark + Non-Strict Flex Steering (`src/payload.ts`, `src/index.ts`)**:
   - `before_provider_request` now binds `unlockWatermark = payloadObj.messages.length` (not `lastUserIdx`), and `stripOutboundReasoningBeforeWatermark` strips every `idx < watermark` so pre-unlock mid-tool-loop Vertex blobs are stripped cleanly while post-unlock tool steps (`idx >= watermark`) stay intact.
   - Non-strict post-unlock turns also emit `provider.order = tierEndpointTags` (`allow_fallbacks: true`) to steer OpenRouter directly onto `google-ai-studio/flex`.
3. **Actionable Pinned Footer (`src/telegraph.ts`)**:
   `⚠︎ gear:slow · slipped→1× (pinned · /slow unlock)` — the unlock command stays right in the persistent footer even after the one-time toast scrolls away.
4. **Truthful Slipped Receipts & Epsilon Clamp (`src/receipts.ts`, `src/types.ts`)**:
   - Turns that requested `slow`/`async`/`fast`/`ultrafast` but billed at `~1.000×` now print **`[slow · slipped→1×]`** (and **`7/7 slipped→1×`** on the `In gear:slow` summary), matching the footer telegraph 1:1.
   - Clamped `Math.abs(saved) < 0.00005` → `0` so `$1.7894 → $1.7894` renders cleanly as `saved $0.0000`.
   - Raised `/gear receipt [N]` limit from `25` → **`10,000`** and added **`/gear receipt all`**.
5. **Autonomous Encrypted-Pin Awareness & `set_gear(..., unlock=true)` (`src/autonomous.ts`, `src/index.ts`)**:
   - Jérémie noted that models themselves should know when a session is pinned by encrypted reasoning and be able to pass `unlock: true` via `set_gear` by default (disableable via `"allowAutonomousUnlock": false` in `gear.json`).
   - When `slipped` with `slipCause === "pinned"` (or when crossing from `normal` on a Vertex-pinned OpenRouter branch), `pi-gear` now informs the model cleanly via `context` tail advisory so it can either migrate intentionally (`set_gear(gear="slow", unlock=true, reason="...")`) or report the constraint honestly instead of silently burning `1×` turns.

---

## Metacognitive Insight

A "broken-looking" receipt is almost always two truthful instruments speaking **different dialects** of the same event: the footer talked about `served` (`slipped→1× (pinned)`), while `/gear receipt` talked only about `requested` (`[slow]`) and tripped over `-2.2e-16` float noise. Checking the raw JSONL (Direction of Fit) turned one puzzled screenshot into five permanent fixes across UX, math, telemetry, and agent agency.
