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
					reason: "xAI has no synchronous flex tier",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.x.ai/developers/pricing",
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
