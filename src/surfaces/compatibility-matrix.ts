import { normalizeModelId, type GearMode, type SurfaceId } from "../types.ts";

/**
 * Date when `MODEL_COMPATIBILITY_MATRIX` was last verified against primary vendor docs
 * and live OpenRouter `/endpoints` catalogs (checked for staleness by `scripts/inspect-provider-tiers.mjs`).
 */
export const COMPATIBILITY_MATRIX_LAST_VERIFIED = "2026-12-15";
export const COMPATIBILITY_MATRIX_STALE_DAYS = 45;

export interface GearCell {
	status: "supported" | "roadmap" | "unsupported";
	/** Concise human-readable cell summary (e.g. "0.5× (flex)", "0.8× (-20%)", "2× (-highspeed alias)"). */
	summary: string;
	/** Numeric price multiplier when supported (e.g. 0.5, 0.8, 1.0, 2.0, 3.0). */
	multiplier?: number;
	/** True when this gear on this source is ZDR-eligible (mainly relevant on OpenRouter). */
	zdr?: boolean;
}

export interface ModelCompatibilityRow {
	vendor: string;
	/** Display model label (e.g. "gpt-6.2-sol", "gemini-4-carbon"). */
	model: string;
	/** Canonical model aliases matched against active Pi model IDs (without vendor prefix). */
	matchModels: string[];
	source: SurfaceId;
	sourceLabel?: string;
	async: GearCell;
	slow: GearCell;
	normal: GearCell;
	fast: GearCell;
	ultrafast: GearCell;
	notes?: string;
	lastVerified: string;
}

const OK = (summary: string, multiplier?: number, zdr?: boolean): GearCell => ({
	status: "supported",
	summary,
	...(multiplier !== undefined ? { multiplier } : {}),
	...(zdr !== undefined ? { zdr } : {}),
});
const ROADMAP = (summary: string, multiplier?: number): GearCell => ({
	status: "roadmap",
	summary,
	...(multiplier !== undefined ? { multiplier } : {}),
});
const NO = (summary = "—"): GearCell => ({ status: "unsupported", summary });

const V = COMPATIBILITY_MATRIX_LAST_VERIFIED;

export const MODEL_COMPATIBILITY_MATRIX: readonly ModelCompatibilityRow[] = [
	// ─── OpenAI ──────────────────────────────────────────────────────────────
	{
		vendor: "openai",
		model: "gpt-6.3-astra",
		matchModels: ["gpt-6.3-astra"],
		source: "openai-direct",
		async: OK("0.5× (`/v1/batches`); ◐ 2h 0.7× / 8h 0.6×", 0.5),
		slow: NO("dropped ≥6.2"),
		normal: OK("1×", 1.0),
		fast: OK("2× (`fast`/`priority`)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6.3-astra",
		matchModels: ["gpt-6.3-astra"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: NO(),
		normal: OK("1×", 1.0, true),
		fast: OK("2× (`openai/fast`)", 2.0, true),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6.2-astra / gpt-6.2-sol",
		matchModels: ["gpt-6.2-astra", "gpt-6.2-sol"],
		source: "openai-direct",
		async: OK("0.5× (`/v1/batches`); ◐ 2h 0.7× / 8h 0.6×", 0.5),
		slow: NO("dropped ≥6.2"),
		normal: OK("1×", 1.0),
		fast: OK("2× (`fast`/`priority`)", 2.0),
		ultrafast: OK("3× promo→2027-02-28, else 6×", 3.0),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6.2-astra / gpt-6.2-sol",
		matchModels: ["gpt-6.2-astra", "gpt-6.2-sol"],
		source: "azure-openai",
		async: ROADMAP("0.5× (Batch deploy)", 0.5),
		slow: OK("0.5× (`flex`, Global Std)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("2× (`priority`)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6.2-astra / gpt-6.2-sol",
		matchModels: ["gpt-6.2-astra", "gpt-6.2-sol"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: NO(),
		normal: OK("1×", 1.0, true),
		fast: OK("2× (`openai/fast`)", 2.0, true),
		ultrafast: OK("3× (`openai/ultrafast`)", 3.0, true),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6.1-sol / gpt-6-astra",
		matchModels: ["gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-astra"],
		source: "openai-direct",
		async: OK("0.5× (`/v1/batches`)", 0.5),
		slow: OK("0.5× (`flex`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("2× (`fast`/`priority`)", 2.0),
		ultrafast: OK("6× (`ultrafast`)", 6.0),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6.1-sol / gpt-6-astra",
		matchModels: ["gpt-6.1-sol", "gpt-6-astra"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: OK("0.5× (`openai/flex`)", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: OK("2× (`openai/fast`)", 2.0, true),
		ultrafast: OK("6× (`openai/ultrafast`)", 6.0, true),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6-sol / gpt-6-luna",
		matchModels: ["gpt-6-sol", "gpt-6-luna"],
		source: "openai-direct",
		async: OK("0.5× (`/v1/batches`; luna ◐ 2h/8h)", 0.5),
		slow: OK("0.5× (`flex`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("2× (`fast`/`priority`)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-6-sol / gpt-6-luna",
		matchModels: ["gpt-6-sol", "gpt-6-luna"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: OK("0.5× (`openai/flex`)", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: OK("2× (`openai/fast`)", 2.0, true),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "openai",
		model: "gpt-5.6 / o3 / o4-mini",
		matchModels: ["gpt-5.6", "gpt-5.6-sol", "gpt-5.6-terra", "o3", "o4-mini"],
		source: "openai-direct",
		async: OK("0.5× (`/v1/batches`)", 0.5),
		slow: OK("0.5× (`flex`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("2× (`fast`/`priority`)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── Anthropic ───────────────────────────────────────────────────────────
	{
		vendor: "anthropic",
		model: "claude-opus-5-5",
		matchModels: ["claude-opus-5-5", "claude-opus-5.5"],
		source: "anthropic-direct",
		async: OK("0.5× (`/v1/messages/batches`)", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`speed: \"fast\"`, cache split)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-opus-5-5",
		matchModels: ["claude-opus-5-5", "claude-opus-5.5"],
		source: "azure-openai",
		sourceLabel: "azure-openai (Foundry)",
		async: ROADMAP("0.5×", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`-fast` alias, cache split)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-opus-5-5",
		matchModels: ["claude-opus-5-5", "claude-opus-5.5"],
		source: "aws-bedrock",
		async: ROADMAP("0.5× (Batch)", 0.5),
		slow: NO("Claude disabled"),
		normal: OK("1×", 1.0),
		fast: NO("Claude disabled"),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-opus-5-5",
		matchModels: ["claude-opus-5-5", "claude-opus-5.5"],
		source: "claude-platform-aws",
		async: OK("0.5× (`/v1/messages/batches`)", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: NO(),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-opus-5-5",
		matchModels: ["claude-opus-5-5", "claude-opus-5.5"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: NO(),
		normal: OK("1×", 1.0, true),
		fast: OK("2× (`anthropic/fast`, non-ZDR)", 2.0, false),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-fable-5-2 / claude-mythos-5-2",
		matchModels: ["claude-fable-5-2", "claude-fable-5.2", "claude-mythos-5-2", "claude-mythos-5.2"],
		source: "anthropic-direct",
		async: OK("0.5× (`/v1/messages/batches`)", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`speed: \"fast\"`, cache split)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-fable-5-2 / claude-mythos-5-2",
		matchModels: ["claude-fable-5-2", "claude-fable-5.2", "claude-mythos-5-2", "claude-mythos-5.2"],
		source: "google-vertex",
		async: NO(),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`speed: \"fast\"`, no beta hdr)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-fable-5-2 / claude-mythos-5-2",
		matchModels: ["claude-fable-5-2", "claude-fable-5.2", "claude-mythos-5-2", "claude-mythos-5.2"],
		source: "azure-openai",
		sourceLabel: "azure-openai (Foundry)",
		async: ROADMAP("0.5×", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`-fast` alias, cache split)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-fable-5-2",
		matchModels: ["claude-fable-5-2", "claude-fable-5.2"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: NO(),
		normal: OK("1×", 1.0, false),
		fast: OK("2× (`anthropic/fast`, non-ZDR)", 2.0, false),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "anthropic",
		model: "claude-sonnet-5-5 / claude-haiku-5-5",
		matchModels: ["claude-sonnet-5-5", "claude-sonnet-5.5", "claude-haiku-5-5", "claude-haiku-5.5"],
		source: "anthropic-direct",
		async: OK("0.5× (`/v1/messages/batches`)", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: NO(),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── Google Gemini ───────────────────────────────────────────────────────
	{
		vendor: "google",
		model: "gemini-4-carbon / neon / hydrogen",
		matchModels: ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen"],
		source: "google-dev",
		async: OK("0.5× (`batchGenerateContent`)", 0.5),
		slow: OK("0.5× (`config.serviceTier`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("1.75–2× (`config.serviceTier`)", 1.8),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-4-carbon / neon / hydrogen",
		matchModels: ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen"],
		source: "google-vertex",
		async: ROADMAP("0.5× (`deferred`, non-ZDR, global)", 0.5),
		slow: NO("capped at 3.8"),
		normal: OK("1×", 1.0),
		fast: OK("1.8× (dual headers)", 1.8),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-4-carbon / neon / hydrogen",
		matchModels: ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: OK("0.5× (`google-ai-studio/flex`, non-ZDR)", 0.5, false),
		normal: OK("1×", 1.0, true),
		fast: OK("1.8× (`vertex/priority`, `ai-studio`)", 1.8, true),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-4-argon",
		matchModels: ["gemini-4-argon"],
		source: "google-dev",
		async: OK("0.5× (`batchGenerateContent`)", 0.5),
		slow: OK("0.5× (`config.serviceTier`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("1.75–2× (`config.serviceTier`)", 1.8),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-4-argon",
		matchModels: ["gemini-4-argon"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: NO("not on OR `ai-studio/flex`"),
		normal: OK("1×", 1.0, true),
		fast: OK("1.8× (`vertex/priority`)", 1.8, true),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-3.8-flash (and 3.x / 2.5-flash-lite)",
		matchModels: [
			"gemini-3.8-flash",
			"gemini-3.6-flash",
			"gemini-3.5-flash-lite",
			"gemini-3.1-pro-preview",
			"gemini-3-flash-preview",
			"gemini-2.5-flash-lite",
		],
		source: "google-dev",
		async: OK("0.5× (`batchGenerateContent`)", 0.5),
		slow: OK("0.5× (`config.serviceTier`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("1.75–2× (`config.serviceTier`)", 1.8),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-3.8-flash (and 3.x)",
		matchModels: ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.1-pro-preview", "gemini-3-flash-preview"],
		source: "google-vertex",
		async: ROADMAP("0.5× (`deferred`, non-ZDR, global)", 0.5),
		slow: OK("0.5× (dual headers, global)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("1.8× (dual headers)", 1.8),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "google",
		model: "gemini-3.8-flash",
		matchModels: ["gemini-3.8-flash"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: OK("0.5× (`vertex/flex`, `ai-studio/flex`)", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: OK("1.8× (`vertex/priority`)", 1.8, true),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── xAI / Grok ──────────────────────────────────────────────────────────
	{
		vendor: "xai",
		model: "grok-4.7 / 4.6 / 4.5 / 4.3",
		matchModels: ["grok-4.7", "grok-4.6", "grok-4.5", "grok-4.3", "grok-4.20"],
		source: "xai",
		async: OK("0.8× (-20%, `/v1/batches`)", 0.8),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`priority`)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "xai",
		model: "grok-4.7 / 4.6 / 4.3",
		matchModels: ["grok-4.7", "grok-4.6", "grok-4.3"],
		source: "openrouter",
		async: OK("0.8× (-20%, `:batch`, non-ZDR)", 0.8, false),
		slow: NO(),
		normal: OK("1×", 1.0, true),
		fast: OK("2× (`xai/zdr/priority`)", 2.0, true),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── DeepSeek ────────────────────────────────────────────────────────────
	{
		vendor: "deepseek",
		model: "deepseek-v4-pro / deepseek-flash (v4.1)",
		matchModels: ["deepseek-v4-pro", "deepseek-flash", "deepseek-v4.1-flash"],
		source: "deepseek-direct",
		async: NO(),
		slow: NO("clock 0.5× off-peak UTC"),
		normal: OK("1×", 1.0),
		fast: NO(),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "deepseek",
		model: "deepseek-v4-pro",
		matchModels: ["deepseek-v4-pro"],
		source: "openrouter",
		async: NO(),
		slow: OK("`deepinfra/fp8/flex`", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: OK("`deepinfra/fp8/priority`", 1.5, true),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "deepseek",
		model: "deepseek-v4.1-flash",
		matchModels: ["deepseek-v4.1-flash", "deepseek-flash"],
		source: "openrouter",
		async: OK("~0.5× (non-ZDR)", 0.5, false),
		slow: OK("`deepinfra/fp8/flex`", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: OK("`deepinfra/fp8`, `parasail`, `crusoe`", 1.5, true),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── Moonshot / Kimi ─────────────────────────────────────────────────────
	{
		vendor: "moonshot",
		model: "kimi-k3.1-pro / kimi-k2.7-code",
		matchModels: ["kimi-k3.1-pro", "kimi-k2.7-code", "k3.1-pro", "kimi-for-coding"],
		source: "moonshotai",
		async: ROADMAP("`/v1/batches`", 0.5),
		slow: NO(),
		normal: OK("1×", 1.0),
		fast: OK("2× (`-highspeed` alias)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "moonshot",
		model: "kimi-k3.1-pro",
		matchModels: ["kimi-k3.1-pro"],
		source: "openrouter",
		async: NO("`:batch` is fp4-only, BANNED"),
		slow: NO(),
		normal: OK("1× (`bf16`/`fp8`)", 1.0),
		fast: OK("`alibaba/prime` (`moonshot/highspeed` mxfp4 BANNED)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── Z.ai / GLM ──────────────────────────────────────────────────────────
	{
		vendor: "z-ai",
		model: "glm-5.4",
		matchModels: ["glm-5.4"],
		source: "zai",
		async: NO(),
		slow: NO("Coding Plan clock 0.5× pts"),
		normal: OK("1×", 1.0),
		fast: NO(),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "z-ai",
		model: "glm-5.3",
		matchModels: ["glm-5.3"],
		source: "zai",
		async: NO(),
		slow: NO("Coding Plan clock 0.5× pts"),
		normal: OK("1×", 1.0),
		fast: OK("2× (`glm-5.3-highspeed` alias)", 2.0),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "z-ai",
		model: "glm-5.3",
		matchModels: ["glm-5.3"],
		source: "openrouter",
		async: OK("`together` `:batch` (non-ZDR)", 0.5, false),
		slow: OK("0.5× (`fireworks/flex`, `spot/flex`)", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: OK("1.5× (`baseten/fast` fp8, `fireworks`, `alibaba`)", 1.5, true),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "z-ai",
		model: "glm-5.3-flash",
		matchModels: ["glm-5.3-flash"],
		source: "zai",
		async: NO(),
		slow: NO("Coding Plan clock 0.5× pts"),
		normal: OK("1×", 1.0),
		fast: OK("2.5× (`glm-5.3-flashx`, API key only)", 2.5),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "z-ai",
		model: "glm-5.3-flash",
		matchModels: ["glm-5.3-flash"],
		source: "openrouter",
		async: OK("`together` `:batch` (non-ZDR)", 0.5, false),
		slow: OK("0.5× (`fireworks/flex`, `spot/flex`)", 0.5, true),
		normal: OK("1×", 1.0, true),
		fast: NO("all priority eps fp4/nvfp4 BANNED"),
		ultrafast: NO(),
		lastVerified: V,
	},

	// ─── Mistral & Open-Weight Cloud Surfaces ────────────────────────────────
	{
		vendor: "mistral",
		model: "mistral-large / medium",
		matchModels: ["mistral-large", "mistral-large-latest", "mistral-medium", "mistral-medium-latest"],
		source: "mistral",
		async: ROADMAP("0.5× (Batch)", 0.5),
		slow: NO(),
		normal: OK("1× (`standard_only`)", 1.0),
		fast: OK("1.75× (`service_tier: \"auto\"`, enterprise)", 1.75),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "meta / oss",
		model: "nova / qwen / gpt-oss / deepseek",
		matchModels: ["nova-pro", "nova-lite", "gpt-oss-120b", "gpt-oss-20b"],
		source: "aws-bedrock",
		async: ROADMAP("0.5× (Batch)", 0.5),
		slow: OK("0.5× (`serviceTier.type`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("1.75× (`serviceTier.type`)", 1.75),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "meta / oss",
		model: "serverless models",
		matchModels: ["deepseek-v4", "gpt-oss-120b"],
		source: "fireworks",
		async: NO("Batch paused"),
		slow: OK("0.5× (`service_tier: \"spot\"`)", 0.5),
		normal: OK("1×", 1.0),
		fast: OK("~1.5× (`service_tier: \"priority\"`)", 1.5),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "meta / oss",
		model: "llama-3.3-70b / gpt-oss-*",
		matchModels: ["llama-3.3-70b", "llama-3.3-70b-versatile", "gpt-oss-120b", "gpt-oss-20b"],
		source: "groq",
		async: ROADMAP("0.5× (no cache stack)", 0.5),
		slow: NO("blocked (1.0× burst trap!)"),
		normal: OK("1× (LPU)", 1.0),
		fast: NO(),
		ultrafast: NO(),
		lastVerified: V,
	},
	{
		vendor: "meta / oss",
		model: "llama-3.3-70b / gpt-oss-*",
		matchModels: ["llama-3.3-70b", "gpt-oss-120b", "gpt-oss-20b"],
		source: "cerebras",
		async: ROADMAP("0.5× (private preview)", 0.5),
		slow: NO("blocked (1.0× preview trap!)"),
		normal: OK("1×", 1.0),
		fast: OK("1× preview (dedicated only)", 1.0),
		ultrafast: NO(),
		lastVerified: V,
	},
];

function stripVendorPrefix(modelId: string): string {
	const m = normalizeModelId(modelId);
	const slash = m.indexOf("/");
	return slash >= 0 ? m.slice(slash + 1) : m;
}

export function getCompatibilityMatrixAgeDays(nowMs: number = Date.now()): number {
	const ts = Date.parse(`${COMPATIBILITY_MATRIX_LAST_VERIFIED}T00:00:00Z`);
	if (!Number.isFinite(ts)) return Number.POSITIVE_INFINITY;
	return Math.max(0, Math.floor((nowMs - ts) / (24 * 60 * 60 * 1000)));
}

/** Look up all known compatibility-matrix rows for the exact same model across sources. */
export function findModelMatrixRows(modelId: string | undefined): ModelCompatibilityRow[] {
	if (!modelId) return [];
	const bare = stripVendorPrefix(modelId).replace(/:(batch|free|tee|nitro|floor)$/, "");
	if (!bare) return [];
	return MODEL_COMPATIBILITY_MATRIX.filter((row) =>
		row.matchModels.some((m) => {
			const target = normalizeModelId(m);
			return bare === target || bare.startsWith(`${target}-202`);
		}),
	);
}

/**
 * Find alternate routes/sources where the EXACT SAME model supports `gear` (never suggests
 * switching to a different model — preserves ADR-0002 session-identity invariant).
 */
export function findAlternateSourcesForGear(
	modelId: string | undefined,
	currentSurface: SurfaceId | undefined,
	gear: GearMode,
): Array<{ source: SurfaceId; sourceLabel: string; summary: string; zdr?: boolean }> {
	if (gear === "normal") return [];
	const rows = findModelMatrixRows(modelId);
	const out: Array<{ source: SurfaceId; sourceLabel: string; summary: string; zdr?: boolean }> = [];
	const seen = new Set<string>();
	for (const row of rows) {
		if (row.source === currentSurface) continue;
		const cell = row[gear];
		if (cell.status !== "supported") continue;
		const key = `${row.source}:${cell.summary}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push({
			source: row.source,
			sourceLabel: row.sourceLabel ?? row.source,
			summary: cell.summary,
			...(cell.zdr !== undefined ? { zdr: cell.zdr } : {}),
		});
	}
	return out;
}

/** Format a concise, ADR-0002-safe alternate-source recommendation with freshness date. */
export function formatSameModelAlternateRouteHint(
	modelId: string | undefined,
	currentSurface: SurfaceId | undefined,
	gear: GearMode,
	nowMs: number = Date.now(),
): string | undefined {
	const alts = findAlternateSourcesForGear(modelId, currentSurface, gear);
	if (alts.length === 0) return undefined;
	const ageDays = getCompatibilityMatrixAgeDays(nowMs);
	const freshness =
		ageDays > COMPATIBILITY_MATRIX_STALE_DAYS
			? `matrix ${COMPATIBILITY_MATRIX_LAST_VERIFIED}, ${ageDays}d old — verify live`
			: `verified ${COMPATIBILITY_MATRIX_LAST_VERIFIED}`;
	const routes = alts
		.map((a) => `${a.sourceLabel} (${a.summary.replace(/`/g, "")}${a.zdr === true ? ", ZDR" : ""})`)
		.join(" · ");
	return `Same model offers gear:${gear} via: ${routes} (${freshness}).`;
}

export interface HalfPriceSlowEntry {
	vendor: string;
	model: string;
	routes: string[];
}

/** Derive the canonical list of models offering synchronous ~50%-off `/slow` (`0.5×`). */
export function listHalfPriceSlowModels(): HalfPriceSlowEntry[] {
	const byKey = new Map<string, HalfPriceSlowEntry>();
	for (const row of MODEL_COMPATIBILITY_MATRIX) {
		if (row.slow.status !== "supported") continue;
		if (row.slow.multiplier !== undefined && row.slow.multiplier > 0.6) continue;
		const key = `${row.vendor}::${row.model}`;
		const entry = byKey.get(key) ?? { vendor: row.vendor, model: row.model, routes: [] };
		const zdrTag = row.source === "openrouter" ? (row.slow.zdr ? " [ZDR]" : " [non-ZDR]") : "";
		const routeLabel = `${row.sourceLabel ?? row.source}${zdrTag}`;
		if (!entry.routes.includes(routeLabel)) entry.routes.push(routeLabel);
		byKey.set(key, entry);
	}
	return [...byKey.values()];
}

export function renderHalfPriceSlowBulletsMarkdown(): string {
	const entries = listHalfPriceSlowModels();
	const byVendor = new Map<string, HalfPriceSlowEntry[]>();
	for (const e of entries) {
		const list = byVendor.get(e.vendor) ?? [];
		list.push(e);
		byVendor.set(e.vendor, list);
	}
	const vendorLabel: Record<string, string> = {
		google: "**Google Gemini**",
		openai: "**OpenAI**",
		deepseek: "**DeepSeek**",
		"z-ai": "**Z.ai / GLM**",
		"meta / oss": "**Open-Weight / Bedrock / Fireworks**",
	};
	const lines = [
		`<!-- HALF-PRICE-SLOW-MODELS:START verified=${COMPATIBILITY_MATRIX_LAST_VERIFIED} -->`,
		`### Half-Price \`/slow\` Models (−50% synchronous, verified \`${COMPATIBILITY_MATRIX_LAST_VERIFIED}\`)`,
		"",
		"Models you can run right now at **50% off** in live streaming Pi turns with `/slow` (full model × source breakdown in [`docs/COMPATIBILITY-MATRIX.md`](https://github.com/lumbroso-commons/pi-gear/blob/main/docs/COMPATIBILITY-MATRIX.md)):",
		"",
	];
	for (const [vendor, rows] of byVendor.entries()) {
		const items = rows.map((r) => `\`${r.model}\` (*${r.routes.join(", ")}*)`).join(" · ");
		lines.push(`- ${vendorLabel[vendor] ?? `**${vendor}**`}: ${items}`);
	}
	lines.push(
		`- *Need −50% on Anthropic Claude or OpenAI GPT-6.2/6.3?* Use detached \`/async\` Batch (Anthropic, OpenAI, Gemini, OpenRouter; xAI Grok \`/async\` is −20%).`,
		`<!-- HALF-PRICE-SLOW-MODELS:END -->`,
	);
	return lines.join("\n");
}

function fmtCell(cell: GearCell): string {
	if (cell.status === "supported") {
		const z = cell.zdr === true ? " `[Z]`" : "";
		return `✓ ${cell.summary}${z}`;
	}
	if (cell.status === "roadmap") return `◐ ${cell.summary}`;
	return cell.summary === "—" ? "✗" : `✗ (${cell.summary})`;
}

export function renderCompatibilityMatrixMarkdown(): string {
	const lines = [
		`# Model × Source Service-Tier Compatibility Matrix`,
		"",
		`- **Last Verified**: \`${COMPATIBILITY_MATRIX_LAST_VERIFIED}\` (source of truth: \`src/surfaces/compatibility-matrix.ts\`; regenerated & staleness-checked via \`npm run inspect:tiers -- --matrix\`)`,
		`- **Legend**: \`✓\` wired & verified in \`pi-gear\` · \`◐\` vendor supports (adapter/feature on roadmap) · \`✗\` unsupported or blocked (\`1.0×\` trap / \`BAN FP4\`) · \`[Z]\` ZDR-eligible on OpenRouter`,
		"",
		"| vendor | model | source | async | slow | normal | fast | ultrafast |",
		"|---|---|---|---|---|---|---|---|",
	];
	for (const row of MODEL_COMPATIBILITY_MATRIX) {
		lines.push(
			`| **${row.vendor}** | \`${row.model}\` | \`${row.sourceLabel ?? row.source}\` | ${fmtCell(row.async)} | ${fmtCell(row.slow)} | ${fmtCell(row.normal)} | ${fmtCell(row.fast)} | ${fmtCell(row.ultrafast)} |`,
		);
	}
	lines.push(
		"",
		"---",
		"",
		"> **Staleness & Drift Protection**: This table is generated directly from `pi-gear`'s internal `MODEL_COMPATIBILITY_MATRIX` dataset (`src/surfaces/compatibility-matrix.ts`) and verified against primary vendor docs + live OpenRouter `/endpoints` via `npm run inspect:tiers -- --live`. Spot a drift in the wild? Run `/gear report [code] --open` — see [`REPORTING-TRANSPORT-ISSUE.md`](../REPORTING-TRANSPORT-ISSUE.md).",
		"",
	);
	return lines.join("\n");
}
