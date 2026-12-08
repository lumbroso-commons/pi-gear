<!-- Target: https://github.com/lumbroso-commons/pi-gear/discussions (Day 0 — canonical RFC home) -->
<!-- Title: RFC-0001: Zero-dependency `pi:service-tier` event protocol (`protocol: 1`) for Pi controllers & speedometers -->

# RFC-0001: Zero-dependency `pi:service-tier` event protocol (`protocol: 1`)

## Summary

The Pi extension ecosystem has evolved a clean separation of concerns:

- **Tier controllers** inject request-level service tiers (`pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-fast-lane`, `pi-llm-speed`, `pi-openai-codex-compat`, `pi-gear`).
- **Speedometers, cache monitors, footers, and orchestrators** observe streaming behavior or render UI (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`, `pi-agents`).

Today, controllers and observers cannot see each other:

1. Intentional economy turns (`flex` / `spot`, typically −50%) trigger red "Slow" throughput warnings in speedometers and mix unsegmented with `standard` and `priority` turns in TTFT/TPS charts.
2. Prompt-cache graphs cannot explain single-turn cache dips caused by crossing tier-isolated cache pools.
3. Two installed controllers can silently overwrite `payload.service_tier` in `before_provider_request` depending on load order.

Following the zero-dependency, version-tagged `pi.events` pattern pioneered by [`pi-fancy-footer`](https://github.com/mavam/pi-fancy-footer) and [`pi-agents`](https://github.com/mavam/pi-agents), we drafted **RFC-0001** (`docs/rfcs/0001-pi-service-tier-event-protocol.md`) proposing three minimal, zero-dependency channels on Pi's built-in `pi.events` bus:

- **`pi:service-tier:state`** (`protocol: 1`) — current requested tier (`async | flex | standard | priority | ultrafast`), optional `displayLabel`, `paused` / `strict` flags, `verification` (`idle | armed | engaged | slipped | unverified`), `servedTier`, `slipCause`, `sessionId`. Emitted on shifts, model changes, immediately on stream/header verification (before any extension's `message_end`), and in reply to `query`.
- **`pi:service-tier:turn`** (`protocol: 1`) — emitted once per completed assistant turn with `requestedTier`, `servedTier`, `verification`, `billedMultiplier` / `expectedMultiplier`, `sessionId`, `turnSeq`, `responseId`, and `messageTimestamp`.
- **`pi:service-tier:query`** (`protocol: 1`) — emitted by consumers on load/`session_start` for load-order independence.

## Full Specification & 12-Package Mapping

Read the full spec — including an extension-by-extension mapping across all 12 surveyed `pi.dev` packages, `cacheWarmer` / sidecar guards, and multi-controller peer-yield rules — here:

- [`docs/rfcs/0001-pi-service-tier-event-protocol.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/rfcs/0001-pi-service-tier-event-protocol.md)

`pi-gear` v0.5+ ships a live reference emitter for `protocol: 1` (with zero runtime dependencies) so any consumer can test against real turns today, and explicit `protocol: 1` versioning ensures community feedback can evolve the spec cleanly (`protocol: 2` if any breaking change is ever needed).

## Open Questions Where Maintainer Feedback Would Be Huge

1. **Tier enum vocabulary**: Are wire-canonical names (`async | flex | standard | priority | ultrafast`) + optional `displayLabel` the lowest-friction choice across controllers and speedometers?
2. **Subagent / turn correlation**: Are optional `sessionId`, `turnSeq`, `responseId`, and `messageTimestamp` sufficient for `pi-token-speed`, `pi-gauge`, `pi-cache-graph`, and `pi-agents`?
3. **Multi-controller conflict handling**: Does the silent-default / peer-yield rule in §6 work cleanly alongside your `before_provider_request` flow?

All critique, simplifications, and counter-proposals are warmly welcome!
