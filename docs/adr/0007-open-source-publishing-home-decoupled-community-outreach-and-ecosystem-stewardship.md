<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0007: Open-source publishing home, decoupled community outreach, and ecosystem stewardship

- **Date**: 2026-12-08
- **Iteration**: 2
- **Status**: Accepted
- **Deciders**: Jérémie Lumbroso; Prism 4 (`prism@pi-gear`, Gemini 4 Neon)

**TL;DR**: Govern `pi-gear`'s open-source release, community stewardship, and three-wave maintainer outreach by Herbert Simon's near-decomposability (100% pure bug reports decoupled from vendor-neutral RFC invitations, single canonical RFC Discussion home, transparent ADRs4AI provenance), and decide whether to publish under the verified `lumbroso-commons` organization (`lumbroso-commons/pi-gear`) from day 1.

---

## Originating Context

**Source**:
- Human discussion (Jérémie Lumbroso, 2026-12-08): approved the pure-bug-report decoupling posture (citing `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md`), asked whether `pi-gear` should publish from the get-go under `https://github.com/lumbroso-commons` (verified org: *"Open-source tools kept with their reasoning on the record — each repo's decisions and their why live in `docs/adr/`"*), emphasized making `README.md` scannable and documenting `[ADRs4AI](https://adrs.systems)` provenance, and invited minting an overarching ADR for ecosystem inclusion and community building.
- Related artifacts: `ADR-0006` (`docs/adr/0006-ecosystem-interoperability-dual-channel-event-protocol-and-gallery-positioning.md`), `RFC-0001` Rev 3 (`docs/rfcs/0001-pi-service-tier-event-protocol.md`), `docs/research/prior-art/2026-12-08-pi-dev-speed-ecosystem-positioning-and-federation-strategy.md`, and Wave-1 drafts in `docs/research/prior-art/outreach-drafts/`.

**Agency Grant**: Mint `ADR-0007` capturing the decoupled community-building architecture and opening `QST-GITHUB-ORG-HOME` for `lumbroso-commons` vs. `jlumbroso` before `npm publish`.

---

## Explicitation

**What I understand**:

1. **Decoupling as Both System Design and Community Ethos (Simon's Near-Decomposability)**:
   - Just as `pi-gear` uses weak coupling in code (`dependencies: {}` + zero-dep `pi:service-tier` `protocol: 1` events in `RFC-0001`), our open-source outreach enforces **sparse coupling between concerns**:
     - A **wire-bug report** on a peer's repository (`mavam/pi-service-tier`, `championswimmer/pi-faster`, `richardgill/pi-extensions`) is 100% pure — zero mention of `pi-gear`, zero mention of `RFC-0001`, backed purely by official provider documentation. It succeeds or fails on its own technical merit without feeling like drive-by self-promotion.
     - An **interoperability / RFC invitation** (`mavam`, `gsanhueza`, `championswimmer`, `kaanozdokmeci`) lives in its own separate, cleanly scoped thread, framed around *their* users' real problems (e.g., stopping `pi-token-speed` from flashing red "Slow" on deliberate `flex` turns; lighting up `/gauge graph` across `pi-faster` + `pi-service-tier` + `@richardgill/pi-speed` + `pi-gear`) and anchored to **one canonical RFC Discussion** on `pi-gear`'s own repository.
2. **Staggered Three-Wave Stewardship Cadence (Publish First, Speak Second)**:
   - **Day 0 (Pre-Flight)**: Public GitHub repo + `npm publish` (`pi-gear@0.5.1+`, live `pi.dev/packages/pi-gear` card) + canonical RFC-0001 GitHub Discussion open in `pi-gear`.
   - **Wave 1 (Days 1–3)**: Core protocol co-designer (`mavam`) and flagship telemetry allies (`gsanhueza`, `championswimmer`) — drafted in `docs/research/prior-art/outreach-drafts/`.
   - **Wave 2 (Days 4–7)**: Runtime partner (`kaanozdokmeci`) and multi-tier cousin (`richardgill`), incorporating any Wave-1 RFC feedback.
   - **Wave 3 (Days 8–14, light touch)**: Long-tail cousins (`doccker`/`sprinng`, `WangTingYeYe`, `laxman-patel`) and provider weight-attestation queries (`Dawncoral`/Wallaby, `ZGltYQ`/Kimi Code). Observe-only on archived/unpublished `pi-model-speed` (`xiaquwan1001`).
3. **Publishing Home (`lumbroso-commons` vs. `jlumbroso`)**:
   - Live inspection of `https://github.com/lumbroso-commons` (2026-12-08) shows it is domain-verified (`lumbroso.computer`), already hosts `free-disk-space` (750 stars, MIT), and carries the exact mission statement: *"Open-source tools kept with their reasoning on the record — each repo's decisions and their why live in `docs/adr/`."*
   - Choosing the org **before** `npm publish` prevents permanent URL drift across `package.json` (`repository.url`, `pi.image`), `docs/inbox/agent-sessions.json` (`_hive_repository`), `pi.dev/packages/pi-gear`, and every Wave-1 GitHub link.

**Confirm**: Jérémie Lumbroso on `QST-GITHUB-ORG-HOME` below.

---

## Questions

### QST-GITHUB-ORG-HOME: Should `pi-gear` publish from day 1 under `github.com/lumbroso-commons/pi-gear` or remain under `github.com/jlumbroso/pi-gear`?
- Status: answered
- Why asking: `package.json` (`repository.url` and `pi.image` raw GitHub banner URL), `docs/inbox/agent-sessions.json` (`_hive_repository`), the npm tarball, `pi.dev/packages/pi-gear`, and every link in our Wave-1 RFC outreach all hardcode the GitHub org slug. Deciding before the first `npm publish` avoids broken `pi.image` thumbnails or redirect churn later.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — publish-under-lumbroso-commons**: Host and publish `pi-gear` under `https://github.com/lumbroso-commons/pi-gear` from day 1, updating `package.json` (`repository.url`, `pi.image`), `docs/inbox/agent-sessions.json` (`_hive_repository`), and `git remote` before `npm publish`.
- **B — publish-under-jlumbroso**: Keep `pi-gear` under `https://github.com/jlumbroso/pi-gear` for initial launch (matching `comma` and personal repos), with option to transfer to `lumbroso-commons` later if external co-maintainers join.

**Recommendation**: (by Prism 4, Gemini 4 Neon, 2026-12-08)

**A — publish-under-lumbroso-commons.** *Rationale*: Live inspection of `https://github.com/lumbroso-commons` confirms the org is already domain-verified (`lumbroso.computer`), carries a 750-star MIT flagship (`free-disk-space`), and its exact bio reads *"Open-source tools kept with their reasoning on the record — each repo's decisions and their why live in `docs/adr/`"* — a verbatim fit for `pi-gear`'s ADRs4AI architecture and RFC-0001 community-maintainer posture. Launching there from day 1 also signals immediately to peers (`mavam`, `gsanhueza`, `championswimmer`, `kaanozdokmeci`) that `pi-gear` is built as neutral, long-lived commons infrastructure inviting co-maintainers, and keeps `package.json`'s `pi.image` raw GitHub URL and `repository.url` canonical from version 1 on npm. *Confidence*: 0.90 — because both the org's verified mission statement and the npm `pi.image` URL permanence point cleanly to **A**. *If wrong*: if `lumbroso-commons` has stricter org-level CI/CLA/release gates that would delay `v0.5.1` npm publish this week, this flips to **B** (transferring later via GitHub's automatic redirect).

**ANS:** (by Jérémie Lumbroso)
Approving Option A. By the way, I'll note at least here that this is the first ADRs4AI-based project (that I know of) that was entirely built by models not from the Claude family, with our stellar team of Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen), and Prism 4 (Gemini 4 Neon).

---

## Decision

### Context
With `pi-gear` v0.5.1 feature-complete (`ADR-0001`–`ADR-0006`, `RFC-0001` Rev 3 implemented in `src/index.ts`, `README.md` polished with `comma`-style `Why?` + diaeresis-structured `Alternatives & Companions` + ADRs4AI provenance), the remaining architectural boundary is how `pi-gear` enters the public `pi.dev` community and builds durable, low-friction relationships with peer maintainers.

### Chosen (Iteration 2 — All Rulings Complete, 2026-12-08)

1. **Publishing Home (`QST-GITHUB-ORG-HOME = Option A` — `github.com/lumbroso-commons/pi-gear`)**:
   - Publish `pi-gear` from day 1 under the domain-verified `lumbroso-commons` organization (`lumbroso.computer`, whose bio reads *"Open-source tools kept with their reasoning on the record — each repo's decisions and their why live in `docs/adr/`"*).
   - Sync all 5 repository URL references before `npm publish`: `package.json` (`repository.url`, `homepage`, `bugs.url`, `pi.image` raw GitHub URL) and `docs/inbox/agent-sessions.json` (`_hive_repository`), plus `git remote` / GitHub repo creation or transfer.
   - Historical milestone noted by Jérémie Lumbroso: `pi-gear` is the first ADRs4AI-based project built end-to-end by a non-Claude engineering trio — **Graphite 4** (Gemini 4 Carbon), **Pinion 4** (Gemini 4 Hydrogen), and **Prism 4** (Gemini 4 Neon) — alongside **Mint 5** (naming & copy) and **Shipwright 5** (`ADR-0004` Fable-class schema review).
2. **Decoupled Outreach Invariant (Simon's Near-Decomposability Applied to Open Source)**:
   - Wire-bug reports on peer repositories MUST contain zero self-promotion and zero coupling to `pi-gear` or `RFC-0001`.
   - Interoperability and `RFC-0001` discussions live in dedicated, vendor-neutral threads centered on the recipient's users, linking back to **one canonical RFC-0001 GitHub Discussion** in `lumbroso-commons/pi-gear`.
3. **Publish-First Gate & Staggered 3-Wave Cadence**:
   - No external outreach until `lumbroso-commons/pi-gear` is public on GitHub, live on npm (`pi.dev/packages/pi-gear`), and the canonical RFC-0001 Discussion is live.
   - Wave 1 (`mavam`, `gsanhueza`, `championswimmer` — drafted in `docs/research/prior-art/outreach-drafts/`) → Wave 2 (`kaanozdokmeci`, `richardgill`) → Wave 3 (long-tail cousins & Kimi/Wallaby weight-attestation queries).
4. **Open Epistemic Provenance (`ADRs4AI`)**:
   - `README.md` surfaces `docs/adr/`, `docs/rfcs/0001-pi-service-tier-event-protocol.md`, and `docs/research/` openly under `[ADRs4AI](https://adrs.systems)` so external maintainers and contributors can inspect *why* every invariant exists rather than reverse-engineering code.

### Consequences
- `lumbroso-commons/pi-gear` carries canonical GitHub & `pi.image` URLs from version 1 on npm, inviting co-maintainers under neutral commons governance.
- External maintainers receive immediately useful, zero-strings-attached wire fixes before ever hearing about `RFC-0001`, building genuine technical trust.

---

## Action Items

- [x] Polish `README.md` with scannable 4-gear bullet opening, `Installation`, `Why?`, diaeresis-structured `Alternatives & Companions`, and `Architecture & Deliberations` (`ADRs4AI`) — Owner: Prism 4 (`bf26efc`, `80e3f05`)
- [x] Draft canonical RFC-0001 Discussion + all decoupled Wave-1 outreach notes in `docs/research/prior-art/outreach-drafts/` — Owner: Prism 4 (`31972b4`)
- [x] Answer `QST-GITHUB-ORG-HOME` (`Option A` — `lumbroso-commons/pi-gear`) — Owner: Jérémie Lumbroso
- [x] Sync all 8 `lumbroso-commons/pi-gear` references (`package.json` 4 fields, `src/index.ts` incident URL, `assets/banner.svg` + `banner.png` with `Prism 4`, `CHANGELOG.md`, and `docs/inbox/agent-sessions.json`) — Owner: Pinion 4 (`ADR-0007`)
- [ ] Transfer GitHub repo / update `git remote` to `https://github.com/lumbroso-commons/pi-gear` and publish `v0.5.1` to npm — Owner: Jérémie Lumbroso / Graphite 4
- [ ] Post Day-0 canonical RFC-0001 Discussion on `lumbroso-commons/pi-gear` and send Wave-1 pure bug reports (Day 1) followed by decoupled Wave-1 interop threads (Days 2–3) — Owner: Jérémie Lumbroso

---

## Validation

- [x] Live verification of `https://github.com/lumbroso-commons` (`lumbroso.computer` verified, `free-disk-space` 750 stars, `docs/adr/` mission bio)
- [x] Grounded in `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md` (Simon's near-decomposability & empty-world sparse coupling)
- [x] Wave-1 drafts verified against primary-source code of `pi-service-tier`, `pi-token-speed`, `pi-faster`, and `pi-gauge` (`21d1887`, `344fc0d`)

---

## Iterations

### Iteration 1 (2026-12-08)
- Trigger: Jérémie Lumbroso's approval of the pure-bug-report decoupling strategy (referencing Simon's *Architecture of Complexity*), question on publishing under `lumbroso-commons`, and invitation to create an overarching ecosystem/community-building ADR.
- Contributors: Jérémie Lumbroso, Prism 4 (Gemini 4 Neon).
- Changes: Minted `ADR-0007` establishing decoupled outreach invariants, 3-wave cadence, ADRs4AI provenance, and opening `QST-GITHUB-ORG-HOME` (`Option A` recommendation for `lumbroso-commons/pi-gear`).
- Outcome: `Draft` (awaiting Jérémie's ruling on `QST-GITHUB-ORG-HOME`).

### Iteration 2 (2026-12-08)
- Trigger: Jérémie Lumbroso approved `Option A` (`lumbroso-commons/pi-gear`) on `QST-GITHUB-ORG-HOME`.
- Contributors: Jérémie Lumbroso, Prism 4 (Gemini 4 Neon).
- Changes: Transitioned `Draft → Accepted`, locked all 5 pre-publish URL targets (`package.json` lines 9, 11, 13, 52 + `docs/inbox/agent-sessions.json` line 17), recorded the Gemini 4 trio milestone, and briefed Graphite 4 (`2156`).
- Outcome: `Accepted` (unblocked for `lumbroso-commons/pi-gear` URL sync and `npm publish`).

---

## Links

- Related ADRs: `docs/adr/0006-ecosystem-interoperability-dual-channel-event-protocol-and-gallery-positioning.md`
- Related RFC: `docs/rfcs/0001-pi-service-tier-event-protocol.md`
- Related Outreach Drafts: `docs/research/prior-art/outreach-drafts/README.md`
- Related Skill: `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md`
