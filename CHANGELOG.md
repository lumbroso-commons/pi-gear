# Changelog

All notable changes to `pi-gear` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-07

### Added
- **Universal four-gear taxonomy (`/gear`, `/slow`, `/fast`, `/async`, `--gear`)**: Translates vendor-neutral gears — `async` (batch/deferred, ~50% off), `slow` (`flex`, 50% off), `normal` (standard), `fast` (`priority` / `speed: "fast"`), and `ultrafast` — across OpenRouter, Anthropic, OpenAI, Google Gemini, and Vertex AI (`X-Vertex-AI-LLM-Shared-Request-Type`), with friendly aliases (`flex`, `economy`, `batch`, `deferred`, `priority`, `nitro`, `standard`, `default`, `off`).
- **Engine-order telegraph verification**: Inspects `provider_stream_event` chunks (`service_tier`) and `after_provider_response` headers (`x-gemini-service-tier`, `x-vertex-ai-llm-shared-request-type`) to report truthfully in the TUI footer whether a requested gear `engaged` or `gear slipped`.
- **OpenRouter `402` pre-authorization guard**: Caps runaway output limits (`max_tokens`, `max_completion_tokens`, `max_output_tokens` > `65536`) across all OpenRouter requests — including `normal` gear on 1M-output models such as `google/gemini-4-carbon` and `google/gemini-4-hydrogen` — and bounds unset token limits to `65536` on non-normal tiers to prevent upfront daily credit-cap rejections.
- **Live endpoint & pricing inspector (`/gear status`)**: Queries OpenRouter's `/api/v1/models/{id}/endpoints` catalog to display available service tiers and per-million-token (`$ / 1M`) input/output pricing for the active model.
- **Branch-aware session persistence**: Stores gear shifts in Pi `CustomEntry` (`pi-gear.state`) entries so active gears restore cleanly across `/resume`, `/tree`, and `/fork` without polluting LLM context.

[Unreleased]: https://github.com/jlumbroso/pi-gear/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/jlumbroso/pi-gear/releases/tag/v0.1.0
