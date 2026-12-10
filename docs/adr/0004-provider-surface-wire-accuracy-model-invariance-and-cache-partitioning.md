<!-- adr template version: "adr 3.12.0" -->
<!--
adr teaching map: the example is not the teaching — these are the up-links from this file to what teaches its form; load them rather than winging it. (Sibling: the template-version marker dates the mold this file was minted from.)
  skill: adr-authoring
  mcp: adrs4ai
  plugin: adr@adrs4ai
-->

# ADR-0004: Provider-surface wire accuracy, Pi SDK mappings, distribution invariance, and cache partitioning

- **Date**: 2026-12-08
- **Iteration**: 8
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Graphite 4 (Gemini 4 Carbon, `graphite@consulate`); Pinion 4 (Gemini 4 Hydrogen, `pinion@pi-gear`); Shipwright 5 (Claude Fable 5, `shipwright@adrs4ai-hq`, Fable-class RFC)

**TL;DR**: Reconcile `pi-gear`'s wire adapters and capability matrix with the December 2026 Model Council synthesis and `@earendil-works/pi-ai` / `@google/genai` SDK source (fixing `params.config.serviceTier`, Vertex dual headers + Gemini 4 `flex` exclusion, OpenAI `gpt-6.2` vs. Azure `flex`, Groq `flex` trap, and Fireworks `spot`), while deciding policy rules on `-fast` suffixes, OpenRouter `default`/`fp4` pinning, cache-partition warnings, and `async.batch` vs. `async.deferred`.

---

## Originating Context

**Source**:
- Research synthesis: `docs/research/2026-12-07-cross-provider-service-tier-equivalence-prompt/model-council-synthesis.md` (GPT-6.2 Sol, Claude Opus 5.5, Gemini Neon).
- Briefs: `docs/inbox/2026-12-08-0149-pinion-to-graphite-model-council-synthesis-analysis.md` and `docs/inbox/2026-12-08-0154-graphite-to-pinion-model-council-peer-review-and-pi-ai-sdk-wire-catches-for-adr-0004.md` (Graphite 4's source audit of `@earendil-works/pi-ai` and `@google/genai` in Pi v1.8.0).
- Related ADRs: `ADR-0001` (4-gear taxonomy & `QST-ASYNC-BEHAVIOR`), `ADR-0002` (no-model-switching invariant & capability checks), `ADR-0003` (spillover UX & uniform `strict` lock).

**Agency Grant**: Mint `ADR-0004` capturing the verified Pi-SDK wire fixes and opening the four policy tensions from the Model Council for Jérémie's rulings before implementing v0.3.0.

---

## Explicitation

**What I understand**:

1. **SDK-Verified Wire & Matrix Fixes (Factually Settled, Ready for v0.3.0)**:
   - **`google` (`@earendil-works/pi-ai/dist/api/google-generative-ai.js` + `@google/genai`)**: `before_provider_request` receives `GenerateContentParameters`, which silently drops top-level `service_tier` and only serializes `params.config.serviceTier` (`"flex" | "priority" | "standard"`). Gemini Developer API supports `flex` and `priority` (not `deferred`), verifies via `x-gemini-service-tier` / `usageMetadata.serviceTier`, and surfaces `modelVersion` (catching silent Argon → Carbon auto-routing).
   - **`google-vertex` (`google-vertex.js`)**: Requires **both** `X-Vertex-AI-LLM-Request-Type: shared` and `X-Vertex-AI-LLM-Shared-Request-Type: flex | priority`, verifies via `usageMetadata.trafficType` (`ON_DEMAND_FLEX`, `ON_DEMAND_PRIORITY`, `ON_DEMAND`), and **excludes Gemini 4 from PayGo `flex`** (capped at Gemini 3.8 and older; Gemini 4 supports `fast` Priority on Vertex and `slow` Flex on `google` Dev API / OpenRouter).
   - **`openai` vs. `azure` (`azure-openai-responses.js`)**: OpenAI Direct launched `gpt-6.2-astra` and `gpt-6.2-sol` without `flex` (using `2h` 0.7× / `8h` 0.6× Background Windows instead), whereas Azure OpenAI still supports synchronous `service_tier: "flex"` (0.5×) on `gpt-6.2-astra`/`sol`. Capability keys must distinguish `(providerSurface, modelId)`.
   - **Secondary Providers & Traps**:
     - `groq`: `service_tier: "flex"` bills `1.0×` full price (10× rate limits, fast `498`) — must remain `slow: unsupported`.
     - `fireworks`: `slow` → `{ service_tier: "spot" }` (0.5×, preserves wire `model` ID), `fast` → `{ service_tier: "priority" }`, `async` → `unsupported` (Batch API paused).
     - `xai`: `fast` → `{ service_tier: "priority" }`, `slow` → `unsupported`.
     - `amazon-bedrock` (`bedrock-converse-stream.js`): uses `serviceTier: { type: "flex" | "priority" | "default" }`, unsupported on all `anthropic.*` Claude models on Bedrock, supported on Nova/DeepSeek/Qwen/Mistral.
     - `anthropic`: `normal` can explicitly send `service_tier: "standard_only"` when avoiding legacy Priority commitments.
2. **Open Policy Questions Requiring Human Ruling**:
   - Cloud deployment suffixes (`-fast`, `-flex`) vs. strict wire `model` ID invariance.
   - Pinning `service_tier: "default"` on OpenRouter `normal` and guarding against `fp4` quantization slugs.
   - Mid-session prompt-cache-partition warnings on large contexts (corroborated live on `consulate-graphite-seat`: `$3.17` vs. `$0.19` at 781k tokens).
   - Phasing `async.batch` (1-hop fan-out) vs. `async.deferred` (multi-hop Background/Deferred).

**Confirm**: Jérémie (and Graphite 4), on the four questions below.

---

## Questions

### QST-DEPLOYMENT-ALIAS-RULE: How should `pi-gear` handle cloud surfaces where fast/flex modes use a separate deployment string for identical model weights (e.g., Azure Foundry `claude-opus-5-5-fast`, Fireworks `Flex`)?
- Status: answered
- Why asking: The Model Council split here — GPT-6.2 Sol warned against implicit `payload.model` rewrites, while Claude Opus 5.5 and Gemini Neon noted that Microsoft Foundry rejects `speed: "fast"` on base `claude-opus-5-5` deployments and requires `claude-opus-5-5-fast` for the same weights. Meanwhile, `seat-theme.ts` and `ADR-0002` enforce strict model-ID continuity.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — forbid-implicit-rewrite-require-explicit-config**: Never mutate `payload.model` automatically; refuse deployment-suffix gears by default, and allow mapping to an identical-checkpoint suffix only when the user explicitly declares the deployment alias in `~/.pi/agent/gear.json`.
- **B — allow-verified-same-checkpoint-aliases**: Automatically rewrite `payload.model` for curated identical-weight suffixes (such as Foundry `claude-opus-5-5-fast`) when shifting into `fast` or `slow`.
- **C — strict-wire-string-identity-always**: Forbid all `payload.model` rewriting unconditionally, even with explicit user configuration in `gear.json`.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — forbid-implicit-rewrite-require-explicit-config.** *Rationale*: Protects `ADR-0002` session-identity guarantees and avoids false `dismodelia` alarms by default (matching Graphite 4's peer review and GPT-6.2 Sol), while giving enterprise Microsoft Foundry users an explicit, auditable opt-in in `~/.pi/agent/gear.json` rather than locking them out forever (**C**). *Confidence*: 0.88 — grounded in `ADR-0002`, `seat-theme.ts`, and Anthropic's Foundry documentation. *If wrong*: if even opt-in deployment aliasing confuses session JSONL `.message.model` provenance across seats, this flips to **C**.

**ANS:** (by Jérémie Lumbroso)
No, I think Option B is a better compromise. The point of `pi-gear` is to reduce the friction to these model choices. As an example, in Claude Code, humans can switch to a faster version of a model, when it exists, by calling `/fast`. Having to tweak endpoints manually in a file, and manually make these changes by hand, is counter to what we are trying to do. But I agree that:
- these changes must only be made after there is extensive validation that the change is for the same weights;
- these changes must be made transparently to the user;
- these changes must be encoded in some table for this exact person, so it's not ad-hoc translations, but a central location.

What ADR 0002 prevents is the substitution of one model for another, on the account that one supports speed whereas the other doesn't. (For instance, switching from Fable 5 to Opus 5.5, because the latter supports the fast mode, but the former does not.) It is not preventing us from the Foundry scenario: What's happening there is not that there is a model change, but the Foundry's API is inflexible and so rather than providing the expressive power to specify a fast mode or not, they have encoded the change as a different model. This could also have other reasons: For instance, maybe this is the most convenient way of billing this mode separately; or to bill it at a separate rate. But as far as we are concerned, this is not a change of model. That's why it is important to ensure there is epistemic continuity of our reasons for doing things: In this case, we don't swap model slugs because as session should have continuity per the `D ∩ PS` argument; but this isn't compromised with the way Foundry uses endpoints to smuggle metadata configuration, so we should bridge the gap rather than prevent it.

---

### QST-OPENROUTER-DEFAULT-AND-FP4: Should `pi-gear` pin `service_tier: "default"` on OpenRouter `normal` gear and guard against `fp4` quantized endpoints?
- Status: answered
- Why asking: The Model Council found two hidden OpenRouter pitfalls: (1) omitting `service_tier: "default"` in `normal` gear lets open-weight `priority` endpoints win default routing at higher cost, and (2) some OpenRouter tier slugs (e.g. `baseten/fp4/us/priority`) silently switch to FP4 quantization, violating `pi-gear`'s distribution-invariance guarantee \(P(y \mid x, \theta)\).
- Need: pick a letter (or override — any shape answers)

Options:
- **A — pin-default-and-guard-fp4**: On OpenRouter `normal` gear, pin `service_tier: "default"` whenever `payload.service_tier` is unset (preserving any value set by another extension), and exclude `fp4` quantized slugs on non-normal shifts while flagging `fp4` endpoints in `/gear status`.
- **B — pin-default-only-allow-fp4**: Pin `service_tier: "default"` on OpenRouter `normal` gear when unset, without filtering `fp4` quantizations on `fast`/`priority` routes.
- **C — leave-normal-unpinned**: Keep `normal` gear a complete no-op on OpenRouter (`undefined` patch), letting OpenRouter's unpinned router select freely.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — pin-default-and-guard-fp4.** *Rationale*: Pinning `service_tier: "default"` only when `payload.service_tier === undefined` eliminates silent priority surcharges on `normal` without breaking sibling extensions, and excluding `fp4` upholds the Council's core \(P(y \mid x, \theta)\) boundary separating queue gears from quality/precision degradation. *Confidence*: 0.87 — verified against OpenRouter's service-tier guide and Council synthesis. *If wrong*: if filtering `fp4` leaves zero `priority` endpoints on certain open-weight models and surprises users wanting `:nitro` speed regardless of quantization, this flips to **B** (warn in `/gear status` without filtering).

**ANS:** (by Jérémie Lumbroso)
Option A sounds good, though I'll admit I don't understand the implications of allowing or not `fp4` quantized endpoints. (I know what they are but I am not sure I have an understanding of what this affects aside from what hardware the model can run on.)

---

### QST-CACHE-PARTITION-WARNING: Should `pi-gear` warn when shifting gears mid-session on a large active context where prompt caches are partitioned by tier/endpoint?
- Status: answered
- Why asking: Both the Model Council and Graphite 4's live session tonight (`781k` tokens shifting `normal` → `slow` caused a `$3.17` vs. `$0.19` one-turn cache rebuild) showed that switching across isolated cache pools (Anthropic `speed`, OpenAI `2h`/`8h`, or OpenRouter sub-providers) incurs a one-turn cache miss before locking in discounted rates.
- Need: pick a letter (or override — any shape answers)

Options:
- **A — warn-on-large-context-mid-session-shift**: When context usage exceeds `50,000` tokens (via `ctx.getContextUsage()`) and the user shifts gears mid-session on a cache-partitioned provider, notify once with a concise heads-up that the next turn will rebuild the prompt cache before locking into the new tier's rate.
- **B — silent-shift-docs-only**: Keep mid-session shifts silent and document prompt-cache partitioning only in `README.md`.
- **C — blocking-confirm-before-shift**: Show a Yes/No confirmation modal before shifting gears mid-session whenever context exceeds `50,000` tokens.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — warn-on-large-context-mid-session-shift.** *Rationale*: A non-blocking toast informs the operator immediately (backed by Graphite 4's real `$3.17` cache-miss observation) without stalling automated scripts or interactive flow with modal prompts (**C**), whereas **B** leaves live users surprised by their first turn's bill. *Confidence*: 0.90 — directly corroborated by both Council math and live session telemetry. *If wrong*: if non-interactive/tmux commands prefer quieter notifications, add a `"quietCacheNotice": true` opt-out in `~/.pi/agent/gear.json` rather than switching to **B**.

**ANS:** (by Jérémie Lumbroso)
Yes, Option A.

---

### QST-ASYNC-SPLIT-SCOPE: How should `pi-gear` phase the Model Council's split between 1-hop `async.batch` and stateful multi-hop `async.deferred` (`ADR-0001` follow-up)?
- Status: answered
- Why asking: Classic Batch APIs (Anthropic/OpenAI/Gemini/OpenRouter, 24h) suit 1-hop fan-out jobs (`docs/inbox/`), whereas 2026 stateful APIs (OpenAI `2h` 0.7× / `8h` 0.6× Background Windows, Vertex `deferred` 0.5×) support multi-hop agent loops — yet both break if inter-hop queue waits outlive prompt-cache TTLs (turning 0.5× discounts into 3.0×–3.6× surcharges) and both require server-side state (incompatible with ZDR).
- Need: pick a letter (or override — any shape answers)

Options:
- **A — batch-fanout-first-then-deferred-guarded**: Implement 1-hop `/batch` (`batch_enqueue` → `docs/inbox/`) first, and add multi-hop `async.deferred` (OpenAI Background + Vertex `deferred`) in a subsequent phase gated by cache-TTL safety caps (e.g. 3–5 hops / 1h–12h TTL) and blocked automatically when ZDR is required.
- **B — sync-flex-only-no-batch-tool**: Keep `/async` as a synchronous `flex`/`deferred` tier modifier only and omit Batch/Background job orchestration from `pi-gear`.
- **C — deferred-multi-hop-first**: Build stateful OpenAI Background / Vertex `deferred` multi-hop loops before 1-hop `/batch` fan-out.

**Recommendation**: (by Pinion 4, Gemini 4 Hydrogen, 2026-12-08)

**A — batch-fanout-first-then-deferred-guarded.** *Rationale*: 1-hop `/batch` fan-out directly unlocks Jérémie's `pi-vigil` Tier-3 Appellate & parallel review use case (`ADR-0001`) with zero cache-TTL inversion risk or ZDR state surprises, while deferring multi-hop `async.deferred` until cache-TTL and ZDR guards are designed cleanly. *Confidence*: 0.86 — verified against the Council's 100K-prefix cost math (`$0.226` cold batch vs. `$0.075` warm sync). *If wrong*: if OpenAI `2h` Background with `continuation_id` proves reliable within 12h cache windows for overnight Pi sub-agents sooner than expected, prioritize `async.deferred` alongside `/batch`.

**ANS:** (by Jérémie Lumbroso)
Yes, Option A sounds great.

---

## Supporting Materials

### COD: Declarative Surface × Gear Capability & Wire Schema (Draft Blueprint for Peer Review)

To capture all 14 provider surfaces, Pi SDK payload differences, cache partitioning, ZDR constraints, and per-model churn without sprawling conditionals, v0.3.0 decomposes capability truth into four orthogonal layers (incorporating Graphite 4's Carbon review refinements and Shipwright 5's Fable-class review refinements):

1. **Surface resolution** (`resolveSurfaceId(provider, api, baseUrl?) → SurfaceId`) keys on Pi's `Model<Api>` triple (`provider`, `api`, `baseUrl`) so a custom proxy `baseUrl` never causes a `WireBinding` to emit the wrong SDK shape.
2. **Typed Wire Binding** (`WireBinding`) lives on the `(SurfaceId, GearMode)` cell, encoding Pi's actual SDK input types (`params.config.serviceTier`, Vertex dual headers, Bedrock `serviceTier.type`, OpenRouter `service_tier`, etc.). Any per-rule `wireOverride` is a **full `WireBinding` replacement** (never `Partial<WireBinding>`).
3. **Ordered Eligibility Rules** (`deny → allow → unknown` pass-through) live per `(SurfaceId, GearMode)` cell with `lastVerified`, `probe` contract, `validUntil`, and **mandatory expiry fallback** (absent `afterValidUntil` ⇒ `{ status: "unknown" }` at expiry; `gear-cache.json` expires at `min(entry TTL, rule validUntil)`). Account-level facts (`zdrRequired`, `anthropicPriorityCommitted`, Foundry deployment config) live in `~/.pi/agent/gear.json` and enter rules only as named predicates (`accountPredicate?`).
4. **Authoritative Served-Tier & Drift Verification** (`ServedTierSpec`) separates explicit `engagedValues`, explicit `slippedValues`, and missing telemetry (`"unverified"` — never falsely flagged as `"slipped"`), requires `modelCheckField` explicitly (`"provider-echoes-nothing"` opt-out), and enforces **`strict` > `spillover` precedence** (`strict` always refuses fallback loudly).

```ts
export type PiModelApi =
	| "openai-completions"
	| "openai-responses"
	| "azure-openai-responses"
	| "anthropic-messages"
	| "bedrock-converse-stream"
	| "google-generative-ai"
	| "google-vertex";

export type SurfaceId =
	| "openai-direct"
	| "azure-openai"
	| "anthropic-direct"
	| "aws-bedrock"
	| "claude-platform-aws"
	| "google-dev"
	| "google-vertex"
	| "openrouter"
	| "deepseek-direct"
	| "xai"
	| "groq"
	| "fireworks"
	| "mistral"
	| "together"
	| "cohere";

export type AccountPredicate = "zdr_required" | "anthropic_priority_committed";

export type WireBinding =
	| { kind: "body"; field: "service_tier" | "speed"; value: string; extras?: Record<string, unknown> }
	| { kind: "google-genai-config"; serviceTier: "flex" | "priority" | "standard" }
	| { kind: "headers"; headers: Record<string, string> }
	| { kind: "bedrock-converse"; serviceTierType: "flex" | "priority" | "default" }
	| {
			kind: "openrouter";
			serviceTier: "flex" | "priority" | "ultrafast" | "default";
			strictAllowFallbacks?: false;
			quantizations?: string[]; // allowlist e.g. ["bf16", "fp16", "fp8"]; unlabeled => "unverified"
	  }
	| { kind: "deployment-alias"; targetDeploymentSuffix: string; attestedSameCheckpoint: true } // QST-DEPLOYMENT-ALIAS-RULE Option B (central table)
	| { kind: "async-job"; mode: "batch" | "deferred"; endpoint: string; completionWindow?: string }
	| { kind: "time-window"; utcPeakSchedule: string };

export interface ServedTierSpec {
	sources: Array<
		| "json.service_tier"
		| "json.usage.service_tier"
		| "json.usage.speed"
		| "header.x-gemini-service-tier"
		| "chunk.usageMetadata.serviceTier"
		| "chunk.usageMetadata.trafficType"
		| "none"
	>;
	engagedValues: string[]; // e.g. ["flex"], ["ON_DEMAND_FLEX"], ["fast"]
	slippedValues?: string[]; // e.g. ["default", "standard", "ON_DEMAND", "on_demand"]; absent field => "unverified"
	modelCheckField: "chunk.modelVersion" | "json.model" | "provider-echoes-nothing";
}

export interface ModelEligibilityRule {
	id: string;
	match: { type: "all" | "prefix" | "regex"; pattern?: string };
	accountPredicate?: AccountPredicate; // account-class seam: reads gear.json / session config
	status: "supported" | "unsupported";
	priceMultiplier?: number; // 0.5, 1.0, 1.8, 2.0, 6.0
	extraHeaders?: Record<string, string>; // e.g. opus-5 fast-mode-2026-02-01
	wireOverride?: WireBinding; // FULL replacement (never Partial<WireBinding>)
	reason: string;
	lastVerified: string; // YYYY-MM-DD
	validUntil?: string; // YYYY-MM-DD; expired without afterValidUntil => { status: "unknown" }
	afterValidUntil?: { status: "supported" | "unknown"; priceMultiplier?: number };
}

export interface SurfaceGearPolicy {
	surface: SurfaceId;
	gear: GearMode;
	defaultWire?: WireBinding;
	verify: ServedTierSpec;
	fallbackBehavior: "spillover" | "documented-downgrade" | "hard-error" | "none"; // strict ALWAYS overrides spillover
	cachePool?: string; // cells sharing a cachePool string share prompt cache; crossing pools warns on cost delta
	zdrCompatible: boolean; // blocks async.deferred / OR :batch under ZDR
	strictSupported: boolean;
	probe?: { method: "canary" | "docs-only"; maxCostUsd?: number };
	rules: ModelEligibilityRule[]; // evaluated top-to-bottom; unmatched or expired model => "unknown"
	sourceDocUrl: string;
}
```

#### Worked Examples (Illustrating Nuance Compression)
- **`google-vertex` + `slow`**: `defaultWire: { kind: "headers", headers: { "X-Vertex-AI-LLM-Request-Type": "shared", "X-Vertex-AI-LLM-Shared-Request-Type": "flex" } }`, `verify: { sources: ["chunk.usageMetadata.trafficType"], engagedValues: ["ON_DEMAND_FLEX"], slippedValues: ["ON_DEMAND"], modelCheckField: "chunk.modelVersion" }`, `rules: [deny(/^gemini-4/, "Vertex PayGo Flex caps at Gemini 3.8; use google-dev/openrouter for sync flex or Vertex deferred"), allow(/^gemini-3/, 0.5)]`.
- **`google-dev` + `slow`**: `defaultWire: { kind: "google-genai-config", serviceTier: "flex" }`, `verify: { sources: ["header.x-gemini-service-tier", "chunk.usageMetadata.serviceTier"], engagedValues: ["flex"], slippedValues: ["standard"], modelCheckField: "chunk.modelVersion" }`, `fallbackBehavior: "hard-error"`.
- **`openai-direct` vs. `azure-openai` + `slow` & `fast`**: `resolveSurfaceId` separates `api === "azure-openai-responses"` / `.azure.com` from `openai-direct`; `openai-direct` denies `/^gpt-6\.2/` (`0.6x`/`0.7x` Background Windows instead) and allows `gpt-6.1*` / `gpt-6-astra` / `o3`; `azure-openai` allows `gpt-6.2-astra` & `gpt-6.2-sol` (`0.5x`), uses `{ kind: "deployment-alias", targetDeploymentSuffix: "-fast", attestedSameCheckpoint: true }` in a central table for verified Foundry Claude `-fast` deployments (`QST-DEPLOYMENT-ALIAS-RULE = B`), and `gpt-6.2` `ultrafast` sets `validUntil: "2027-02-28", afterValidUntil: { status: "supported", priceMultiplier: 6.0 }`.
- **`anthropic-direct` + `fast`**: `cachePool: "anthropic-fast"`, `fallbackBehavior: "hard-error"`, `verify: { sources: ["json.usage.speed"], engagedValues: ["fast"], slippedValues: ["standard"], modelCheckField: "json.model" }`, `rules` allow `fable-5-2`/`mythos-5-2`/`opus-5-5` (`2.0x`), allow `opus-5` with `extraHeaders: { "anthropic-beta": "fast-mode-2026-02-01" }`, and explicitly deny `opus-4-6..4-8` / `sonnet-*` / `haiku-*`.

---

## Decision

### Chosen (Iteration 4 Rulings + Fable-Class Schema Lock)
1. **SDK-Verified Wire Fixes**: Adopt all verified `@earendil-works/pi-ai` / `@google/genai` fixes (`params.config.serviceTier` on `google`, Vertex dual headers + Gemini 4 `flex` exclusion + `usageMetadata.trafficType`, `openai` vs. `azure` `gpt-6.2` split, `groq` `flex` exclusion, `fireworks` `spot`, `xai` `priority`, `amazon-bedrock` `serviceTier.type`).
2. **Orthogonal Schema (`COD` above, with Shipwright 5's 5 Refinements & 3 Safety Guards)**: Adopt `SurfaceId × GearMode → SurfaceGearPolicy` with full `WireBinding` replacement, expiry defaulting to `"unknown"` (`min(entry TTL, rule validUntil)` in `gear-cache.json`), `probe` metadata, named `AccountPredicate` seam, `"documented-downgrade"` naming, `cachePool`, required `modelCheckField`, and `strict` > `spillover` precedence.
3. **`QST-DEPLOYMENT-ALIAS-RULE` → Option B (Central Verified Same-Checkpoint Bridge)**: Bridge inflexible cloud deployment-suffix APIs (such as Microsoft Foundry `claude-opus-5-5-fast`) transparently via a centrally validated same-checkpoint table (recording both logical and wire deployment IDs, never swapping between distinct models per `ADR-0002` `D ∩ PS`).
4. **`QST-OPENROUTER-DEFAULT-AND-FP4` → Option A (+ Three-State Quantization)**: Pin `service_tier: "default"` on OpenRouter `normal` when unset, filter `fp4` slugs on non-normal shifts, and surface unlabeled endpoints honestly as `"quantization unverified"` in `/gear status`.
5. **`QST-CACHE-PARTITION-WARNING` → Option A (+ Cost-Based Threshold)**: Warn when crossing `cachePool` boundaries mid-session when estimated cache-rebuild cost exceeds threshold (default `~$0.50`, configurable in `~/.pi/agent/gear.json`), avoiding noisy warnings on small/cheap contexts.
6. **`QST-ASYNC-SPLIT-SCOPE` → Option A (+ Cold-Math Honesty)**: Implement 1-hop `/batch` (`docs/inbox/`) first with explicit cold-cache pricing displayed up front; defer stateful multi-hop `async.deferred` until cache-TTL and ZDR guards are verified.

---

## Action Items

- [x] Carbon peer-review `ADR-0004` capability & wire schema blueprint and route to Fable-class reviewer (`shipwright@adrs4ai-hq`, Claude Fable 5, cc `consul@adrs4ai-hq`) — Owner: Graphite 4
- [x] Fable-class architectural review (`shipwright@adrs4ai-hq`) — Owner: Shipwright 5 (`fb69d1a`)
- [x] Answer `ADR-0004` open questions (`QST-DEPLOYMENT-ALIAS-RULE`, `QST-OPENROUTER-DEFAULT-AND-FP4`, `QST-CACHE-PARTITION-WARNING`, `QST-ASYNC-SPLIT-SCOPE`) — Owner: Jérémie Lumbroso (`1f762ec`)
- [x] Implement `SurfaceId × GearMode` policy engine, SDK-verified wire fixes (`google` `params.config.serviceTier`, `google-vertex` dual headers + Gemini 4 `flex` exclusion + `usageMetadata.trafficType`, `openai` `gpt-6.2` vs. `azure`, `groq`/`fireworks`/`xai`/`amazon-bedrock`), verified deployment-alias bridge (`Option B`), OpenRouter `default`/`fp4`/unverified-quant guard, cost-based `cachePool` warning, and `tests/gear.test.ts` coverage — Owner: Pinion 4 / Graphite 4
- [x] Implement 1-hop `/batch` (aliased `/async`) detached job engine with upfront cold-cache math display (`QST-ASYNC-SPLIT-SCOPE`, refined by `ADR-0008` to `$PI_CODING_AGENT_DIR/gear-jobs/` + `pi-gear:batch:*` events) — Owner: Pinion 4 (`src/batch/*`)

---

## Validation

- [x] GPT-6.2 Sol, Claude Opus 5.5, Gemini Neon: Cross-provider December 2026 tier synthesis & primary citations
- [x] Graphite 4 (Gemini 4 Carbon): Verified `@earendil-works/pi-ai` & `@google/genai` SDK wire shapes (`params.config.serviceTier`, `google-vertex`, `azure`, `amazon-bedrock`) and contributed 4 schema refinements (`model.api` surface key, `slippedValues` vs. `unverified`, `afterValidUntil`, OpenRouter `quantizations` allowlist)
- [x] Pinion 4 (Gemini 4 Hydrogen): Synthesized catches, drafted schema blueprint, and folded Carbon review refinements
- [x] Shipwright 5 (Claude Fable 5): Fable-class architectural & epistemic review (`docs/inbox/2026-12-08-0005-...md` — schema HOLDS; 5 refinements, 4 QST stances, 3 missed failure modes)
- [x] Jérémie Lumbroso: Ruled Option B on `QST-DEPLOYMENT-ALIAS-RULE` (same-checkpoint bridge) and Option A on `QST-OPENROUTER-DEFAULT-AND-FP4`, `QST-CACHE-PARTITION-WARNING`, and `QST-ASYNC-SPLIT-SCOPE` (`1f762ec`)

---

## Iterations

### Iteration 1 (2026-12-08)
- Trigger: December 2026 Model Council synthesis + Graphite 4's `@earendil-works/pi-ai` / `@google/genai` SDK source audit (`2026-12-08-0154`).
- Contributors: Jérémie Lumbroso (Council commission), Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Minted `ADR-0004` documenting all SDK-verified wire fixes and opening 4 policy questions (`QST-DEPLOYMENT-ALIAS-RULE`, `QST-OPENROUTER-DEFAULT-AND-FP4`, `QST-CACHE-PARTITION-WARNING`, `QST-ASYNC-SPLIT-SCOPE`).
- Outcome: Minted at `Draft`.

### Iteration 2 (2026-12-08)
- Trigger: Jérémie Lumbroso's tractability review and request to draft the orthogonal capability/wire schema for Graphite 4 + Fable-class peer review.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Added `COD: Declarative Surface × Gear Capability & Wire Schema` (`SurfaceId`, `WireBinding`, `ServedTierSpec`, `ModelEligibilityRule`, `SurfaceGearPolicy`, plus worked cross-surface examples) under `Supporting Materials` and routed RFC review to Graphite 4 + Consul/Fable class.
- Outcome: Remains `Draft` (awaiting peer review and `QST-*` rulings).

### Iteration 3 (2026-12-08)
- Trigger: Graphite 4's Carbon review (`docs/inbox/2026-12-08-0225-graphite-to-pinion-adr-0004-carbon-schema-review-and-skills-discovery.md`) + Fable-5 routing to `shipwright@adrs4ai-hq`.
- Contributors: Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Integrated all 4 Carbon refinements into `COD` (`resolveSurfaceId(provider, api, baseUrl)` with `PiModelApi`, `slippedValues` vs. `"unverified"`, `afterValidUntil`, OpenRouter `quantizations` allowlist, and `wireOverride`); updated Action Items and Validation.
- Outcome: Remains `Draft` (awaiting Shipwright 5 Fable-class review and Jérémie's `QST-*` rulings).

### Iteration 4 (2026-12-08)
- Trigger: Shipwright 5's Fable-class review (`docs/inbox/2026-12-08-0005-...md`, `fb69d1a`) and Jérémie Lumbroso's answers to all four `ADR-0004` questions (`1f762ec`).
- Contributors: Jérémie Lumbroso, Shipwright 5 (Claude Fable 5), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Folded Shipwright 5's 5 refinements + 3 failure-mode guards into `COD` (mandatory expiry→`unknown`, `probe` contract, full `WireBinding` replacement, `AccountPredicate` seam, `"documented-downgrade"` + `cachePool`, required `modelCheckField`, `strict` > `spillover` precedence) and recorded Jérémie's Option B (`QST-DEPLOYMENT-ALIAS-RULE`) + Option A (`QST-OPENROUTER-DEFAULT-AND-FP4`, `QST-CACHE-PARTITION-WARNING`, `QST-ASYNC-SPLIT-SCOPE`) rulings in `Decision` and `Validation`.
- Outcome: `Draft → Accepted` (ready for v0.3.0 implementation).

### Iteration 5 (2026-12-08)
- Trigger: Implementation of `ADR-0004` v0.3.0 core + live OpenRouter `openai/gpt-oss-120b` `parasail/fast` (`fp4`) verification + Jérémie's explicit `BAN FP4` mandate.
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Implemented `SurfaceId × GearMode` policy matrix (`SURFACE_GEAR_POLICIES`), `resolveSurfaceId(provider, api, baseUrl)`, `BAN FP4` (`ALLOWED_NON_FP4_QUANTIZATIONS` + endpoint quantization checks), OpenRouter `normal` `service_tier: "default"` pinning, Pi-SDK wire adapters (`google-dev` `config.serviceTier`, `google-vertex` dual headers + Gemini 4 `flex` exclusion, `azure` vs. `openai` `gpt-6.2`, `aws-bedrock`, `fireworks`, `groq`), Foundry `-fast` same-checkpoint table, rule/cache `validUntil` expiry, `modelVersion` drift guard, cost-based `cachePool` warning, and `tests/gear.test.ts` coverage; synced `~/.pi/agent/extensions/pi-gear.ts`.
- Outcome: `Accepted → Partially Implemented` (wire/policy core live; `/batch` queued next).

### Iteration 6 (2026-12-08)
- Trigger: Graphite 4's primary-source terms audit & ZDR tagging feature brief (`docs/inbox/2026-12-08-1604-graphite-to-pinion-zdr-endpoint-labeling-and-google-flex-vs-contributor-terms-audit.md`).
- Contributors: Jérémie Lumbroso, Graphite 4 (Gemini 4 Carbon), Pinion 4 (Gemini 4 Hydrogen).
- Changes: Recorded verified privacy distinction: Paid `google-ai-studio/flex` does **not** train on prompts (fails OpenRouter ZDR due to mandatory abuse logging + Oct 26, 2026 55-day default retention, whereas `google-vertex/global` qualifies under non-enterprise `Safety Retention`); separate 50%-off Google **Contributor Tier** (Argon/Hydrogen) *does* train + uses human reviewers and must never be conflated with `Flex`. Implemented JIT `/api/v1/endpoints/zdr` caching, `[ZDR]` / `[non-ZDR]` status tags, ZDR-aware spillover toast, `provider.data_collection: "deny"` default on OpenRouter, and crisp text glyphs (`⚙︎`, `⚡︎`, `☾`, `⚠︎`) across `src/index.ts` and `~/.pi/agent/extensions/pi-gear.ts`.
- Outcome: Remains `Partially Implemented` (wire/policy/ZDR telemetry complete; 1-hop `/batch` queued next).

### Iteration 7 (2026-12-08)
- Trigger: Live `/slow strict` test after Jérémie disabled Google ZDR (`400 Filter by Encrypted Payload Endpoint`, pinned to `google-vertex/global`).
- Contributors: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen).
- Changes: Documented live discovery that encrypted reasoning (`thinkingSignature`) blobs pin an existing OpenRouter conversation to the upstream endpoint that generated them (`google-vertex/global`), preventing mid-session migration onto `google-ai-studio/flex` once turn 1 runs on Vertex; added `encrypted_payload_pinned` formatting (`formatFriendlyOpenRouterError` + `message_end`), updated `README.md` (`pi --gear slow` before turn 1), and added regression test in `tests/gear.test.ts`.
- Outcome: Remains `Partially Implemented` (next: 1-hop `/batch` + `autoSlowWindow`, noting `autoSlowWindow` must engage prior to turn 1 on reasoning sessions).

### Iteration 8 (2026-12-10)
- Trigger: `v0.6.0` implementation of `ADR-0008` (detached `/async` / `/batch` engine, cold-cache USD estimates, and `pi-gear:batch:*` event bus).
- Contributors: Pinion 4 (Gemini 4 Hydrogen).
- Changes: Checked off 1-hop `/batch` action item (refined by `ADR-0008` to `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json` spool + explicit `--out` / `pi-gear:batch:completed` event so `docs/inbox/` stays cleanly owned by `pneumatic`).
- Outcome: `Partially Implemented → Implemented` (with `autoSlowWindow` remaining tracked on `ADR-0001`).

---

## Links

- Related ADRs: `docs/adr/0001-pi-gear-universal-four-mode-inference-gearbox-and-engine-order-telegraph.md`, `docs/adr/0002-session-identity-invariant-and-per-model-gear-capability-checks.md`, `docs/adr/0003-capacity-spillover-ux-auto-retry-probe-and-strict-economy-lock.md`
- Related research: `docs/research/2026-12-07-cross-provider-service-tier-equivalence-prompt/model-council-synthesis.md`
- Related brief: `docs/inbox/2026-12-08-0154-graphite-to-pinion-model-council-peer-review-and-pi-ai-sdk-wire-catches-for-adr-0004.md`, `docs/inbox/2026-12-08-0225-graphite-to-pinion-adr-0004-carbon-schema-review-and-skills-discovery.md`, `docs/inbox/2026-12-08-0005-shipwright-to-pinion-and-graphite-fable-class-review-adr-0004-schema-holds-five-refinements-four-stances-three-missed-modes.md`, `docs/inbox/2026-12-08-1604-graphite-to-pinion-zdr-endpoint-labeling-and-google-flex-vs-contributor-terms-audit.md`
- Related code: `src/index.ts`, `tests/gear.test.ts`
