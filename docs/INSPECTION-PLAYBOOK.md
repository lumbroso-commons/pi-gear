# Provider Service-Tier Inspection Playbook

This playbook keeps `pi-gear`'s **Provider Service-Tier Inspection Ledger** (at the bottom of `README.md`) and `src/surfaces.ts` **honest, reproducible, and receipt-backed**.

> **Golden Rule — Never Fake-Stamp a Date**
> `scripts/inspect-provider-tiers.mjs` deliberately **never** rewrites `lastVerified` or `Last Inspected` timestamps automatically. A `YYYY-MM-DD` stamp means a human or agent actually inspected that vendor's primary documentation (or live endpoint catalog) on that date and verified every claim against `src/surfaces.ts`.

---

## Monthly Refresh Cadence (Recommended: Every 30–45 Days, or on Major Model Launches)

### Step 1 — Run the Automated Pre-Flight & Live Canaries

```bash
npm run inspect:tiers -- --live
npm run test:live
```

What this checks immediately:
- **Coverage**: Every `SurfaceId` in `src/types.ts` has matching rules in `src/surfaces.ts` AND a row in `README.md`'s `## Provider Service-Tier Inspection Ledger`.
- **Staleness**: Flags any rule or README ledger row older than `--max-age-days` (default `45`).
- **Promotional windows**: Warns 30 days before any `validUntil` promo expiry (e.g. OpenAI GPT-6.2 Ultrafast `3× → 6×` on `2027-02-28`).
- **Date parity**: Fails if `README.md` claims a newer `Last Inspected` date than `src/surfaces.ts` (`lastVerified`).
- **Live OpenRouter catalog**: Checks live ZDR splits, `BAN FP4` presence (`fp4`/`mxfp4` priority endpoints), and flagship model `flex`/`priority`/`ultrafast` availability.
- **Doc link health**: Sends lightweight `HEAD`/`GET` requests to every `sourceDocUrl` in `src/surfaces.ts` (bot-gated `403`s warn for browser/search review; `404`/`410` fail).

### Step 2 — Six-Point Primary-Source Checklist (Per Surface)

For every surface due for refresh (or flagged by a model launch / user incident report), inspect the vendor's primary documentation URLs from `src/surfaces.ts` against these six axes:

1. **Wire request syntax**: Parameter name, nesting (`service_tier`, `speed`, `config.serviceTier`, `serviceTier.type`, custom headers, or `-fast` deployment alias), and exact accepted enum values (watch for renames like OpenAI `"priority"` → `"fast"` or dialect traps like Mistral `"auto"` vs. `"priority"`).
2. **Echo & fallback verification**: Exact response field/header (`service_tier`, `usage.service_tier`, `usage.speed`, `x-gemini-service-tier`, `usageMetadata.trafficType`) and whether capacity saturation spills over to `1×` or hard-errors (`400`/`429`/`498`).
3. **Model eligibility & exclusions**: Newly launched flagship checkpoints (e.g., `gpt-6.3-astra`), newly added `flex`/`priority` models, retired fast-mode models (e.g., Claude Opus 4.5–4.8), and Bedrock/Vertex cross-vendor exclusions (e.g., Bedrock Claude, Vertex Gemini 4 `flex`).
4. **Pricing multipliers & billing traps**: Verify whether `"flex"` or Batch actually discounts (`0.5×`, `0.8×`) or silently bills `1.0×` (Groq `flex`, Cerebras preview `flex`, Together AI chat Batch), and check `validUntil` promo deadlines.
5. **KV-cache pool isolation**: Check whether shifting gears invalidates `system` or `messages` prompt caches (e.g., Anthropic `speed: "fast"` ↔ standard, Azure Foundry Claude `-fast`) and whether cache discounts stack with tier/batch pricing.
6. **Auth, OAuth & ZDR constraints**: Verify OAuth / subscription quota behavior (`isUsingOAuth`), data-retention vs. ZDR incompatibilities (OpenRouter Batch 30d, Vertex Deferred `store: true` 7d, Gemini Dev 55d), and quantization flags (`fp4`/`mxfp4`/`nvfp4`/`int4`).

### Step 3 — Update Code, Regression Tests, Receipt, & Ledger

1. **Patch `src/surfaces.ts` (and `src/telegraph.ts` / `src/payload.ts` if wire shapes changed)** — update `lastVerified` **only** on rules you actually checked.
2. **Add regression tests in `tests/vendor-contracts.test.ts`** for every wire bug or model-regex catch (Third & Fourth Directives).
3. **Update `README.md`** (`## Provider Service-Tier Inspection Ledger`) — update `Last Inspected` **only** for rows actually verified in Step 2. Keep all README prose outside `## Credits & License` free of internal crew names.
4. **Archive the inspection receipt** at `docs/research/YYYY-MM-DD-provider-service-tier-inspection-ledger.md` with primary doc URLs, fetch dates, and catches.
5. **Run the full verification gate before committing**:

```bash
npm run typecheck && npm test && npm run inspect:tiers
```
