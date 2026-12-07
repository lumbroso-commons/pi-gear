# Changelog

All notable changes to `pi-gear` will be documented in this file.

## [0.1.0] - 2026-12-07

### Added
- **Four-gear universal interface (`/gear`, `/flex`, `/fast`, `--gear`)**: Supports `async`, `slow` (`flex`, 50% off), `normal`, `fast` (`priority` / `speed: "fast"`), and `ultrafast` across OpenRouter, Anthropic, OpenAI, Google Gemini, and Vertex AI.
- **Engine-order telegraph verification**: Inspects `provider_stream_event` chunks and `after_provider_response` headers to report `engaged` vs. `gear slipped` truthfully in the TUI footer.
- **OpenRouter 402 pre-authorization guard**: Bounds runaway default `max_tokens` (`65536`) on non-normal OpenRouter service-tier requests so 1M-context models pass daily key-limit pre-checks.
- **Live endpoint & pricing inspector (`/gear status`)**: Queries OpenRouter's model-endpoints catalog for available tiers and exact `$ / 1M` input/output rates.
