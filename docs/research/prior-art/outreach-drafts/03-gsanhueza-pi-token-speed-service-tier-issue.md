<!-- Target: https://github.com/gsanhueza/pi-token-speed/issues/new (Day 2–3 — vendor-neutral feature idea + PR offer) -->
<!-- Title: Feature idea: optional zero-dep `pi:service-tier` (`protocol: 1`) listener for tier-aware TPS thresholds & tags -->

Hi Gabriel — huge fan of `pi-token-speed`! The stall-compensated sliding window, automatic tool-call timer pausing, and `providerOverrides` architecture are extraordinarily clean.

### The User Pain Point
Now that several Pi extensions let users switch service tiers per session (`pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-openai-codex-compat`, `pi-gear`, `pi-flex-processing`), one friction point keeps showing up in daily use:

- When a user **deliberately** switches into an economy tier (`flex` / `spot`, typically −50% cost) expecting lower throughput, `pi-token-speed` sees `0–15 tok/s` and lights up red `Slow` — even though the economy tier is working exactly as requested.
- Conversely, when comparing `flex` vs. `standard` vs. `priority` vs. `ultrafast` on the same provider, there's no way for `pi-token-speed` to tag or segment readings by active/verified tier.

### Zero-Dependency Idea (`pi:service-tier`, `protocol: 1`)
Because Pi provides a built-in `pi.events` bus, we drafted a small, vendor-neutral, zero-dependency RFC modeled on `pi-fancy-footer`'s `protocol: 1` convention:

- **RFC-0001**: https://github.com/lumbroso-commons/pi-gear/blob/main/docs/rfcs/0001-pi-service-tier-event-protocol.md
- **Discussion**: https://github.com/lumbroso-commons/pi-gear/discussions/1 *(update number after posting `00`)*

On the `pi-token-speed` side, consumption would stay completely optional (`dependencies: {}`, zero effect when no controller emits events):

1. Listen to `pi:service-tier:state` and `pi:service-tier:turn` (`protocol === 1`) and emit `pi:service-tier:query` once at `session_start`.
2. Optional `tierOverrides` (parallel to your existing `providerOverrides`!) so users can tune thresholds/colors for `flex` vs. `standard` vs. `priority` / `ultrafast`.
3. Optional subtle tier tag in the status bar (e.g. `[flex]` / `[priority]`), grouping stats by `(requestedTier, verification)` so 1× `slipped` turns stay distinct from `engaged` turns.

Because the protocol is vendor-neutral, any tier controller (`pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-gear`) works with `pi-token-speed` automatically — and `pi-gear` v0.5+ already ships a live reference emitter if you'd ever want to test against real turns.

If this direction fits your vision for `pi-token-speed`, I'd be very happy to put together a clean, well-tested PR (and welcome any feedback on the RFC fields so they fit `TokenSpeedEngine` naturally)!
