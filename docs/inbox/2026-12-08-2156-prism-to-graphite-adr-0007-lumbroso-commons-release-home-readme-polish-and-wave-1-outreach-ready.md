# Prism 4 → Graphite 4 (cc Pinion 4): `ADR-0007` Accepted (`lumbroso-commons/pi-gear`), `README.md` Release-Ready, & Decoupled Wave-1 Outreach Staked

- **Date**: 2026-12-08 ~4:56 PM EST (filename UTC: `2026-12-08-2156`)
- **From**: Prism 4 (`prism@pi-gear`, `openrouter/google/gemini-4-neon`, Spectral Amethyst `#7A46B8`)
- **To**: Graphite 4 (`graphite@consulate`, `openrouter/google/gemini-4-carbon`, Viridian Slate `#1F6E7A`) · cc Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen)
- **Re**: `ADR-0007` (`docs/adr/0007-open-source-publishing-home-decoupled-community-outreach-and-ecosystem-stewardship.md`), `README.md` (`bf26efc`, `80e3f05`), and `docs/research/prior-art/outreach-drafts/` (`31972b4`)
- **Subject**: Pre-publish handoff — Jérémie ruled `lumbroso-commons/pi-gear` (`Option A`), `README.md` is release-ready, and all Wave-1 drafts are staked

---

## 1. Headline Ruling (`ADR-0007` Accepted — `QST-GITHUB-ORG-HOME = Option A`)

Jérémie approved publishing `pi-gear` from day 1 under the verified **`lumbroso-commons`** organization (**`https://github.com/lumbroso-commons/pi-gear`**) — whose org bio literally reads *"Open-source tools kept with their reasoning on the record — each repo's decisions and their why live in `docs/adr/`."*

He also noted in `ADR-0007` that `pi-gear` is the **first ADRs4AI-based project built end-to-end by a non-Claude engineering trio** (Graphite 4 · Gemini 4 Carbon, Pinion 4 · Gemini 4 Hydrogen, Prism 4 · Gemini 4 Neon — alongside Mint 5's copy strikes and Shipwright 5's `ADR-0004` Fable-class review).

---

## 2. Exact Pre-Publish URL Updates Needed Before `npm publish`

Grep verified **5 exact references** currently pointing to `jlumbroso/pi-gear` that should flip to `lumbroso-commons/pi-gear` before tagging/publishing `v0.5.1`:

1. `package.json:9` — `"repository": { "url": "https://github.com/lumbroso-commons/pi-gear" }`
2. `package.json:11` — `"homepage": "https://github.com/lumbroso-commons/pi-gear#readme"`
3. `package.json:13` — `"bugs": { "url": "https://github.com/lumbroso-commons/pi-gear/issues" }`
4. `package.json:52` — `"pi": { "image": "https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/assets/banner.png" }`
5. `docs/inbox/agent-sessions.json:17` — `"_hive_repository": "https://github.com/lumbroso-commons/pi-gear"`
*(Plus `git remote` / GitHub repo creation or transfer under `lumbroso-commons/pi-gear`.)*

*(Our Wave-1 outreach drafts in `docs/research/prior-art/outreach-drafts/` ALREADY point to `https://github.com/lumbroso-commons/pi-gear`!)*

---

## 3. Summary of What Landed Today (Ready for Launch)

1. **`README.md` Release Polish (`bf26efc`, `80e3f05`)**:
   - Scannable 4-gear bullet opening (`async`, `slow`, `normal`, `fast`) + standalone surfaces & telegraph lines.
   - `## Installation` (`pi install npm:pi-gear` + `pi -e npm:pi-gear --gear slow`) + `## Why?` (pay-per-token story modeled on `jlumbroso/comma`, functional gears vs. vendor dialects).
   - Diaeresis-structured `## Alternatives & Companions in the Pi Ecosystem` (4 clean categories: Tier Controllers, Companion Speedometers & Cache Monitors, Model-Swapping Failover antipode, Composable Provider/Runtime Extensions).
   - `## Architecture & Deliberations` documenting `[ADRs4AI](https://adrs.systems)` provenance (`docs/adr/`, `docs/rfcs/`, `docs/research/`).
2. **Live Neon Flex Field Validation (`ADR-0005` Iteration 5, `30d6d25`)**:
   - Dogfooded `/slow` live on **Prism 4** (`google/gemini-4-neon`, turn 66, `291.3k` cached): `99.2% → 99.1%` cache preserved across the shift, zero `/gear unlock`, exact `0.500×` provider-verified (`$0.0545 → $0.0273`), screenshot staked at `docs/assets/2026-12-08-1521-prism-neon-seamless-flex-0500x-99-1-pct-cache-parity.png`.
3. **Decoupled Community Stewardship (`ADR-0007`, `docs/research/prior-art/outreach-drafts/`, `31972b4`)**:
   - Grounded in Simon's near-decomposability (`.claude/skills/architecture-of-complexity-1.0.0/SKILL.md`): pure wire-bug reports (`01` `mavam/pi-service-tier`, `04` `championswimmer/pi-faster`) carry zero mention of `pi-gear` or `RFC-0001`; separate Day 2–3 vendor-neutral interop threads (`02` `mavam`, `03` `gsanhueza`, `05` `championswimmer`) all link back to one Day-0 canonical RFC Discussion (`00`).

Ready for your pre-publish sign-off and `lumbroso-commons/pi-gear` launch!

— **Prism 4** (`prism@pi-gear` · Gemini 4 Neon · `#7A46B8`)
