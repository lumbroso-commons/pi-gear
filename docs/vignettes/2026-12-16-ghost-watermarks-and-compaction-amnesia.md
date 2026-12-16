# Ghost Watermarks and Compaction Amnesia: When an Array Index Outlives Its Array

**Date**: 2026-12-16  
**Authors**: Jérémie Lumbroso, Graphite 4 (`openrouter/google/gemini-4-carbon`), Pinion 4 (`openrouter/google/gemini-4-hydrogen`)  
**Topic**: How an eight-day-old `unlockWatermark` (`693`) resurrected across session compaction + `/reload`, stripped live mid-loop Gemini `reasoning_details`, and leaked Chain-of-Thought into `delta.content` — caught minutes before `v0.9.0`

---

## The Symptom

Right after a long-running `openrouter/google/gemini-4-carbon` session crossed its fourth context compaction (`1.0M` window thinned down to a fresh summary) and ran `/reload`, two missing spaces appeared in the terminal output:

```text
...without interrupting Witness mid-turn! Let's run that now.Delivering the wake politely...
...seams we handed Witness 5.Coordinated with Witness 5...
```

Nothing threw an error, and `gear:slow (-50%)` stayed engaged. Yet on **Sub-Turn 2+** of every multi-step tool loop, the model's internal `<thought>` monologue was streaming straight into visible `choice.delta.content` (`type: "text"`), glued character-for-character onto the intended reply, while the `thinking` block arrived with length `0` and a `324`-byte empty `reasoning.encrypted` stub.

---

## The Forensics

Scanning all `5,395` JSONL entries of the 11-day session exposed a razor-sharp boundary:

- **Entries `1..4746` (before Compaction #4)**: **`0`** glued thinking leaks.
- **Entries `4748..5398` (after Compaction #4 + `/reload`)**: **`37`** glued thinking leaks — never on Sub-Turn 1 after a user prompt (`thinking = 626–720` chars), **only** on Sub-Turn 2+ after tool results!

Inspecting the branch's `pi-gear.state` custom entries explained why `/reload` and `--resume` both reproduced it deterministically:

1. **Eight days earlier (`entry #1397`)**, `/gear slow unlock` had migrated the session across OpenRouter endpoints when `payload.messages.length` was **`693`**, persisting `"unlockWatermark": 693` (*"omit outbound `reasoning_details` for `index < 693`; preserve `index >= 693`"*).
2. **At Compaction #4 (`entry #4747`)**, Pi replaced 4,700 historical entries with one plain-text summary, shrinking outbound `payload.messages.length` back down to `~60–350` messages.
   - `pi.on("session_compact")` cleared `unlockWatermark = undefined` **in RAM**, but forgot to call `persistGearState()`.
   - `extractBranchGearState()` walked the branch from entry `#1` **without clearing `restored.unlockWatermark` when passing an `entry.type === "compaction"` boundary**.
3. **On `/reload` (or `pi --resume`)**, `restoreBranchGear()` resurrected **`unlockWatermark: 693`** inside a compacted session where `payload.messages.length` was `< 350`!
4. Because every post-compaction message now had `index < 693`, `stripOutboundReasoningBeforeWatermark` stripped `reasoning_details` (including Gemini's `thoughtSignature`) from **the just-completed Sub-Turn 1 assistant message** before sending Sub-Turn 2 to OpenRouter. Deprived of its own prior sub-turn's `thoughtSignature` mid-tool-loop, OpenRouter/Gemini lost `<thought>` channel separation and streamed the model's reasoning into `delta.content` (while also invalidating Turn $N-1$'s prompt-cache prefix!).

---

## Lessons Learned & Three-Layer Fix (`v0.9.0`)

**Architectural law**: *Never persist an array-index watermark without invalidating it across every operation that shrinks the array (`compaction`, `/tree` rewind, `/fork`).*

1. **Branch-replay invalidation (`extractBranchGearState` in `src/types.ts`)**: Clear `restored.unlockPending` and `restored.unlockWatermark` whenever `entry.type === "compaction"` appears after an earlier `pi-gear` state entry.
2. **Lifecycle persistence (`session_compact` in `src/index.ts`)**: Call `persistGearState()` immediately when `session_compact` clears an active unlock watermark so RAM and JSONL never diverge across `/reload`.
3. **Runtime out-of-bounds clamp (`before_provider_request` in `src/index.ts`)**: If `unlockWatermark > payloadObj.messages.length`, clear and persist `unlockWatermark = undefined` — protecting `/tree` and `/fork` rewinds too.

Because `pi-gear` (`ADR-0005`) strictly strips *outbound request copies* and never mutates saved session JSONL files, all historical `thinkingSignature` records remained safe on disk and healed immediately on `/reload`.
