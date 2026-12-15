# Model × Source Service-Tier Compatibility Matrix

- **Last Verified**: `2026-12-15` (source of truth: `src/surfaces/compatibility-matrix.ts`; regenerated & staleness-checked via `npm run inspect:tiers -- --matrix`)
- **Legend**: `✓` wired & verified in `pi-gear` · `◐` vendor supports (adapter/feature on roadmap) · `✗` unsupported or blocked (`1.0×` trap / `BAN FP4`) · `[Z]` ZDR-eligible on OpenRouter

| vendor | model | source | async | slow | normal | fast | ultrafast |
|---|---|---|---|---|---|---|---|
| **openai** | `gpt-6.3-astra` | `openai-direct` | ✓ 0.5× (`/v1/batches`); ◐ 2h 0.7× / 8h 0.6× | ✗ (dropped ≥6.2) | ✓ 1× | ✓ 2× (`fast`/`priority`) | ✗ |
| **openai** | `gpt-6.3-astra` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✗ | ✓ 1× `[Z]` | ✓ 2× (`openai/fast`) `[Z]` | ✗ |
| **openai** | `gpt-6.2-astra / gpt-6.2-sol` | `openai-direct` | ✓ 0.5× (`/v1/batches`); ◐ 2h 0.7× / 8h 0.6× | ✗ (dropped ≥6.2) | ✓ 1× | ✓ 2× (`fast`/`priority`) | ✓ 3× promo→2027-02-28, else 6× |
| **openai** | `gpt-6.2-astra / gpt-6.2-sol` | `azure-openai` | ◐ 0.5× (Batch deploy) | ✓ 0.5× (`flex`, Global Std) | ✓ 1× | ✓ 2× (`priority`) | ✗ |
| **openai** | `gpt-6.2-astra / gpt-6.2-sol` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✗ | ✓ 1× `[Z]` | ✓ 2× (`openai/fast`) `[Z]` | ✓ 3× (`openai/ultrafast`) `[Z]` |
| **openai** | `gpt-6.1-sol / gpt-6-astra` | `openai-direct` | ✓ 0.5× (`/v1/batches`) | ✓ 0.5× (`flex`) | ✓ 1× | ✓ 2× (`fast`/`priority`) | ✓ 6× (`ultrafast`) |
| **openai** | `gpt-6.1-sol / gpt-6-astra` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✓ 0.5× (`openai/flex`) `[Z]` | ✓ 1× `[Z]` | ✓ 2× (`openai/fast`) `[Z]` | ✓ 6× (`openai/ultrafast`) `[Z]` |
| **openai** | `gpt-6-sol / gpt-6-luna` | `openai-direct` | ✓ 0.5× (`/v1/batches`; luna ◐ 2h/8h) | ✓ 0.5× (`flex`) | ✓ 1× | ✓ 2× (`fast`/`priority`) | ✗ |
| **openai** | `gpt-6-sol / gpt-6-luna` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✓ 0.5× (`openai/flex`) `[Z]` | ✓ 1× `[Z]` | ✓ 2× (`openai/fast`) `[Z]` | ✗ |
| **openai** | `gpt-5.6 / o3 / o4-mini` | `openai-direct` | ✓ 0.5× (`/v1/batches`) | ✓ 0.5× (`flex`) | ✓ 1× | ✓ 2× (`fast`/`priority`) | ✗ |
| **anthropic** | `claude-opus-5-5` | `anthropic-direct` | ✓ 0.5× (`/v1/messages/batches`) | ✗ | ✓ 1× | ✓ 2× (`speed: "fast"`, cache split) | ✗ |
| **anthropic** | `claude-opus-5-5` | `azure-openai (Foundry)` | ◐ 0.5× | ✗ | ✓ 1× | ✓ 2× (`-fast` alias, cache split) | ✗ |
| **anthropic** | `claude-opus-5-5` | `aws-bedrock` | ◐ 0.5× (Batch) | ✗ (Claude disabled) | ✓ 1× | ✗ (Claude disabled) | ✗ |
| **anthropic** | `claude-opus-5-5` | `claude-platform-aws` | ✓ 0.5× (`/v1/messages/batches`) | ✗ | ✓ 1× | ✗ | ✗ |
| **anthropic** | `claude-opus-5-5` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✗ | ✓ 1× `[Z]` | ✓ 2× (`anthropic/fast`, non-ZDR) | ✗ |
| **anthropic** | `claude-fable-5-2 / claude-mythos-5-2` | `anthropic-direct` | ✓ 0.5× (`/v1/messages/batches`) | ✗ | ✓ 1× | ✓ 2× (`speed: "fast"`, cache split) | ✗ |
| **anthropic** | `claude-fable-5-2 / claude-mythos-5-2` | `google-vertex` | ✗ | ✗ | ✓ 1× | ✓ 2× (`speed: "fast"`, no beta hdr) | ✗ |
| **anthropic** | `claude-fable-5-2 / claude-mythos-5-2` | `azure-openai (Foundry)` | ◐ 0.5× | ✗ | ✓ 1× | ✓ 2× (`-fast` alias, cache split) | ✗ |
| **anthropic** | `claude-fable-5-2` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✗ | ✓ 1× | ✓ 2× (`anthropic/fast`, non-ZDR) | ✗ |
| **anthropic** | `claude-sonnet-5-5 / claude-haiku-5-5` | `anthropic-direct` | ✓ 0.5× (`/v1/messages/batches`) | ✗ | ✓ 1× | ✗ | ✗ |
| **google** | `gemini-4-carbon / neon / hydrogen` | `google-dev` | ✓ 0.5× (`batchGenerateContent`) | ✓ 0.5× (`config.serviceTier`) | ✓ 1× | ✓ 1.75–2× (`config.serviceTier`) | ✗ |
| **google** | `gemini-4-carbon / neon / hydrogen` | `google-vertex` | ◐ 0.5× (`deferred`, non-ZDR, global) | ✗ (capped at 3.8) | ✓ 1× | ✓ 1.8× (dual headers) | ✗ |
| **google** | `gemini-4-carbon / neon / hydrogen` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✓ 0.5× (`google-ai-studio/flex`, non-ZDR) | ✓ 1× `[Z]` | ✓ 1.8× (`vertex/priority`, `ai-studio`) `[Z]` | ✗ |
| **google** | `gemini-4-argon` | `google-dev` | ✓ 0.5× (`batchGenerateContent`) | ✓ 0.5× (`config.serviceTier`) | ✓ 1× | ✓ 1.75–2× (`config.serviceTier`) | ✗ |
| **google** | `gemini-4-argon` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✗ (not on OR `ai-studio/flex`) | ✓ 1× `[Z]` | ✓ 1.8× (`vertex/priority`) `[Z]` | ✗ |
| **google** | `gemini-3.8-flash (and 3.x / 2.5-flash-lite)` | `google-dev` | ✓ 0.5× (`batchGenerateContent`) | ✓ 0.5× (`config.serviceTier`) | ✓ 1× | ✓ 1.75–2× (`config.serviceTier`) | ✗ |
| **google** | `gemini-3.8-flash (and 3.x)` | `google-vertex` | ◐ 0.5× (`deferred`, non-ZDR, global) | ✓ 0.5× (dual headers, global) | ✓ 1× | ✓ 1.8× (dual headers) | ✗ |
| **google** | `gemini-3.8-flash` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✓ 0.5× (`vertex/flex`, `ai-studio/flex`) `[Z]` | ✓ 1× `[Z]` | ✓ 1.8× (`vertex/priority`) `[Z]` | ✗ |
| **xai** | `grok-4.7 / 4.6 / 4.5 / 4.3` | `xai` | ✓ 0.8× (-20%, `/v1/batches`) | ✗ | ✓ 1× | ✓ 2× (`priority`) | ✗ |
| **xai** | `grok-4.7 / 4.6 / 4.3` | `openrouter` | ✓ 0.8× (-20%, `:batch`, non-ZDR) | ✗ | ✓ 1× `[Z]` | ✓ 2× (`xai/zdr/priority`) `[Z]` | ✗ |
| **deepseek** | `deepseek-v4-pro / deepseek-flash (v4.1)` | `deepseek-direct` | ✗ | ✗ (clock 0.5× off-peak UTC) | ✓ 1× | ✗ | ✗ |
| **deepseek** | `deepseek-v4-pro` | `openrouter` | ✗ | ✓ `deepinfra/fp8/flex` `[Z]` | ✓ 1× `[Z]` | ✓ `deepinfra/fp8/priority` `[Z]` | ✗ |
| **deepseek** | `deepseek-v4.1-flash` | `openrouter` | ✓ ~0.5× (non-ZDR) | ✓ `deepinfra/fp8/flex` `[Z]` | ✓ 1× `[Z]` | ✓ `deepinfra/fp8`, `parasail`, `crusoe` `[Z]` | ✗ |
| **moonshot** | `kimi-k3.1-pro / kimi-k2.7-code` | `moonshotai` | ◐ `/v1/batches` | ✗ | ✓ 1× | ✓ 2× (`-highspeed` alias) | ✗ |
| **moonshot** | `kimi-k3.1-pro` | `openrouter` | ✗ (`:batch` is fp4-only, BANNED) | ✗ | ✓ 1× (`bf16`/`fp8`) | ✓ `alibaba/prime` (`moonshot/highspeed` mxfp4 BANNED) | ✗ |
| **z-ai** | `glm-5.4` | `zai` | ✗ | ✗ (Coding Plan clock 0.5× pts) | ✓ 1× | ✗ | ✗ |
| **z-ai** | `glm-5.3` | `zai` | ✗ | ✗ (Coding Plan clock 0.5× pts) | ✓ 1× | ✓ 2× (`glm-5.3-highspeed` alias) | ✗ |
| **z-ai** | `glm-5.3` | `openrouter` | ✓ `together` `:batch` (non-ZDR) | ✓ 0.5× (`fireworks/flex`, `spot/flex`) `[Z]` | ✓ 1× `[Z]` | ✓ 1.5× (`baseten/fast` fp8, `fireworks`, `alibaba`) `[Z]` | ✗ |
| **z-ai** | `glm-5.3-flash` | `zai` | ✗ | ✗ (Coding Plan clock 0.5× pts) | ✓ 1× | ✓ 2.5× (`glm-5.3-flashx`, API key only) | ✗ |
| **z-ai** | `glm-5.3-flash` | `openrouter` | ✓ `together` `:batch` (non-ZDR) | ✓ 0.5× (`fireworks/flex`, `spot/flex`) `[Z]` | ✓ 1× `[Z]` | ✗ (all priority eps fp4/nvfp4 BANNED) | ✗ |
| **mistral** | `mistral-large / medium` | `mistral` | ◐ 0.5× (Batch) | ✗ | ✓ 1× (`standard_only`) | ✓ 1.75× (`service_tier: "auto"`, enterprise) | ✗ |
| **meta / oss** | `nova / qwen / gpt-oss / deepseek` | `aws-bedrock` | ◐ 0.5× (Batch) | ✓ 0.5× (`serviceTier.type`) | ✓ 1× | ✓ 1.75× (`serviceTier.type`) | ✗ |
| **meta / oss** | `serverless models` | `fireworks` | ✗ (Batch paused) | ✓ 0.5× (`service_tier: "spot"`) | ✓ 1× | ✓ ~1.5× (`service_tier: "priority"`) | ✗ |
| **meta / oss** | `llama-3.3-70b / gpt-oss-*` | `groq` | ◐ 0.5× (no cache stack) | ✗ (blocked (1.0× burst trap!)) | ✓ 1× (LPU) | ✗ | ✗ |
| **meta / oss** | `llama-3.3-70b / gpt-oss-*` | `cerebras` | ◐ 0.5× (private preview) | ✗ (blocked (1.0× preview trap!)) | ✓ 1× | ✓ 1× preview (dedicated only) | ✗ |

---

> **Staleness & Drift Protection**: This table is generated directly from `pi-gear`'s internal `MODEL_COMPATIBILITY_MATRIX` dataset (`src/surfaces/compatibility-matrix.ts`) and verified against primary vendor docs + live OpenRouter `/endpoints` via `npm run inspect:tiers -- --live`. Spot a drift in the wild? Run `/gear report [code] --open` — see [`REPORTING-TRANSPORT-ISSUE.md`](../REPORTING-TRANSPORT-ISSUE.md).
