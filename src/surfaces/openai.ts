import type { SurfaceDescriptor } from "./types.ts";

const VERIFIED_DATE = "2026-12-15";

export const AZURE_OPENAI_SURFACE: SurfaceDescriptor = {
	id: "azure-openai",
	match: (p, a, u) =>
		p === "azure" ||
		p === "azure-openai" ||
		a === "azure-openai-responses" ||
		u.includes(".openai.azure.com") ||
		u.includes(".services.ai.azure.com"),
	readmeTokens: ["azure", "azure-openai"],
	sameCheckpointAliases: {
		"azure-openai:fast:claude-opus-5-5": {
			surface: "azure-openai",
			gear: "fast",
			sourceModelId: "claude-opus-5-5",
			targetModelId: "claude-opus-5-5-fast",
			attestedBy: "Anthropic Microsoft Foundry fast-mode docs (2026-12-04)",
		},
		"azure-openai:fast:claude-fable-5-2": {
			surface: "azure-openai",
			gear: "fast",
			sourceModelId: "claude-fable-5-2",
			targetModelId: "claude-fable-5-2-fast",
			attestedBy: "Anthropic Microsoft Foundry fast-mode docs (2026-12-04)",
		},
		"azure-openai:fast:claude-mythos-5-2": {
			surface: "azure-openai",
			gear: "fast",
			sourceModelId: "claude-mythos-5-2",
			targetModelId: "claude-mythos-5-2-fast",
			attestedBy: "Anthropic Microsoft Foundry fast-mode docs (2026-12-04)",
		},
	},
	policies: [
		{
			surface: "azure-openai",
			gear: "slow",
			defaultWire: { kind: "body", field: "service_tier", value: "flex" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["flex"],
				slippedValues: ["default", "standard"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "hard-error",
			cachePool: "azure-sync",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "az-flex-gpt62",
					match: { type: "regex", pattern: "^(gpt-6[.-]2|gpt-6|o3|o4-mini)" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "Azure OpenAI Global Standard flex (0.5x, incl. gpt-6.2-astra/sol)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/flex-processing",
		},
		{
			surface: "azure-openai",
			gear: "fast",
			defaultWire: { kind: "body", field: "service_tier", value: "priority" },
			verify: {
				sources: ["json.service_tier", "json.usage.speed"],
				engagedValues: ["priority", "fast"],
				slippedValues: ["default", "standard"],
				modelCheckField: "json.model",
			},
			fallbackBehavior: "spillover",
			cachePool: "azure-sync",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "az-foundry-claude-fast",
					match: { type: "regex", pattern: "claude-(opus-5[.-]5|fable-5[.-]2|mythos-5[.-]2)" },
					status: "supported",
					priceMultiplier: 2.0,
					wireOverride: { kind: "deployment-alias", targetDeploymentSuffix: "-fast", attestedSameCheckpoint: true },
					reason: "Foundry same-checkpoint -fast deployment alias bridge",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "az-priority-gpt",
					match: { type: "regex", pattern: "^(gpt-6|gpt-5|o3)" },
					status: "supported",
					priceMultiplier: 2.0,
					reason: "Azure Priority processing",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/priority-processing",
		},
	],
};

export const OPENAI_DIRECT_SURFACE: SurfaceDescriptor = {
	id: "openai-direct",
	match: (p) =>
		p === "openai" ||
		p === "openai-codex" ||
		(p.startsWith("openai-") && p !== "openai-codex-fast" && p !== "openai-codex-ultrafast"),
	readmeTokens: ["openai", "openai-codex"],
	policies: [
		{
			surface: "openai-direct",
			gear: "slow",
			defaultWire: { kind: "body", field: "service_tier", value: "flex" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["flex"],
				slippedValues: ["default", "standard"],
				modelCheckField: "json.model",
			},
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
				{
					id: "oai-flex-deny-62",
					match: { type: "regex", pattern: "^(gpt-6[.-][2-9]|gpt-[7-9])" },
					status: "unsupported",
					reason: "OpenAI Direct excluded gpt-6.2+ (incl. gpt-6.3-astra) from flex (use async /v1/batches, Responses 2h/8h Background Windows, or Azure OpenAI flex)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "oai-flex-eligible",
					match: { type: "regex", pattern: "^(gpt-6[.-]1|gpt-6-(astra|sol|luna)|gpt-5[.-]6|o3|o4-mini)" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "OpenAI Direct flex processing (0.5x)",
					lastVerified: VERIFIED_DATE,
				},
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
				{
					id: "oai-async-batch",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "OpenAI Batch API (/v1/batches, 50% off, 24h window incl. gpt-6.2-*)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://developers.openai.com/api/docs/guides/batch",
		},
		{
			surface: "openai-direct",
			gear: "fast",
			defaultWire: { kind: "body", field: "service_tier", value: "priority" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["priority", "fast"],
				slippedValues: ["default", "standard", "auto"],
				modelCheckField: "json.model",
			},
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
				{
					id: "oai-fast",
					match: { type: "regex", pattern: "^(gpt-6|gpt-5|o3|o4-mini)" },
					status: "supported",
					priceMultiplier: 2.0,
					reason: "OpenAI Fast / Priority mode (silently downgrades above >50%/15m ramp)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://developers.openai.com/api/docs/guides/fast-mode",
		},
		{
			surface: "openai-direct",
			gear: "ultrafast",
			defaultWire: { kind: "body", field: "service_tier", value: "ultrafast" },
			verify: {
				sources: ["json.service_tier"],
				engagedValues: ["ultrafast"],
				slippedValues: ["default", "priority", "fast", "auto"],
				modelCheckField: "json.model",
			},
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
				{
					id: "oai-ultrafast-62",
					match: { type: "regex", pattern: "^gpt-6[.-]2-(astra|sol)" },
					status: "supported",
					priceMultiplier: 3.0,
					reason: "GPT-6.2 ultrafast promo (3.0x until 2027-02-28, then 6.0x)",
					lastVerified: VERIFIED_DATE,
					validUntil: "2027-02-28",
					afterValidUntil: { status: "supported", priceMultiplier: 6.0 },
				},
				{
					id: "oai-ultrafast-6",
					match: { type: "regex", pattern: "^(gpt-6-astra|gpt-6[.-]1-sol)" },
					status: "supported",
					priceMultiplier: 6.0,
					reason: "OpenAI ultrafast mode (6.0x)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://developers.openai.com/api/docs/guides/ultrafast-mode",
		},
	],
};
