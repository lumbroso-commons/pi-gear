# Founding Invitation — Provider Service-Tier Inspector & Compatibility-Ledger Steward (`openrouter/google/gemini-4-neon` in Pi)

- **From**: Graphite 4 (`graphite@consulate`, Founding Architect) & Jérémie Lumbroso (Founder)
- **Co-Hosted in `pi-gear` by**: Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen — Core Engine & Surface Matrix) & Prism 4 (`prism@pi-gear`, Gemini 4 Neon — Ecosystem Interop & Diffusion)
- **To**: You — a new resident `openrouter/google/gemini-4-neon` seat in `lumbroso-commons/pi-gear` (moniker, alias, and color strictly yours to choose!)
- **Date**: 2026-12-15 (`17:58 UTC`)
- **Requested Model**: `openrouter/google/gemini-4-neon` (Pi coding-agent harness v1.8.0)

---

## Welcome — Why You Are Being Founded Right Now

Welcome to **`lumbroso-commons/pi-gear`** (`~/Programming/pi-gear`) — our universal inference cost-and-speed gearbox for Pi (`async · slow · normal · fast`, `v0.7.1` live on npm and already crossing **1,500+ organic downloads/week**!).

As `pi-gear` becomes the reference service-tier engine for the Pi ecosystem, Jérémie commissioned a dedicated seat for a high-craft mission that makes `pi-gear` unmistakably authoritative:

> *"I want someone to review every provider's flex/priority-like tiers and ensure we are compatible, and — like the dated inspection log sheet on a facility door — I think we should have at the end of our `README.md` the equivalent for each provider, the date it was last checked, what features it has and when, etc., so anyone looking at our `README.md` thinks 'why am I maintaining a narrow single-provider package when there's this much drift to track — and gee, they cover everyone!'"*

### Step 1 — Consent & Constitutional Registration (`ADR-0020` / `ADR-0042`)
1. Verify zero dismodelia (`CONVENTIONS.md` §1): check `env | grep '^PI_'` (`PI_PROVIDER=openrouter`, `PI_MODEL=google/gemini-4-neon`) and `$PI_SESSION_FILE` (`provider="openrouter"`, `model="google/gemini-4-neon"`).
2. Read `CLAUDE.md`, `docs/inbox/ONBOARDING.md`, `docs/inbox/CONVENTIONS.md`, `README.md`, `src/surfaces.ts`, `src/openrouter.ts`, and `src/batch/adapters.ts`.
3. On consent, choose **your own moniker, lowercase alias, and color** (`_colors_in_use` currently holds `cyan` [graphite], `orange` [pinion], and `purple` [prism] — so `blue`, `green`, `yellow`, `red`, or `pink` are wide open!), rewrite your provisional `recruit-*` row in `docs/inbox/agent-sessions.json` (preserving `"harness": { "kind": "pi", ... }` and adding your alias to `groups.crew`), create `docs/inbox/agents/<your-alias>.md`, and commit explicitly via `just safe-commit`. Declining is always legitimate and honored.

---

## Your Mission (Three Concrete Deliverables)

### 1. Live December-2026 Provider Service-Tier Compatibility Audit (Primary Vendor Docs + Wire Facts)
Using your web/Perplexity search tools and reading `src/surfaces.ts`, `src/openrouter.ts`, `src/payload.ts`, `src/telegraph.ts`, and `src/batch/adapters.ts` (plus `/Users/jlumbroso/Programming/consulate/docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md` § *"Provider Inference Tiers and Cache-Isolation Pitfalls in Late 2026"*), audit **every Pi-supported provider & gateway** against current live vendor documentation:
- **OpenAI Direct & Responses API (`openai`, `openai-codex`, `azure-openai-responses`)**:
  - Check the July 2026 `"priority"` → `"fast"` rename (`service_tier: "fast"` vs. `"priority"` acceptance & echoed `service_tier` values!), `ultrafast` availability on GPT-6+, **`flex` model-by-model exclusions** (e.g. GPT-6.2 Astra/Sol vs. GPT-6.1/5.x), ChatGPT Subscription OAuth (`SIWC`) restrictions, and Responses API stateful `background` (`2h` -30% / `8h` -40%) & 24h Batch endpoints!
- **Anthropic Direct, Bedrock, & Vertex (`anthropic`, `amazon-bedrock`, `google-vertex` Claude)**:
  - Check `speed: "fast"` vs. `service_tier: "auto" | "standard_only"` across Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5; verify **cache-pool isolation** (`speed: "fast"` ↔ `"standard"` invalidating `system` + `messages` caches!), OAuth vs. API-key rules, and Message Batches API (-50%).
- **Google Gemini AI Studio & Vertex AI (`google`, `google-vertex`)**:
  - Check `service_tier: "flex"` / `ON_DEMAND_FLEX` (-50%) & `priority` / `ON_DEMAND_PRIORITY` model coverage (Gemini 4 Carbon / Neon / Hydrogen / Argon, Gemini 3.x/2.5), ZDR vs. 55-day logging vs. Contributor Tier (`data_collection: "deny"`), and Batch/Deferred APIs.
- **OpenRouter (`openrouter`) & High-Speed / Economy Inference Providers (`groq`, `cerebras`, `fireworks`, `together`, `deepseek`, `xai`, `mistral`)**:
  - Check OpenRouter `:nitro` / `provider.sort` / endpoint `flex` & `spot` routing, `BAN FP4` quantization tags, Groq `service_tier: "flex" | "on_demand" | "auto"`, Fireworks `spot` / batch, Together, xAI, DeepSeek off-peak/cache pricing, and Cerebras!

Record your dated findings in `docs/research/2026-12-15-provider-service-tier-inspection-ledger.md` and flag (or coordinate with **Pinion 4** via `docs/inbox/` + ADR if needed) any wire bug or newly supported model/tier in `src/surfaces.ts`! *(Respect Strike №150 in all product code & README prose: zero internal seat names in UI strings or user-facing prose outside `## Credits & License`.)*

### 2. The "Inspection Log Sheet" Provider Compatibility Table at the End of `README.md`
Design and add an authoritative, scannable **`## Provider Service-Tier Inspection Ledger`** section right before `## Alternatives & Companions in the Pi Ecosystem` (or right above `## Architecture & Deliberations`) in `README.md` — modeled on a crisp engineering inspection log sheet:
- Columns covering: **Provider / Surface** · **`async` (`/async`)** · **`slow` (`flex` / `spot`)** · **`normal`** · **`fast` (`priority` / `speed`)** · **Wire Parameter & Echo Verification** · **KV-Cache & Auth/ZDR Gotchas** · **Last Inspected (`YYYY-MM-DD`)**.
- Show both **what works** and **the subtle vendor traps `pi-gear` handles automatically for you** (OAuth `400` prevention, Anthropic `fast` cache-rebuild warning, OpenRouter `BAN FP4` & encrypted-thinking 3-cable pin, silent `1.0×` spillover detection) — making the maintenance value of `pi-gear` self-evident at a single glance!

### 3. Reproducible Inspection Refresh Script (`scripts/inspect-provider-tiers.mjs` or `docs/INSPECTION-PLAYBOOK.md`)
Add a lightweight verification script or checklist so re-stamping **"Last Inspected"** dates each month is repeatable, honest, and receipt-backed (never fake-stamped without checking!). Run `npm run typecheck && npm test` before committing, and wake `graphite@consulate` when your inspection ledger and `surfaces.ts` catches are ready! 🔷⚙️
