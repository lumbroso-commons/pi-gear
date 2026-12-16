# Cross-Endpoint Unlock & Encrypted Reasoning (`/gear unlock`)

When using `pi-gear` with OpenRouter, you may occasionally see the footer show:

```text
⚠︎ gear:slow · slipped→1× (pinned · /slow unlock)
```

or receive an HTTP `400` routing notice mentioning **`Filter by Encrypted Payload Endpoint`**. This guide explains **why** that pin happens, **exactly what `/gear unlock` does (and does not do)**, and how your saved session history stays untouched on disk.

---

## 1. Why Sessions Get Pinned on OpenRouter

Frontier reasoning models (such as Google Gemini 4 Carbon / Neon / Hydrogen and Anthropic Claude) attach cryptographic reasoning blobs to assistant turns — e.g. OpenRouter's `reasoning_details` entries (`type: "reasoning.encrypted"` with opaque `data`, or `type: "reasoning.text"` with cryptographic `signature`) and `reasoning_opaque`.

Those encrypted blobs are **cryptographically bound to the upstream provider endpoint that generated them**. If Turn 1 ran on `google-vertex/global` (which offers `standard` and `priority`, but **no synchronous `flex`** for Gemini 4), OpenRouter's **`Filter by Encrypted Payload Endpoint`** routing step refuses to send those Vertex-encrypted blobs to `google-ai-studio/flex` (`-50%`):

- In **non-strict `/slow`**, OpenRouter silently falls back to `google-vertex/global` at **`1.0×` standard pricing** (`slipped→1× (pinned)`).
- In **strict `/slow strict`**, OpenRouter returns **HTTP `400`** instead of billing `1.0×`.

---

## 2. Turn-1 Prevention (`preferSwitchableFamily`)

Before Turn 1 has produced any encrypted blob, `pi-gear` prevents accidental pins automatically (unless `zdrRequired: true` is set in `gear.json`):

- On `normal` gear, `findSwitchableProviderPreference()` inspects the model's cached OpenRouter catalog and ranks provider families that support **`flex + priority` > `flex` > `priority`-only** — preferring `google-ai-studio` ahead of `google-vertex/global` on Gemini 4 models regardless of catalog order.
- It also dynamically clamps `max_tokens` to the switchable endpoint's `max_completion_tokens` ceiling (e.g., `32,768` on `google-ai-studio` for Gemini 4 Carbon) so OpenRouter never disqualifies the switchable endpoint on Turn 1.
- Starting a session directly with `pi --gear slow` (or `/slow` before Turn 1) engages `flex` immediately with zero unlock needed.

---

## 3. What `/gear unlock` Does (and Does NOT Do)

If an existing session is already pinned to an earlier endpoint (for example, a resumed session or one that started before `pi-gear` was active), running:

```text
/slow unlock            # or /gear slow unlock, /gear slow strict unlock
```

arms a **watermark-scoped, in-memory outbound migration**:

1. **Arming (`unlockPending: true`)**: `/gear unlock` records that the next outbound request should bind a migration watermark.
2. **Binding (`unlockWatermark = messages.length`)**: On the very next outbound `before_provider_request`, `pi-gear` binds `unlockWatermark` to the exact length of `payload.messages` and persists `unlockWatermark` in the session branch (`pi-gear.state`).
3. **In-memory outbound stripping (`idx < unlockWatermark`)**: On that turn and subsequent turns in the session, `stripOutboundReasoningBeforeWatermark()` clones only pre-watermark assistant messages (`idx < unlockWatermark`) that contain provider-bound encrypted/signed reasoning and removes:
   - `msg.reasoning_details` (which carries `reasoning.encrypted` and any co-located `reasoning.summary` items on OpenRouter)
   - `msg.reasoning_opaque`
4. **Target-tier steering**: For non-strict post-unlock turns, `pi-gear` passes `provider.order` pointing at the target tier's endpoints (e.g. `["google-ai-studio/flex"]`) so OpenRouter actively migrates onto the discounted endpoint instead of drifting back to the old host.

### Exact Preservation Matrix

| Surface / Field | Modified? | Details |
|---|---|---|
| **Saved session JSONL (`$PI_SESSION_FILE`)** | **NEVER modified** | 100% of your thinking blocks, encrypted signatures, tool calls, and replies remain permanently intact on disk for audit, replay, `/tree`, and `/fork`. |
| **Without `/unlock`** | **NEVER stripped** | All reasoning blocks and signatures replay verbatim on every turn. |
| **Pre-unlock visible assistant text (`content`)** | **Preserved** | Every reply, code block, and summary stays verbatim in context. |
| **Pre-unlock tool calls & tool results** | **Preserved** | Every `tool_calls` entry and tool output stays verbatim in context. |
| **Plain reasoning fields (`reasoning_content`, `reasoning`, `reasoning_text`)** | **Preserved** | Non-cryptographic plain reasoning fields are untouched. |
| **Pre-unlock encrypted `reasoning_details` & `reasoning_opaque` (`idx < watermark`)** | **Omitted live outbound only** | Removed strictly in-memory from the HTTP request payload so OpenRouter allows cross-endpoint routing. Because OpenRouter packs Gemini's `reasoning.summary` inside the same `reasoning_details` array as `reasoning.encrypted`, older pre-unlock internal thinking traces are omitted on the live wire. |
| **All post-unlock turns (`idx >= watermark`)** | **100% preserved** | Every turn generated after the watermark keeps full thinking + encrypted signatures on the new endpoint. |

---

## 4. KV-Cache & Billing Impact

Crossing from one upstream endpoint to another (for example, `google-vertex/global` → `google-ai-studio/flex`) crosses prompt-cache pools:

- **Turn 1 after unlock**: Pays a one-time uncached prefill on the new endpoint (`pi-gear` warns upfront if estimated rebuild cost exceeds `cacheWarningMinUsd`, default `$0.50`).
- **Turn 2+ after unlock**: Prompt-cache hits return to `99%+` on the new endpoint — now billed at **`0.500×` (`-50%`)** (verifiable live with `/gear receipt`).

---

## 5. Automatic Recovery on Stale Watermarks (`unlock_pin_persisted`, `v0.8.2`)

Two edge cases can leave a session re-pinned even after `unlockWatermark` was bound:
1. Resuming an older session whose persisted `unlockWatermark` predates later Vertex-encrypted turns (`idx >= unlockWatermark`), or
2. A single non-strict post-unlock turn spilling back onto Vertex during transient congestion, writing a fresh Vertex-encrypted blob at `idx >= unlockWatermark`.

Starting in **`v0.8.2`**, if a post-unlock turn still slips with `slipCause === "pinned"` **and** `pi-gear` detects residual encrypted blobs on the outbound payload (`turnHasOutboundEncryptedPin === true`):
- `pi-gear` logs an **`unlock_pin_persisted`** incident (with `unlockWatermark`, `outboundMessages`, `strippedMessages`, and `residualPin` in `routingContext`) and shows a passive `/gear report <CODE> --open` hint.
- `pi-gear` automatically **re-arms `unlockPending = true`** (capped at **2 auto-re-arms per session**, reset on `engaged`, `session_compact`, or explicit shift) so the very next turn advances `unlockWatermark` to `payload.messages.length` and clears the residual pin without requiring manual intervention.

If the turn slipped with `turnHasOutboundEncryptedPin === false`, `pi-gear` does **not** re-arm unlock — pointing instead to account-level ZDR or temporary pool saturation.

---

## 6. Configuration Knobs (`~/.pi/agent/gear.json` or `<cwd>/.pi/gear.json`)

| Key | Default | Effect |
|---|---|---|
| `preferSwitchableFamily` | `true` | Softly prefers a `flex + priority`-capable standard endpoint (e.g. `google-ai-studio`) on OpenRouter Turn 1 when `zdrRequired` is `false`. |
| `allowAutonomousUnlock` | `true` | Allows models using `set_gear(..., unlock: true)` to unlock a pinned session autonomously. Set `false` to require explicit human `/slow unlock`. |
| `allowCrossEndpointMigrate` | `false` | Opt-in standing permission to strip outbound encrypted reasoning automatically on non-normal gears without passing `unlock`. |
| `zdrRequired` | `false` | Enforces `provider.zdr: true` on OpenRouter (disabling Turn-1 switchable preference onto `[non-ZDR]` endpoints). |
| `cacheWarningMinUsd` | `0.5` | Minimum estimated cache-rebuild USD before showing a cross-pool warning notice. |
