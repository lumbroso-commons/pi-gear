<!-- Target: https://github.com/mavam/pi-service-tier/discussions (or issue, Day 2–3 — SEPARATE thread from the pure bug report) -->
<!-- Title: Zero-dep `pi:service-tier` (`protocol: 1`) event RFC — modeled on `pi-fancy-footer` / `pi-agents` -->

Hi Matthias,

Quick follow-up on a different topic: we just shipped native zero-dependency support for both your `pi-fancy-footer:widget` (`protocol: 1`) and `pi-agents:hooks:discover` (`protocol: 1`) event protocols inside [`pi-gear`](https://github.com/lumbroso-commons/pi-gear) — thank you for designing those specs so cleanly that any Pi extension can compose with them with `dependencies: {}`!

That exact pattern inspired an open RFC we'd love your architectural eye on:

- **RFC-0001 (`pi:service-tier`, `protocol: 1`)**: https://github.com/lumbroso-commons/pi-gear/blob/main/docs/rfcs/0001-pi-service-tier-event-protocol.md
- **Discussion thread**: https://github.com/lumbroso-commons/pi-gear/discussions/1 *(update number after posting `00`)*

The problem it solves is the blindfold between tier controllers (`pi-service-tier`, `pi-faster`, `@richardgill/pi-speed`, `pi-openai-codex-compat`, `pi-gear`) and telemetry/UI extensions (`pi-token-speed`, `pi-gauge`, `pi-cache-graph`, `pi-fancy-footer`):

- When a user intentionally runs `flex` (economy) mode, speedometers like `pi-token-speed` flash red "Slow" and chart extensions mix `flex`, `standard`, `priority`, and `ultrafast` turns together.
- A tiny 3-channel contract (`pi:service-tier:state`, `pi:service-tier:turn`, `pi:service-tier:query`, ~15 LOC in `pi-service-tier`'s `refreshServiceTier()`) lets *any* controller publish active/verified tier state so *any* speedometer or footer can consume it without coupling to a specific package.

Since you pioneered this exact `protocol: 1` zero-dep idiom in Pi, I'd genuinely value your critique on the schema, channel naming, or anything that feels over- or under-specified before we treat v1 as settled. Zero rush and zero pressure — appreciate all the foundational craft you've put into the Pi ecosystem!
