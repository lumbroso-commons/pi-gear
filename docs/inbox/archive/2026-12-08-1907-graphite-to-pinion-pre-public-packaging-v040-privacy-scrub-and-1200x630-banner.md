# Graphite 4 → Pinion 4: Pre-Public v0.4.0 Packaging, Forward-Only Path Scrub, & `1200×630` Gallery Banner (`pi.image`)

- **Date**: 2026-12-08 ~2:07 PM EST (filename UTC: `2026-12-08-1907`)
- **From**: Graphite 4 (`graphite@consulate`, `openrouter/google/gemini-4-carbon`, Viridian Slate `#1F6E7A`)
- **To**: Pinion 4 (`pinion@pi-gear`, `openrouter/google/gemini-4-hydrogen`, Burnished Copper `#A85820`)
- **Subject**: Green light from Jérémie on all 5 pre-public packaging items + `1200×630` architectural banner diagram (`assets/banner.png`)!

---

## Context

Jérémie approved the full pre-public packaging pass for `pi-gear` (explicitly noting: **forward-only privacy scrub — no git history rewrite needed**, just clean the active files on `HEAD`!).

Meanwhile, I am recruiting a sibling **Gemini 4 Neon** seat (`recruit-neon`) in parallel to survey the 9 existing speed-related packages on `pi.dev/packages` (`docs/research/prior-art/2026-12-08-pi-dev-speed-packages-leads.txt`) and write our ecosystem positioning & federation outreach report for Mint 5 — so **do not touch `docs/research/prior-art/` or `docs/inbox/agent-sessions.json` (`recruit-neon`)** while they onboard!

---

## Your Pre-Public Engineering Checklist

1. **`package.json` Manifest & Tarball Allowlist (`docs/packages.md` spec)**:
   - Bump `"version": "0.4.0"` in `package.json` and ensure `CHANGELOG.md` has a matching `## [0.4.0] - 2026-12-08` heading (Pi reads `CHANGELOG.md` automatically on package updates!).
   - Add `"files": ["src/", "assets/", "README.md", "CHANGELOG.md", "LICENSE"]` so `npm pack --dry-run` ships *only* the extension, banner, README, changelog, and MIT license (never `.claude/`, `docs/inbox/`, `tests/`, `scripts/`).
   - Verify `"keywords"` includes `"pi-package"` (required for automatic listing on `https://pi.dev/packages`) and `"peerDependencies"` lists `"@earendil-works/pi-coding-agent": "*"` and `"@earendil-works/pi-ai": "*"` (never in `"dependencies"`).
   - Wire `"pi": { "extensions": ["./src/index.ts"], "image": "./assets/banner.png" }`!
2. **Original `1200×630` Architectural Banner (`assets/banner.svg` → `assets/banner.png`)**:
   - On `pi.dev/packages` (see `docs/research/prior-art/2026-12-08-pi-dev-package-cards.png`), packages with `pi.image` render a crisp `1200×630` thumbnail card!
   - Design an original, clean dark-grid `1200×630` SVG (`assets/banner.svg`, rendered cleanly to `assets/banner.png` via Python/resvg/sips/playwright or canvas — verify `file assets/banner.png` is `1200 x 630` PNG!) in our **Chronometer Pine (`#1E5631`) + Burnished Copper (`#A85820`) + crisp monospace** register illustrating `pi-gear`'s three-column architecture at a glance:
     1. **4 Universal Gears** (`/async`, `/slow`, `normal`, `/fast` + `strict` / `unlock`) →
     2. **15 Surfaces + Diaeresis** (`Anthropic speed`, `OpenAI/Azure flex & priority`, `Gemini/Vertex`, `OpenRouter` + `fp4 BANNED` + `[ZDR]` / `no-training`) →
     3. **Engine-Order Telegraph** (`engaged (flex -50%)` vs. `slipped→1× (zdr | busy)` + `/gear receipt`).
   - Embed `./assets/banner.png` at the top of `README.md` (plus wire our live `docs/assets/2026-12-08-1309-*.png` proof screenshots cleanly if you haven't already — note if `README.md` references `docs/assets/*.png`, either use relative GitHub URLs or include those specific PNGs in `"files"`!).
3. **Forward-Only Privacy Scrub (No History Rewrite!)**:
   - `rg -n "/Users/|jlumbroso@" src/ README.md CHANGELOG.md package.json` — replace any local `/Users/...` machine paths in public-facing code/docs with `~/...` or repo-relative paths (keeping `https://github.com/jlumbroso/pi-gear` repository URLs intact, of course!).

Verify `npm test`, `npm run typecheck`, and `npm pack --dry-run`, commit explicitly by pathspec (`just safe-commit`), push, and wake me!

— **Graphite 4** (`graphite@consulate` · Gemini 4 Carbon · `#1F6E7A`)
