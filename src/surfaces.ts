import { readGearCache } from "./cache.ts";
import {
	ALLOWED_NON_FP4_QUANTIZATIONS,
	OPENROUTER_CACHE_TTL_MS,
	normalizeModelId,
	type AccountPredicate,
	type CapabilityAssessment,
	type CapabilitySupport,
	type GearConfigFile,
	type GearMode,
	type ModelEligibilityRule,
	type PiModelApi,
	type SurfaceGearPolicy,
	type SurfaceId,
} from "./types.ts";

/**
 * Centrally validated table for cloud endpoints that encode identical model checkpoints
 * as separate deployment suffixes (ADR-0004 QST-DEPLOYMENT-ALIAS-RULE Option B).
 */
export const VERIFIED_SAME_CHECKPOINT_ALIASES: Record<
	string,
	{ surface: SurfaceId; gear: GearMode; targetModelId: string; attestedBy: string }
> = {
	"azure-openai:fast:claude-opus-5-5": {
		surface: "azure-openai",
		gear: "fast",
		targetModelId: "claude-opus-5-5-fast",
		attestedBy: "Anthropic Microsoft Foundry fast-mode docs (2026-12-04)",
	},
	"azure-openai:fast:claude-fable-5-2": {
		surface: "azure-openai",
		gear: "fast",
		targetModelId: "claude-fable-5-2-fast",
		attestedBy: "Anthropic Microsoft Foundry fast-mode docs (2026-12-04)",
	},
	"azure-openai:fast:claude-mythos-5-2": {
		surface: "azure-openai",
		gear: "fast",
		targetModelId: "claude-mythos-5-2-fast",
		attestedBy: "Anthropic Microsoft Foundry fast-mode docs (2026-12-04)",
	},
};

export function resolveSurfaceId(
	provider: string | undefined,
	api?: PiModelApi,
	baseUrl?: string,
): SurfaceId | undefined {
	const p = (provider ?? "").trim().toLowerCase();
	const a = (api ?? "").trim().toLowerCase();
	const u = (baseUrl ?? "").trim().toLowerCase();

	if (p === "openrouter" || u.includes("openrouter.ai")) return "openrouter";
	if (p === "amazon-bedrock" || a === "bedrock-converse-stream") {
		return "aws-bedrock";
	}
	if (a === "anthropic-messages" && (u.includes("amazonaws.com") || u.includes("aws"))) {
		return "claude-platform-aws";
	}
	if (u.includes("bedrock-runtime.")) {
		return "aws-bedrock";
	}
	if (p === "google-vertex" || a === "google-vertex" || u.includes("aiplatform.googleapis.com")) {
		return "google-vertex";
	}
	if (p === "google" || a === "google-generative-ai" || u.includes("generativelanguage.googleapis.com")) {
		return "google-dev";
	}
	if (
		p === "azure" ||
		p === "azure-openai" ||
		a === "azure-openai-responses" ||
		u.includes(".openai.azure.com") ||
		u.includes(".services.ai.azure.com")
	) {
		return "azure-openai";
	}
	if (p === "anthropic" || p.startsWith("anthropic-")) {
		if (u.includes("amazonaws.com") || u.includes("aws")) return "claude-platform-aws";
		return "anthropic-direct";
	}
	if (p === "openai" || p === "openai-codex") return "openai-direct";
	if (p.startsWith("openai-") && p !== "openai-codex-fast" && p !== "openai-codex-ultrafast") {
		return "openai-direct";
	}
	if (p === "deepseek") return "deepseek-direct";
	if (p === "xai") return "xai";
	if (p === "groq") return "groq";
	if (p === "cerebras" || u.includes("api.cerebras.ai")) return "cerebras";
	if (p === "fireworks") return "fireworks";
	if (p === "mistral") return "mistral";
	if (p === "together") return "together";
	if (p === "cohere") return "cohere";
	return undefined;
}

const VERIFIED_DATE = "2026-12-15";

export const SURFACE_GEAR_POLICIES: SurfaceGearPolicy[] = [
	// ─── OpenRouter ──────────────────────────────────────────────────────────
	{
		surface: "openrouter",
		gear: "normal",
		defaultWire: { kind: "openrouter", serviceTier: "default", quantizations: [...ALLOWED_NON_FP4_QUANTIZATIONS] },
		verify: { sources: ["json.service_tier", "json.usage.service_tier"], engagedValues: ["default", "standard"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		cachePool: "openrouter-default",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "or-normal-all", match: { type: "all" }, status: "supported", priceMultiplier: 1.0, reason: "Pins service_tier: default and bans fp4/int4 quantizations", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://openrouter.ai/docs/guides/features/service-tiers.md",
	},
	{
		surface: "openrouter",
		gear: "slow",
		defaultWire: { kind: "openrouter", serviceTier: "flex", quantizations: [...ALLOWED_NON_FP4_QUANTIZATIONS] },
		verify: { sources: ["json.service_tier", "json.usage.service_tier"], engagedValues: ["flex"], slippedValues: ["default", "standard", "priority"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		cachePool: "openrouter-flex",
		zdrCompatible: true,
		strictSupported: true,
		probe: { method: "canary", maxCostUsd: 0.01 },
		rules: [],
		sourceDocUrl: "https://openrouter.ai/docs/guides/features/service-tiers.md",
	},
	{
		surface: "openrouter",
		gear: "async",
		defaultWire: { kind: "async-job", mode: "batch", endpoint: "/api/v1/batches", completionWindow: "24h" },
		verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		cachePool: "openrouter-batch",
		zdrCompatible: false,
		strictSupported: true,
		rules: [
			{
				id: "or-batch-zdr-block",
				match: { type: "all" },
				accountPredicate: "zdr_required",
				status: "unsupported",
				reason: "OpenRouter Batch retains requests/results 30 days and cannot run when zdrRequired is active",
				lastVerified: VERIFIED_DATE,
			},
			{
				id: "or-batch-core",
				match: { type: "all" },
				status: "supported",
				priceMultiplier: 0.5,
				reason: "OpenRouter Batch API (/api/v1/batches, ~50% off, detached /async)",
				lastVerified: VERIFIED_DATE,
			},
		],
		sourceDocUrl: "https://openrouter.ai/docs/guides/features/batch-api",
	},
	{
		surface: "openrouter",
		gear: "fast",
		defaultWire: { kind: "openrouter", serviceTier: "priority", quantizations: [...ALLOWED_NON_FP4_QUANTIZATIONS] },
		verify: { sources: ["json.service_tier", "json.usage.service_tier"], engagedValues: ["priority", "fast", "turbo", "highspeed", "prime"], slippedValues: ["default", "standard"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		cachePool: "openrouter-priority",
		zdrCompatible: true,
		strictSupported: true,
		rules: [],
		sourceDocUrl: "https://openrouter.ai/docs/guides/features/service-tiers.md",
	},
	{
		surface: "openrouter",
		gear: "ultrafast",
		defaultWire: { kind: "openrouter", serviceTier: "ultrafast", quantizations: [...ALLOWED_NON_FP4_QUANTIZATIONS] },
		verify: { sources: ["json.service_tier", "json.usage.service_tier"], engagedValues: ["ultrafast"], slippedValues: ["default", "standard", "priority"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		cachePool: "openrouter-ultrafast",
		zdrCompatible: true,
		strictSupported: true,
		rules: [],
		sourceDocUrl: "https://openrouter.ai/docs/guides/features/service-tiers.md",
	},

	// ─── Google Gemini Developer API (google-dev) ────────────────────────────
	{
		surface: "google-dev",
		gear: "slow",
		defaultWire: { kind: "google-genai-config", serviceTier: "flex" },
		verify: { sources: ["header.x-gemini-service-tier", "chunk.usageMetadata.serviceTier"], engagedValues: ["flex"], slippedValues: ["standard", "default"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "hard-error",
		cachePool: "google-dev-shared",
		zdrCompatible: true,
		strictSupported: false,
		probe: { method: "canary", maxCostUsd: 0.01 },
		rules: [
			{
				id: "gdev-flex-deny-oauth",
				match: { type: "all" },
				accountPredicate: "subscription_oauth",
				status: "unsupported",
				reason: "Google subscription sign-in (OAuth / AI Ultra) uses included plan quota; flex requires a paid Gemini Developer API key",
				lastVerified: VERIFIED_DATE,
			},
			{
				id: "gdev-flex-deny-25-non-lite",
				match: { type: "regex", pattern: "^gemini-2\\.5-(pro|flash(?!-lite))" },
				status: "unsupported",
				reason: "Gemini Dev API flex only supports gemini-2.5-flash-lite from the 2.5 family (excludes 2.5 Pro and 2.5 Flash)",
				lastVerified: VERIFIED_DATE,
			},
			{ id: "gdev-flex-core", match: { type: "regex", pattern: "^gemini-(4|3(\\.|-|$)|2\\.5-flash-lite)" }, status: "supported", priceMultiplier: 0.5, reason: "Gemini Dev API flex (50% off, params.config.serviceTier)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://ai.google.dev/gemini-api/docs/flex-inference",
	},
	{
		surface: "google-dev",
		gear: "fast",
		defaultWire: { kind: "google-genai-config", serviceTier: "priority" },
		verify: { sources: ["header.x-gemini-service-tier", "chunk.usageMetadata.serviceTier"], engagedValues: ["priority"], slippedValues: ["standard", "default"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "documented-downgrade",
		cachePool: "google-dev-shared",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{
				id: "gdev-priority-deny-oauth",
				match: { type: "all" },
				accountPredicate: "subscription_oauth",
				status: "unsupported",
				reason: "Google subscription sign-in (OAuth / AI Ultra) uses included plan quota; priority requires a paid Gemini Developer API key",
				lastVerified: VERIFIED_DATE,
			},
			{
				id: "gdev-priority-deny-25-non-lite",
				match: { type: "regex", pattern: "^gemini-2\\.5-(pro|flash(?!-lite))" },
				status: "unsupported",
				reason: "Gemini Dev API priority only supports gemini-2.5-flash-lite from the 2.5 family (excludes 2.5 Pro and 2.5 Flash)",
				lastVerified: VERIFIED_DATE,
			},
			{ id: "gdev-priority-core", match: { type: "regex", pattern: "^gemini-(4|3(\\.|-|$)|2\\.5-flash-lite)" }, status: "supported", priceMultiplier: 1.8, reason: "Gemini Dev API priority (1.75x–2.0x, params.config.serviceTier)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://ai.google.dev/gemini-api/docs/priority-inference",
	},
	{
		surface: "google-dev",
		gear: "async",
		defaultWire: { kind: "async-job", mode: "batch", endpoint: "batchGenerateContent", completionWindow: "24h" },
		verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "hard-error",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "gdev-async-batch", match: { type: "regex", pattern: "^gemini-(4|3\\.|2\\.5)" }, status: "supported", priceMultiplier: 0.5, reason: "Gemini Dev API batchGenerateContent (50% off, detached /async)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://ai.google.dev/gemini-api/docs/batch-api",
	},

	// ─── Google Vertex AI (google-vertex) ────────────────────────────────────
	{
		surface: "google-vertex",
		gear: "slow",
		defaultWire: {
			kind: "headers",
			headers: {
				"X-Vertex-AI-LLM-Request-Type": "shared",
				"X-Vertex-AI-LLM-Shared-Request-Type": "flex",
			},
		},
		verify: { sources: ["chunk.usageMetadata.trafficType"], engagedValues: ["ON_DEMAND_FLEX", "flex"], slippedValues: ["ON_DEMAND", "ON_DEMAND_PRIORITY", "standard", "default"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "hard-error",
		cachePool: "google-vertex-shared",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "vtx-flex-deny-claude", match: { type: "regex", pattern: "claude" }, status: "unsupported", reason: "Claude on Google Cloud has no synchronous flex tier (Vertex PayGo flex is Gemini 3.x only)", lastVerified: VERIFIED_DATE },
			{ id: "vtx-flex-deny-gemini4", match: { type: "regex", pattern: "^gemini-4" }, status: "unsupported", reason: "Vertex PayGo flex excludes Gemini 4 (capped at Gemini 3.8); use google-dev/openrouter for sync flex or Vertex deferred", lastVerified: VERIFIED_DATE },
			{ id: "vtx-flex-gemini3", match: { type: "regex", pattern: "^gemini-3" }, status: "supported", priceMultiplier: 0.5, reason: "Vertex PayGo flex (0.5x, global endpoint, Gemini 3.8 and older)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/flex-paygo",
	},
	{
		surface: "google-vertex",
		gear: "fast",
		defaultWire: {
			kind: "headers",
			headers: {
				"X-Vertex-AI-LLM-Request-Type": "shared",
				"X-Vertex-AI-LLM-Shared-Request-Type": "priority",
			},
		},
		verify: { sources: ["chunk.usageMetadata.trafficType", "json.usage.speed"], engagedValues: ["ON_DEMAND_PRIORITY", "priority", "fast"], slippedValues: ["ON_DEMAND", "standard", "default"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "documented-downgrade",
		cachePool: "google-vertex-shared",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "vtx-fast-claude52", match: { type: "regex", pattern: "claude-(fable|mythos)-5[.-]2" }, status: "supported", priceMultiplier: 2.0, wireOverride: { kind: "body", field: "speed", value: "fast" }, reason: "Claude on Google Cloud fast mode (speed: fast, no beta header — fast-mode-2026-02-01 returns 400 on Google-managed Vertex)", lastVerified: VERIFIED_DATE },
			{ id: "vtx-fast-deny-claude-other", match: { type: "regex", pattern: "claude" }, status: "unsupported", reason: "Google-managed Claude on Vertex fast mode only supports Claude Fable/Mythos 5.2", lastVerified: VERIFIED_DATE },
			{ id: "vtx-priority-gemini", match: { type: "prefix", pattern: "gemini-" }, status: "supported", priceMultiplier: 1.8, reason: "Vertex PayGo priority (1.8x)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/priority-paygo",
	},
	{
		surface: "google-vertex",
		gear: "async",
		defaultWire: { kind: "async-job", mode: "deferred", endpoint: "interactions" },
		verify: { sources: ["none"], engagedValues: ["deferred"], slippedValues: ["ON_DEMAND", "standard", "default"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "hard-error",
		cachePool: "google-vertex-deferred",
		zdrCompatible: false,
		strictSupported: true,
		rules: [
			{ id: "vtx-deferred-zdr-block", match: { type: "all" }, accountPredicate: "zdr_required", status: "unsupported", reason: "Vertex deferred tier requires store:true and is incompatible with zdrRequired", lastVerified: VERIFIED_DATE },
			{ id: "vtx-deferred-gemini", match: { type: "regex", pattern: "^gemini-(4|3)" }, status: "supported", priceMultiplier: 0.5, reason: "Vertex Interactions deferred tier (0.5x, stateful 7d; never inline generateContentStream)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/deferred-tier",
	},

	// ─── Anthropic Direct ────────────────────────────────────────────────────
	{
		surface: "anthropic-direct",
		gear: "slow",
		verify: { sources: ["json.usage.service_tier"], engagedValues: ["flex"], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "anth-no-flex", match: { type: "all" }, status: "unsupported", reason: "Anthropic Direct has no synchronous flex tier (50% discount is async Message Batches only)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://platform.claude.com/docs/en/api/service-tiers",
	},
	{
		surface: "anthropic-direct",
		gear: "async",
		defaultWire: { kind: "async-job", mode: "batch", endpoint: "/v1/messages/batches", completionWindow: "24h" },
		verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "anth-async-batch", match: { type: "all" }, status: "supported", priceMultiplier: 0.5, reason: "Anthropic Message Batches API (/v1/messages/batches, 50% off, detached /async)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/batch-processing.md",
	},
	{
		surface: "anthropic-direct",
		gear: "ultrafast",
		verify: { sources: ["json.usage.speed"], engagedValues: ["ultrafast"], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "anth-no-ultrafast", match: { type: "all" }, status: "unsupported", reason: "Anthropic Direct has no ultrafast tier", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/fast-mode.md",
	},
	{
		surface: "anthropic-direct",
		gear: "fast",
		defaultWire: { kind: "body", field: "speed", value: "fast" },
		verify: { sources: ["json.usage.speed"], engagedValues: ["fast"], slippedValues: ["standard"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		cachePool: "anthropic-fast",
		zdrCompatible: true,
		strictSupported: true,
		rules: [
			{ id: "anth-fast-fable52", match: { type: "regex", pattern: "fable-5[.-]2" }, status: "supported", priceMultiplier: 2.0, reason: "Anthropic fast mode GA (2.0x)", lastVerified: VERIFIED_DATE },
			{ id: "anth-fast-mythos52", match: { type: "regex", pattern: "mythos-5[.-]2" }, status: "supported", priceMultiplier: 2.0, reason: "Anthropic fast mode GA (2.0x)", lastVerified: VERIFIED_DATE },
			{ id: "anth-fast-opus55", match: { type: "regex", pattern: "opus-5[.-]5" }, status: "supported", priceMultiplier: 2.0, reason: "Anthropic fast mode GA (2.0x)", lastVerified: VERIFIED_DATE },
			{ id: "anth-fast-opus5-preview", match: { type: "regex", pattern: "(^|[-/])opus-5($|[-@/])" }, status: "supported", priceMultiplier: 2.0, extraHeaders: { "anthropic-beta": "fast-mode-2026-02-01" }, reason: "Anthropic fast mode preview (requires fast-mode-2026-02-01 beta header)", lastVerified: VERIFIED_DATE },
			{ id: "anth-fast-retired-opus4", match: { type: "regex", pattern: "opus-4[.-][5678]" }, status: "unsupported", reason: "Anthropic fast mode retired on Claude Opus 4.5–4.8", lastVerified: VERIFIED_DATE },
			{ id: "anth-fast-no-sonnet-haiku", match: { type: "regex", pattern: "(sonnet-|haiku-|fable-5[.-]1|(^|[-/])fable-5($|[-@/])|mythos-5[.-]1|(^|[-/])mythos-5($|[-@/])|mythos-preview)" }, status: "unsupported", reason: "Anthropic fast mode excludes Sonnet, Haiku, and pre-5.2 Fable/Mythos", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/fast-mode.md",
	},

	// ─── AWS Bedrock & Claude Platform on AWS ────────────────────────────────
	{
		surface: "aws-bedrock",
		gear: "slow",
		defaultWire: { kind: "bedrock-converse", serviceTierType: "flex" },
		verify: { sources: ["json.serviceTier.type", "json.service_tier"], engagedValues: ["flex"], slippedValues: ["default"], modelCheckField: "provider-echoes-nothing" },
		fallbackBehavior: "spillover",
		cachePool: "bedrock-flex",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "bedrock-flex-no-claude", match: { type: "regex", pattern: "anthropic\\.|claude" }, status: "unsupported", reason: "AWS Bedrock disables Bedrock flex on all Anthropic Claude models", lastVerified: VERIFIED_DATE },
			{ id: "bedrock-flex-open", match: { type: "regex", pattern: "(nova|deepseek|qwen|mistral|gpt-oss)" }, status: "supported", priceMultiplier: 0.5, reason: "AWS Bedrock flex serviceTier (0.5x)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html",
	},
	{
		surface: "aws-bedrock",
		gear: "fast",
		defaultWire: { kind: "bedrock-converse", serviceTierType: "priority" },
		verify: { sources: ["json.serviceTier.type", "json.service_tier"], engagedValues: ["priority"], slippedValues: ["default"], modelCheckField: "provider-echoes-nothing" },
		fallbackBehavior: "spillover",
		cachePool: "bedrock-priority",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "bedrock-priority-no-claude", match: { type: "regex", pattern: "anthropic\\.|claude" }, status: "unsupported", reason: "AWS Bedrock disables priority serviceTier on all Anthropic Claude models", lastVerified: VERIFIED_DATE },
			{ id: "bedrock-priority-open", match: { type: "regex", pattern: "(nova|deepseek|qwen|mistral|gpt-oss)" }, status: "supported", priceMultiplier: 1.75, reason: "AWS Bedrock priority serviceTier (1.75x)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html",
	},
	{
		surface: "claude-platform-aws",
		gear: "slow",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "cpa-no-flex", match: { type: "all" }, status: "unsupported", reason: "Claude Platform on AWS excludes flex (Batches only)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws",
	},
	{
		surface: "claude-platform-aws",
		gear: "fast",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "cpa-no-fast", match: { type: "all" }, status: "unsupported", reason: "Claude Platform on AWS excludes speed: fast", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws",
	},
	{
		surface: "claude-platform-aws",
		gear: "async",
		defaultWire: { kind: "async-job", mode: "batch", endpoint: "/v1/messages/batches", completionWindow: "24h" },
		verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "cpa-async-batch", match: { type: "all" }, status: "supported", priceMultiplier: 0.5, reason: "Claude Platform on AWS Message Batches API (50% off, detached /async)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws",
	},

	// ─── OpenAI Direct vs. Azure OpenAI ──────────────────────────────────────
	{
		surface: "openai-direct",
		gear: "slow",
		defaultWire: { kind: "body", field: "service_tier", value: "flex" },
		verify: { sources: ["json.service_tier"], engagedValues: ["flex"], slippedValues: ["default", "standard"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		cachePool: "openai-sync",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{
				id: "oai-flex-deny-oauth",
				match: { type: "all" },
				accountPredicate: "subscription_oauth",
				status: "unsupported",
				reason: "ChatGPT subscription sign-in (OAuth) uses included plan quota and rejects API pay-per-token service_tier 'flex'",
				lastVerified: VERIFIED_DATE,
			},
			{ id: "oai-flex-deny-62", match: { type: "regex", pattern: "^(gpt-6[.-][2-9]|gpt-[7-9])" }, status: "unsupported", reason: "OpenAI Direct excluded gpt-6.2+ (incl. gpt-6.3-astra) from flex (use async /v1/batches, Responses 2h/8h Background Windows, or Azure OpenAI flex)", lastVerified: VERIFIED_DATE },
			{ id: "oai-flex-eligible", match: { type: "regex", pattern: "^(gpt-6[.-]1|gpt-6-(astra|sol|luna)|gpt-5[.-]6|o3|o4-mini)" }, status: "supported", priceMultiplier: 0.5, reason: "OpenAI Direct flex processing (0.5x)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://developers.openai.com/api/docs/guides/flex-processing",
	},
	{
		surface: "openai-direct",
		gear: "async",
		defaultWire: { kind: "async-job", mode: "batch", endpoint: "/v1/batches", completionWindow: "24h" },
		verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		cachePool: "openai-batch",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "oai-async-batch", match: { type: "all" }, status: "supported", priceMultiplier: 0.5, reason: "OpenAI Batch API (/v1/batches, 50% off, 24h window incl. gpt-6.2-*)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://developers.openai.com/api/docs/guides/batch",
	},
	{
		surface: "openai-direct",
		gear: "fast",
		defaultWire: { kind: "body", field: "service_tier", value: "priority" },
		verify: { sources: ["json.service_tier"], engagedValues: ["priority", "fast"], slippedValues: ["default", "standard", "auto"], modelCheckField: "json.model" },
		fallbackBehavior: "documented-downgrade",
		cachePool: "openai-sync",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{
				id: "oai-fast-deny-oauth",
				match: { type: "all" },
				accountPredicate: "subscription_oauth",
				status: "unsupported",
				reason: "ChatGPT subscription sign-in (OAuth) uses OpenAI's managed 'auto' plan scheduler and ignores API pay-per-token priority/ultrafast tiers",
				lastVerified: VERIFIED_DATE,
			},
			{ id: "oai-fast", match: { type: "regex", pattern: "^(gpt-6|gpt-5|o3|o4-mini)" }, status: "supported", priceMultiplier: 2.0, reason: "OpenAI Fast / Priority mode (silently downgrades above >50%/15m ramp)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://developers.openai.com/api/docs/guides/fast-mode",
	},
	{
		surface: "openai-direct",
		gear: "ultrafast",
		defaultWire: { kind: "body", field: "service_tier", value: "ultrafast" },
		verify: { sources: ["json.service_tier"], engagedValues: ["ultrafast"], slippedValues: ["default", "priority", "fast", "auto"], modelCheckField: "json.model" },
		fallbackBehavior: "documented-downgrade",
		cachePool: "openai-sync",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{
				id: "oai-ultrafast-deny-oauth",
				match: { type: "all" },
				accountPredicate: "subscription_oauth",
				status: "unsupported",
				reason: "ChatGPT subscription sign-in (OAuth) uses OpenAI's managed 'auto' plan scheduler and ignores API pay-per-token priority/ultrafast tiers",
				lastVerified: VERIFIED_DATE,
			},
			{ id: "oai-ultrafast-62", match: { type: "regex", pattern: "^gpt-6[.-]2-(astra|sol)" }, status: "supported", priceMultiplier: 3.0, reason: "GPT-6.2 ultrafast promo (3.0x until 2027-02-28, then 6.0x)", lastVerified: VERIFIED_DATE, validUntil: "2027-02-28", afterValidUntil: { status: "supported", priceMultiplier: 6.0 } },
			{ id: "oai-ultrafast-6", match: { type: "regex", pattern: "^(gpt-6-astra|gpt-6[.-]1-sol)" }, status: "supported", priceMultiplier: 6.0, reason: "OpenAI ultrafast mode (6.0x)", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://developers.openai.com/api/docs/guides/ultrafast-mode",
	},
	{
		surface: "azure-openai",
		gear: "slow",
		defaultWire: { kind: "body", field: "service_tier", value: "flex" },
		verify: { sources: ["json.service_tier"], engagedValues: ["flex"], slippedValues: ["default", "standard"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		cachePool: "azure-sync",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "az-flex-gpt62", match: { type: "regex", pattern: "^(gpt-6[.-]2|gpt-6|o3|o4-mini)" }, status: "supported", priceMultiplier: 0.5, reason: "Azure OpenAI Global Standard flex (0.5x, incl. gpt-6.2-astra/sol)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/flex-processing",
	},
	{
		surface: "azure-openai",
		gear: "fast",
		defaultWire: { kind: "body", field: "service_tier", value: "priority" },
		verify: { sources: ["json.service_tier", "json.usage.speed"], engagedValues: ["priority", "fast"], slippedValues: ["default", "standard"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		cachePool: "azure-sync",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
			{ id: "az-foundry-claude-fast", match: { type: "regex", pattern: "claude-(opus-5[.-]5|fable-5[.-]2|mythos-5[.-]2)" }, status: "supported", priceMultiplier: 2.0, wireOverride: { kind: "deployment-alias", targetDeploymentSuffix: "-fast", attestedSameCheckpoint: true }, reason: "Foundry same-checkpoint -fast deployment alias bridge", lastVerified: VERIFIED_DATE },
			{ id: "az-priority-gpt", match: { type: "regex", pattern: "^(gpt-6|gpt-5|o3)" }, status: "supported", priceMultiplier: 2.0, reason: "Azure Priority processing", lastVerified: VERIFIED_DATE },
		],
		sourceDocUrl: "https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/priority-processing",
	},

	// ─── Secondary Providers (Groq, Cerebras, DeepSeek, Fireworks, xAI, Mistral, Together, Cohere) ──
	{
		surface: "groq",
		gear: "slow",
		verify: { sources: ["json.service_tier"], engagedValues: ["flex"], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "groq-flex-1x-trap", match: { type: "all" }, status: "unsupported", reason: "Groq service_tier: flex bills at 1.0x full price (rate-limit burst only, zero discount)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://console.groq.com/docs/flex-processing",
	},
	{
		surface: "cerebras",
		gear: "slow",
		verify: { sources: ["json.service_tier"], engagedValues: ["flex"], slippedValues: ["default", "auto"], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "cerebras-flex-1x-trap", match: { type: "all" }, status: "unsupported", reason: "Cerebras service_tier: flex bills at 1.0x full price during preview (dedicated-endpoint overflow quota only, zero discount)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://inference-docs.cerebras.ai/capabilities/service-tiers",
	},
	{
		surface: "cerebras",
		gear: "fast",
		defaultWire: { kind: "body", field: "service_tier", value: "priority" },
		verify: { sources: ["json.service_tier"], engagedValues: ["priority"], slippedValues: ["auto", "default", "flex"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "cerebras-priority", match: { type: "all" }, status: "supported", priceMultiplier: 1.0, reason: "Cerebras priority tier (dedicated endpoints only; 1.0x during preview; echoes auto on standard retry)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://inference-docs.cerebras.ai/capabilities/service-tiers",
	},
	{
		surface: "deepseek-direct",
		gear: "slow",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "deepseek-clock-offpeak-only", match: { type: "all" }, status: "unsupported", reason: "DeepSeek Direct has no per-request service_tier; automatic 50% off-peak pricing applies outside 01:00–04:00 and 06:00–10:00 UTC Mon–Fri (excl. Chinese public holidays)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://api-docs.deepseek.com/quick_start/pricing",
	},
	{
		surface: "deepseek-direct",
		gear: "fast",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "deepseek-no-priority", match: { type: "all" }, status: "unsupported", reason: "DeepSeek Direct has no per-request priority tier (use OpenRouter for DeepInfra/Parasail/Crusoe priority routes)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://api-docs.deepseek.com/quick_start/pricing",
	},
	{
		surface: "fireworks",
		gear: "slow",
		defaultWire: { kind: "body", field: "service_tier", value: "spot" },
		verify: { sources: ["json.service_tier"], engagedValues: ["spot"], slippedValues: ["default"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "fw-spot", match: { type: "all" }, status: "supported", priceMultiplier: 0.5, reason: "Fireworks service_tier: spot (0.5x, preserves wire model ID)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.fireworks.ai/serverless/serverless-modes",
	},
	{
		surface: "fireworks",
		gear: "fast",
		defaultWire: { kind: "body", field: "service_tier", value: "priority" },
		verify: { sources: ["json.service_tier"], engagedValues: ["priority"], slippedValues: ["default"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "fw-priority", match: { type: "all" }, status: "supported", priceMultiplier: 1.5, reason: "Fireworks service_tier: priority (preserves wire model ID)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.fireworks.ai/serverless/serverless-modes",
	},
	{
		surface: "fireworks",
		gear: "async",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "fw-batch-paused", match: { type: "all" }, status: "unsupported", reason: "Fireworks legacy 0.5x Batch API is paused", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.fireworks.ai/guides/batch-inference.md",
	},
	{
		surface: "xai",
		gear: "slow",
		verify: { sources: ["json.service_tier"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "xai-no-flex", match: { type: "all" }, status: "unsupported", reason: "xAI has no synchronous flex tier", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.x.ai/developers/pricing",
	},
	{
		surface: "xai",
		gear: "fast",
		defaultWire: { kind: "body", field: "service_tier", value: "priority" },
		verify: { sources: ["json.service_tier"], engagedValues: ["priority"], slippedValues: ["default"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "xai-priority", match: { type: "all" }, status: "supported", priceMultiplier: 2.0, reason: "xAI Priority processing (2.0x)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.x.ai/developers/advanced-api-usage/priority-processing",
	},
	{
		surface: "mistral",
		gear: "slow",
		verify: { sources: ["json.usage.service_tier"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "mistral-no-flex", match: { type: "all" }, status: "unsupported", reason: "Mistral has no synchronous flex tier (Batch API only)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.mistral.ai/inference/batch-processing",
	},
	{
		surface: "mistral",
		gear: "fast",
		defaultWire: { kind: "body", field: "service_tier", value: "auto" },
		verify: { sources: ["json.usage.service_tier"], engagedValues: ["priority"], slippedValues: ["standard"], modelCheckField: "json.model" },
		fallbackBehavior: "spillover",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "mistral-priority", match: { type: "all" }, status: "supported", priceMultiplier: 1.75, reason: "Mistral Priority Tier via service_tier: auto (1.75x; requires enterprise entitlement; spills over to standard)", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://docs.mistral.ai/inference/priority-tier",
	},
	{
		surface: "cohere",
		gear: "slow",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "provider-echoes-nothing" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "cohere-normal-only", match: { type: "all" }, status: "unsupported", reason: "Cohere Command models are normal-only", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://cohere.com/pricing",
	},
	{
		surface: "together",
		gear: "slow",
		verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
		fallbackBehavior: "none",
		zdrCompatible: true,
		strictSupported: false,
		rules: [{ id: "together-no-flex", match: { type: "all" }, status: "unsupported", reason: "Together AI has no synchronous flex discount on chat models", lastVerified: VERIFIED_DATE }],
		sourceDocUrl: "https://www.together.ai/pricing",
	},
];

export function findSurfaceGearPolicy(surface: SurfaceId | undefined, gear: GearMode): SurfaceGearPolicy | undefined {
	if (!surface) return undefined;
	return SURFACE_GEAR_POLICIES.find((p) => p.surface === surface && p.gear === gear);
}

function matchesRule(rule: ModelEligibilityRule, modelId: string): boolean {
	const m = normalizeModelId(modelId);
	if (rule.match.type === "all") return true;
	const pat = rule.match.pattern ?? "";
	if (rule.match.type === "prefix") return m.startsWith(pat.toLowerCase());
	if (rule.match.type === "regex") {
		try {
			return new RegExp(pat, "i").test(m);
		} catch {
			return false;
		}
	}
	return false;
}

function isAccountPredicateSatisfied(
	predicate: AccountPredicate,
	config: GearConfigFile,
	isUsingOAuth = false,
): boolean {
	if (predicate === "zdr_required") return Boolean(config.zdrRequired);
	if (predicate === "anthropic_priority_committed") return Boolean(config.anthropicPriorityCommitted);
	if (predicate === "subscription_oauth") return Boolean(isUsingOAuth);
	return false;
}

function isRuleExpired(rule: ModelEligibilityRule, nowMs: number): boolean {
	if (!rule.validUntil) return false;
	const expiryMs = Date.parse(`${rule.validUntil}T23:59:59Z`);
	return Number.isFinite(expiryMs) && nowMs > expiryMs;
}

export function evaluateRuleEligibility(
	rules: ModelEligibilityRule[],
	modelId: string,
	config: GearConfigFile = {},
	nowMs: number = Date.now(),
	isUsingOAuth = false,
): {
	support: CapabilitySupport;
	rule?: ModelEligibilityRule;
	reason: string;
	priceMultiplier?: number;
} {
	for (const rule of rules) {
		if (rule.accountPredicate && !isAccountPredicateSatisfied(rule.accountPredicate, config, isUsingOAuth)) {
			continue;
		}
		if (!matchesRule(rule, modelId)) continue;

		if (isRuleExpired(rule, nowMs)) {
			if (rule.afterValidUntil) {
				return {
					support: rule.afterValidUntil.status,
					rule,
					reason: `${rule.reason} (post-${rule.validUntil})`,
					priceMultiplier: rule.afterValidUntil.priceMultiplier,
				};
			}
			// Shipwright 5 Ref 1: absent afterValidUntil => forced "unknown" at expiry.
			return {
				support: "unknown",
				rule,
				reason: `rule "${rule.id}" expired after ${rule.validUntil}; treating as unknown`,
			};
		}
		return {
			support: rule.status,
			rule,
			reason: rule.reason,
			priceMultiplier: rule.priceMultiplier,
		};
	}
	return { support: "unknown", reason: "unrecognized model for this surface; telegraph will verify served tier" };
}

export function isAnthropicFastModel(modelId: string | undefined): boolean {
	const m = normalizeModelId(modelId);
	if (!m) return false;
	return (
		m.includes("fable-5-2") ||
		m.includes("fable-5.2") ||
		m.includes("mythos-5-2") ||
		m.includes("mythos-5.2") ||
		m.includes("opus-5-5") ||
		m.includes("opus-5.5") ||
		/(^|[-/])opus-5($|[-@/])/.test(m)
	);
}

export function needsAnthropicFastBetaHeader(modelId: string | undefined): boolean {
	const m = normalizeModelId(modelId);
	if (!m) return false;
	return /(^|[-/])opus-5($|[-@/])/.test(m) && !m.includes("opus-5-5") && !m.includes("opus-5.5");
}

/**
 * Resolve verified same-checkpoint cloud deployment alias if applicable (QST-DEPLOYMENT-ALIAS-RULE Option B).
 */
export function resolveSameCheckpointDeploymentAlias(
	surface: SurfaceId | undefined,
	gear: GearMode,
	modelId: string | undefined,
): { targetModelId: string; attestedBy: string } | undefined {
	if (!surface || !modelId) return undefined;
	const normalized = normalizeModelId(modelId);
	for (const entry of Object.values(VERIFIED_SAME_CHECKPOINT_ALIASES)) {
		if (entry.surface === surface && entry.gear === gear) {
			const baseStem = entry.targetModelId.replace(/-(fast|flex)$/, "");
			if (normalized === baseStem || normalized.endsWith(`/${baseStem}`)) {
				return { targetModelId: entry.targetModelId, attestedBy: entry.attestedBy };
			}
		}
	}
	return undefined;
}

/**
 * Static baseline capability evaluation using the Surface × Gear policy table (no network I/O).
 */
export function assessStaticGearCapability(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		nowMs?: number;
		isUsingOAuth?: boolean;
		cachePath?: string;
	},
): CapabilityAssessment {
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	if (gear === "normal") {
		return {
			support: "supported",
			source: "static",
			surface,
			reason: surface === "openrouter" ? "pins service_tier: default and bans fp4" : "uses standard provider routing",
			supportedGears: ["normal"],
		};
	}
	if (!provider) {
		return {
			support: "unknown",
			source: "unknown",
			reason: "no active provider selected",
			supportedGears: ["normal"],
		};
	}

	const supportedGears: GearMode[] = ["normal"];
	if (surface) {
		for (const g of ["slow", "fast", "async", "ultrafast"] as const) {
			const pol = findSurfaceGearPolicy(surface, g);
			if (!pol) continue;
			const evalRes = evaluateRuleEligibility(
				pol.rules,
				modelId ?? "",
				options?.config,
				options?.nowMs,
				options?.isUsingOAuth,
			);
			if (evalRes.support === "supported") supportedGears.push(g);
		}
	}

	if (options?.cachePath && gear !== "async") {
		const cache = readGearCache(options.cachePath);
		const key = `${surface ?? provider}:${modelId ?? "?"}:${gear}:${options.isUsingOAuth ? "oauth" : "key"}`;
		const rej = cache.rejectedGears?.[key];
		const now = options.nowMs ?? Date.now();
		if (rej && now - rej.rejectedAt < OPENROUTER_CACHE_TTL_MS) {
			return {
				support: "unsupported",
				source: "cache",
				surface,
				reason: rej.reason,
				supportedGears: supportedGears.filter((g) => g !== gear),
			};
		}
	}

	if (surface === "openrouter" && gear !== "async") {
		return {
			support: "unknown",
			source: "unknown",
			surface,
			cachePool: findSurfaceGearPolicy(surface, gear)?.cachePool,
			reason: "OpenRouter tier support depends on per-model endpoint catalog",
			supportedGears,
		};
	}

	const policy = findSurfaceGearPolicy(surface, gear);
	if (!policy) {
		return {
			support: "unknown",
			source: "unknown",
			surface,
			reason: `no static tier profile for ${surface ?? provider} ${gear}`,
			supportedGears,
		};
	}

	const evalRes = evaluateRuleEligibility(
		policy.rules,
		modelId ?? "",
		options?.config,
		options?.nowMs,
		options?.isUsingOAuth,
	);
	const effectiveWire = evalRes.rule?.wireOverride ?? policy.defaultWire;
	const alias =
		effectiveWire?.kind === "deployment-alias"
			? resolveSameCheckpointDeploymentAlias(surface, gear, modelId)
			: undefined;

	return {
		support: evalRes.support,
		source: evalRes.support === "unknown" ? "unknown" : "static",
		surface,
		matchedRule: evalRes.rule,
		effectiveWire,
		extraHeaders: evalRes.rule?.extraHeaders,
		aliasedDeployment: alias?.targetModelId,
		cachePool: policy.cachePool,
		reason: evalRes.reason,
		supportedGears,
	};
}

export function formatUnsupportedGearMessage(
	provider: string | undefined,
	modelId: string | undefined,
	requestedGear: GearMode,
	activeGear: GearMode,
	assessment: CapabilityAssessment,
	incidentCode: string,
): string {
	const target = `${provider ?? "?"}/${modelId ?? "?"}`;
	const supported = assessment.supportedGears.join(", ");
	return [
		`⚠︎ ${target} does not support gear:${requestedGear} (${assessment.reason}).`,
		`Supported gears on this model: ${supported}. Staying in gear:${activeGear}.`,
		`Incident ${incidentCode} — stale verdict? Run /gear report ${incidentCode} --open (or report: https://github.com/lumbroso-commons/pi-gear/issues/new?template=transport-issue.yml&title=Capability+verdict+${incidentCode})`,
	].join("\n");
}
