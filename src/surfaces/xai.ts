import type { SurfaceDescriptor } from "./types.ts";

const VERIFIED_DATE = "2026-12-15";

export const XAI_SURFACE: SurfaceDescriptor = {
	id: "xai",
	match: (p, _a, u) => p === "xai" || u.includes("api.x.ai"),
	readmeTokens: ["xai"],
	policies: [
		{
			surface: "xai",
			gear: "slow",
			verify: { sources: ["json.service_tier"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "xai-no-flex",
					match: { type: "all" },
					status: "unsupported",
					reason: "xAI has no synchronous flex tier (use /async Batch for -20% [0.8×] on grok-4.20–4.7)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.x.ai/developers/pricing",
		},
		{
			surface: "xai",
			gear: "async",
			defaultWire: { kind: "async-job", mode: "batch", endpoint: "/v1/batches", completionWindow: "24h" },
			verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "json.model" },
			fallbackBehavior: "hard-error",
			cachePool: "xai-batch",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "xai-async-batch-discounted",
					match: { type: "regex", pattern: "^grok-(4\\.[3567]|4\\.20)" },
					status: "supported",
					priceMultiplier: 0.8,
					reason: "xAI Batch API (/v1/batches, 20% off [0.8×], 24h target — note: -20%, not -50%)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "xai-async-batch-no-discount",
					match: { type: "all" },
					status: "unsupported",
					reason: "xAI Batch API only discounts grok-4.7, 4.6, 4.5, 4.3, and 4.20-* (-20%); other models bill 1.0× standard rates in Batch",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.grok.com/developers/advanced-api-usage/batch-api",
		},
		{
			surface: "xai",
			gear: "fast",
			defaultWire: { kind: "body", field: "service_tier", value: "priority" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["priority"],
				slippedValues: ["default"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "spillover",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "xai-priority",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 2.0,
					reason: "xAI Priority processing (2.0x)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.x.ai/developers/advanced-api-usage/priority-processing",
		},
	],
};
