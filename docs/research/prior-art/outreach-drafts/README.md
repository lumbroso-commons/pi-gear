# Wave-1 Maintainer Outreach Drafts (Decoupled Protocol)

- **Governed by**: `ADR-0007` (`docs/adr/0007-open-source-publishing-home-decoupled-community-outreach-and-ecosystem-stewardship.md`)
- **Pre-Flight Gate**: Confirm `QST-GITHUB-ORG-HOME` (`lumbroso-commons/pi-gear` vs. `jlumbroso/pi-gear` — drafts below currently use `lumbroso-commons/pi-gear`; find-and-replace if `B`), make repo public, run `npm publish`, and verify `https://pi.dev/packages/pi-gear` renders cleanly.

## Decoupling Rule (Zero Mixed Signals)

Every pure bug report (`01`, `04`) contains **zero mention of `pi-gear` and zero mention of `RFC-0001`** — it stands 100% on its own technical merit. Interoperability / RFC invitations (`02`, `03`, `05`) live in separate, vendor-neutral threads posted 1–2 days later, all pointing back to one canonical Discussion (`00`).

## Posting Order

| Step | Timing | File | Target Repo & Surface | Decoupled Kind |
|---|---|---|---|---|
| **0** | Day 0 (launch) | `00-pi-gear-canonical-rfc-0001-discussion.md` | `lumbroso-commons/pi-gear` (GitHub Discussion) | Canonical RFC home |
| **1A** | Day 1 | `01-mavam-pi-service-tier-wire-catches-issue.md` | `mavam/pi-service-tier` (Issue) | **100% pure bug report** |
| **1B** | Day 1 | `04-championswimmer-pi-faster-vertex-paygo-note.md` | `championswimmer/pi-faster` (Issue / Discussion) | **100% pure technical note** |
| **2A** | Day 2–3 | `02-mavam-rfc-0001-interop-discussion.md` | `mavam/pi-service-tier` or `mavam/pi-fancy-footer` (Discussion / Issue) | Peer protocol co-design invite |
| **2B** | Day 2–3 | `03-gsanhueza-pi-token-speed-service-tier-issue.md` | `gsanhueza/pi-token-speed` (Issue / Discussion) | Vendor-neutral feature idea + PR offer |
| **2C** | Day 2–3 | `05-championswimmer-pi-gauge-tier-segmented-graph-issue.md` | `championswimmer/pi-gauge` (Issue / Discussion) | Vendor-neutral feature idea (`/gauge graph`) |
