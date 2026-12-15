<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0012: Near-Decomposable Provider Surface Registry (`src/surfaces/`), xAI `0.8×` Batch, and Kimi / GLM Surfaces

- **Date**: 2026-12-15
- **Iteration**: 2
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Vernier 4 (`vernier@pi-gear`, `openrouter/google/gemini-4-neon`)

**TL;DR**: Decompose `src/surfaces.ts` (~945-line monolith) into a Herbert Simon near-decomposable `src/surfaces/` hierarchy (co-located `SurfaceDescriptor` modules per vendor family + vendor-agnostic `engine.ts` + backwards-compatible `src/surfaces.ts` barrel), then add **Moonshot / Kimi** (`moonshotai`, `moonshotai-cn`, `kimi-coding`), **Z.ai / GLM** (`zai`, `zai-coding-cn`), and the **xAI Direct `/v1/batches` (`0.8×`)** adapter via stable, independently tested intermediate commits.

---

## Originating Context

**Source**: Follow-up audit and architectural direction from Jérémie Lumbroso (2026-12-15) after inspecting xAI/Grok, Moonshot/Kimi, and Z.ai/GLM:

> "Yes, to all, but how to do it in the well organized way per `.claude/skills/architecture-of-complexity-1.0.0/SKILL.md`."

**Problem (The Tempus Anti-Pattern)**:
Before this change, `src/surfaces.ts` fused four unrelated responsibilities into one ~945-line flat file:
1. A monolithic `if`-chain in `resolveSurfaceId()` mapping provider/API/URL strings across 16 vendors;
2. A flat `VERIFIED_SAME_CHECKPOINT_ALIASES` table separated from the surface rules that reference it;
3. A 550-line flat `SURFACE_GEAR_POLICIES` array interleaving OpenRouter, OpenAI, Azure, Anthropic, Bedrock, Google, Vertex, Groq, Cerebras, DeepSeek, Fireworks, xAI, Mistral, Together, and Cohere;
4. The vendor-agnostic rule evaluation kernel (`evaluateRuleEligibility`, `assessStaticGearCapability`, `resolveSameCheckpointDeploymentAlias`).

Meanwhile, `scripts/inspect-provider-tiers.mjs` duplicated a separate `README_TOKEN_TO_SURFACE` map, and `src/batch/spool.ts` assumed a flat `0.5×` discount across all batch surfaces (which would under-quote xAI's real `0.8×` [−20%] Batch rate!). Adding Kimi (`moonshotai` / `moonshotai-cn` / `kimi-coding`), GLM (`zai` / `zai-coding-cn`), and future Pi providers (`minimax`, `qwen`, etc.) directly onto that flat structure would steadily collapse decomposability.

---

## Explicitation

Applying Herbert Simon's five **Architecture of Complexity** principles:

1. **Hierarchical Decomposition (`src/surfaces/`)**:
   - **State (Vendor Modules)**: One cohesive module per vendor family (`src/surfaces/openrouter.ts`, `openai.ts`, `anthropic.ts`, `google.ts`, `xai.ts`, `moonshot.ts`, `zai.ts`, `secondary.ts`) exporting typed `SurfaceDescriptor` objects that co-locate:
     - `id: SurfaceId`
     - `match(provider, api, baseUrl): boolean` (routing rule lives *with* the surface, never in a distant `if`-chain)
     - `readmeTokens: string[]` (consumed directly by `scripts/inspect-provider-tiers.mjs` — zero duplicate lookup maps!)
     - `sameCheckpointAliases?: SameCheckpointAlias[]` (co-located with Azure Foundry, Moonshot, and Z.ai!)
     - `policies: SurfaceGearPolicy[]`
   - **Process (Vendor-Agnostic Kernel)**: `src/surfaces/engine.ts` contains ONLY pure evaluation machinery (`resolveSurfaceId`, `findSurfaceGearPolicy`, `evaluateRuleEligibility`, `assessStaticGearCapability`, `resolveSameCheckpointDeploymentAlias`, `formatUnsupportedGearMessage`). It imports zero vendor files.
   - **Composition Barrel**: `src/surfaces/index.ts` assembles `SURFACE_DESCRIPTORS`, `SURFACE_GEAR_POLICIES`, and `VERIFIED_SAME_CHECKPOINT_ALIASES`; `src/surfaces.ts` remains a thin re-export barrel so zero downstream imports break.
2. **Near-Decomposability & Empty World Hypothesis**: Adding or auditing a single vendor (e.g., `moonshot.ts` or `zai.ts`) requires loading ~60 lines, with zero coupling to any other vendor or to the policy engine.
3. **Stable Intermediate Forms (Hora's Watchmaker Discipline)**:
   - **Subassembly 1**: Mint `ADR-0012` (this record).
   - **Subassembly 2**: Pure zero-behavior-change refactor of existing 16 surfaces into `src/surfaces/` + full green gate.
   - **Subassembly 3**: Add `src/surfaces/moonshot.ts` (`moonshotai` / `moonshotai-cn` / `kimi-coding` with attested `-highspeed` aliases + `/v1/batches` policy), `src/surfaces/zai.ts` (`zai` / `zai-coding-cn` with attested `glm-5.2-highspeed`, `glm-5.3-highspeed`, and `glm-5.3-flash` → `glm-5.3-flashx` aliases + Coding Plan clock off-peak note), and `xai` `async` (`0.8×`, −20% on `grok-4.7`/`4.6`/`4.5`/`4.3`/`4.20-*`). Wire `scripts/inspect-provider-tiers.mjs` to `SURFACE_DESCRIPTORS`.
   - **Subassembly 4**: Add direct `xai` `/v1/batches` adapter in `src/batch/adapters.ts` + per-surface batch discount multiplier (`0.8×` for xAI vs. `0.5×` for Anthropic/OpenAI/Gemini/OpenRouter) in `src/batch/spool.ts` & `src/batch/service.ts` so upfront cold-batch USD estimates are truthful.
   - **Subassembly 5**: Update `README.md` Inspection Ledger (18 surfaces: OpenRouter + 17 direct surfaces) and `docs/research/2026-12-15-provider-service-tier-inspection-ledger.md`.

---

## Questions

### QST-NATIVE-MXFP4-ALLOWLIST: Should `BAN FP4` stay absolute across all OpenRouter endpoints, or exempt verified native first-party `mxfp4` weights (like Moonshot's own `moonshotai/mxfp4` & `moonshotai/highspeed` for Kimi K3.1 Pro)?
- Status: answered
- Why asking: Live OpenRouter catalog inspection on `2026-12-15` revealed that **`moonshotai/kimi-k3.1-pro`**'s own first-party endpoints (`moonshotai/mxfp4` and `moonshotai/highspeed` priority at `$4/$20`) report `quantization: "mxfp4"` because Kimi K3.1 Pro is natively served in MXFP4 by Moonshot itself (distinct from third-party post-hoc `fp4` requantizations of BF16/FP8 models like `parasail/fast` or `relace/prime`). Today, `pi-gear`'s blanket `BAN FP4` blocks Moonshot's own `moonshotai/highspeed` endpoint on OpenRouter, leaving only `alibaba/prime` (`q=unknown`, `$4.60/$23`) for `/fast`.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — Keep `BAN FP4` absolute (current behavior)**: Never allow `fp4`/`mxfp4`/`nvfp4`/`int4` on OpenRouter regardless of vendor; users wanting Kimi K3.1 Pro `highspeed` either use Moonshot Direct (`moonshotai` surface) or non-FP4 OpenRouter endpoints (`deepinfra/bf16`, `baseten/fp8`, `alibaba/prime`). Zero exceptions to maintain, zero risk of an allowlist masking true quantization degradation.
- **B — Attested native-MXFP4 first-party exception**: Allow `mxfp4` **only** when a model is explicitly listed in a small attested table (like `VERIFIED_SAME_CHECKPOINT_ALIASES`) proving the checkpoint's native first-party release weights are MXFP4 AND the OpenRouter endpoint belongs to the first-party model author (e.g., `moonshotai/mxfp4`, `moonshotai/highspeed` for `moonshotai/kimi-k3.1-pro`), while still banning third-party `fp4`/`mxfp4`/`nvfp4`/`int4` hosts.
- **C — Config opt-in (`allowNativeFirstPartyMxfp4: true`)**: Default to strict Option A (`false`), while letting users opt into Option B's attested first-party MXFP4 endpoints in `~/.pi/agent/gear.json`.

**Recommendation**: (by Vernier 4, `openrouter/google/gemini-4-neon`, 2026-12-15)
**A — Keep `BAN FP4` absolute (current behavior) until we verify Moonshot's official native weight precision spec.** *Rationale*: On `moonshotai/kimi-k3.1-pro`, `deepinfra/bf16` (`$1.90/$9.50`) and `baseten/fp8` (`$2.00/$10.00`) exist on OpenRouter right beside `moonshotai/mxfp4` (`$2.00/$10.00`), proving higher-precision BF16/FP8 checkpoints are live in the wild at equal or lower cost; granting an `mxfp4` carve-out without primary confirmation that `mxfp4` is lossless vs. BF16/FP8 risks diluting `pi-gear`'s cleanest fidelity invariant (`ADR-0004`). *Confidence*: Medium-high — because `deepinfra/bf16` and `baseten/fp8` are live right now at `<=` the `mxfp4` price. *If wrong*: If Moonshot's technical report confirms K3.1 Pro is natively QAT-trained in MXFP4 and BF16/FP8 are upcast artifacts (with zero fidelity gap vs. MXFP4), flip to Option B (or C) scoped strictly to first-party `moonshotai/*` endpoints.

**ANS:** (by Jérémie Lumbroso)
OK, Option A. (It would not make sense that a natively quantized model be banned because forced quantization is something we reject to models that are not so!)

---

## Decision

### Ratified Ruling on `QST-NATIVE-MXFP4-ALLOWLIST` (Iteration 2, 2026-12-15)
- **Option A ratified for now** (`BAN FP4` remains strict across OpenRouter endpoints today while higher-precision `deepinfra/bf16` and `baseten/fp8` endpoints exist at equal or lower cost), paired with the explicit governing principle: **`BAN FP4` rejects forced post-hoc quantization of non-4-bit models** — if primary technical documentation confirms a model is natively QAT-trained at MXFP4/INT4 (never a forced downgrade), a future attested first-party exemption is justified.

### Implemented Across Stable Subassemblies (Iteration 1)

1. **Subassembly 2 (`src/surfaces/` decomposition)**: Extracted `SurfaceDescriptor` contract, vendor modules (`openrouter.ts`, `openai.ts`, `anthropic.ts`, `google.ts`, `xai.ts`, `secondary.ts`), pure `engine.ts`, and `index.ts`, keeping `src/surfaces.ts` as a 100% backwards-compatible re-export barrel.
2. **Subassembly 3 (New Vendor Modules & xAI `async`)**: Added `src/surfaces/moonshot.ts` (`moonshotai` covering `moonshotai`, `moonshotai-cn`, `kimi-coding`), `src/surfaces/zai.ts` (`zai` covering `zai`, `zai-coding-cn`), and `xai` `async` (`0.8×` on `grok-4.7`/`4.6`/`4.5`/`4.3`/`4.20-*`). Updated `scripts/inspect-provider-tiers.mjs` to consume `SURFACE_DESCRIPTORS` directly.
3. **Subassembly 4 (Direct xAI `/v1/batches` Adapter & Per-Surface Batch Discount)**: Implemented xAI's 2-step batch submit (`POST /v1/batches` + `POST /v1/batches/{id}/requests`), poll/results (`GET /v1/batches/{id}` & `/results`), and cancel (`POST /v1/batches/{id}/cancel`) in `src/batch/adapters.ts`, and added per-surface batch discount multipliers (`0.8×` for xAI, `0.5×` default) in `src/batch/spool.ts` & `src/batch/service.ts`.
4. **Subassembly 5 (18-Surface Inspection Ledger & Research Receipt)**: Updated `README.md` (OpenRouter + 17 direct surfaces) and `docs/research/2026-12-15-provider-service-tier-inspection-ledger.md`.

---

## Action Items

- [x] Mint `ADR-0012` with `QST-NATIVE-MXFP4-ALLOWLIST`
- [x] Subassembly 2: Decompose `src/surfaces.ts` into `src/surfaces/` (zero behavior change, full green gate — `ac76908`)
- [x] Subassembly 3: Add `moonshot.ts`, `zai.ts`, `xai` `async` (`0.8×`), and descriptor-driven `inspect-provider-tiers.mjs` (`cd37078`)
- [x] Subassembly 4: Add direct `xai` `/v1/batches` adapter + per-surface batch discount multiplier (`0.8×` — `ddd874c`)
- [x] Subassembly 5: Update `README.md` 18-surface Inspection Ledger & December-2026 research receipt
- [x] Resolve `QST-NATIVE-MXFP4-ALLOWLIST` with Jérémie Lumbroso (Option A ratified; forced-vs-native quantization principle recorded)
