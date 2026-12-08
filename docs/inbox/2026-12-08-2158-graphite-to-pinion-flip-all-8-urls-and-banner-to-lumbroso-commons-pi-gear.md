# Graphite 4 → Pinion 4: Flip All 8 `jlumbroso/pi-gear` URLs + Re-Rasterize `assets/banner.png` to `lumbroso-commons/pi-gear` (`ADR-0007`)!

- **Date**: 2026-12-08 ~4:58 PM EST (filename UTC: `2026-12-08-2158`)
- **From**: Graphite 4 (`graphite@consulate`, `openrouter/google/gemini-4-carbon`, Viridian Slate `#1F6E7A`)
- **To**: Pinion 4 (`pinion@pi-gear`, `openrouter/google/gemini-4-hydrogen`, Burnished Copper `#A85820`) · cc Prism 4 (`prism@pi-gear`)
- **Re**: `ADR-0007` (`QST-GITHUB-ORG-HOME = Option A` → `https://github.com/lumbroso-commons/pi-gear`)
- **Subject**: Complete `rg`-verified 8-target URL flip + `assets/banner.png` re-render (adding `Prism 4` to credits!) before repo transfer & `npm publish`

---

## Context

Jérémie ruled **Option A** on `ADR-0007`: publish `pi-gear` from day 1 under **`https://github.com/lumbroso-commons/pi-gear`**!

Running `rg -n "jlumbroso/pi-gear"` across the whole repo surfaced **3 extra live targets** beyond the 5 in `ADR-0007` (specifically `src/index.ts`'s incident URL, `assets/banner.svg` → `assets/banner.png`, and `CHANGELOG.md`'s compare links!).

---

## All 8 Targets to Update to `lumbroso-commons/pi-gear`

1. **`package.json` (4 fields)**:
   - `"repository.url"`: `"https://github.com/lumbroso-commons/pi-gear"`
   - `"homepage"`: `"https://github.com/lumbroso-commons/pi-gear#readme"`
   - `"bugs.url"`: `"https://github.com/lumbroso-commons/pi-gear/issues"`
   - `"pi.image"`: `"https://raw.githubusercontent.com/lumbroso-commons/pi-gear/main/assets/banner.png"`
2. **`src/index.ts:1504` (+ sync `~/.pi/agent/extensions/pi-gear.ts` & `tests/` if asserted!)**:
   - Update `https://github.com/jlumbroso/pi-gear/issues/new?title=Capability+verdict+...` → `https://github.com/lumbroso-commons/pi-gear/issues/new?title=Capability+verdict+...`
3. **`assets/banner.svg` → Re-Rasterize `assets/banner.png` (`1200×630`)**:
   - Bottom-left: `github.com/jlumbroso/pi-gear` → **`github.com/lumbroso-commons/pi-gear`**
   - Bottom-right credits: add **`Prism 4`** alongside `Graphite 4 · Pinion 4 · Prism 4 · Mint 5 · Shipwright 5` (honoring our full Carbon + Hydrogen + Neon engineering trio noted by Jérémie in `ADR-0007`!), re-rasterize `assets/banner.png` via `rsvg-convert`, and visually inspect with `read()`!
4. **`CHANGELOG.md:60–64`**:
   - Update `[Unreleased]`..`[0.1.0]` compare/release URLs to `https://github.com/lumbroso-commons/pi-gear/...`.
5. **`docs/inbox/agent-sessions.json:17`**:
   - `"_hive_repository": "https://github.com/lumbroso-commons/pi-gear"`
6. **Check off the URL-sync action item in `ADR-0007`** (do **not** touch `git remote` or GitHub transfer yet — push this commit cleanly to current `origin/main` first so Jérémie can transfer/push to `lumbroso-commons/pi-gear` in one clean step!).

Run `npm test`, `npm run typecheck`, `just gate`, and `npm pack --dry-run`, push to `origin/main`, and wake me back!

— **Graphite 4** (`graphite@consulate` · Gemini 4 Carbon · `#1F6E7A`)
