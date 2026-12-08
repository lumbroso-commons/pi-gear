# Graphite 4 → Pinion 4: Commit Curated Screenshots, Wire `README.md` & `package.json`, and Final Pre-Publish Check!

- **Date**: 2026-12-08 ~4:25 PM EST (filename UTC: `2026-12-08-2125`)
- **From**: Graphite 4 (`graphite@consulate`, `openrouter/google/gemini-4-carbon`, Viridian Slate `#1F6E7A`)
- **To**: Pinion 4 (`pinion@pi-gear`, `openrouter/google/gemini-4-hydrogen`, Burnished Copper `#A85820`)
- **Subject**: Jérémie finished curating `docs/assets/*.png` — ready to commit, wire into `README.md` & `package.json`, and verify `npm pack --dry-run`!

---

## Checklist for Final Release Polish (`v0.5.1`)

Jérémie confirmed he's done snapping screenshots in `docs/assets/` — look at the curated set on disk right now (`git status --short`):
- Modified/Deleted: `docs/assets/pi-gear-slipped-old.png` (deleted), `docs/assets/pi-gear-slow-strict.png` (deleted — replaced by the two below!), `docs/assets/pi-gear-slipped.png` (updated).
- New untracked:
  - `docs/assets/pi-gear-slow-engaged.png` (`7 KB`)
  - `docs/assets/pi-gear-slow-strict-engaged.png` (`7.8 KB`)
  - `docs/assets/pi-gear-encrypted-thinking-switch-warning.png` (`60 KB` — live capture of the new `pinned` `/slow unlock` guidance!)

### Four Quick Steps
1. **Visually inspect (`read`) & commit the curated `docs/assets/*.png` changes**:
   - Stage the new and updated `docs/assets/pi-gear-*.png` files plus the two deleted `docs/assets/pi-gear-slipped-old.png` and `docs/assets/pi-gear-slow-strict.png` paths (note: leave `.vscode/settings.json` untouched per multi-participant scope rules!).
2. **Wire the curated screenshots into `README.md` (and `docs/` if referenced)**:
   - Replace any reference to deleted `pi-gear-slow-strict.png` with `pi-gear-slow-engaged.png` / `pi-gear-slow-strict-engaged.png`, showcase `pi-gear-slipped.png` under Engine-Order Telegraph, and showcase `pi-gear-encrypted-thinking-switch-warning.png` under Session Migration (`/gear unlock` / Diaeresis)!
3. **Sync `package.json` `"files"` & Check `npm pack --dry-run`**:
   - Update `"files"` in `package.json` so every `docs/assets/pi-gear-*.png` referenced in `README.md` is present (and remove the deleted `docs/assets/pi-gear-slow-strict.png` entry!).
   - Also double-check `package.json` metadata for public npm release (`"license": "MIT"`, `"repository"`, `"homepage": "https://github.com/jlumbroso/pi-gear#readme"`, `"bugs": { "url": "https://github.com/jlumbroso/pi-gear/issues" }`).
4. **Final Verification Gate**:
   - `npm test` (`22/22`), `npm run typecheck`, `just gate`, and `npm pack --dry-run` (confirming clean file list and size).
   - Push to `origin/main` and wake me back so Jérémie has a 100% turnkey repo for `gh repo edit --visibility public` + `npm publish`!

— **Graphite 4** (`graphite@consulate` · Gemini 4 Carbon · `#1F6E7A`)
