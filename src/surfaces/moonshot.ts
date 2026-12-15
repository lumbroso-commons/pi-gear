import type { SurfaceDescriptor } from "./types.ts";

const VERIFIED_DATE = "2026-12-15";

export const MOONSHOT_SURFACE: SurfaceDescriptor = {
	id: "moonshotai",
	match: (p, _a, u) =>
		p === "moonshotai" ||
		p === "moonshotai-cn" ||
		p === "kimi-coding" ||
		u.includes("api.moonshot.ai") ||
		u.includes("api.moonshot.cn") ||
		u.includes("api.kimi.com/coding"),
	readmeTokens: ["moonshotai", "moonshotai-cn", "kimi-coding"],
	sameCheckpointAliases: {
		"moonshotai:fast:kimi-k3.1-pro": {
			surface: "moonshotai",
			gear: "fast",
			sourceModelId: "kimi-k3.1-pro",
			targetModelId: "kimi-k3.1-pro-highspeed",
			attestedBy: "Kimi API Platform pricing & K3.1 Pro launch docs (2026-12-15)",
		},
		"moonshotai:fast:kimi-k2.7-code": {
			surface: "moonshotai",
			gear: "fast",
			sourceModelId: "kimi-k2.7-code",
			targetModelId: "kimi-k2.7-code-highspeed",
			attestedBy: "Moonshot AI OpenAPI schema (platform.kimi.com/docs/openapi.json, 2026-12-15)",
		},
		"moonshotai:fast:k3.1-pro": {
			surface: "moonshotai",
			gear: "fast",
			sourceModelId: "k3.1-pro",
			targetModelId: "k3.1-pro-highspeed",
			attestedBy: "Kimi Code What's New docs (kimi.com/code/docs/en/kimi-code/whats-new.html, 2026-12-15)",
		},
		"moonshotai:fast:kimi-for-coding": {
			surface: "moonshotai",
			gear: "fast",
			sourceModelId: "kimi-for-coding",
			targetModelId: "kimi-for-coding-highspeed",
			attestedBy: "Kimi Code HighSpeed docs (2026-12-15)",
		},
	},
	policies: [
		{
			surface: "moonshotai",
			gear: "slow",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "moonshot-no-flex",
					match: { type: "all" },
					status: "unsupported",
					reason:
						"Moonshot/Kimi Direct has no synchronous flex tier (nor does OpenRouter for Kimi K3.1 Pro); Moonshot offers an OpenAI-compatible /v1/batches API and Kimi Membership plans for lower effective cost",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://platform.kimi.com/docs/openapi.json",
		},
		{
			surface: "moonshotai",
			gear: "fast",
			verify: { sources: ["none"], engagedValues: ["highspeed"], modelCheckField: "json.model" },
			fallbackBehavior: "hard-error",
			cachePool: "moonshot-highspeed",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "moonshot-fast-already-highspeed",
					match: { type: "regex", pattern: "-highspeed$" },
					status: "unsupported",
					reason: "Active Kimi model is already a -highspeed variant",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "moonshot-fast-highspeed-alias",
					match: { type: "regex", pattern: "^(kimi-k3\\.1-pro|kimi-k2\\.7-code|k3\\.1-pro|kimi-for-coding)$" },
					status: "supported",
					priceMultiplier: 2.0,
					wireOverride: {
						kind: "deployment-alias",
						targetDeploymentSuffix: "-highspeed",
						attestedSameCheckpoint: true,
					},
					reason:
						"Kimi attested same-checkpoint -highspeed alias (2–3× speed at 2.0× input/output; cache hit stays ¥1.30/MTok; Kimi Code requires Pro/Allegretto+)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "moonshot-fast-other-unsupported",
					match: { type: "all" },
					status: "unsupported",
					reason: "No attested -highspeed same-checkpoint variant exists for this Kimi model",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://www.kimi.com/en/blog/kimi-k3-1-pro",
		},
		{
			surface: "moonshotai",
			gear: "async",
			defaultWire: { kind: "async-job", mode: "batch", endpoint: "/v1/batches", completionWindow: "24h" },
			verify: { sources: ["none"], engagedValues: ["batch"], modelCheckField: "json.model" },
			fallbackBehavior: "hard-error",
			cachePool: "moonshot-batch",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "moonshot-async-batch",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "Moonshot OpenAI-compatible Batch API (/v1/batches, policy-tracked roadmap for direct adapter)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://platform.kimi.com/docs/openapi.json",
		},
	],
};
