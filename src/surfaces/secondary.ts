import type { SurfaceDescriptor } from "./types.ts";

const VERIFIED_DATE = "2026-12-15";

export const GROQ_SURFACE: SurfaceDescriptor = {
	id: "groq",
	match: (p) => p === "groq",
	readmeTokens: ["groq"],
	policies: [
		{
			surface: "groq",
			gear: "slow",
			verify: { sources: ["json.service_tier"], engagedValues: ["flex"], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "groq-flex-1x-trap",
					match: { type: "all" },
					status: "unsupported",
					reason: "Groq service_tier: flex bills at 1.0x full price (rate-limit burst only, zero discount)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://console.groq.com/docs/flex-processing",
		},
	],
};

export const CEREBRAS_SURFACE: SurfaceDescriptor = {
	id: "cerebras",
	match: (p, _a, u) => p === "cerebras" || u.includes("api.cerebras.ai"),
	readmeTokens: ["cerebras"],
	policies: [
		{
			surface: "cerebras",
			gear: "slow",
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["flex"],
				slippedValues: ["default", "auto"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "cerebras-flex-1x-trap",
					match: { type: "all" },
					status: "unsupported",
					reason: "Cerebras service_tier: flex bills at 1.0x full price during preview (dedicated-endpoint overflow quota only, zero discount)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://inference-docs.cerebras.ai/capabilities/service-tiers",
		},
		{
			surface: "cerebras",
			gear: "fast",
			defaultWire: { kind: "body", field: "service_tier", value: "priority" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["priority"],
				slippedValues: ["auto", "default", "flex"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "spillover",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "cerebras-priority",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 1.0,
					reason: "Cerebras priority tier (dedicated endpoints only; 1.0x during preview; echoes auto on standard retry)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://inference-docs.cerebras.ai/capabilities/service-tiers",
		},
	],
};

export const DEEPSEEK_DIRECT_SURFACE: SurfaceDescriptor = {
	id: "deepseek-direct",
	match: (p) => p === "deepseek",
	readmeTokens: ["deepseek"],
	policies: [
		{
			surface: "deepseek-direct",
			gear: "slow",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "deepseek-clock-offpeak-only",
					match: { type: "all" },
					status: "unsupported",
					reason: "DeepSeek Direct has no per-request service_tier; automatic 50% off-peak pricing applies outside 01:00–04:00 and 06:00–10:00 UTC Mon–Fri (excl. Chinese public holidays)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://api-docs.deepseek.com/quick_start/pricing",
		},
		{
			surface: "deepseek-direct",
			gear: "fast",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "deepseek-no-priority",
					match: { type: "all" },
					status: "unsupported",
					reason: "DeepSeek Direct has no per-request priority tier (use OpenRouter for DeepInfra/Parasail/Crusoe priority routes)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://api-docs.deepseek.com/quick_start/pricing",
		},
	],
};

export const FIREWORKS_SURFACE: SurfaceDescriptor = {
	id: "fireworks",
	match: (p) => p === "fireworks",
	readmeTokens: ["fireworks"],
	policies: [
		{
			surface: "fireworks",
			gear: "slow",
			defaultWire: { kind: "body", field: "service_tier", value: "spot" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["spot"],
				slippedValues: ["default"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "hard-error",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "fw-spot",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "Fireworks service_tier: spot (0.5x, preserves wire model ID)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.fireworks.ai/serverless/serverless-modes",
		},
		{
			surface: "fireworks",
			gear: "fast",
			defaultWire: { kind: "body", field: "service_tier", value: "priority" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["priority"],
				slippedValues: ["default"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "hard-error",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "fw-priority",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 1.5,
					reason: "Fireworks service_tier: priority (preserves wire model ID)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.fireworks.ai/serverless/serverless-modes",
		},
		{
			surface: "fireworks",
			gear: "async",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "fw-batch-paused",
					match: { type: "all" },
					status: "unsupported",
					reason: "Fireworks legacy 0.5x Batch API is paused",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.fireworks.ai/guides/batch-inference.md",
		},
	],
};

export const MISTRAL_SURFACE: SurfaceDescriptor = {
	id: "mistral",
	match: (p) => p === "mistral",
	readmeTokens: ["mistral"],
	policies: [
		{
			surface: "mistral",
			gear: "slow",
			verify: { sources: ["json.usage.service_tier"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "mistral-no-flex",
					match: { type: "all" },
					status: "unsupported",
					reason: "Mistral has no synchronous flex tier (Batch API only)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.mistral.ai/inference/batch-processing",
		},
		{
			surface: "mistral",
			gear: "fast",
			defaultWire: { kind: "body", field: "service_tier", value: "auto" },
			verify: {
				sources: ["json.usage.service_tier"],
				engagedValues: ["priority"],
				slippedValues: ["standard"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "spillover",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "mistral-priority",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 1.75,
					reason: "Mistral Priority Tier via service_tier: auto (1.75x; requires enterprise entitlement; spills over to standard)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.mistral.ai/inference/priority-tier",
		},
	],
};

export const TOGETHER_SURFACE: SurfaceDescriptor = {
	id: "together",
	match: (p) => p === "together",
	readmeTokens: ["together"],
	policies: [
		{
			surface: "together",
			gear: "slow",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "together-no-flex",
					match: { type: "all" },
					status: "unsupported",
					reason: "Together AI has no synchronous flex discount on chat models",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://www.together.ai/pricing",
		},
	],
};

export const COHERE_SURFACE: SurfaceDescriptor = {
	id: "cohere",
	match: (p) => p === "cohere",
	readmeTokens: ["cohere"],
	policies: [
		{
			surface: "cohere",
			gear: "slow",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "provider-echoes-nothing" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "cohere-normal-only",
					match: { type: "all" },
					status: "unsupported",
					reason: "Cohere Command models are normal-only",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://cohere.com/pricing",
		},
	],
};
