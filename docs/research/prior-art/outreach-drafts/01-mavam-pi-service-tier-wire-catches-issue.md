<!-- Target: https://github.com/mavam/pi-service-tier/issues/new (Day 1 — 100% PURE BUG REPORT: zero mention of pi-gear or RFC-0001) -->
<!-- Title: Three provider wire-mapping catches in `domain.ts` (Anthropic `/fast`, Vertex PayGo dual header + Gemini 4 `flex`, OpenAI Direct `gpt-6.2` / Codex `flex`) -->

Hi Matthias — thanks for building `pi-service-tier` (and `pi-fancy-footer` / `pi-agents`, the zero-dep `pi.events` pattern is super clean!).

While checking provider service-tier wire formats against current (Dec 2026) official API docs and Pi's `@earendil-works/pi-ai` adapters, I spotted three small wire mismatches in `domain.ts` that might be helpful:

### 1. Anthropic `priority` sends `service_tier: "auto"` instead of `speed: "fast"` (`domain.ts:74`)
Currently:
```ts
anthropic: {
  ...
  tiers: [tier("priority", "auto"), tier("standard", "standard_only")],
  fastTier: "priority",
}
```
On Anthropic's Messages API, `service_tier: "auto" | "standard_only"` controls **enterprise Priority Tier capacity commitments**, whereas interactive **Fast Mode** (2× speed on `claude-opus-5-5`, `claude-fable-5-2`, `claude-mythos-5-2`, and `claude-opus-5` with beta `fast-mode-2026-02-01`) is controlled by top-level **`speed: "fast"`** (not `service_tier`). For non-enterprise / OAuth / standard API accounts, running `/fast` currently sends `service_tier: "auto"`, which runs at standard speed rather than Fast Mode.

### 2. Google Vertex AI PayGo header + Gemini 4 `flex` ceiling (`domain.ts:171–186`)
Two small nuances on `google-vertex`:
- For GCP projects without Provisioned Throughput reservations, Vertex PayGo Priority/Flex expects **both** `X-Vertex-AI-LLM-Request-Type: shared` **and** `X-Vertex-AI-LLM-Shared-Request-Type: flex | priority`. (Note: omitting `X-Vertex-AI-LLM-Request-Type: shared` is reasonable if you specifically want Provisioned Throughput to take precedence when present, though PayGo-only accounts may not reliably engage without it.)
- Vertex AI PayGo `flex` is currently capped at Gemini 3.8 and older — Gemini 4 models support `priority` on Vertex, and synchronous `flex` on the Gemini Developer API (`google`), not Vertex PayGo.

### 3. OpenAI `flex` availability on `openai-codex` and `gpt-6.2-*` (`domain.ts:57–70`)
- `openai-codex` (ChatGPT OAuth backend) exposes `priority` and `ultrafast` depending on plan, but does not offer `flex` processing.
- On OpenAI Direct (`api.openai.com`), `gpt-6.2-astra` and `gpt-6.2-sol` dropped synchronous `service_tier: "flex"` (keeping `flex` on `gpt-6.1*`, `gpt-6-astra`, `o3`, and on Azure OpenAI `gpt-6.2*`).

Hope these notes save you some digging — happy to send a small PR for any of them if helpful!
