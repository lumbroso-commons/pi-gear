# Research prompt: Cross-provider inference tiers (`flex`, `priority`, `fast`, `batch`), multi-hop batch feasibility, and non-transformer compute knobs

- **Commissioned**: Jérémie Lumbroso, 2026-12-07 (`ADR-0001` `QST-ASYNC-BEHAVIOR` & `ADR-0002` `QST-UNSUPPORTED-GEAR-UX`)
- **Drafted by**: Pinion 4 (`pinion@pi-gear`, Gemini 4 Hydrogen), for Perplexity Computer / Claude Web Deep Research
- **Purpose**: Ground `pi-gear`'s four-gear taxonomy (`async`, `slow`/`flex`, `normal`, `fast`/`priority`) in verified 2025–2026 provider mechanics, per-model eligibility, and multi-modal analogies.

---

Paste the prompt below into Perplexity Deep Research or Claude Web Deep Research:

---

I am building **`pi-gear`**, an open-source extension for the Pi coding-agent harness that unifies cost-versus-latency inference tiers across providers behind four universal gears: `async` (batch/deferred), `slow` (synchronous discounted `flex`), `normal` (standard), and `fast` (priority/turbo). Critically, a session never switches models to get a gear — capability checks happen strictly for the active `(provider, model)` pair.

Survey the **current (2025–2026) documented reality** across the following four areas, citing primary API documentation, changelogs, and pricing pages:

### 1. Cross-Provider Service-Tier Matrix (Exact Wire Parameters, Pricing, & Per-Model Eligibility)
For each provider below, map exact request parameters, response headers/JSON fields that verify the *served* tier (for requested-vs-served verification), pricing multipliers vs. standard rates, and **which specific models are eligible or excluded**:
- **OpenAI (Direct API)**: `service_tier` values (`auto`, `default`, `flex`, `priority`), Batch API (`/v1/batches`, -50%) vs. synchronous `flex` (-50%) equivalence, timeout/SLA differences, and exact model eligibility (e.g., reasoning vs. non-reasoning models).
- **Anthropic (Direct API, AWS Bedrock, Google Vertex)**: Does Anthropic Direct offer *any* synchronous discounted `flex` tier, or is its 50% discount strictly asynchronous Message Batches (`/v1/messages/batches`)? Document Anthropic's `fast` mode (`speed: "fast"` vs. `service_tier` / beta headers), **which specific Claude models support `fast` mode** (and why — e.g., dedicated compute/cluster allocation and frequent availability changes), pricing multipliers, and how responses confirm the served tier.
- **Google Gemini Developer API & Vertex AI**: Exact wire semantics for `service_tier` (`flex`, `priority`, `standard`, `deferred`) and Vertex's `X-Vertex-AI-LLM-Shared-Request-Type` / `x-gemini-service-tier` headers; whether `flex` and `batch`/`deferred` share identical 50% pricing across Gemini models; per-model exclusions.
- **OpenRouter**: How `service_tier` (`flex`, `priority`, `ultrafast`) and route tags (`:nitro`, `:floor`) map to upstream sub-providers (e.g., `google-ai-studio/flex`, OpenAI, Anthropic), how `/api/v1/models/{id}/endpoints` exposes tier capabilities and pricing, ZDR interactions, and upfront credit/max-token pre-authorization behavior.
- **Other major inference providers** (DeepSeek, xAI, Groq, Fireworks, Together, Mistral, Cohere): Any equivalent `flex`, priority/turbo, batch discounts, or time-of-day off-peak pricing (e.g., DeepSeek UTC off-peak discounts).

### 2. Multi-Hop Sub-Agents Inside Asynchronous Batch Workflows
In a coding-agent harness, interactive turns rely on tight multi-hop tool loops (`read` → `edit` → `bash` → `read`).
- Can asynchronous Batch APIs (OpenAI Batch, Anthropic Message Batches, Gemini Batch/`deferred`) practically support **multi-hop sub-agents** (where each hop waits in a batch queue before launching the next tool call), or are Batch APIs realistically suited only to **single-turn / 1-hop fan-out DAGs** (e.g., parallel code reviews, linting, test-case synthesis, adversarial critiques delivering results back to an inbox)?
- Are there emerging patterns or provider features (e.g., stateful batch chaining, priority batch SLAs <15m, prompt-caching hit rates across async batch windows) that make multi-hop async agents viable?

### 3. Tier Equivalences Beyond Text Transformers (Audio, Music, Image, Video, Speech)
Do analogous cost/latency/compute-priority tiers exist in **non-transformer or non-text model APIs**?
- Compare **queue/SLA service tiers** (same model weights & computation, lower/higher queue priority → `flex` vs. `priority`) against **computational-effort / quality knobs** (e.g., Suno music generation compute/model/quality parameters, image/video diffusion step counts or `draft`/`turbo`/`hd` modes in Imagen/Flux/Sora/Runway, or Whisper/TTS batch vs. streaming).
- Where does the clean conceptual boundary sit between *changing scheduling priority* (a service tier) and *changing inference compute* (reasoning effort, thinking budget, diffusion steps)?

### 4. Deliverable Format
Return:
1. A clean **Provider × Gear Capability & Wire Table** (request field, response verification field, discount/multiplier, model eligibility rules, and known gotchas).
2. A concise **Anthropic & OpenAI Eligibility Deep-Dive** highlighting model-specific restrictions and recent 2025–2026 tier changes.
3. An architectural note on **1-hop vs. multi-hop Batch sub-agent viability** (including prompt-cache TTL vs. batch latency interactions).
4. A short **Cross-Modality Taxonomy Note** separating *queue/SLA gears* from *compute-effort knobs*.
