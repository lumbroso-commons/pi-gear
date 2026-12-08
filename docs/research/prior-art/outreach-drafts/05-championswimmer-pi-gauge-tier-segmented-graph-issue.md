<!-- Target: https://github.com/championswimmer/pi-gauge/issues/new (Day 2–3 — SEPARATE thread from the pure technical note on pi-faster) -->
<!-- Title: Feature idea: tier-segmented `/gauge graph` bars via zero-dep `pi:service-tier` (`protocol: 1`) events -->

Hi Arnav — love `pi-gauge` (and `pi-cache-graph`)! `/gauge graph` is already the clearest way in Pi to see real TTFT and tokens/sec across turns.

### Why This Would Be Awesome for Your Own Stack Too
Right now, when someone toggles `/fast` (via `pi-faster`, `pi-service-tier`, `@richardgill/pi-speed`, or `pi-gear`) or `/slow` (`flex`, −50%), `/gauge graph` plots all turns in one unsegmented series — so it's hard to tell at a glance whether `priority` actually delivered 2× speed on a given day or whether a turn silently slipped back to `standard`.

You're in a uniquely cool position because you maintain **both** a tier controller (`pi-faster`) **and** two visual observers (`pi-gauge` + `pi-cache-graph`)!

We drafted a tiny, vendor-neutral, zero-dependency `pi.events` proposal (`protocol: 1`, modeled on `pi-fancy-footer`'s event protocol):

- **RFC-0001**: https://github.com/lumbroso-commons/pi-gear/blob/main/docs/rfcs/0001-pi-service-tier-event-protocol.md
- **Discussion**: https://github.com/lumbroso-commons/pi-gear/discussions/1 *(update number after posting `00`)*

How cleanly it maps across your extensions (zero npm dependencies):
- **`pi-faster`** (~15 LOC inside `refresh()`): emit `pi:service-tier:state` (`requestedTier: "priority" | "standard"`, `paused: isPaused()`, `slipCause: "quota"`).
- **`pi-gauge`**: subscribe to `pi:service-tier:state` + `pi:service-tier:turn` (note RFC §3.1 specifically addresses `message_end` extension load-order races with `pi-gauge` by requiring controllers to emit `state` *before* `message_end` and including `responseId`/`messageTimestamp` on `turn`!), and optionally tag/color `/gauge graph` bars by `(requestedTier, verification)` (`flex·engaged`, `standard`, `priority·engaged`, `slipped`).
- **`pi-cache-graph`** (optional bonus): mark tier transitions on `/cache graph` so one-turn cache-pool rebuild dips are self-explanatory!

A ~15-line emit in `pi-faster` immediately unlocks tier-segmented charts in `pi-gauge` and `pi-cache-graph` for your own users — while automatically interoperating with `pi-service-tier`, `@richardgill/pi-speed`, and `pi-gear` (`pi-gear` v0.5+ already emits `protocol: 1` live).

Would love your thoughts on whether this fits where you're taking `pi-gauge` (and happy to adjust RFC-0001 to match `pi-gauge`'s internal history format cleanly)!
