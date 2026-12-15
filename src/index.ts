/**
 * pi-gear — Universal cost-vs-time gearbox & engine-order telegraph for Pi.
 *
 * Named by Mint 5 (Claude Fable 5, Lumbroso HQ ledger №145); built by Graphite 4 & Pinion 4;
 * v0.3.0 schema reviewed by Shipwright 5 (Claude Fable 5).
 *
 * Core Invariants (ADR-0001, ADR-0002, ADR-0003, ADR-0004):
 *   - No Model Switching: a session is an individual mind; pi-gear never swaps to another model
 *     or suggests switching models when a gear is unavailable. (Same-checkpoint cloud aliases
 *     like Foundry `-fast` are bridged transparently via a central validated table.)
 *   - Distribution Invariance (BAN FP4): 4-bit quantizations (`fp4`, `mxfp4`, `nvfp4`, `int4`)
 *     are banned on OpenRouter routing and endpoint selection; unlabeled endpoints are surfaced
 *     as `quantization unverified`.
 *   - Surface × Gear Policy Matrix: keys on `(provider, api, baseUrl) × GearMode`, checks rule
 *     expiry (`validUntil` → `unknown`), enforces `strict` > `spillover` precedence, checks
 *     `modelVersion` drift, and warns on `cachePool` rebuilds above a dollar threshold.
 *
 * Commands (universal functional taxonomy — vendor-neutral):
 *   /slow [strict]                  Toggle 50%-off `slow` gear on/off for this session
 *   /fast [strict]                  Toggle priority `fast` gear on/off for this session
 *   /async [strict]                 Toggle queued/deferred `async` gear on/off for this session
 *   /gear [gear|strict|retry|status|off]
 *
 * CLI Flags:
 *   pi --gear slow [--strict] [--auto-retry]
 *
 * MIT License © 2026 Jérémie Lumbroso.
 */

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createBatchService } from "./batch/service.ts";
import { resolveDefaultJobsDir } from "./batch/spool.ts";
import { ASYNC_TEACHING_BRIDGE } from "./batch/types.ts";

export * from "./batch/types.ts";
export {
	BATCH_SUPPORTED_SURFACES,
	MAX_ITEMS_PER_JOB,
	cancelProviderBatch,
	pollProviderBatch,
	submitProviderBatch,
	supportsBatchSurface,
} from "./batch/adapters.ts";
export {
	estimateColdBatchCostUsd,
	findJobByIdempotencyKey,
	isBashTargetingGearJobs,
	isGearJobsProtectedPath,
	listGearJobs,
	readGearJob,
	resolveDefaultJobsDir,
	writeGearJob,
} from "./batch/spool.ts";
export { parseAsyncCommandArgs } from "./batch/service.ts";

export type GearMode = "async" | "slow" | "normal" | "fast" | "ultrafast";
export type CapabilitySupport = "supported" | "unsupported" | "unknown";

// ─── RFC-0001 Rev 3: Zero-Dependency Dual-Channel pi.events Protocol (protocol: 1) ─

export type PiServiceTier = "async" | "flex" | "standard" | "priority" | "ultrafast";
export type PiServiceTierVerification = "idle" | "armed" | "engaged" | "slipped" | "unverified";
export type PiServiceTierSlipCause = "busy" | "zdr" | "pinned" | "quota" | "unsupported" | "unknown";

export interface PiServiceTierStateEvent {
	protocol: 1;
	source: string;
	requestedTier: PiServiceTier;
	displayLabel?: string;
	strict?: boolean;
	paused?: boolean;
	provider?: string;
	modelId?: string;
	sessionId?: string;
	verification: PiServiceTierVerification;
	servedTier?: string;
	slipCause?: PiServiceTierSlipCause;
	expectedMultiplier?: number;
	timestamp: number;
}

export interface PiServiceTierTurnEvent {
	protocol: 1;
	source: string;
	provider?: string;
	modelId?: string;
	sessionId?: string;
	turnSeq?: number;
	responseId?: string;
	messageTimestamp?: number;
	requestedTier: PiServiceTier;
	servedTier?: string;
	verification: Exclude<PiServiceTierVerification, "idle" | "armed">;
	slipCause?: PiServiceTierSlipCause;
	billedMultiplier?: number;
	expectedMultiplier?: number;
	timestamp: number;
}

export interface PiServiceTierQueryEvent {
	protocol: 1;
	requester: string;
}

export interface PiGearCachePoolShiftEvent {
	protocol: 1;
	fromPool: string;
	toPool: string;
	contextTokens: number;
	estimatedRebuildUsd?: number;
	timestamp: number;
}

export interface PiGearPrivacyObservationEvent {
	protocol: 1;
	kind: "zdr_passive_fallback" | "strict_zdr_blocked" | "fp4_filtered" | "model_drift";
	modelId: string;
	expectedProvider?: string;
	observedProvider?: string;
	incidentCode?: string;
	timestamp: number;
}

export interface PiGearUnlockEvent {
	protocol: 1;
	phase: "armed" | "bound";
	watermarkIndex?: number;
	strippedMessages?: number;
	timestamp: number;
}

export function gearToServiceTier(gear: GearMode): PiServiceTier {
	switch (gear) {
		case "async":
			return "async";
		case "slow":
			return "flex";
		case "normal":
			return "standard";
		case "fast":
			return "priority";
		case "ultrafast":
			return "ultrafast";
	}
}

export type PiModelApi =
	| "openai-completions"
	| "openai-responses"
	| "azure-openai-responses"
	| "anthropic-messages"
	| "bedrock-converse-stream"
	| "google-generative-ai"
	| "google-vertex"
	| string;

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

export type AccountPredicate = "zdr_required" | "anthropic_priority_committed" | "subscription_oauth";

export type WireBinding =
	| { kind: "body"; field: "service_tier" | "speed"; value: string; extras?: Record<string, unknown> }
	| { kind: "google-genai-config"; serviceTier: "flex" | "priority" | "standard" }
	| { kind: "headers"; headers: Record<string, string> }
	| { kind: "bedrock-converse"; serviceTierType: "flex" | "priority" | "default" }
	| {
			kind: "openrouter";
			serviceTier: "flex" | "priority" | "ultrafast" | "default";
			strictAllowFallbacks?: false;
			quantizations?: string[];
	  }
	| { kind: "deployment-alias"; targetDeploymentSuffix: string; attestedSameCheckpoint: true }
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
	engagedValues: string[];
	slippedValues?: string[];
	modelCheckField: "chunk.modelVersion" | "json.model" | "provider-echoes-nothing";
}

export interface ModelEligibilityRule {
	id: string;
	match: { type: "all" | "prefix" | "regex"; pattern?: string };
	accountPredicate?: AccountPredicate;
	status: "supported" | "unsupported";
	priceMultiplier?: number;
	extraHeaders?: Record<string, string>;
	wireOverride?: WireBinding;
	reason: string;
	lastVerified: string;
	validUntil?: string;
	afterValidUntil?: { status: "supported" | "unknown"; priceMultiplier?: number };
}

export interface SurfaceGearPolicy {
	surface: SurfaceId;
	gear: GearMode;
	defaultWire?: WireBinding;
	verify: ServedTierSpec;
	fallbackBehavior: "spillover" | "documented-downgrade" | "hard-error" | "none";
	cachePool?: string;
	zdrCompatible: boolean;
	strictSupported: boolean;
	probe?: { method: "canary" | "docs-only"; maxCostUsd?: number };
	rules: ModelEligibilityRule[];
	sourceDocUrl: string;
}

export interface GearConfigFile {
	zdrRequired?: boolean;
	/** Default true: sends provider.data_collection="deny" on OpenRouter to block training & human-review endpoints. */
	blockHumanReview?: boolean;
	allowDataCollection?: boolean;
	/** Opt-in persistent permission for cross-endpoint encrypted reasoning migration (/gear unlock). */
	allowCrossEndpointMigrate?: boolean;
	/** Default true (ADR-0005 Option B): softly prefer a switchable provider family on OpenRouter normal when zdrRequired is false. */
	preferSwitchableFamily?: boolean;
	quietNotices?: boolean;
	quietZdrNotice?: boolean;
	anthropicPriorityCommitted?: boolean;
	cacheWarningMinUsd?: number;
	quietCacheNotice?: boolean;
	autoSlowWindow?: string;
}

export interface GearStateEntry {
	gear: GearMode;
	strict?: boolean;
	autoRetry?: boolean;
	unlockPending?: boolean;
	unlockWatermark?: number;
}

export interface OpenRouterEndpoint {
	tag?: string;
	provider_name?: string;
	service_tier?: string | null;
	quantization?: string | null;
	max_completion_tokens?: number | null;
	pricing?: {
		prompt?: string;
		completion?: string;
	};
}

export interface SwitchableProviderPreference {
	prefix: string;
	providerName?: string;
	standardTag: string;
	maxCompletionTokens?: number | null;
}

export interface CapabilityAssessment {
	support: CapabilitySupport;
	source: "static" | "cache" | "live" | "unknown";
	reason: string;
	supportedGears: GearMode[];
	surface?: SurfaceId;
	matchedRule?: ModelEligibilityRule;
	effectiveWire?: WireBinding;
	extraHeaders?: Record<string, string>;
	aliasedDeployment?: string;
	cachePool?: string;
}

export interface GearCacheFile {
	version: 1;
	models: Record<
		string,
		{
			fetchedAt: number;
			validUntil?: string;
			endpoints: OpenRouterEndpoint[];
		}
	>;
	zdr?: {
		fetchedAt: number;
		tagsByModel: Record<string, string[]>;
	};
	rejectedGears?: Record<
		string,
		{
			gear: GearMode;
			surface?: SurfaceId;
			modelId: string;
			reason: string;
			rejectedAt: number;
		}
	>;
}

export interface GearIncidentRecord {
	ts: string;
	code: string;
	kind:
		| "unsupported_gear"
		| "unsupported_service_tier_rejected"
		| "upstream_rate_limited"
		| "strict_slip"
		| "strict_zdr_blocked"
		| "strict_encrypted_payload_pinned"
		| "strict_capacity_blocked"
		| "economy_stream_preempted"
		| "model_drift";
	provider: string;
	surface?: SurfaceId;
	modelId: string;
	requestedGear: GearMode;
	servedTier?: string;
	strict: boolean;
	detail: string;
}

export interface ModelRef {
	provider?: string;
	id?: string;
	api?: PiModelApi;
	baseUrl?: string;
	isUsingOAuth?: boolean;
	cost?: {
		input?: number;
		output?: number;
		cacheRead?: number;
		cacheWrite?: number;
	};
}

const CUSTOM_ENTRY_TYPE = "pi-gear.state";
const VALID_GEARS = new Set<GearMode>(["async", "slow", "normal", "fast", "ultrafast"]);
const DEFAULT_TIER_MAX_OUTPUT_TOKENS = 65536;
const OPENROUTER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_CACHE_WARNING_MIN_USD = 0.5;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const BANNED_QUANTIZATIONS = new Set(["fp4", "mxfp4", "nvfp4", "int4"]);
export const ALLOWED_NON_FP4_QUANTIZATIONS = ["int8", "fp6", "fp8", "mxfp8", "fp16", "bf16", "fp32", "unknown"];

export const DEFAULT_GEAR_CACHE_PATH = join(homedir(), ".pi", "agent", "gear-cache.json");
export const DEFAULT_GEAR_ERRORS_PATH = join(homedir(), ".pi", "agent", "gear-errors.jsonl");
export const DEFAULT_GEAR_CONFIG_PATH = join(homedir(), ".pi", "agent", "gear.json");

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

const GEAR_ALIASES: Record<string, GearMode> = {
	async: "async",
	batch: "async",
	deferred: "async",
	slow: "slow",
	flex: "slow",
	economy: "slow",
	normal: "normal",
	standard: "normal",
	default: "normal",
	off: "normal",
	fast: "fast",
	priority: "fast",
	nitro: "fast",
	ultrafast: "ultrafast",
};

export function parseGearMode(raw: string | undefined): GearMode | undefined {
	if (!raw) return undefined;
	return GEAR_ALIASES[raw.trim().toLowerCase()];
}

export interface ParsedGearCommand {
	action: "status" | "retry" | "receipt" | "shift" | "invalid";
	gear?: GearMode;
	strict?: boolean;
	unlock?: boolean;
	receiptLimit?: number;
	raw?: string;
}

export function parseGearCommandArgs(args: string | undefined): ParsedGearCommand {
	const trimmed = (args ?? "").trim();
	if (!trimmed) return { action: "status" };
	const tokens = trimmed.split(/\s+/).filter(Boolean);

	let strict: boolean | undefined;
	let unlock: boolean | undefined;
	const remaining: string[] = [];
	for (const tok of tokens) {
		const lower = tok.toLowerCase();
		if (lower === "strict" || lower === "--strict") {
			strict = true;
		} else if (lower === "nostrict" || lower === "--no-strict" || lower === "no-strict") {
			strict = false;
		} else if (lower === "unlock" || lower === "--unlock") {
			unlock = true;
		} else {
			remaining.push(tok);
		}
	}

	if (remaining.length === 0) {
		return { action: "shift", strict, unlock };
	}
	if (remaining[0]!.toLowerCase() === "receipt" || remaining[0]!.toLowerCase() === "receipts") {
		if (remaining.length === 1) return { action: "receipt", receiptLimit: 5 };
		if (remaining.length === 2 && /^\d+$/.test(remaining[1]!)) {
			const n = Math.max(1, Math.min(25, Number(remaining[1])));
			return { action: "receipt", receiptLimit: n };
		}
		return { action: "invalid", raw: trimmed };
	}
	if (remaining.length === 1) {
		const lower = remaining[0]!.toLowerCase();
		if (lower === "status") return { action: "status" };
		if (lower === "retry" || lower === "probe") return { action: "retry" };
		const gear = parseGearMode(remaining[0]);
		if (gear) return { action: "shift", gear, strict, unlock };
	}
	return { action: "invalid", raw: trimmed };
}

function normalizeModelId(modelId: string | undefined): string {
	return (modelId ?? "").trim().toLowerCase();
}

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
	if (p === "fireworks") return "fireworks";
	if (p === "mistral") return "mistral";
	if (p === "together") return "together";
	if (p === "cohere") return "cohere";
	return undefined;
}

const VERIFIED_DATE = "2026-12-08";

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
			{ id: "gdev-flex-core", match: { type: "regex", pattern: "^gemini-(4|3\\.|2\\.5)" }, status: "supported", priceMultiplier: 0.5, reason: "Gemini Dev API flex (50% off, params.config.serviceTier)", lastVerified: VERIFIED_DATE },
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
			{ id: "gdev-priority-core", match: { type: "regex", pattern: "^gemini-(4|3\\.|2\\.5)" }, status: "supported", priceMultiplier: 1.8, reason: "Gemini Dev API priority (1.8x, params.config.serviceTier)", lastVerified: VERIFIED_DATE },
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
		verify: { sources: ["chunk.usageMetadata.trafficType"], engagedValues: ["ON_DEMAND_PRIORITY", "priority"], slippedValues: ["ON_DEMAND", "standard", "default"], modelCheckField: "chunk.modelVersion" },
		fallbackBehavior: "documented-downgrade",
		cachePool: "google-vertex-shared",
		zdrCompatible: true,
		strictSupported: false,
		rules: [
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
		verify: { sources: ["json.service_tier"], engagedValues: ["flex"], slippedValues: ["default"], modelCheckField: "provider-echoes-nothing" },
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
		verify: { sources: ["json.service_tier"], engagedValues: ["priority"], slippedValues: ["default"], modelCheckField: "provider-echoes-nothing" },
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
			{ id: "oai-flex-deny-62", match: { type: "regex", pattern: "^gpt-6[.-]2" }, status: "unsupported", reason: "OpenAI Direct excluded gpt-6.2-* from flex (use async Background Windows or Azure OpenAI flex)", lastVerified: VERIFIED_DATE },
			{ id: "oai-flex-eligible", match: { type: "regex", pattern: "^(gpt-6[.-]1|gpt-6-(astra|luna)|gpt-5[.-]6|o3|o4-mini)" }, status: "supported", priceMultiplier: 0.5, reason: "OpenAI Direct flex processing (0.5x)", lastVerified: VERIFIED_DATE },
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

	// ─── Secondary Providers (Groq, Fireworks, xAI, Mistral, Together, Cohere) ──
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
		defaultWire: { kind: "body", field: "service_tier", value: "priority" },
		verify: { sources: ["json.usage.service_tier"], engagedValues: ["priority", "fast"], slippedValues: ["standard", "standard_only"], modelCheckField: "json.model" },
		fallbackBehavior: "hard-error",
		zdrCompatible: true,
		strictSupported: true,
		rules: [{ id: "mistral-priority", match: { type: "all" }, status: "supported", priceMultiplier: 1.75, reason: "Mistral strict priority tier (1.75x)", lastVerified: VERIFIED_DATE }],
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

export function readGearConfig(configPath = DEFAULT_GEAR_CONFIG_PATH): GearConfigFile {
	try {
		if (!existsSync(configPath)) return {};
		const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<GearConfigFile>;
		return parsed && typeof parsed === "object" ? parsed : {};
	} catch {
		return {};
	}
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

export function getEndpointQuantizationStatus(ep: OpenRouterEndpoint): "banned-fp4" | "unverified" | "verified" {
	const q = (ep.quantization ?? "").trim().toLowerCase();
	if (q && BANNED_QUANTIZATIONS.has(q)) return "banned-fp4";
	const segments = (ep.tag ?? "").toLowerCase().split("/");
	if (segments.some((seg) => BANNED_QUANTIZATIONS.has(seg))) return "banned-fp4";
	if (!q || q === "unknown") return "unverified";
	return "verified";
}

export function isBannedQuantizationEndpoint(ep: OpenRouterEndpoint): boolean {
	return getEndpointQuantizationStatus(ep) === "banned-fp4";
}

const isFlexEndpoint = (ep: OpenRouterEndpoint) => ep.service_tier?.toLowerCase() === "flex";
const isPriorityEndpoint = (ep: OpenRouterEndpoint) => {
	const tier = ep.service_tier?.toLowerCase();
	const tag = ep.tag?.toLowerCase() ?? "";
	return (
		tier === "priority" ||
		tier === "fast" ||
		tag.endsWith("/fast") ||
		tag.endsWith("/turbo") ||
		tag.endsWith("/highspeed") ||
		tag.endsWith("/prime")
	);
};
const isUltrafastEndpoint = (ep: OpenRouterEndpoint) => ep.service_tier?.toLowerCase() === "ultrafast";

export function getTierEndpointTags(gear: GearMode, endpoints: OpenRouterEndpoint[]): string[] {
	if (gear === "normal" || gear === "async") return [];
	const eligible = endpoints.filter((ep) => !isBannedQuantizationEndpoint(ep));
	const matched = eligible.filter((ep) => {
		if (gear === "slow") return isFlexEndpoint(ep);
		if (gear === "fast") return isPriorityEndpoint(ep);
		if (gear === "ultrafast") return isUltrafastEndpoint(ep);
		return false;
	});
	return matched.map((ep) => ep.tag).filter((t): t is string => Boolean(t));
}

export function assessOpenRouterEndpoints(
	gear: GearMode,
	endpoints: OpenRouterEndpoint[],
	source: "cache" | "live",
): CapabilityAssessment {
	if (gear === "normal") {
		return {
			support: "supported",
			source,
			surface: "openrouter",
			cachePool: "openrouter-default",
			reason: "pins service_tier: default and bans fp4/int4",
			supportedGears: ["normal"],
		};
	}
	if (endpoints.length === 0) {
		return {
			support: "unknown",
			source: "unknown",
			surface: "openrouter",
			reason: "OpenRouter returned no endpoint metadata",
			supportedGears: ["normal"],
		};
	}

	const eligible = endpoints.filter((ep) => !isBannedQuantizationEndpoint(ep));
	const hasFlex = eligible.some(isFlexEndpoint);
	const hasPriority = eligible.some(isPriorityEndpoint);
	const hasUltrafast = eligible.some(isUltrafastEndpoint);

	const supportedGears: GearMode[] = ["normal"];
	if (hasFlex) supportedGears.push("slow");
	if (hasPriority) supportedGears.push("fast");
	if (hasUltrafast) supportedGears.push("ultrafast");

	const isSupported =
		(gear === "slow" && hasFlex) ||
		(gear === "fast" && hasPriority) ||
		(gear === "ultrafast" && hasUltrafast);

	let reason: string;
	if (isSupported) {
		reason = `OpenRouter endpoint catalog lists non-fp4 ${gear} capacity`;
	} else {
		const bannedOnly =
			(gear === "slow" && endpoints.some(isFlexEndpoint)) ||
			(gear === "async" && endpoints.some(isFlexEndpoint)) ||
			(gear === "fast" && endpoints.some(isPriorityEndpoint)) ||
			(gear === "ultrafast" && endpoints.some(isUltrafastEndpoint));
		reason = bannedOnly
			? `only fp4/4-bit-quantized endpoints exist for ${gear}; fp4 is banned to preserve model fidelity`
			: `OpenRouter endpoint catalog lists no ${gear} endpoint for this model`;
	}

	return {
		support: isSupported ? "supported" : "unsupported",
		source,
		surface: "openrouter",
		cachePool: findSurfaceGearPolicy("openrouter", gear)?.cachePool,
		reason,
		supportedGears,
	};
}

export function readGearCache(cachePath = DEFAULT_GEAR_CACHE_PATH): GearCacheFile {
	try {
		if (!existsSync(cachePath)) return { version: 1, models: {} };
		const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as Partial<GearCacheFile>;
		if (parsed.version === 1 && parsed.models && typeof parsed.models === "object") {
			return {
				version: 1,
				models: parsed.models,
				...(parsed.zdr && typeof parsed.zdr === "object" ? { zdr: parsed.zdr } : {}),
				...(parsed.rejectedGears && typeof parsed.rejectedGears === "object"
					? { rejectedGears: parsed.rejectedGears }
					: {}),
			};
		}
	} catch {
		// Corrupted cache degrades cleanly.
	}
	return { version: 1, models: {} };
}

export function recordRejectedGear(
	cachePath: string,
	entry: {
		surface?: SurfaceId;
		provider: string;
		modelId: string;
		gear: GearMode;
		isUsingOAuth?: boolean;
		reason: string;
	},
): void {
	const cache = readGearCache(cachePath);
	const key = `${entry.surface ?? entry.provider}:${entry.modelId}:${entry.gear}:${entry.isUsingOAuth ? "oauth" : "key"}`;
	cache.rejectedGears = cache.rejectedGears ?? {};
	cache.rejectedGears[key] = {
		gear: entry.gear,
		...(entry.surface ? { surface: entry.surface } : {}),
		modelId: entry.modelId,
		reason: entry.reason,
		rejectedAt: Date.now(),
	};
	writeGearCache(cache, cachePath);
}

export function writeGearCache(cache: GearCacheFile, cachePath = DEFAULT_GEAR_CACHE_PATH): void {
	try {
		mkdirSync(dirname(cachePath), { recursive: true });
		writeFileSync(cachePath, JSON.stringify(cache, null, 2), "utf8");
	} catch {
		// Cache writes are best-effort.
	}
}

export async function fetchOpenRouterEndpoints(
	modelId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<OpenRouterEndpoint[] | undefined> {
	try {
		const resp = await fetchImpl(`https://openrouter.ai/api/v1/models/${modelId}/endpoints`, {
			signal: AbortSignal.timeout(4000),
		});
		if (!resp.ok) return undefined;
		const body = (await resp.json()) as { data?: { endpoints?: OpenRouterEndpoint[] } };
		return body.data?.endpoints ?? [];
	} catch {
		return undefined;
	}
}

export async function fetchOpenRouterZdrTags(
	fetchImpl: typeof fetch = fetch,
): Promise<Record<string, string[]> | undefined> {
	try {
		const resp = await fetchImpl("https://openrouter.ai/api/v1/endpoints/zdr", {
			signal: AbortSignal.timeout(4000),
		});
		if (!resp.ok) return undefined;
		const body = (await resp.json()) as { data?: Array<{ model_id?: string; tag?: string }> };
		const rows = Array.isArray(body.data) ? body.data : [];
		const tagsByModel: Record<string, string[]> = {};
		for (const row of rows) {
			if (!row.model_id || !row.tag) continue;
			const list = tagsByModel[row.model_id] ?? [];
			if (!list.includes(row.tag)) list.push(row.tag);
			tagsByModel[row.model_id] = list;
		}
		return tagsByModel;
	} catch {
		return undefined;
	}
}

export async function resolveOpenRouterZdrTags(
	modelId: string,
	options?: {
		forceRefresh?: boolean;
		cachePath?: string;
		nowMs?: number;
		ttlMs?: number;
		fetchImpl?: typeof fetch;
	},
): Promise<{ tags?: string[]; source: "cache" | "live" | "unknown" }> {
	const cachePath = options?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowMs = options?.nowMs ?? Date.now();
	const ttlMs = options?.ttlMs ?? OPENROUTER_CACHE_TTL_MS;
	const cache = readGearCache(cachePath);

	if (!options?.forceRefresh && cache.zdr && nowMs - cache.zdr.fetchedAt < ttlMs) {
		return { tags: cache.zdr.tagsByModel[modelId] ?? [], source: "cache" };
	}

	const tagsByModel = await fetchOpenRouterZdrTags(options?.fetchImpl);
	if (tagsByModel) {
		const latest = readGearCache(cachePath);
		latest.zdr = { fetchedAt: nowMs, tagsByModel };
		writeGearCache(latest, cachePath);
		return { tags: tagsByModel[modelId] ?? [], source: "live" };
	}

	if (cache.zdr) {
		return { tags: cache.zdr.tagsByModel[modelId] ?? [], source: "cache" };
	}
	return { source: "unknown" };
}

function isCacheEntryFresh(
	entry: { fetchedAt: number; validUntil?: string },
	nowMs: number,
	ttlMs: number,
): boolean {
	if (nowMs - entry.fetchedAt >= ttlMs) return false;
	// Shipwright 5 Missed Mode 1: expire at min(entry TTL, rule validUntil).
	if (entry.validUntil) {
		const expiryMs = Date.parse(`${entry.validUntil}T23:59:59Z`);
		if (Number.isFinite(expiryMs) && nowMs > expiryMs) return false;
	}
	return true;
}

/**
 * Just-in-time capability resolution for the active model only (ADR-0002 + ADR-0004).
 */
export async function resolveGearCapability(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		forceRefresh?: boolean;
		cachePath?: string;
		nowMs?: number;
		ttlMs?: number;
		fetchImpl?: typeof fetch;
		isUsingOAuth?: boolean;
	},
): Promise<CapabilityAssessment> {
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	if (gear === "normal" || gear === "async") {
		return assessStaticGearCapability(gear, provider, modelId, options);
	}
	if (surface !== "openrouter" || !modelId) {
		return assessStaticGearCapability(gear, provider, modelId, options);
	}

	const cachePath = options?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowMs = options?.nowMs ?? Date.now();
	const ttlMs = options?.ttlMs ?? OPENROUTER_CACHE_TTL_MS;
	const cache = readGearCache(cachePath);
	const cached = cache.models[modelId];

	if (!options?.forceRefresh && cached && isCacheEntryFresh(cached, nowMs, ttlMs)) {
		if (!cache.zdr || nowMs - cache.zdr.fetchedAt >= ttlMs) {
			await resolveOpenRouterZdrTags(modelId, options);
		}
		return assessOpenRouterEndpoints(gear, cached.endpoints, "cache");
	}

	const [liveEndpoints] = await Promise.all([
		fetchOpenRouterEndpoints(modelId, options?.fetchImpl),
		resolveOpenRouterZdrTags(modelId, options),
	]);
	if (liveEndpoints) {
		const latest = readGearCache(cachePath);
		latest.models[modelId] = { fetchedAt: nowMs, endpoints: liveEndpoints };
		writeGearCache(latest, cachePath);
		return assessOpenRouterEndpoints(gear, liveEndpoints, "live");
	}

	if (cached) {
		return assessOpenRouterEndpoints(gear, cached.endpoints, "cache");
	}
	return assessStaticGearCapability(gear, provider, modelId, options);
}

/** Estimate prompt-cache rebuild cost ($) when crossing cachePool boundaries (ADR-0004 QST-CACHE-PARTITION-WARNING). */
export function estimateCacheRebuildCostUsd(
	tokens: number | null | undefined,
	cost?: ModelRef["cost"],
): number | undefined {
	if (!tokens || tokens <= 0 || !cost) return undefined;
	const writeRate = typeof cost.cacheWrite === "number" && cost.cacheWrite > 0 ? cost.cacheWrite : cost.input;
	const readRate = typeof cost.cacheRead === "number" ? cost.cacheRead : 0;
	if (typeof writeRate !== "number" || !Number.isFinite(writeRate)) return undefined;
	const deltaPerM = Math.max(0, writeRate - readRate);
	return (tokens / 1_000_000) * deltaPerM;
}

/** Generate an 8-char RFC-4648 base32 incident code (pneumatic ADR-0033 pattern). */
export function generateIncidentCode(bytes: Uint8Array = randomBytes(5)): string {
	let bits = 0;
	let value = 0;
	let out = "";
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5 && out.length < 8) {
			out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!;
			bits -= 5;
		}
	}
	while (out.length < 8) {
		out += BASE32_ALPHABET[0]!;
	}
	return out.slice(0, 8);
}

export function logGearIncident(
	incident: Omit<GearIncidentRecord, "ts" | "code"> & { code?: string },
	errorLogPath = DEFAULT_GEAR_ERRORS_PATH,
): string {
	const code = incident.code ?? generateIncidentCode();
	const record: GearIncidentRecord = {
		ts: new Date().toISOString(),
		code,
		kind: incident.kind,
		provider: incident.provider,
		...(incident.surface ? { surface: incident.surface } : {}),
		modelId: incident.modelId,
		requestedGear: incident.requestedGear,
		...(incident.servedTier ? { servedTier: incident.servedTier } : {}),
		strict: incident.strict,
		detail: incident.detail,
	};
	try {
		mkdirSync(dirname(errorLogPath), { recursive: true });
		writeFileSync(errorLogPath, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "a" });
	} catch {
		// Logging is failure-total.
	}
	return code;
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
		`Incident ${incidentCode} — stale verdict? Report with code ${incidentCode}: https://github.com/lumbroso-commons/pi-gear/issues/new?title=Capability+verdict+${incidentCode}`,
	].join("\n");
}

export function buildPayloadPatch(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: { api?: PiModelApi; baseUrl?: string; config?: GearConfigFile; isUsingOAuth?: boolean; cachePath?: string },
): Record<string, unknown> | undefined {
	if (!provider) return undefined;
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	// ADR-0008: async is a detached Batch/Deferred process, never an inline streaming service_tier
	if (gear === "async") return undefined;
	if (gear === "normal") {
		if (surface === "openrouter") {
			return { service_tier: "default" };
		}
		return undefined;
	}

	const assessment = assessStaticGearCapability(gear, provider, modelId, options);
	const wire = assessment.effectiveWire;
	if (!wire) {
		if (surface === "openrouter") {
			if (gear === "slow") return { service_tier: "flex" };
			if (gear === "fast") return { service_tier: "priority" };
			if (gear === "ultrafast") return { service_tier: "ultrafast" };
		}
		return undefined;
	}

	if (wire.kind === "openrouter") {
		return { service_tier: wire.serviceTier };
	}
	if (wire.kind === "body") {
		if (assessment.support === "unsupported") return undefined;
		return { [wire.field]: wire.value, ...(wire.extras ?? {}) };
	}
	if (wire.kind === "google-genai-config") {
		if (assessment.support === "unsupported") return undefined;
		return { config: { serviceTier: wire.serviceTier } };
	}
	if (wire.kind === "bedrock-converse") {
		if (assessment.support === "unsupported") return undefined;
		return { serviceTier: { type: wire.serviceTierType } };
	}
	if (wire.kind === "deployment-alias") {
		const alias = resolveSameCheckpointDeploymentAlias(surface, gear, modelId);
		return alias ? { model: alias.targetModelId } : undefined;
	}
	return undefined;
}

export function findSwitchableProviderPreference(
	endpoints: OpenRouterEndpoint[],
	zdrTags?: string[],
	zdrRequired?: boolean,
): SwitchableProviderPreference | undefined {
	const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
	const eligible = endpoints.filter((ep) => {
		if (isBannedQuantizationEndpoint(ep)) return false;
		if (zdrRequired) {
			if (!zdrSet || !ep.tag || !zdrSet.has(ep.tag)) return false;
		}
		return true;
	});

	const standardEps = eligible.filter((ep) => !ep.service_tier && ep.tag);
	const flexEps = eligible.filter(isFlexEndpoint);
	const priorityEps = eligible.filter(isPriorityEndpoint);

	const matchesStandard = (std: OpenRouterEndpoint, tierEp: OpenRouterEndpoint) => {
		if (!std.tag || !tierEp.tag) return false;
		if (tierEp.tag.startsWith(`${std.tag}/`)) return true;
		if (std.provider_name && tierEp.provider_name && std.provider_name === tierEp.provider_name) return true;
		return false;
	};

	// Prefer a family offering both standard and flex; else standard and priority
	for (const tierList of [flexEps, priorityEps]) {
		for (const std of standardEps) {
			if (tierList.some((t) => matchesStandard(std, t))) {
				const tag = std.tag!;
				return {
					prefix: tag.split("/")[0]!,
					providerName: std.provider_name,
					standardTag: tag,
					maxCompletionTokens: std.max_completion_tokens,
				};
			}
		}
	}
	return undefined;
}

export function getTargetEndpointMaxCompletionTokens(
	endpoints: OpenRouterEndpoint[],
	tags: string[] | undefined,
): number | undefined {
	if (!tags || tags.length === 0) return undefined;
	const tagSet = new Set(tags);
	const caps = endpoints
		.filter((ep) => ep.tag && tagSet.has(ep.tag) && typeof ep.max_completion_tokens === "number" && ep.max_completion_tokens > 0)
		.map((ep) => ep.max_completion_tokens as number);
	if (caps.length === 0) return undefined;
	return Math.min(...caps);
}

/**
 * Watermark-scoped outbound reasoning stripper (ADR-0005 Carbon Catch B).
 * Strips `reasoning_details` / `reasoning_opaque` ONLY from assistant messages before `watermark`
 * and strictly before the final `role === "user"` message, preserving active tool-loop signatures
 * and leaving `$PI_SESSION_FILE` completely untouched.
 */
export function stripOutboundReasoningBeforeWatermark(
	messages: unknown[],
	watermark: number,
): { messages: unknown[]; strippedCount: number } {
	let lastUserIdx = -1;
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (m && typeof m === "object" && (m as Record<string, unknown>).role === "user") {
			lastUserIdx = i;
			break;
		}
	}
	const effectiveLimit = lastUserIdx >= 0 ? Math.min(watermark, lastUserIdx) : watermark;
	if (effectiveLimit <= 0) return { messages, strippedCount: 0 };

	let strippedCount = 0;
	const nextMessages = messages.map((rawMsg, idx) => {
		if (idx >= effectiveLimit || !rawMsg || typeof rawMsg !== "object" || Array.isArray(rawMsg)) {
			return rawMsg;
		}
		const msg = rawMsg as Record<string, unknown>;
		if (msg.role !== "assistant") return rawMsg;
		if (!hasOutboundEncryptedReasoning([msg])) return rawMsg;
		const copy: Record<string, unknown> = { ...msg };
		delete copy.reasoning_details;
		delete copy.reasoning_opaque;
		strippedCount += 1;
		return copy;
	});
	return { messages: strippedCount > 0 ? nextMessages : messages, strippedCount };
}

export function applyGearPayloadPatchDetailed(
	payload: Record<string, unknown>,
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		strict?: boolean;
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		isUsingOAuth?: boolean;
		cachePath?: string;
		tierEndpointTags?: string[];
		switchablePref?: SwitchableProviderPreference;
		targetMaxCompletionTokens?: number | null;
		stripReasoningBeforeIndex?: number;
		yieldNormalPin?: boolean;
	},
): { payload: Record<string, unknown> | undefined; strippedMessages: number } {
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	const isOpenRouter = surface === "openrouter";
	// RFC-0001 Rev 3 §6.1: when inactive (normal) and a peer controller is active, yield completely
	if (gear === "normal" && options?.yieldNormalPin) {
		return { payload: undefined, strippedMessages: 0 };
	}
	const patch = buildPayloadPatch(gear, provider, modelId, options);
	if (!patch && !isOpenRouter) return { payload: undefined, strippedMessages: 0 };

	const next: Record<string, unknown> = { ...payload };
	let mutated = false;
	let strippedMessages = 0;

	if (patch) {
		// Preserve existing nested `config` on @google/genai GenerateContentParameters
		if (patch.config && typeof patch.config === "object") {
			const existingConfig =
				next.config && typeof next.config === "object" && !Array.isArray(next.config)
					? (next.config as Record<string, unknown>)
					: {};
			next.config = { ...existingConfig, ...(patch.config as Record<string, unknown>) };
			mutated = true;
		} else if (isOpenRouter && gear === "normal") {
			// Only pin service_tier: "default" when unset so sibling extensions aren't overwritten
			if (next.service_tier === undefined) {
				next.service_tier = patch.service_tier;
				mutated = true;
			}
		} else {
			Object.assign(next, patch);
			mutated = true;
		}
	}

	if (isOpenRouter) {
		const existingProvider =
			next.provider && typeof next.provider === "object" && !Array.isArray(next.provider)
				? (next.provider as Record<string, unknown>)
				: {};
		const nextProvider: Record<string, unknown> = { ...existingProvider };
		let providerMutated = false;

		// BAN FP4 unconditionally on OpenRouter unless caller already supplied a stricter allowlist
		if (nextProvider.quantizations === undefined) {
			nextProvider.quantizations = [...ALLOWED_NON_FP4_QUANTIZATIONS];
			providerMutated = true;
		}
		// Default blockHumanReview=true: prevents silent routing to training/human-review endpoints
		// (e.g. Google Contributor Tier) unless explicitly disabled in ~/.pi/agent/gear.json.
		const blockTraining =
			options?.config?.blockHumanReview !== undefined
				? options.config.blockHumanReview
				: !(options?.config?.allowDataCollection ?? false);
		if (nextProvider.data_collection === undefined && blockTraining) {
			nextProvider.data_collection = "deny";
			providerMutated = true;
		}
		// ADR-0005 Red-Team #4: client-side zdrRequired enforces provider.zdr: true even if account ZDR is off
		if (options?.config?.zdrRequired && nextProvider.zdr === undefined) {
			nextProvider.zdr = true;
			providerMutated = true;
		}
		// ADR-0005 Option B (Diaeresis): softly prefer switchable family on normal when zdrRequired is false
		if (
			gear === "normal" &&
			options?.config?.preferSwitchableFamily !== false &&
			!options?.config?.zdrRequired &&
			options?.switchablePref &&
			nextProvider.order === undefined &&
			nextProvider.only === undefined
		) {
			nextProvider.order = [options.switchablePref.standardTag];
			providerMutated = true;
		}
		// Uniform strict economy/SLA lock across all non-normal gears (ADR-0003 & ADR-0004).
		if (options?.strict && gear !== "normal") {
			nextProvider.allow_fallbacks = false;
			if (options.tierEndpointTags && options.tierEndpointTags.length > 0) {
				if (Array.isArray(nextProvider.only) && nextProvider.only.length > 0) {
					const allowed = new Set(options.tierEndpointTags);
					nextProvider.only = nextProvider.only.filter((t) => typeof t === "string" && allowed.has(t));
				} else {
					nextProvider.only = [...options.tierEndpointTags];
				}
			}
			providerMutated = true;
		}
		if (providerMutated) {
			next.provider = nextProvider;
			mutated = true;
		}

		// ADR-0005 Carbon Catch B: watermark-scoped outbound encrypted reasoning stripping
		if (
			typeof options?.stripReasoningBeforeIndex === "number" &&
			options.stripReasoningBeforeIndex > 0 &&
			Array.isArray(next.messages)
		) {
			const stripped = stripOutboundReasoningBeforeWatermark(next.messages, options.stripReasoningBeforeIndex);
			if (stripped.strippedCount > 0) {
				next.messages = stripped.messages;
				strippedMessages = stripped.strippedCount;
				mutated = true;
			}
		}

		// OpenRouter 402 pre-authorization guard (ADR-0001) + Carbon Catch A dynamic endpoint cap (e.g. 32768 on AI Studio standard)
		const endpointCap =
			typeof options?.targetMaxCompletionTokens === "number" && options.targetMaxCompletionTokens > 0
				? Math.min(DEFAULT_TIER_MAX_OUTPUT_TOKENS, options.targetMaxCompletionTokens)
				: DEFAULT_TIER_MAX_OUTPUT_TOKENS;
		if (typeof next.max_tokens === "number" && next.max_tokens > endpointCap && gear !== "async") {
			next.max_tokens = endpointCap;
			mutated = true;
		} else if (
			((gear !== "normal" && gear !== "async") || endpointCap < DEFAULT_TIER_MAX_OUTPUT_TOKENS) &&
			next.max_tokens === undefined &&
			next.max_completion_tokens === undefined &&
			next.max_output_tokens === undefined
		) {
			next.max_tokens = endpointCap;
			mutated = true;
		}
		if (typeof next.max_completion_tokens === "number" && next.max_completion_tokens > endpointCap) {
			next.max_completion_tokens = endpointCap;
			mutated = true;
		}
		if (typeof next.max_output_tokens === "number" && next.max_output_tokens > endpointCap) {
			next.max_output_tokens = endpointCap;
			mutated = true;
		}
	}

	return { payload: mutated ? next : undefined, strippedMessages };
}

export function applyGearPayloadPatch(
	payload: Record<string, unknown>,
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		strict?: boolean;
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		isUsingOAuth?: boolean;
		cachePath?: string;
		tierEndpointTags?: string[];
		switchablePref?: SwitchableProviderPreference;
		targetMaxCompletionTokens?: number | null;
		stripReasoningBeforeIndex?: number;
		yieldNormalPin?: boolean;
	},
): Record<string, unknown> | undefined {
	return applyGearPayloadPatchDetailed(payload, gear, provider, modelId, options).payload;
}

export function buildHeaderPatch(
	gear: GearMode,
	provider: string | undefined,
	modelId?: string,
	options?: { api?: PiModelApi; baseUrl?: string; config?: GearConfigFile },
): Record<string, string> | undefined {
	if (gear === "normal" || !provider) return undefined;
	const assessment = assessStaticGearCapability(gear, provider, modelId, options);
	if (assessment.support === "unsupported") return undefined;

	const headers: Record<string, string> = {};
	if (assessment.effectiveWire?.kind === "headers") {
		Object.assign(headers, assessment.effectiveWire.headers);
	}
	if (assessment.extraHeaders) {
		Object.assign(headers, assessment.extraHeaders);
	}
	return Object.keys(headers).length > 0 ? headers : undefined;
}

export function extractServedTier(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	// Ignore non-terminal OpenAI Responses SSE lifecycle chunks whose response.service_tier is an "auto" placeholder
	if (
		rec.type === "response.created" ||
		rec.type === "response.in_progress" ||
		rec.type === "response.queued"
	) {
		return undefined;
	}
	if (typeof rec.service_tier === "string" && rec.service_tier) return rec.service_tier;
	if (typeof rec.speed === "string" && rec.speed) return rec.speed;
	if (rec.usage && typeof rec.usage === "object") {
		const u = rec.usage as Record<string, unknown>;
		if (typeof u.service_tier === "string" && u.service_tier) return u.service_tier;
		if (typeof u.speed === "string" && u.speed) return u.speed;
	}
	if (rec.usageMetadata && typeof rec.usageMetadata === "object") {
		const um = rec.usageMetadata as Record<string, unknown>;
		if (typeof um.trafficType === "string" && um.trafficType) return um.trafficType;
		if (typeof um.serviceTier === "string" && um.serviceTier) return um.serviceTier;
	}
	if (rec.message && typeof rec.message === "object") {
		const msg = rec.message as Record<string, unknown>;
		if (msg.usage && typeof msg.usage === "object") {
			const mu = msg.usage as Record<string, unknown>;
			if (typeof mu.service_tier === "string" && mu.service_tier) return mu.service_tier;
			if (typeof mu.speed === "string" && mu.speed) return mu.speed;
		}
	}
	if (rec.response && typeof rec.response === "object") {
		const r = rec.response as Record<string, unknown>;
		if (typeof r.status === "string" && r.status !== "completed" && r.status !== "incomplete") {
			return undefined;
		}
		if (typeof r.service_tier === "string" && r.service_tier) return r.service_tier;
		if (r.usage && typeof r.usage === "object") {
			const ru = r.usage as Record<string, unknown>;
			if (typeof ru.service_tier === "string" && ru.service_tier) return ru.service_tier;
			if (typeof ru.speed === "string" && ru.speed) return ru.speed;
		}
	}
	return undefined;
}

export function isModelVersionDrift(expectedModelId: string, observedModelVersion: string): boolean {
	const stripProvider = (s: string) => {
		const idx = s.indexOf("/");
		return idx >= 0 ? s.slice(idx + 1) : s;
	};
	const expected = stripProvider(normalizeModelId(expectedModelId));
	const actual = stripProvider(normalizeModelId(observedModelVersion));
	if (!expected || !actual) return false;

	const ignoreTokens = new Set(["latest", "preview", "exp", "experimental", "beta"]);
	const expectedTokens = expected
		.split(/[:@_.-]+/)
		.filter((t) => t.length > 0 && !ignoreTokens.has(t) && !/^\d{6,8}$/.test(t));
	if (expectedTokens.length === 0) return false;
	return !expectedTokens.every((tok) => actual.includes(tok));
}

export function extractStreamProvider(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (typeof rec.provider === "string" && rec.provider) return rec.provider;
	return undefined;
}

export function extractModelVersion(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (typeof rec.modelVersion === "string" && rec.modelVersion) return rec.modelVersion;
	if (typeof rec.model === "string" && rec.model) return rec.model;
	if (rec.response && typeof rec.response === "object") {
		const r = rec.response as Record<string, unknown>;
		if (typeof r.modelVersion === "string" && r.modelVersion) return r.modelVersion;
	}
	return undefined;
}

/** True when the engine room's reply pointer (`servedTier`) matches the bridge's order (`gear`). */
export function isGearEngaged(gear: GearMode, servedTier: string): boolean {
	const s = servedTier.toLowerCase();
	switch (gear) {
		case "async":
			return s === "deferred" || s === "flex" || s === "batch" || s === "on_demand_flex";
		case "slow":
			return s === "flex" || s === "spot" || s === "on_demand_flex";
		case "fast":
			return (
				s === "priority" ||
				s === "fast" ||
				s === "turbo" ||
				s === "highspeed" ||
				s === "prime" ||
				s === "on_demand_priority"
			);
		case "ultrafast":
			return s === "ultrafast";
		case "normal":
			return s === "default" || s === "standard" || s === "standard_only" || s === "on_demand";
	}
}

export type TelegraphOutcome = "engaged" | "slipped" | "unverified";

export function classifyServedTier(
	gear: GearMode,
	servedTier: string | undefined,
	policy?: SurfaceGearPolicy,
): TelegraphOutcome {
	if (!servedTier) return "unverified";
	if (isGearEngaged(gear, servedTier)) return "engaged";
	const lower = servedTier.toLowerCase();
	if (policy?.verify.slippedValues) {
		const knownSlips = new Set(policy.verify.slippedValues.map((v) => v.toLowerCase()));
		if (!knownSlips.has(lower)) {
			// Unknown non-engaged value still signals slip rather than silent success
			return "slipped";
		}
	}
	return "slipped";
}

export function inferVendorZdrToggleLabel(modelId: string | undefined): string {
	const m = normalizeModelId(modelId);
	if (m.startsWith("google/") || m.includes("gemini-")) return "Google ZDR";
	if (m.startsWith("anthropic/") || m.includes("claude-")) return "Anthropic ZDR";
	if (m.startsWith("openai/") || m.includes("gpt-") || /^o[134]/.test(m)) return "OpenAI ZDR";
	return "provider ZDR";
}

export function isZdrPrunedTier(
	gear: GearMode,
	endpoints?: OpenRouterEndpoint[],
	zdrTags?: string[],
): { pruned: boolean; tierTags: string[] } {
	if (!endpoints || !zdrTags) return { pruned: false, tierTags: [] };
	const zdrSet = new Set(zdrTags);
	const tierTags = getTierEndpointTags(gear, endpoints);
	const allTierNonZdr = tierTags.length > 0 && tierTags.every((tag) => !zdrSet.has(tag));
	const hasZdrDefault = endpoints.some((ep) => !ep.service_tier && ep.tag && zdrSet.has(ep.tag));
	return { pruned: allTierNonZdr && hasZdrDefault, tierTags };
}

const PLAIN_REASONING_FIELDS = new Set(["reasoning_content", "reasoning", "reasoning_text"]);

export function isProviderBoundReasoningDetail(detail: unknown): boolean {
	if (!detail || typeof detail !== "object" || Array.isArray(detail)) return false;
	const d = detail as Record<string, unknown>;
	if (d.type === "reasoning.encrypted" && typeof d.data === "string" && d.data.length > 0) {
		return true;
	}
	if (d.type === "reasoning.text" && typeof d.signature === "string" && d.signature.length > 0) {
		return true;
	}
	return false;
}

export function isProviderBoundThinkingSignature(signature: unknown): boolean {
	if (typeof signature !== "string" || !signature) return false;
	if (PLAIN_REASONING_FIELDS.has(signature)) return false;
	if (signature[0] === "[") {
		try {
			const parsed = JSON.parse(signature) as unknown;
			return Array.isArray(parsed) && parsed.some(isProviderBoundReasoningDetail);
		} catch {
			return false;
		}
	}
	if (signature[0] === "{") {
		try {
			const parsed = JSON.parse(signature) as Record<string, unknown>;
			return typeof parsed.reasoning_opaque === "string" && parsed.reasoning_opaque.length > 0;
		} catch {
			return false;
		}
	}
	// Non-field opaque signature (e.g., native Anthropic thinking.signature)
	return true;
}

export function hasOutboundEncryptedReasoning(messages: unknown): boolean {
	if (!Array.isArray(messages)) return false;
	for (const rawMsg of messages) {
		if (!rawMsg || typeof rawMsg !== "object" || Array.isArray(rawMsg)) continue;
		const msg = rawMsg as Record<string, unknown>;
		if (msg.role === "reasoning" && typeof msg.encrypted_content === "string" && msg.encrypted_content.length > 0) {
			return true;
		}
		if (msg.role !== "assistant") continue;
		if (Array.isArray(msg.reasoning_details) && msg.reasoning_details.some(isProviderBoundReasoningDetail)) {
			return true;
		}
		if (typeof msg.reasoning_opaque === "string" && msg.reasoning_opaque.length > 0) return true;
	}
	return false;
}

export function hasBranchEncryptedReasoning(branchEntries: ReadonlyArray<unknown>): boolean {
	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") continue;
		const msg = entry.message as Record<string, unknown>;
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const block of msg.content) {
			if (!block || typeof block !== "object") continue;
			const b = block as Record<string, unknown>;
			if (b.redacted === true) return true;
			if (isProviderBoundThinkingSignature(b.thinkingSignature)) return true;
			if (typeof b.thoughtSignature === "string" && b.thoughtSignature.length > 0) return true;
		}
	}
	return false;
}

export function classifyOpenRouterSlipCause(
	gear: GearMode,
	endpoints: OpenRouterEndpoint[] | undefined,
	zdrTags: string[] | undefined,
	hasEncryptedPin: boolean,
	observedProvider?: string,
): "busy" | "zdr" | "pinned" {
	const tierTags = endpoints ? getTierEndpointTags(gear, endpoints) : [];
	if (hasEncryptedPin && endpoints && tierTags.length > 0) {
		const tierTagSet = new Set(tierTags);
		const tierProviders = endpoints
			.filter((ep) => ep.tag && tierTagSet.has(ep.tag) && ep.provider_name)
			.map((ep) => ep.provider_name!.toLowerCase());
		if (observedProvider) {
			const obs = observedProvider.toLowerCase();
			if (tierProviders.length > 0 && !tierProviders.includes(obs)) {
				return "pinned";
			}
		} else {
			const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
			const defaultProviders = endpoints
				.filter((ep) => !ep.service_tier && ep.provider_name && (!zdrSet || (ep.tag && zdrSet.has(ep.tag))))
				.map((ep) => ep.provider_name!.toLowerCase());
			if (
				tierProviders.length > 0 &&
				defaultProviders.some((dp) => !tierProviders.includes(dp))
			) {
				return "pinned";
			}
		}
	}
	if (isZdrPrunedTier(gear, endpoints, zdrTags).pruned) return "zdr";
	return "busy";
}

export function formatTelegraphBadge(
	gear: GearMode,
	servedTier?: string,
	options?: {
		strict?: boolean;
		retrying?: boolean;
		aliasedDeployment?: string;
		slipCause?: "busy" | "zdr" | "pinned";
	},
): string | undefined {
	if (gear === "normal") return undefined;
	const strictTag = options?.strict ? " [strict]" : "";
	const aliasTag = options?.aliasedDeployment ? ` via ${options.aliasedDeployment}` : "";

	if (servedTier) {
		if (isGearEngaged(gear, servedTier)) {
			const icon = gear === "fast" ? "⚡︎" : gear === "ultrafast" ? "⚡︎⚡︎" : gear === "async" ? "☾" : "⚙︎";
			const rateNote = gear === "slow" || gear === "async" ? " -50%" : "";
			return `${icon} gear:${gear}${strictTag}${aliasTag} · engaged (${servedTier}${rateNote})`;
		}
		const s = servedTier.toLowerCase();
		const servedLabel = s === "default" || s === "standard" || s === "on_demand" ? "1×" : servedTier;
		const cause = options?.slipCause ?? "busy";
		const retryNote = options?.retrying ? ", retrying" : "";
		return `⚠︎ gear:${gear}${strictTag}${aliasTag} · slipped→${servedLabel} (${cause}${retryNote})`;
	}
	// Strike №147: The armed label never wears the wire's word; the engaged label always does.
	switch (gear) {
		case "async":
			return `☾ gear:async${strictTag}${aliasTag} (overnight freight -50%)`;
		case "slow":
			return `⚙︎ gear:slow${strictTag}${aliasTag} (-50%)`;
		case "fast":
			return `⚡︎ gear:fast${strictTag}${aliasTag}`;
		case "ultrafast":
			return `⚡︎⚡︎ gear:ultrafast${strictTag}${aliasTag}`;
	}
}

function fmtPerMillion(perToken: string | undefined): string {
	const val = Number(perToken);
	if (!Number.isFinite(val)) return "?";
	return `$${(val * 1_000_000).toFixed(2)}`;
}

export interface ParsedOpenRouterError {
	status?: number;
	kind: "zdr" | "encrypted_payload_pinned" | "stream_preempted" | "guardrail" | "upstream_rate_limit" | "capacity";
	message: string;
	configureUrl?: string;
	pinnedProviderSlug?: string;
	providerName?: string;
	limitSource?: string;
	byokUrl?: string;
	reasons: string[];
}

const STREAM_PREEMPTION_RE = /MALFORMED_RESPONSE|returned an empty response|stopped before completing/i;
const UNSUPPORTED_SERVICE_TIER_RE =
	/unsupported\s+service_tier|invalid\s+service_tier|unknown[^.\n]*service_tier|service_tier[^.\n]*not\s+supported|serviceTier[^.\n]*invalid|unsupported[^.\n]*serviceTier/i;

export function isUnsupportedServiceTierError(raw: string | undefined): boolean {
	if (!raw) return false;
	return UNSUPPORTED_SERVICE_TIER_RE.test(raw);
}

export function parseOpenRouterErrorMessage(
	raw: string | undefined,
	gear?: GearMode,
	strict?: boolean,
): ParsedOpenRouterError | undefined {
	if (!raw) return undefined;
	const isEconomyGear = gear === "slow" || gear === "async";
	if (isEconomyGear && STREAM_PREEMPTION_RE.test(raw)) {
		return {
			kind: "stream_preempted",
			message: raw,
			reasons: ["economy_stream_preempted"],
		};
	}

	const braceIdx = raw.indexOf("{");
	if (braceIdx < 0) return undefined;
	const prefix = raw.slice(0, braceIdx);
	const statusMatch = prefix.match(/\b(4\d{2}|5\d{2})\b/);
	const status = statusMatch ? Number(statusMatch[1]) : undefined;

	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(raw.slice(braceIdx)) as Record<string, unknown>;
	} catch {
		return undefined;
	}

	const errObj =
		parsed.error && typeof parsed.error === "object" && !Array.isArray(parsed.error)
			? (parsed.error as Record<string, unknown>)
			: parsed;
	const msg = typeof errObj.message === "string" ? errObj.message : "";
	const code = typeof errObj.code === "number" ? errObj.code : status;
	const meta =
		errObj.metadata && typeof errObj.metadata === "object" && !Array.isArray(errObj.metadata)
			? (errObj.metadata as Record<string, unknown>)
			: undefined;
	const inelig = Array.isArray(meta?.ineligibility_reasons) ? meta.ineligibility_reasons : [];

	const reasons: string[] = [];
	let configureUrl: string | undefined;
	let isZdr = false;

	for (const item of inelig) {
		if (!item || typeof item !== "object") continue;
		const rec = item as Record<string, unknown>;
		if (typeof rec.reason === "string") {
			reasons.push(rec.reason);
			if (rec.reason.toLowerCase().includes("zdr")) isZdr = true;
		}
		if (typeof rec.configure_url === "string" && !configureUrl) {
			configureUrl = rec.configure_url;
		}
	}

	if (!isZdr && /zdr violation/i.test(msg)) isZdr = true;
	if (!configureUrl) {
		const urlMatch = msg.match(/https:\/\/openrouter\.ai\/settings\/[^\s)"']+/);
		if (urlMatch) configureUrl = urlMatch[0];
	}

	if (isZdr) {
		return {
			status: code,
			kind: "zdr",
			message: msg || "Zero Data Retention (ZDR) excludes the requested endpoint(s).",
			configureUrl: configureUrl ?? "https://openrouter.ai/settings/privacy",
			reasons,
		};
	}

	if (
		meta?.failed_routing_step === "Filter by Encrypted Payload Endpoint" ||
		/encrypted reasoning or compaction content/i.test(msg)
	) {
		const pinnedProviderSlug =
			typeof meta?.pinned_provider_slug === "string" ? meta.pinned_provider_slug : undefined;
		return {
			status: code,
			kind: "encrypted_payload_pinned",
			message: msg || "Session history contains encrypted reasoning pinned to an earlier endpoint.",
			pinnedProviderSlug,
			reasons,
		};
	}

	if (code === 404 && (reasons.length > 0 || meta?.failed_routing_step || /guardrail|endpoint/i.test(msg))) {
		return {
			status: code,
			kind: "guardrail",
			message: msg || "No endpoints matched the strict routing constraints.",
			configureUrl,
			reasons,
		};
	}

	if (code === 429 || code === 503) {
		const providerName = typeof meta?.provider_name === "string" ? meta.provider_name : undefined;
		const limitSource = typeof meta?.limit_source === "string" ? meta.limit_source : undefined;
		const rawUpstream = typeof meta?.raw === "string" ? meta.raw.trim() : undefined;
		const remedyHint = typeof meta?.remedy_hint === "string" ? meta.remedy_hint : "";
		const byokMatch = `${rawUpstream ?? ""} ${remedyHint}`.match(/https:\/\/openrouter\.ai\/[^\s)"']*byok/);
		const byokUrl = byokMatch?.[0];
		const detailMessage = rawUpstream || msg || "Requested capacity is temporarily unavailable.";

		// Diaeresis between model/upstream pool outage vs. strict tier-mode lock:
		// In non-strict mode, pi-gear never sets allow_fallbacks: false, so a 429/503 means the
		// upstream model/shared pool itself is rate-limited (not gear:slow). Even under strict mode,
		// upstream_provider_shared_pool indicates the upstream provider pool is saturated across tiers.
		const isUpstreamPoolRateLimit =
			strict === false ||
			limitSource === "upstream_provider_shared_pool" ||
			/rate[- ]?limited upstream|upstream_provider_shared_pool/i.test(detailMessage);

		return {
			status: code,
			kind: isUpstreamPoolRateLimit ? "upstream_rate_limit" : "capacity",
			message: detailMessage,
			...(providerName ? { providerName } : {}),
			...(limitSource ? { limitSource } : {}),
			...(byokUrl ? { byokUrl } : {}),
			reasons,
		};
	}

	return undefined;
}

export function formatFriendlyOpenRouterError(
	rawErrorMessage: string | undefined,
	gear: GearMode,
	strict: boolean,
	modelId: string | undefined,
	incidentCode: string,
	tierEndpointTags?: string[],
): string | undefined {
	const parsed = parseOpenRouterErrorMessage(rawErrorMessage, gear, strict);
	if (!parsed) return undefined;

	const gearLabel = `gear:${gear}${strict ? " [strict]" : ""}`;
	const target = modelId ?? "this model";
	const endpointHint = tierEndpointTags && tierEndpointTags.length > 0 ? ` (${tierEndpointTags.join(", ")})` : "";
	const relaxCmd = strict && gear !== "normal" ? `/${gear} nostrict · /gear normal` : "/gear normal";
	const vendorZdrToggle = inferVendorZdrToggleLabel(modelId);

	if (parsed.kind === "stream_preempted") {
		return [
			`⚠︎ gear:${gear} stream interrupted: upstream economy pool dropped the stream during congestion (MALFORMED_RESPONSE · unbilled $0.00).`,
			`Paths:`,
			`  • Send a short follow-up to continue in ${gear} (pool typically recovers once the burst clears)`,
			`  • Or shift to standard if latency binds: /gear normal`,
			`  • Tip for long economy runs: Pi defaults to 3 fast retries (14s) and a 5m idle timeout; setting "httpIdleTimeoutMs": 900000 and "retry": { "maxRetries": 6, "baseDelayMs": 3000 } in ~/.pi/agent/settings.json rides through ~2.5m queue bursts automatically`,
			`Incident ${incidentCode} logged.`,
		].join("\n");
	}

	if (parsed.kind === "zdr") {
		const privacyUrl = parsed.configureUrl ?? "https://openrouter.ai/settings/privacy";
		const guardrailsUrl = "https://openrouter.ai/settings/guardrails";
		return [
			`⚠︎ ${gearLabel} blocked: your Zero Data Retention setting excludes ${target}'s ${gear} endpoint${endpointHint}.`,
			`To use ${gear} without enabling training or human review:`,
			`  1. Turn ${vendorZdrToggle} OFF at ${privacyUrl} — "Allow Safety Retention" is not enough; pi-gear keeps data_collection: "deny" (no training, no human review) regardless.`,
			`  2. Optional: re-enforce ZDR per sensitive key at ${guardrailsUrl}.`,
			`Or keep strict ZDR: ${relaxCmd}. Incident ${incidentCode} logged.`,
		].join("\n");
	}

	if (parsed.kind === "encrypted_payload_pinned") {
		const pinned = parsed.pinnedProviderSlug ?? "the initial provider";
		const unlockCmd = gear !== "normal" ? `/gear ${gear}${strict ? " strict" : ""} unlock` : "/gear slow unlock";
		return [
			`⚠︎ ${gearLabel} blocked: this conversation's encrypted reasoning is bound to ${pinned}; it cannot migrate mid-session to ${target}'s ${gear} endpoint${endpointHint}.`,
			`Paths:`,
			`  • Migrate anyway: ${unlockCmd} — pre-unlock encrypted blobs are omitted outbound (saved history intact; one-turn cache rebuild)`,
			`  • Start fresh in ${gear}: pi --gear ${gear}${strict ? " --strict" : ""}`,
			`  • Stay on ${pinned}: ${relaxCmd}`,
			`Incident ${incidentCode} logged.`,
		].join("\n");
	}

	if (parsed.kind === "upstream_rate_limit") {
		const providerTag = parsed.providerName
			? ` (${parsed.providerName}${parsed.limitSource === "upstream_provider_shared_pool" ? " · shared pool" : ""})`
			: "";
		const discountNote = gear === "slow" || gear === "async" ? " and forfeits your 50% discount" : "";
		const byokNote = parsed.byokUrl ? `, or add your own provider key (${parsed.byokUrl})` : "";
		const lines = [
			`⚠︎ Upstream rate limit (${parsed.status ?? 429}) on ${target}${providerTag} — this is NOT caused by gear:${gear}.`,
			`Detail: ${parsed.message}`,
			`Next steps:`,
			`  • Shifting to /gear normal hits the same upstream limit${discountNote} — keep gear:${gear} armed and retry shortly${byokNote}`,
		];
		if (strict && gear !== "normal") {
			lines.push(`  • Or allow fallback to other standard endpoints of ${target}: /${gear} nostrict`);
		}
		lines.push(`Incident ${incidentCode} logged.`);
		return lines.join("\n");
	}

	if (parsed.kind === "capacity") {
		return [
			`⚠︎ ${gearLabel} capacity unavailable (${parsed.status ?? 429}): ${parsed.message}`,
			`Next steps: allow fallback to 1× standard via /${gear} nostrict, or keep ${gearLabel} armed and retry shortly.`,
			`Incident ${incidentCode} logged.`,
		].join("\n");
	}

	return [
		`⚠︎ ${gearLabel} blocked (${parsed.status ?? "routing"}): ${parsed.message}`,
		`Next steps: inspect endpoints with /gear status, or shift via ${relaxCmd}.`,
		`Incident ${incidentCode} logged.`,
	].join("\n");
}

export function formatOpenRouterEndpointLines(
	endpoints: OpenRouterEndpoint[],
	zdrTags?: string[],
): string[] {
	const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
	return endpoints.map((ep) => {
		const tier = ep.service_tier ?? "standard";
		const zdrLabel = !zdrSet ? "ZDR unknown" : ep.tag && zdrSet.has(ep.tag) ? "ZDR" : "non-ZDR";
		const qStatus = getEndpointQuantizationStatus(ep);
		const qLabel =
			qStatus === "banned-fp4"
				? `${ep.quantization ?? "fp4"} BANNED`
				: qStatus === "unverified"
					? "quantization unverified"
					: (ep.quantization ?? "verified");
		const capTag =
			typeof ep.max_completion_tokens === "number" && ep.max_completion_tokens > 0 && ep.max_completion_tokens < 65536
				? ` [max out: ${Math.round(ep.max_completion_tokens / 1024)}k]`
				: "";
		return `  • ${ep.tag ?? "?"} [${tier}] [${zdrLabel}] [${qLabel}]${capTag}: ${fmtPerMillion(ep.pricing?.prompt)}/M in · ${fmtPerMillion(ep.pricing?.completion)}/M out`;
	});
}

export function buildSpilloverToastMessage(
	provider: string | undefined,
	modelId: string | undefined,
	activeGear: GearMode,
	servedTier: string,
	endpoints?: OpenRouterEndpoint[],
	zdrTags?: string[],
	slipCause?: "busy" | "zdr" | "pinned",
	observedProvider?: string,
	surface?: SurfaceId,
): string {
	const target = `${provider ?? "?"}/${modelId ?? "?"}`;
	const resolvedSurface = surface ?? resolveSurfaceId(provider);
	if (provider?.toLowerCase() === "openrouter") {
		const tierTags = endpoints ? getTierEndpointTags(activeGear, endpoints) : [];
		const tagsLabel = tierTags.length > 0 ? tierTags.join(", ") : `${activeGear} tier`;
		if (slipCause === "pinned") {
			const pinnedLabel = observedProvider ?? "the initial endpoint";
			return [
				`Note: This session's earlier encrypted reasoning is bound to ${pinnedLabel}, so OpenRouter stayed on standard (1×) instead of crossing to ${modelId ?? target}'s ${activeGear} endpoint (${tagsLabel}).`,
				`Paths:`,
				`  • Migrate this session onto ${activeGear}: /${activeGear} unlock (omits pre-unlock encrypted blobs outbound; saved history intact; 1-turn cache rebuild)`,
				`  • Keep ${pinnedLabel} for this session: /gear normal (new sessions start switchable automatically)`,
			].join("\n");
		}
		const { pruned, tierTags: zdrTierTags } = isZdrPrunedTier(activeGear, endpoints, zdrTags);
		if (slipCause === "zdr" || pruned) {
			const vendorZdrToggle = inferVendorZdrToggleLabel(modelId);
			const listLabel = zdrTierTags.length > 0 ? zdrTierTags.join(", ") : tagsLabel;
			return `Note: ${modelId}'s ${activeGear} endpoints (${listLabel}) are [non-ZDR], while OpenRouter served [ZDR] standard (1×) — usually your ${vendorZdrToggle} privacy setting (or temporary ${activeGear} pool saturation; run /${activeGear} strict to verify). To allow [non-ZDR] ${activeGear} without enabling training or human review: turn ${vendorZdrToggle} OFF at https://openrouter.ai/settings/privacy (re-enforce per key: https://openrouter.ai/settings/guardrails); pi-gear keeps data_collection: "deny".`;
		}
	}
	const supportsProbe =
		resolvedSurface === "openrouter" ||
		resolvedSurface === "google-dev" ||
		Boolean(findSurfaceGearPolicy(resolvedSurface, activeGear)?.probe);
	const probeHint = supportsProbe ? "; run /gear probe to re-check capacity" : "";
	return `Note: ${target}'s ${activeGear} pool was at capacity on this turn (served ${servedTier}, 1×). gear:${activeGear} remains armed for subsequent turns${probeHint}.`;
}

export interface ReceiptTurnItem {
	gear: GearMode;
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	cacheHitPct: number;
	stickerCost: number;
	billedCost: number;
	totalFromProvider: boolean;
	ratio?: number;
}

export interface ReceiptBucket {
	turns: number;
	verifiedTurns: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	stickerCost: number;
	billedCost: number;
}

export interface BranchReceiptSummary {
	total: ReceiptBucket;
	byGear: Partial<Record<GearMode, ReceiptBucket>>;
	recentTurns: ReceiptTurnItem[];
}

function emptyReceiptBucket(): ReceiptBucket {
	return {
		turns: 0,
		verifiedTurns: 0,
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		stickerCost: 0,
		billedCost: 0,
	};
}

function addTurnToBucket(bucket: ReceiptBucket, turn: ReceiptTurnItem): void {
	bucket.turns += 1;
	if (turn.totalFromProvider) bucket.verifiedTurns += 1;
	bucket.input += turn.input;
	bucket.output += turn.output;
	bucket.cacheRead += turn.cacheRead;
	bucket.cacheWrite += turn.cacheWrite;
	bucket.stickerCost += turn.stickerCost;
	bucket.billedCost += turn.billedCost;
}

export function summarizeBranchReceipts(
	branchEntries: ReadonlyArray<unknown>,
	recentLimit = 5,
): BranchReceiptSummary {
	const total = emptyReceiptBucket();
	const byGear: Partial<Record<GearMode, ReceiptBucket>> = {};
	const allTurns: ReceiptTurnItem[] = [];
	let currentGear: GearMode = "normal";

	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
			const data = entry.data as Partial<GearStateEntry> | undefined;
			if (data?.gear && VALID_GEARS.has(data.gear)) {
				currentGear = data.gear;
			}
			continue;
		}
		if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") continue;
		const msg = entry.message as Record<string, unknown>;
		if (msg.role !== "assistant") continue;
		const usage = msg.usage as Record<string, unknown> | undefined;
		if (!usage) continue;

		const input = typeof usage.input === "number" ? usage.input : 0;
		const output = typeof usage.output === "number" ? usage.output : 0;
		const cacheRead = typeof usage.cacheRead === "number" ? usage.cacheRead : 0;
		const cacheWrite = typeof usage.cacheWrite === "number" ? usage.cacheWrite : 0;
		const totalTokens =
			typeof usage.totalTokens === "number" && usage.totalTokens > 0
				? usage.totalTokens
				: input + output + cacheRead + cacheWrite;
		if (totalTokens <= 0) continue;

		const cost = (usage.cost as Record<string, unknown> | undefined) ?? {};
		const cIn = typeof cost.input === "number" ? cost.input : 0;
		const cOut = typeof cost.output === "number" ? cost.output : 0;
		const cCr = typeof cost.cacheRead === "number" ? cost.cacheRead : 0;
		const cCw = typeof cost.cacheWrite === "number" ? cost.cacheWrite : 0;
		const stickerCost = cIn + cOut + cCr + cCw;
		const billedCost = typeof cost.total === "number" ? cost.total : stickerCost;
		const totalFromProvider = cost.totalFromProvider === true;
		const denom = input + cacheRead;
		const cacheHitPct = denom > 0 ? (cacheRead / denom) * 100 : 0;
		const ratio = totalFromProvider && stickerCost > 0 ? billedCost / stickerCost : undefined;

		const turn: ReceiptTurnItem = {
			gear: currentGear,
			model: typeof msg.model === "string" ? msg.model : "?",
			input,
			output,
			cacheRead,
			cacheWrite,
			totalTokens,
			cacheHitPct,
			stickerCost,
			billedCost,
			totalFromProvider,
			ratio,
		};
		allTurns.push(turn);
		addTurnToBucket(total, turn);
		const gearBucket = byGear[currentGear] ?? emptyReceiptBucket();
		addTurnToBucket(gearBucket, turn);
		byGear[currentGear] = gearBucket;
	}

	const limit = Math.max(1, Math.min(25, recentLimit));
	return {
		total,
		byGear,
		recentTurns: allTurns.slice(-limit),
	};
}

function fmtTokCount(n: number): string {
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
	return String(n);
}

function fmtUsd(n: number): string {
	return `$${n.toFixed(n > 0 && n < 0.01 ? 5 : 4)}`;
}

function fmtBucketSummary(label: string, b: ReceiptBucket): string {
	const saved = b.stickerCost - b.billedCost;
	const ratio = b.stickerCost > 0 ? b.billedCost / b.stickerCost : 1;
	const verifiedNote =
		b.verifiedTurns === b.turns
			? "provider-verified"
			: b.verifiedTurns === 0
				? "estimate only"
				: `${b.verifiedTurns}/${b.turns} provider-verified`;
	const tokSummary = `${fmtTokCount(b.input)} in + ${fmtTokCount(b.cacheRead)} cached${b.cacheWrite > 0 ? ` + ${fmtTokCount(b.cacheWrite)} cw` : ""} + ${fmtTokCount(b.output)} out`;
	const diffLabel = saved >= 0 ? `saved ${fmtUsd(saved)}` : `surcharge +${fmtUsd(-saved)}`;
	return `  ${label} (${b.turns} turns · ${tokSummary}): sticker ${fmtUsd(b.stickerCost)} → billed ${fmtUsd(b.billedCost)} (${ratio.toFixed(3)}× · ${diffLabel} · ${verifiedNote})`;
}

export function formatGearReceipt(
	summary: BranchReceiptSummary,
	activeGear: GearMode,
	strict: boolean,
): string {
	if (summary.total.turns === 0) {
		return "Receipt: no completed token-billed turns on this branch yet.";
	}
	const activeLabel = activeGear === "normal" ? "gear:normal" : `gear:${activeGear}${strict ? " [strict]" : ""}`;
	const lines: string[] = [
		`Receipt (current branch · ${summary.total.turns} turns · active: ${activeLabel}):`,
		fmtBucketSummary("Session total", summary.total),
	];
	const activeBucket = summary.byGear[activeGear];
	if (activeBucket && activeBucket.turns > 0 && activeBucket.turns !== summary.total.turns) {
		lines.push(fmtBucketSummary(`In gear:${activeGear}`, activeBucket));
	}
	lines.push(`  Last ${summary.recentTurns.length} turn(s):`);
	for (const t of summary.recentTurns) {
		const cwPart = t.cacheWrite > 0 ? ` + ${fmtTokCount(t.cacheWrite)} cw` : "";
		const tokPart = `${fmtTokCount(t.input)} in + ${fmtTokCount(t.cacheRead)} cached (${t.cacheHitPct.toFixed(1)}%)${cwPart} + ${fmtTokCount(t.output)} out`;
		const ratioPart =
			t.ratio !== undefined
				? `${t.ratio.toFixed(3)}×, verified`
				: t.totalFromProvider
					? "verified"
					: "estimate";
		lines.push(
			`    • [${t.gear}] ${tokPart} | sticker ${fmtUsd(t.stickerCost)} → billed ${fmtUsd(t.billedCost)} (${ratioPart})`,
		);
	}
	return lines.join("\n");
}

async function describeOpenRouterTiers(
	modelId: string,
	forceRefresh = false,
	cachePath = DEFAULT_GEAR_CACHE_PATH,
): Promise<string> {
	const cache = readGearCache(cachePath);
	const cached = cache.models[modelId];
	let eps: OpenRouterEndpoint[] | undefined;
	let sourceLabel = "live";

	const [zdrResult, fetchedEps] = await Promise.all([
		resolveOpenRouterZdrTags(modelId, { forceRefresh, cachePath }),
		!forceRefresh && cached && isCacheEntryFresh(cached, Date.now(), OPENROUTER_CACHE_TTL_MS)
			? Promise.resolve(undefined)
			: fetchOpenRouterEndpoints(modelId),
	]);

	if (!forceRefresh && cached && isCacheEntryFresh(cached, Date.now(), OPENROUTER_CACHE_TTL_MS)) {
		eps = cached.endpoints;
		sourceLabel = "cached";
	} else if (fetchedEps) {
		eps = fetchedEps;
		const latest = readGearCache(cachePath);
		latest.models[modelId] = { fetchedAt: Date.now(), endpoints: fetchedEps };
		writeGearCache(latest, cachePath);
	} else if (cached) {
		eps = cached.endpoints;
		sourceLabel = "stale cache";
	}

	if (!eps) return "(could not fetch OpenRouter endpoint pricing — offline or timeout)";
	if (eps.length === 0) return "(no endpoint metadata listed)";
	const lines = formatOpenRouterEndpointLines(eps, zdrResult.tags);
	const zdrSet = zdrResult.tags ? new Set(zdrResult.tags) : undefined;
	const nonZdrTierTags =
		zdrSet !== undefined
			? eps
					.filter((ep) => Boolean(ep.service_tier) && ep.tag && !zdrSet.has(ep.tag) && !isBannedQuantizationEndpoint(ep))
					.map((ep) => ep.tag!)
			: [];
	const vendorZdrToggle = inferVendorZdrToggleLabel(modelId);
	const guidance =
		nonZdrTierTags.length > 0
			? `\nNote: ${modelId}'s tiered endpoints (${nonZdrTierTags.join(", ")}) are [non-ZDR] — disabled when ${vendorZdrToggle} is enabled (even with "Allow Safety Retention"). To allow them without enabling training or human review: turn ${vendorZdrToggle} OFF at https://openrouter.ai/settings/privacy (re-enforce per key: https://openrouter.ai/settings/guardrails); pi-gear keeps data_collection: "deny".`
			: "";
	return `(${sourceLabel})\n${lines.join("\n")}${guidance}`;
}

export function extractBranchGearState(branchEntries: ReadonlyArray<unknown>): GearStateEntry | undefined {
	let restored: GearStateEntry | undefined;
	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
			const data = entry.data as Partial<GearStateEntry> | undefined;
			if (data?.gear && VALID_GEARS.has(data.gear)) {
				restored = {
					gear: data.gear,
					strict: data.strict,
					autoRetry: data.autoRetry,
					unlockPending: data.unlockPending,
					unlockWatermark: data.unlockWatermark,
				};
			}
		}
	}
	return restored;
}

export interface PiGearExtensionOptions {
	cachePath?: string;
	errorsPath?: string;
	configPath?: string;
	jobsDir?: string;
	fetchImpl?: typeof fetch;
}

const FANCY_FOOTER_PROTOCOL = 1;
const FANCY_FOOTER_WIDGET_ID = "pi-gear.telegraph";
const FANCY_FOOTER_WIDGET_EVENT = "pi-fancy-footer:widget";
const FANCY_FOOTER_READY_EVENT = "pi-fancy-footer:ready";
const SERVICE_TIER_STATE_EVENT = "pi:service-tier:state";
const SERVICE_TIER_TURN_EVENT = "pi:service-tier:turn";
const SERVICE_TIER_QUERY_EVENT = "pi:service-tier:query";

export default function piGearExtension(pi: ExtensionAPI, extOptions?: PiGearExtensionOptions) {
	const cachePath = extOptions?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const errorsPath = extOptions?.errorsPath ?? DEFAULT_GEAR_ERRORS_PATH;
	const configPath = extOptions?.configPath ?? DEFAULT_GEAR_CONFIG_PATH;
	const jobsDir = extOptions?.jobsDir ?? resolveDefaultJobsDir();
	const batchService = createBatchService({
		pi,
		jobsDir,
		allowedNonFp4Quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
		readConfig: () => readGearConfig(configPath),
		resolveSurface: resolveSurfaceId,
		resolveOpenRouterBatchGuard: (modelId) => {
			const eps = readGearCache(cachePath).models[modelId]?.endpoints;
			if (!eps || eps.length === 0) return {};
			const banned = eps.filter((ep) => isBannedQuantizationEndpoint(ep));
			const eligible = eps.filter((ep) => !isBannedQuantizationEndpoint(ep));
			if (banned.length > 0 && eligible.length === 0) {
				return { blockedByFp4Only: true };
			}
			const caps = eligible
				.map((ep) => ep.max_completion_tokens)
				.filter((n): n is number => typeof n === "number" && n > 0);
			const maxCompletionTokensCap = caps.length > 0 ? Math.min(...caps) : undefined;
			if (banned.length > 0) {
				const nonFp4OnlyProviders = eligible
					.map((ep) => ep.tag)
					.filter((t): t is string => Boolean(t));
				return {
					...(nonFp4OnlyProviders.length > 0 ? { nonFp4OnlyProviders } : {}),
					...(maxCompletionTokensCap !== undefined ? { maxCompletionTokensCap } : {}),
				};
			}
			return { ...(maxCompletionTokensCap !== undefined ? { maxCompletionTokensCap } : {}) };
		},
		logIncident: (rec) =>
			logGearIncident(
				{
					...rec,
					surface: rec.surface as SurfaceId | undefined,
				},
				errorsPath,
			),
		fetchFn: extOptions?.fetchImpl,
	});
	let activeGear: GearMode = "normal";
	let strictMode = false;
	let autoRetryMode = false;
	let retryArmed = false;
	let unlockPending = false;
	let unlockWatermark: number | undefined;
	let lastServedTier: string | undefined;
	let activeAliasedDeployment: string | undefined;
	let lastOrderedSwitchable: SwitchableProviderPreference | undefined;
	let slipCause: "busy" | "zdr" | "pinned" = "busy";
	let shownSpilloverToast = false;
	let shownDriftToast = false;
	let shownZdrPassiveNotice = false;
	let shownConflictNotice = false;
	let currentModel: ModelRef = {};
	let currentSessionId: string | undefined;
	let inAgentTurn = false;
	let currentTurnServedTier: string | undefined;
	let currentTurnSlipCause: PiServiceTierSlipCause | undefined;
	let currentTurnObservedProvider: string | undefined;
	let turnHasOutboundEncryptedPin = false;
	let turnSeq = 0;
	const peerActiveTiers = new Map<string, PiServiceTierStateEvent>();

	pi.registerFlag("gear", {
		type: "string",
		description: "Initial inference gear: slow | normal | fast | ultrafast (use /async for detached batch jobs)",
	});
	pi.registerFlag("strict", {
		type: "boolean",
		description: "Strict economy/SLA lock: disallow standard-rate fallback where the surface supports a tier lock",
		default: false,
	});
	pi.registerFlag("auto-retry", {
		type: "boolean",
		description: "Show active retrying state when slipped turns continue requesting the armed gear",
		default: false,
	});

	function isRetryingVisible(): boolean {
		return autoRetryMode || retryArmed;
	}

	function hasActivePeerController(): boolean {
		for (const evt of peerActiveTiers.values()) {
			if (evt.requestedTier !== "standard" && !evt.paused) return true;
		}
		return false;
	}

	function computeVerificationState(
		gear: GearMode,
		servedTier: string | undefined,
		surface?: SurfaceId,
	): PiServiceTierVerification {
		if (gear === "normal") return "idle";
		if (!servedTier) return "armed";
		const policy = findSurfaceGearPolicy(surface, gear);
		const outcome = classifyServedTier(gear, servedTier, policy);
		if (outcome === "engaged") return "engaged";
		if (outcome === "slipped") return "slipped";
		return "unverified";
	}

	function getExpectedMultiplier(gear: GearMode, config: GearConfigFile): number | undefined {
		if (gear === "normal") return 1;
		const assessment = assessStaticGearCapability(gear, currentModel.provider, currentModel.id, {
			api: currentModel.api,
			baseUrl: currentModel.baseUrl,
			config,
		});
		if (assessment.matchedRule?.priceMultiplier !== undefined) {
			return assessment.matchedRule.priceMultiplier;
		}
		if (gear === "slow" || gear === "async") return 0.5;
		if (gear === "fast") return 2;
		if (gear === "ultrafast") return 6;
		return undefined;
	}

	function publishFancyFooterWidget(badgeText: string | undefined): void {
		pi.events?.emit(FANCY_FOOTER_WIDGET_EVENT, {
			protocol: FANCY_FOOTER_PROTOCOL,
			type: "upsert",
			widget: {
				id: FANCY_FOOTER_WIDGET_ID,
				label: "Inference gear",
				description: "Shows the active pi-gear mode and served-tier telegraph.",
				content: { type: "text", text: badgeText ?? "" },
				icon: false,
				layout: {
					row: 1,
					position: 8,
					align: "right",
					fill: "none",
				},
			},
		});
	}

	function emitServiceTierState(overrideVerification?: PiServiceTierVerification): void {
		const config = readGearConfig(configPath);
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		const observed = overrideVerification
			? (currentTurnServedTier ?? lastServedTier)
			: lastServedTier;
		const verification = overrideVerification ?? computeVerificationState(activeGear, lastServedTier, surface);
		const payload: PiServiceTierStateEvent = {
			protocol: 1,
			source: "pi-gear",
			requestedTier: gearToServiceTier(activeGear),
			displayLabel: activeGear,
			strict: strictMode,
			paused: false,
			provider: currentModel.provider,
			modelId: currentModel.id,
			...(currentSessionId ? { sessionId: currentSessionId } : {}),
			verification,
			...(observed ? { servedTier: observed } : {}),
			...(verification === "slipped" ? { slipCause } : {}),
			...(getExpectedMultiplier(activeGear, config) !== undefined
				? { expectedMultiplier: getExpectedMultiplier(activeGear, config) }
				: {}),
			timestamp: Date.now(),
		};
		pi.events?.emit(SERVICE_TIER_STATE_EVENT, payload);
	}

	function updateUi(ctx: ExtensionContext): void {
		const badge = formatTelegraphBadge(activeGear, lastServedTier, {
			strict: strictMode,
			retrying: isRetryingVisible(),
			aliasedDeployment: activeAliasedDeployment,
			slipCause,
		});
		publishFancyFooterWidget(badge);
		if (!ctx.hasUI) return;
		ctx.ui.setStatus("pi-gear", badge);
	}

	function syncModelContext(ctx: ExtensionContext): void {
		batchService.setContext(ctx);
		const m = ctx.model;
		const reg = (ctx as { modelRegistry?: { isUsingOAuth?: (model: unknown) => boolean } }).modelRegistry;
		const isOAuth = Boolean(
			m &&
				((typeof reg?.isUsingOAuth === "function" && reg.isUsingOAuth(m) === true) ||
					m.provider === "openai-codex"),
		);
		currentModel = m
			? {
					provider: m.provider,
					id: m.id,
					api: m.api,
					baseUrl: m.baseUrl,
					isUsingOAuth: isOAuth,
					cost: m.cost,
				}
			: {};
		const sid = (ctx.sessionManager as { getSessionId?: () => string } | undefined)?.getSessionId?.();
		if (sid) currentSessionId = sid;
	}

	// Register RFC-0001 pi.events + pi-fancy-footer + pi-agents listeners at load time (zero deps)
	const stopFancyFooterReady = pi.events?.on(FANCY_FOOTER_READY_EVENT, (msg) => {
		if (!msg || typeof msg !== "object" || (msg as Record<string, unknown>).protocol !== FANCY_FOOTER_PROTOCOL) return;
		const badge = formatTelegraphBadge(activeGear, lastServedTier, {
			strict: strictMode,
			retrying: isRetryingVisible(),
			aliasedDeployment: activeAliasedDeployment,
			slipCause,
		});
		publishFancyFooterWidget(badge);
	});

	const stopTierQuery = pi.events?.on(SERVICE_TIER_QUERY_EVENT, (msg) => {
		if (!msg || typeof msg !== "object" || (msg as Record<string, unknown>).protocol !== 1) return;
		emitServiceTierState();
	});

	const stopPeerTierState = pi.events?.on(SERVICE_TIER_STATE_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const evt = msg as Partial<PiServiceTierStateEvent>;
		if (evt.protocol !== 1 || !evt.source || evt.source === "pi-gear" || !evt.requestedTier) return;
		peerActiveTiers.set(evt.source, evt as PiServiceTierStateEvent);
	});

	pi.events?.on("pi-agents:hooks:discover", (request) => {
		if (!request || typeof request !== "object") return;
		const req = request as { protocol?: number; register?: (hooks: unknown) => void };
		if (req.protocol !== 1 || typeof req.register !== "function") return;
		req.register({
			namespace: "pi-gear",
			onAgentCreate(agentCtx: { parent: { branch: readonly unknown[] } }) {
				const parentState = extractBranchGearState(agentCtx.parent.branch);
				return {
					version: 1,
					gear: parentState?.gear ?? activeGear,
					strict: parentState?.strict ?? strictMode,
					autoRetry: parentState?.autoRetry ?? autoRetryMode,
				};
			},
			onAgentRequest(
				agentCtx: { state: unknown; model?: ModelRef },
				payload: unknown,
			) {
				if (!agentCtx.state || typeof agentCtx.state !== "object") return undefined;
				const st = agentCtx.state as { version?: number; gear?: GearMode; strict?: boolean };
				if (st.version !== 1 || !st.gear || !VALID_GEARS.has(st.gear)) return undefined;
				if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
				const config = readGearConfig(configPath);
				return applyGearPayloadPatch(
					payload as Record<string, unknown>,
					st.gear,
					agentCtx.model?.provider,
					agentCtx.model?.id,
					{
						strict: st.strict,
						api: agentCtx.model?.api,
						baseUrl: agentCtx.model?.baseUrl,
						config,
					},
				);
			},
		});
	});

	publishFancyFooterWidget(undefined);

	function restoreBranchGear(ctx: ExtensionContext): void {
		syncModelContext(ctx);
		const config = readGearConfig(configPath);
		const flagRaw = pi.getFlag("gear");
		const fromFlag = typeof flagRaw === "string" ? parseGearMode(flagRaw) : undefined;
		const envRaw = process.env.PI_GEAR;
		const fromEnv = typeof envRaw === "string" ? parseGearMode(envRaw) : undefined;
		const strictFlag = pi.getFlag("strict") === true;
		const autoRetryFlag = pi.getFlag("auto-retry") === true;

		const restored = extractBranchGearState(ctx.sessionManager.getBranch());
		const candidateGear = restored?.gear ?? fromFlag ?? fromEnv ?? "normal";
		const sawAsyncAttempt = candidateGear === "async";

		activeGear = sawAsyncAttempt ? "normal" : candidateGear;
		strictMode = activeGear === "normal" ? false : (restored?.strict ?? strictFlag);
		autoRetryMode = restored?.autoRetry ?? autoRetryFlag;
		unlockPending = restored?.unlockPending ?? false;
		unlockWatermark = restored?.unlockWatermark;
		retryArmed = false;
		lastServedTier = undefined;
		activeAliasedDeployment = undefined;
		lastOrderedSwitchable = undefined;
		inAgentTurn = false;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
		turnHasOutboundEncryptedPin = false;
		shownSpilloverToast = false;
		shownDriftToast = false;
		shownZdrPassiveNotice = false;
		shownConflictNotice = false;

		if (sawAsyncAttempt) {
			if (ctx.hasUI) ctx.ui.notify(ASYNC_TEACHING_BRIDGE, "info");
			else console.log(ASYNC_TEACHING_BRIDGE);
		}

		if (activeGear !== "normal") {
			const staticCheck = assessStaticGearCapability(activeGear, currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				isUsingOAuth: currentModel.isUsingOAuth,
				cachePath,
			});
			if (staticCheck.support === "unsupported") {
				const code = logGearIncident(
					{
						kind: "unsupported_gear",
						provider: currentModel.provider ?? "?",
						surface: staticCheck.surface,
						modelId: currentModel.id ?? "?",
						requestedGear: activeGear,
						strict: strictMode,
						detail: staticCheck.reason,
					},
					errorsPath,
				);
				if (staticCheck.reason.includes("fp4")) {
					pi.events?.emit("pi-gear:privacy-observation", {
						protocol: 1,
						kind: "fp4_filtered",
						modelId: currentModel.id ?? "?",
						incidentCode: code,
						timestamp: Date.now(),
					} satisfies PiGearPrivacyObservationEvent);
				}
				const refusedGear = activeGear;
				activeGear = "normal";
				strictMode = false;
				if (restored?.gear && restored.gear !== "normal") {
					pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
						gear: "normal",
						strict: false,
						autoRetry: autoRetryMode,
						unlockPending,
						...(unlockWatermark !== undefined ? { unlockWatermark } : {}),
					});
				}
				const refusedMsg = formatUnsupportedGearMessage(
					currentModel.provider,
					currentModel.id,
					refusedGear,
					activeGear,
					staticCheck,
					code,
				);
				if (ctx.hasUI) ctx.ui.notify(refusedMsg, "warning");
				else console.log(refusedMsg);
			} else {
				activeAliasedDeployment = staticCheck.aliasedDeployment;
			}
		}
		updateUi(ctx);
		emitServiceTierState();
	}

	async function shiftGear(
		next: GearMode,
		nextStrict: boolean,
		ctx: ExtensionContext,
		unlockRequested = false,
	): Promise<void> {
		if (next === "async") {
			if (ctx.hasUI) ctx.ui.notify(ASYNC_TEACHING_BRIDGE, "info");
			else console.log(ASYNC_TEACHING_BRIDGE);
			return;
		}
		syncModelContext(ctx);
		const config = readGearConfig(configPath);
		const prevSurface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		const prevPolicy = findSurfaceGearPolicy(prevSurface, activeGear);

		let nextAlias: string | undefined;
		let nextPool: string | undefined;

		if (next !== "normal") {
			const assessment = await resolveGearCapability(next, currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				cachePath,
				isUsingOAuth: currentModel.isUsingOAuth,
			});
			if (assessment.support === "unsupported") {
				const code = logGearIncident(
					{
						kind: "unsupported_gear",
						provider: currentModel.provider ?? "?",
						surface: assessment.surface,
						modelId: currentModel.id ?? "?",
						requestedGear: next,
						strict: nextStrict,
						detail: assessment.reason,
					},
					errorsPath,
				);
				if (assessment.reason.includes("fp4")) {
					pi.events?.emit("pi-gear:privacy-observation", {
						protocol: 1,
						kind: "fp4_filtered",
						modelId: currentModel.id ?? "?",
						incidentCode: code,
						timestamp: Date.now(),
					} satisfies PiGearPrivacyObservationEvent);
				}
				const refusedMsg = formatUnsupportedGearMessage(
					currentModel.provider,
					currentModel.id,
					next,
					activeGear,
					assessment,
					code,
				);
				if (ctx.hasUI) ctx.ui.notify(refusedMsg, "warning");
				else console.log(refusedMsg);
				return;
			}
			nextAlias = assessment.aliasedDeployment;
			nextPool = assessment.cachePool;
		} else {
			nextPool = findSurfaceGearPolicy(prevSurface, "normal")?.cachePool;
		}

		// Layer 2 cache-pool shift telemetry + ADR-0004 cost warning
		if (next !== activeGear && prevPolicy?.cachePool !== nextPool) {
			const usage = ctx.hasUI ? ctx.getContextUsage?.() : undefined;
			const estCost = estimateCacheRebuildCostUsd(usage?.tokens, currentModel.cost);
			pi.events?.emit("pi-gear:cache-pool-shift", {
				protocol: 1,
				fromPool: prevPolicy?.cachePool ?? "default",
				toPool: nextPool ?? "default",
				contextTokens: usage?.tokens ?? 0,
				...(estCost !== undefined ? { estimatedRebuildUsd: estCost } : {}),
				timestamp: Date.now(),
			} satisfies PiGearCachePoolShiftEvent);
			if (!config.quietCacheNotice && ctx.hasUI) {
				const minUsd = config.cacheWarningMinUsd ?? DEFAULT_CACHE_WARNING_MIN_USD;
				if (estCost !== undefined && estCost >= minUsd) {
					ctx.ui.notify(
						`Note: Shifting ${activeGear} → ${next} crosses prompt-cache pools (${prevPolicy?.cachePool ?? "default"} → ${nextPool ?? "default"}). Next turn rebuilds ~${Math.round((usage?.tokens ?? 0) / 1000)}k tokens (~$${estCost.toFixed(2)}) before locking in the new tier rate.`,
						"info",
					);
				}
			}
		}

		activeGear = next;
		strictMode = next === "normal" ? false : nextStrict;
		activeAliasedDeployment = nextAlias;
		if (unlockRequested) {
			unlockPending = true;
			pi.events?.emit("pi-gear:unlock", {
				protocol: 1,
				phase: "armed",
				timestamp: Date.now(),
			} satisfies PiGearUnlockEvent);
		}
		retryArmed = false;
		lastServedTier = undefined;
		slipCause = "busy";
		shownSpilloverToast = false;
		pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
			gear: next,
			strict: strictMode,
			autoRetry: autoRetryMode,
			unlockPending,
			...(unlockWatermark !== undefined ? { unlockWatermark } : {}),
		});
		updateUi(ctx);
		emitServiceTierState();
		if (ctx.hasUI) {
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const label =
				next === "normal"
					? surface === "openrouter"
						? "● gear:normal (standard tier; fp4 banned on OpenRouter)"
						: "● gear:normal (standard tier)"
					: (formatTelegraphBadge(next, undefined, {
							strict: strictMode,
							aliasedDeployment: activeAliasedDeployment,
						}) ?? next);
			ctx.ui.notify(label, "info");
			if (unlockRequested) {
				ctx.ui.notify(
					"Unlock armed: pre-unlock outbound encrypted reasoning will be omitted on the next turn so this session can migrate across endpoints (your saved session log stays intact; expect a one-turn cache rebuild).",
					"info",
				);
			}
			// RFC-0001 §6.2: warn once if a peer controller also has a non-standard tier active
			if (activeGear !== "normal" && !shownConflictNotice) {
				for (const peer of peerActiveTiers.values()) {
					if (peer.requestedTier !== "standard" && !peer.paused) {
						shownConflictNotice = true;
						ctx.ui.notify(
							`⚠︎ Controller overlap: "${peer.source}" also has "${peer.requestedTier}" active alongside pi-gear gear:${activeGear}.`,
							"warning",
						);
						break;
					}
				}
			}
		}
	}

	function handleServedTierObservation(tier: string, ctx: ExtensionContext): void {
		if (activeGear === "normal") return;
		const changed = tier !== lastServedTier;
		lastServedTier = tier;
		if (inAgentTurn) {
			currentTurnServedTier = tier;
		}
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		const policy = findSurfaceGearPolicy(surface, activeGear);
		const outcome = classifyServedTier(activeGear, tier, policy);

		if (outcome === "slipped") {
			const cache = surface === "openrouter" ? readGearCache(cachePath) : undefined;
			const cachedEps = currentModel.id && cache ? cache.models[currentModel.id]?.endpoints : undefined;
			const zdrTags = currentModel.id && cache?.zdr ? (cache.zdr.tagsByModel[currentModel.id] ?? []) : undefined;
			const branchHasEncrypted =
				turnHasOutboundEncryptedPin ||
				(unlockWatermark === undefined && !unlockPending && hasBranchEncryptedReasoning(ctx.sessionManager.getBranch()));
			slipCause =
				surface === "openrouter"
					? classifyOpenRouterSlipCause(
							activeGear,
							cachedEps,
							zdrTags,
							branchHasEncrypted,
							currentTurnObservedProvider,
						)
					: "busy";
			if (inAgentTurn) {
				currentTurnSlipCause = slipCause;
			}

			// Shipwright 5 Missed Mode 2: strict ALWAYS overrides spillover
			if (strictMode && changed) {
				const code = logGearIncident(
					{
						kind: "strict_slip",
						provider: currentModel.provider ?? "?",
						surface,
						modelId: currentModel.id ?? "?",
						requestedGear: activeGear,
						servedTier: tier,
						strict: true,
						detail: `Strict gear:${activeGear} received served tier "${tier}"`,
					},
					errorsPath,
				);
				if (ctx.hasUI) {
					ctx.ui.notify(
						`⚠︎ Strict gear:${activeGear} slipped to ${tier} on ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"}. Incident ${code} logged.`,
						"warning",
					);
				}
			} else if (!shownSpilloverToast && ctx.hasUI) {
				shownSpilloverToast = true;
				ctx.ui.notify(
					buildSpilloverToastMessage(
						currentModel.provider,
						currentModel.id,
						activeGear,
						tier,
						cachedEps,
						zdrTags,
						slipCause,
						currentTurnObservedProvider,
						surface,
					),
					"info",
				);
			}
		} else if (outcome === "engaged") {
			retryArmed = false;
			slipCause = "busy";
			if (inAgentTurn) {
				currentTurnSlipCause = undefined;
			}
		}
		updateUi(ctx);
		// RFC-0001 Rev 3: emit updated pi:service-tier:state immediately during stream/response
		// so consumers settling in message_end / agent_end see engaged|slipped regardless of load order.
		if (outcome === "engaged" || outcome === "slipped") {
			emitServiceTierState(outcome);
		}
	}

	function checkModelVersionDrift(data: unknown, ctx: ExtensionContext): void {
		const observed = extractModelVersion(data);
		if (!observed || !currentModel.id || shownDriftToast) return;
		const expected = activeAliasedDeployment ?? currentModel.id;
		// Catch obvious family/model reroutes (e.g. argon -> carbon) without false alarms on date suffixes
		if (isModelVersionDrift(expected, observed)) {
			shownDriftToast = true;
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const code = logGearIncident(
				{
					kind: "model_drift",
					provider: currentModel.provider ?? "?",
					surface,
					modelId: currentModel.id,
					requestedGear: activeGear,
					strict: strictMode,
					detail: `Expected model matching ${expected}, observed modelVersion "${observed}"`,
				},
				errorsPath,
			);
			pi.events?.emit("pi-gear:privacy-observation", {
				protocol: 1,
				kind: "model_drift",
				modelId: currentModel.id,
				expectedProvider: expected,
				observedProvider: observed,
				incidentCode: code,
				timestamp: Date.now(),
			} satisfies PiGearPrivacyObservationEvent);
			if (ctx.hasUI) {
				ctx.ui.notify(
					`⚠︎ Upstream response reported modelVersion "${observed}" for ${currentModel.id} (incident ${code}).`,
					"warning",
				);
			}
		}
	}

	async function warmOpenRouterCatalogIfNeeded(): Promise<void> {
		const config = readGearConfig(configPath);
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		if (
			surface === "openrouter" &&
			currentModel.id &&
			config.preferSwitchableFamily !== false &&
			!config.zdrRequired
		) {
			await resolveGearCapability("slow", currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				cachePath,
			});
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		restoreBranchGear(ctx);
		await warmOpenRouterCatalogIfNeeded();
		await batchService.onSessionStart(ctx);
		// Re-emit after catalog warm in case startup readiness changed
		emitServiceTierState();
	});

	pi.on("session_tree", async (_event, ctx) => {
		restoreBranchGear(ctx);
	});

	pi.on("session_compact", async () => {
		// Compaction replaces encrypted message history with a plain summary
		unlockPending = false;
		unlockWatermark = undefined;
	});

	pi.on("session_shutdown", async () => {
		batchService.shutdown();
		stopFancyFooterReady?.();
		stopTierQuery?.();
		stopPeerTierState?.();
		pi.events?.emit(FANCY_FOOTER_WIDGET_EVENT, {
			protocol: FANCY_FOOTER_PROTOCOL,
			type: "remove",
			id: FANCY_FOOTER_WIDGET_ID,
		});
	});

	pi.on("turn_start", async () => {
		inAgentTurn = true;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
	});

	pi.on("message_start", async (event) => {
		if (event.message?.role === "assistant") {
			inAgentTurn = true;
			currentTurnServedTier = undefined;
			currentTurnSlipCause = undefined;
			currentTurnObservedProvider = undefined;
		}
	});

	pi.on("agent_end", async () => {
		inAgentTurn = false;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
	});

	pi.on("model_select", async (event, ctx) => {
		const reg = (ctx as { modelRegistry?: { isUsingOAuth?: (model: unknown) => boolean } }).modelRegistry;
		const isOAuth = Boolean(
			(typeof reg?.isUsingOAuth === "function" && reg.isUsingOAuth(event.model) === true) ||
				event.model.provider === "openai-codex",
		);
		currentModel = {
			provider: event.model.provider,
			id: event.model.id,
			api: event.model.api,
			baseUrl: event.model.baseUrl,
			isUsingOAuth: isOAuth,
			cost: event.model.cost,
		};
		lastServedTier = undefined;
		activeAliasedDeployment = undefined;
		lastOrderedSwitchable = undefined;
		inAgentTurn = false;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
		turnHasOutboundEncryptedPin = false;
		retryArmed = false;
		slipCause = "busy";
		shownSpilloverToast = false;
		shownDriftToast = false;
		shownZdrPassiveNotice = false;
		shownConflictNotice = false;

		if (activeGear !== "normal") {
			const config = readGearConfig(configPath);
			const staticCheck = assessStaticGearCapability(activeGear, currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				isUsingOAuth: currentModel.isUsingOAuth,
				cachePath,
			});
			if (staticCheck.support === "unsupported") {
				const code = logGearIncident(
					{
						kind: "unsupported_gear",
						provider: currentModel.provider ?? "?",
						surface: staticCheck.surface,
						modelId: currentModel.id ?? "?",
						requestedGear: activeGear,
						strict: strictMode,
						detail: staticCheck.reason,
					},
					errorsPath,
				);
				const refusedGear = activeGear;
				activeGear = "normal";
				strictMode = false;
				pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
					gear: "normal",
					strict: false,
					autoRetry: autoRetryMode,
					unlockPending,
					...(unlockWatermark !== undefined ? { unlockWatermark } : {}),
				});
				const refusedMsg = formatUnsupportedGearMessage(
					currentModel.provider,
					currentModel.id,
					refusedGear,
					activeGear,
					staticCheck,
					code,
				);
				if (ctx.hasUI) ctx.ui.notify(refusedMsg, "warning");
				else console.log(refusedMsg);
			} else {
				activeAliasedDeployment = staticCheck.aliasedDeployment;
			}
		}
		await warmOpenRouterCatalogIfNeeded();
		updateUi(ctx);
		emitServiceTierState();
	});

	pi.on("before_provider_request", (event, ctx) => {
		syncModelContext(ctx);
		if (inAgentTurn) {
			currentTurnServedTier = undefined;
			currentTurnSlipCause = undefined;
			currentTurnObservedProvider = undefined;
		}
		turnHasOutboundEncryptedPin = false;
		if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
			return undefined;
		}
		const payloadObj = event.payload as Record<string, unknown>;
		const config = readGearConfig(configPath);
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		const yieldNormalPin = activeGear === "normal" && hasActivePeerController();

		// ADR-0006 two-controller conflict detection on payload.service_tier / payload.speed
		if (activeGear !== "normal" && !shownConflictNotice && ctx.hasUI) {
			const preSet = payloadObj.service_tier ?? payloadObj.speed;
			if (typeof preSet === "string" && preSet) {
				const intendedPatch = buildPayloadPatch(activeGear, currentModel.provider, currentModel.id, {
					api: currentModel.api,
					baseUrl: currentModel.baseUrl,
					config,
				});
				const intended = String(intendedPatch?.service_tier ?? intendedPatch?.speed ?? "");
				if (intended && preSet.toLowerCase() !== intended.toLowerCase()) {
					shownConflictNotice = true;
					ctx.ui.notify(
						`⚠︎ Another extension already set "${preSet}" on this request before pi-gear gear:${activeGear} (intended "${intended}"). Disable one tier controller to avoid conflicting shifts.`,
						"warning",
					);
				}
			}
		}

		let tierEndpointTags: string[] | undefined;
		let switchablePref: SwitchableProviderPreference | undefined;
		let targetMaxCompletionTokens: number | null | undefined;
		lastOrderedSwitchable = undefined;

		if (surface === "openrouter" && currentModel.id) {
			const cache = readGearCache(cachePath);
			const cachedEps = cache.models[currentModel.id]?.endpoints;
			const zdrTags = cache.zdr?.tagsByModel[currentModel.id];

			if (cachedEps) {
				if (strictMode && activeGear !== "normal") {
					const tags = getTierEndpointTags(activeGear, cachedEps);
					if (tags.length > 0) {
						tierEndpointTags = tags;
						targetMaxCompletionTokens = getTargetEndpointMaxCompletionTokens(cachedEps, tags);
					}
				} else if (
					activeGear === "normal" &&
					!yieldNormalPin &&
					config.preferSwitchableFamily !== false &&
					!config.zdrRequired
				) {
					switchablePref = findSwitchableProviderPreference(cachedEps, zdrTags, config.zdrRequired);
					if (switchablePref) {
						lastOrderedSwitchable = switchablePref;
						targetMaxCompletionTokens = switchablePref.maxCompletionTokens;
					}
				}
			}
		}

		// Resolve watermark on the first outbound turn after /gear unlock (Carbon Catch B)
		let justBoundWatermark = false;
		if (unlockPending && Array.isArray(payloadObj.messages)) {
			let lastUserIdx = -1;
			for (let i = payloadObj.messages.length - 1; i >= 0; i--) {
				const m = payloadObj.messages[i];
				if (m && typeof m === "object" && (m as Record<string, unknown>).role === "user") {
					lastUserIdx = i;
					break;
				}
			}
			unlockWatermark = lastUserIdx >= 0 ? lastUserIdx : payloadObj.messages.length;
			unlockPending = false;
			justBoundWatermark = true;
			pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
				gear: activeGear,
				strict: strictMode,
				autoRetry: autoRetryMode,
				unlockPending: false,
				unlockWatermark,
			});
		}

		const stripWatermark =
			unlockWatermark ??
			(config.allowCrossEndpointMigrate && activeGear !== "normal" && Array.isArray(payloadObj.messages)
				? payloadObj.messages.length
				: undefined);

		const detailed = applyGearPayloadPatchDetailed(
			payloadObj,
			activeGear,
			currentModel.provider,
			currentModel.id,
			{
				strict: strictMode,
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				isUsingOAuth: currentModel.isUsingOAuth,
				cachePath,
				tierEndpointTags,
				switchablePref,
				targetMaxCompletionTokens,
				stripReasoningBeforeIndex: stripWatermark,
				yieldNormalPin,
			},
		);

		if (justBoundWatermark && unlockWatermark !== undefined) {
			pi.events?.emit("pi-gear:unlock", {
				protocol: 1,
				phase: "bound",
				watermarkIndex: unlockWatermark,
				strippedMessages: detailed.strippedMessages,
				timestamp: Date.now(),
			} satisfies PiGearUnlockEvent);
		}

		const outboundMessages = detailed.payload?.messages ?? payloadObj.messages;
		turnHasOutboundEncryptedPin = hasOutboundEncryptedReasoning(outboundMessages);

		return detailed.payload;
	});

	pi.on("before_provider_headers", (event, ctx) => {
		syncModelContext(ctx);
		const config = readGearConfig(configPath);
		const hdrs = buildHeaderPatch(activeGear, currentModel.provider, currentModel.id, {
			api: currentModel.api,
			baseUrl: currentModel.baseUrl,
			config,
		});
		if (!hdrs) return;
		for (const [k, v] of Object.entries(hdrs)) {
			if (k.toLowerCase() === "anthropic-beta" && event.headers[k]) {
				const existing = event.headers[k]
					.split(",")
					.map((s) => s.trim())
					.filter(Boolean);
				if (!existing.includes(v)) {
					event.headers[k] = [...existing, v].join(",");
				}
			} else {
				event.headers[k] = v;
			}
		}
	});

	pi.on("after_provider_response", (event, ctx) => {
		const geminiTier =
			event.headers["x-gemini-service-tier"] ?? event.headers["x-vertex-ai-llm-shared-request-type"];
		if (geminiTier && activeGear !== "normal") {
			handleServedTierObservation(geminiTier.toLowerCase(), ctx);
		}
	});

	pi.on("provider_stream_event", (event, ctx) => {
		// RFC-0001 Rev 3: ignore sidecar modelRegistry.complete() calls for other models
		const evModel = (event as { model?: string }).model;
		if (evModel && currentModel.id && evModel !== currentModel.id) return;

		checkModelVersionDrift(event.data, ctx);
		// ADR-0005 Carbon Catch C: passive chunk.provider observation
		const observedProvider = extractStreamProvider(event.data);
		if (observedProvider) {
			currentTurnObservedProvider = observedProvider;
		}
		if (
			activeGear === "normal" &&
			observedProvider &&
			lastOrderedSwitchable?.providerName &&
			observedProvider.toLowerCase() !== lastOrderedSwitchable.providerName.toLowerCase() &&
			!shownZdrPassiveNotice
		) {
			shownZdrPassiveNotice = true;
			pi.events?.emit("pi-gear:privacy-observation", {
				protocol: 1,
				kind: "zdr_passive_fallback",
				modelId: currentModel.id ?? "?",
				expectedProvider: lastOrderedSwitchable.providerName,
				observedProvider,
				timestamp: Date.now(),
			} satisfies PiGearPrivacyObservationEvent);
			if (ctx.hasUI) {
				const config = readGearConfig(configPath);
				if (!config.quietNotices && !config.quietZdrNotice) {
					const vendorZdrToggle = inferVendorZdrToggleLabel(currentModel.id);
					ctx.ui.notify(
						`Note: Served by ${observedProvider} [ZDR] instead of switchable ${lastOrderedSwitchable.providerName} [non-ZDR] — usually your ${vendorZdrToggle} privacy setting, or a temporary fallback. This session stays on ${observedProvider} unless you unlock: /gear slow unlock. Silence this notice: quietZdrNotice: true in ~/.pi/agent/gear.json.`,
						"info",
					);
				}
			}
		}
		if (activeGear === "normal") return;
		const tier = extractServedTier(event.data);
		if (tier && (tier !== lastServedTier || (inAgentTurn && tier !== currentTurnServedTier))) {
			handleServedTierObservation(tier, ctx);
		}
	});

	pi.on("message_end", (event, ctx) => {
		if (event.message.role !== "assistant") return undefined;
		const assistantMsg = event.message as {
			stopReason?: string;
			errorMessage?: string;
			responseId?: string;
			timestamp?: number;
			usage?: {
				cost?: {
					input?: number;
					output?: number;
					cacheRead?: number;
					cacheWrite?: number;
					total?: number;
					totalFromProvider?: boolean;
				};
			};
		};

		const turnTier = inAgentTurn ? currentTurnServedTier : undefined;
		const turnSlipCause = inAgentTurn ? currentTurnSlipCause : undefined;
		inAgentTurn = false;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;

		if (assistantMsg.stopReason === "error" && assistantMsg.errorMessage) {
			if (activeGear === "normal") return undefined;
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			if (isUnsupportedServiceTierError(assistantMsg.errorMessage)) {
				const failedGear = activeGear;
				recordRejectedGear(cachePath, {
					surface,
					provider: currentModel.provider ?? "?",
					modelId: currentModel.id ?? "?",
					gear: failedGear,
					isUsingOAuth: currentModel.isUsingOAuth,
					reason: assistantMsg.errorMessage,
				});
				const code = logGearIncident(
					{
						kind: "unsupported_service_tier_rejected",
						provider: currentModel.provider ?? "?",
						surface,
						modelId: currentModel.id ?? "?",
						requestedGear: failedGear,
						strict: strictMode,
						detail: assistantMsg.errorMessage,
					},
					errorsPath,
				);
				activeGear = "normal";
				strictMode = false;
				retryArmed = false;
				lastServedTier = undefined;
				activeAliasedDeployment = undefined;
				slipCause = "busy";
				pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
					gear: "normal",
					strict: false,
					autoRetry: autoRetryMode,
					unlockPending,
					...(unlockWatermark !== undefined ? { unlockWatermark } : {}),
				});
				updateUi(ctx);
				emitServiceTierState("idle");
				pi.events?.emit("pi:service-tier:changed", {
					protocol: 1,
					source: "pi-gear",
					previousGear: failedGear,
					gear: "normal",
					requestedTier: "standard",
					provider: currentModel.provider,
					modelId: currentModel.id,
					reason: "unsupported_service_tier_rejected",
					incidentCode: code,
					timestamp: Date.now(),
				});
				pi.events?.emit("pi-gear:changed", {
					protocol: 1,
					previousGear: failedGear,
					gear: "normal",
					reason: "unsupported_service_tier_rejected",
					incidentCode: code,
					timestamp: Date.now(),
				});
				const friendly = `⚠︎ gear:${failedGear} rejected by ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} (unsupported service_tier) — shifted automatically to gear:normal (1×). Resend your message to continue. Incident ${code} logged.`;
				if (ctx.hasUI) ctx.ui.notify(friendly, "warning");
				else console.log(friendly);
				return {
					message: {
						...event.message,
						errorMessage: friendly,
					},
				};
			}
			if (surface !== "openrouter") return undefined;

			const parsed = parseOpenRouterErrorMessage(assistantMsg.errorMessage, activeGear, strictMode);
			if (!parsed) return undefined;

			const cachedEps = currentModel.id ? readGearCache(cachePath).models[currentModel.id]?.endpoints : undefined;
			const tierTags = cachedEps ? getTierEndpointTags(activeGear, cachedEps) : undefined;
			const code = logGearIncident(
				{
					kind:
						parsed.kind === "zdr"
							? "strict_zdr_blocked"
							: parsed.kind === "encrypted_payload_pinned"
								? "strict_encrypted_payload_pinned"
								: parsed.kind === "stream_preempted"
									? "economy_stream_preempted"
									: parsed.kind === "upstream_rate_limit"
										? "upstream_rate_limited"
										: "strict_capacity_blocked",
					provider: currentModel.provider ?? "openrouter",
					surface,
					modelId: currentModel.id ?? "?",
					requestedGear: activeGear,
					strict: strictMode,
					detail: parsed.message,
				},
				errorsPath,
			);
			if (parsed.kind === "zdr") {
				pi.events?.emit("pi-gear:privacy-observation", {
					protocol: 1,
					kind: "strict_zdr_blocked",
					modelId: currentModel.id ?? "?",
					incidentCode: code,
					timestamp: Date.now(),
				} satisfies PiGearPrivacyObservationEvent);
			}
			const friendly = formatFriendlyOpenRouterError(
				assistantMsg.errorMessage,
				activeGear,
				strictMode,
				currentModel.id,
				code,
				tierTags,
			);
			if (!friendly) return undefined;

			if (ctx.hasUI) ctx.ui.notify(friendly, "warning");
			return {
				message: {
					...event.message,
					errorMessage: friendly,
				},
			};
		}

		// Emit RFC-0001 Rev 3 per-turn verification telemetry for completed assistant turns
		if (assistantMsg.stopReason !== "aborted") {
			turnSeq += 1;
			const config = readGearConfig(configPath);
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const rawVerification = computeVerificationState(activeGear, turnTier, surface);
			const verification: Exclude<PiServiceTierVerification, "idle" | "armed"> =
				rawVerification === "engaged" || rawVerification === "slipped" ? rawVerification : "unverified";

			const c = assistantMsg.usage?.cost;
			const sticker =
				c && typeof c.input === "number"
					? (c.input ?? 0) + (c.output ?? 0) + (c.cacheRead ?? 0) + (c.cacheWrite ?? 0)
					: 0;
			const billedMultiplier =
				c?.totalFromProvider === true && sticker > 0 && typeof c.total === "number"
					? c.total / sticker
					: undefined;
			const expectedMultiplier = getExpectedMultiplier(activeGear, config);

			const turnEvent: PiServiceTierTurnEvent = {
				protocol: 1,
				source: "pi-gear",
				provider: currentModel.provider,
				modelId: currentModel.id,
				...(currentSessionId ? { sessionId: currentSessionId } : {}),
				turnSeq,
				...(assistantMsg.responseId ? { responseId: assistantMsg.responseId } : {}),
				...(typeof assistantMsg.timestamp === "number" ? { messageTimestamp: assistantMsg.timestamp } : {}),
				requestedTier: gearToServiceTier(activeGear),
				...(turnTier ? { servedTier: turnTier } : {}),
				verification,
				...(verification === "slipped" ? { slipCause: turnSlipCause ?? slipCause } : {}),
				...(billedMultiplier !== undefined ? { billedMultiplier } : {}),
				...(expectedMultiplier !== undefined ? { expectedMultiplier } : {}),
				timestamp: Date.now(),
			};
			pi.events?.emit(SERVICE_TIER_TURN_EVENT, turnEvent);
		}
		return undefined;
	});

	pi.registerCommand("slow", {
		description: "Toggle slow gear — the economy tier (typically -50%, by provider) — for this session (optional: strict, unlock)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "slow" && parsed.strict === undefined && !parsed.unlock ? "normal" : "slow";
			await shiftGear(target, wantStrict, ctx, Boolean(parsed.unlock));
		},
	});

	pi.registerCommand("async", {
		description: 'Dispatch or manage detached 50%-off batch jobs: /async "<prompt>" | status [id] | collect [id] [--out file] | cancel <id>',
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			await batchService.handleAsyncCommand(args, ctx);
		},
	});

	pi.registerCommand("batch", {
		description: 'Alias for /async — dispatch or manage detached 50%-off batch jobs: /batch "<prompt>" | status | collect [id]',
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			await batchService.handleAsyncCommand(args, ctx);
		},
	});

	pi.registerCommand("fast", {
		description: "Toggle priority fast gear on or off for this session (optional: strict, unlock)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "fast" && parsed.strict === undefined && !parsed.unlock ? "normal" : "fast";
			await shiftGear(target, wantStrict, ctx, Boolean(parsed.unlock));
		},
	});

	pi.registerCommand("gear", {
		description:
			"Shift or inspect inference gear: /gear [slow | normal | fast | ultrafast | strict | unlock | probe | receipt [N] | status | off]",
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			const parsed = parseGearCommandArgs(args);
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const config = readGearConfig(configPath);

			if (parsed.action === "shift" && parsed.gear === "async") {
				if (ctx.hasUI) ctx.ui.notify(ASYNC_TEACHING_BRIDGE, "info");
				else console.log(ASYNC_TEACHING_BRIDGE);
				return;
			}

			if (parsed.action === "receipt") {
				const summary = summarizeBranchReceipts(ctx.sessionManager.getBranch(), parsed.receiptLimit ?? 5);
				const report = formatGearReceipt(summary, activeGear, strictMode);
				if (ctx.hasUI) ctx.ui.notify(report, "info");
				return;
			}

			if (parsed.action === "status") {
				const telegraph =
					activeGear === "normal"
						? surface === "openrouter"
							? "normal (standard · fp4 banned on OpenRouter)"
							: "normal (standard)"
						: (formatTelegraphBadge(activeGear, lastServedTier, {
								strict: strictMode,
								retrying: isRetryingVisible(),
								aliasedDeployment: activeAliasedDeployment,
								slipCause,
							}) ?? activeGear);
				let msg = `Telegraph: ${telegraph}\nActive model: ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} [surface: ${surface ?? "generic"}]`;
				if (surface === "openrouter" && currentModel.id) {
					const tiers = await describeOpenRouterTiers(currentModel.id, false, cachePath);
					msg += `\nOpenRouter endpoints for ${currentModel.id} ${tiers}`;
				} else {
					const cap = assessStaticGearCapability(activeGear, currentModel.provider, currentModel.id, {
						api: currentModel.api,
						baseUrl: currentModel.baseUrl,
						config,
						isUsingOAuth: currentModel.isUsingOAuth,
						cachePath,
					});
					msg += `\nSupported gears on this surface/model: ${cap.supportedGears.join(", ")}`;
				}
				if (ctx.hasUI) ctx.ui.notify(msg, "info");
				return;
			}

			if (parsed.action === "retry") {
				if (activeGear === "normal") {
					if (ctx.hasUI) ctx.ui.notify("● gear:normal (shift into slow or fast first).", "info");
					return;
				}
				retryArmed = true;
				lastServedTier = undefined;
				slipCause = "busy";
				shownSpilloverToast = false;
				const assessment = await resolveGearCapability(activeGear, currentModel.provider, currentModel.id, {
					api: currentModel.api,
					baseUrl: currentModel.baseUrl,
					config,
					cachePath,
					forceRefresh: true,
					isUsingOAuth: currentModel.isUsingOAuth,
				});
				updateUi(ctx);
				if (ctx.hasUI) {
					ctx.ui.notify(
						`↻ Re-checked ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} (catalog ${assessment.source}: ${assessment.support}). gear:${activeGear} armed for next turn.`,
						assessment.support === "unsupported" ? "warning" : "info",
					);
				}
				return;
			}

			if (parsed.action === "invalid") {
				if (ctx.hasUI) {
					ctx.ui.notify(
						`Unknown gear "${parsed.raw}". Choose: async, slow (economy), normal, fast (priority), ultrafast, probe, receipt [N], or status.`,
						"warning",
					);
				}
				return;
			}

			const nextGear = parsed.gear ?? activeGear;
			if (nextGear === "normal" && parsed.strict === true) {
				if (ctx.hasUI) {
					ctx.ui.notify(
						"Shift into slow or fast first (e.g. /gear slow strict); normal gear has no tier lock.",
						"warning",
					);
				}
				return;
			}
			const nextStrict = parsed.strict ?? strictMode;
			await shiftGear(nextGear, nextStrict, ctx, Boolean(parsed.unlock));
		},
	});
}
