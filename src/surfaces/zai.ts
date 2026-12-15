import type { SurfaceDescriptor } from "./types.ts";

const VERIFIED_DATE = "2026-12-15";

export const ZAI_SURFACE: SurfaceDescriptor = {
	id: "zai",
	match: (p, _a, u) =>
		p === "zai" ||
		p === "zai-coding-cn" ||
		u.includes("api.z.ai") ||
		u.includes("open.bigmodel.cn"),
	readmeTokens: ["zai", "zai-coding-cn"],
	sameCheckpointAliases: {
		"zai:fast:glm-5.2": {
			surface: "zai",
			gear: "fast",
			sourceModelId: "glm-5.2",
			targetModelId: "glm-5.2-highspeed",
			attestedBy: "Pi built-in zai provider catalog (glm-5.2 -> glm-5.2-highspeed, 2026-12-15)",
		},
		"zai:fast:glm-5.3": {
			surface: "zai",
			gear: "fast",
			sourceModelId: "glm-5.3",
			targetModelId: "glm-5.3-highspeed",
			attestedBy: "Pi built-in zai provider catalog (glm-5.3 -> glm-5.3-highspeed, 2026-12-15)",
		},
		"zai:fast:glm-5.3-flash": {
			surface: "zai",
			gear: "fast",
			sourceModelId: "glm-5.3-flash",
			targetModelId: "glm-5.3-flashx",
			attestedBy: "Z.ai GLM-5.3-Flash/FlashX docs (200 tok/s, pay-per-token API, 2026-12-15)",
		},
	},
	policies: [
		{
			surface: "zai",
			gear: "slow",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "zai-no-wire-flex",
					match: { type: "all" },
					status: "unsupported",
					reason:
						"Z.ai / GLM Direct has no per-request wire service_tier; GLM Coding Plan (api.z.ai/api/coding/paas/v4) automatically bills 50% off-peak points (incl. all day weekends, 1× off-peak vs. 3× peak on glm-5.3 — often far cheaper than pay-per-token), and OpenRouter serves the same model (z-ai/glm-5.3, z-ai/glm-5.3-flash) with synchronous flex (-50%) and /async Batch",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.z.ai/devpack/overview.md",
		},
		{
			surface: "zai",
			gear: "fast",
			verify: { sources: ["none"], engagedValues: ["highspeed", "fast"], modelCheckField: "json.model" },
			fallbackBehavior: "hard-error",
			cachePool: "zai-highspeed",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "zai-fast-already-fast",
					match: { type: "regex", pattern: "(-highspeed|-flashx)$" },
					status: "unsupported",
					reason: "Active GLM model is already a high-speed variant (-highspeed / -flashx)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "zai-fast-highspeed-alias",
					match: { type: "regex", pattern: "^glm-5\\.[23]$" },
					status: "supported",
					priceMultiplier: 2.0,
					wireOverride: {
						kind: "deployment-alias",
						targetDeploymentSuffix: "-highspeed",
						attestedSameCheckpoint: true,
					},
					reason: "Z.ai attested same-checkpoint -highspeed model alias (glm-5.2-highspeed / glm-5.3-highspeed)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "zai-fast-flashx-alias",
					match: { type: "regex", pattern: "^glm-5\\.3-flash$" },
					status: "supported",
					priceMultiplier: 2.5,
					wireOverride: {
						kind: "deployment-alias",
						targetDeploymentSuffix: "x",
						attestedSameCheckpoint: true,
					},
					reason:
						"Z.ai GLM-5.3-FlashX high-speed alias (200 tok/s, $0.37/$1.25 vs. $0.15/$0.50; pay-per-token API only — not yet on GLM Coding Plan)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "zai-fast-other-unsupported",
					match: { type: "all" },
					status: "unsupported",
					reason:
						"No attested high-speed wire tier exists for this GLM model on Z.ai Direct (for z-ai/glm-5.3 priority fp8, OpenRouter offers baseten/fast)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.z.ai/guides/vlm/glm-5.3-flash",
		},
	],
};
