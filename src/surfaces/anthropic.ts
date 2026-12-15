import type { SurfaceDescriptor } from "./types.ts";

const VERIFIED_DATE = "2026-12-15";

export const AWS_BEDROCK_SURFACE: SurfaceDescriptor = {
	id: "aws-bedrock",
	match: (p, a, u) =>
		p === "amazon-bedrock" ||
		a === "bedrock-converse-stream" ||
		(u.includes("bedrock-runtime.") && a !== "anthropic-messages"),
	readmeTokens: ["amazon-bedrock"],
	policies: [
		{
			surface: "aws-bedrock",
			gear: "slow",
			defaultWire: { kind: "bedrock-converse", serviceTierType: "flex" },
			verify: {
				sources: ["json.serviceTier.type", "json.service_tier"],
				engagedValues: ["flex"],
				slippedValues: ["default"],
				modelCheckField: "provider-echoes-nothing",
			},
			fallbackBehavior: "spillover",
			cachePool: "bedrock-flex",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "bedrock-flex-no-claude",
					match: { type: "regex", pattern: "anthropic\\.|claude" },
					status: "unsupported",
					reason: "AWS Bedrock disables Bedrock flex on all Anthropic Claude models",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "bedrock-flex-open",
					match: { type: "regex", pattern: "(nova|deepseek|qwen|mistral|gpt-oss)" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "AWS Bedrock flex serviceTier (0.5x)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html",
		},
		{
			surface: "aws-bedrock",
			gear: "fast",
			defaultWire: { kind: "bedrock-converse", serviceTierType: "priority" },
			verify: {
				sources: ["json.serviceTier.type", "json.service_tier"],
				engagedValues: ["priority"],
				slippedValues: ["default"],
				modelCheckField: "provider-echoes-nothing",
			},
			fallbackBehavior: "spillover",
			cachePool: "bedrock-priority",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "bedrock-priority-no-claude",
					match: { type: "regex", pattern: "anthropic\\.|claude" },
					status: "unsupported",
					reason: "AWS Bedrock disables priority serviceTier on all Anthropic Claude models",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "bedrock-priority-open",
					match: { type: "regex", pattern: "(nova|deepseek|qwen|mistral|gpt-oss)" },
					status: "supported",
					priceMultiplier: 1.75,
					reason: "AWS Bedrock priority serviceTier (1.75x)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://docs.aws.amazon.com/bedrock/latest/userguide/service-tiers-inference.html",
		},
	],
};

export const CLAUDE_PLATFORM_AWS_SURFACE: SurfaceDescriptor = {
	id: "claude-platform-aws",
	match: (p, a, u) =>
		(a === "anthropic-messages" && (u.includes("amazonaws.com") || u.includes("aws"))) ||
		((p === "anthropic" || p.startsWith("anthropic-")) && (u.includes("amazonaws.com") || u.includes("aws"))),
	readmeTokens: ["claude-platform-aws"],
	policies: [
		{
			surface: "claude-platform-aws",
			gear: "slow",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "cpa-no-flex",
					match: { type: "all" },
					status: "unsupported",
					reason: "Claude Platform on AWS excludes flex (Batches only)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws",
		},
		{
			surface: "claude-platform-aws",
			gear: "fast",
			verify: { sources: ["none"], engagedValues: [], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "cpa-no-fast",
					match: { type: "all" },
					status: "unsupported",
					reason: "Claude Platform on AWS excludes speed: fast",
					lastVerified: VERIFIED_DATE,
				},
			],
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
			rules: [
				{
					id: "cpa-async-batch",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "Claude Platform on AWS Message Batches API (50% off, detached /async)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws",
		},
	],
};

export const ANTHROPIC_DIRECT_SURFACE: SurfaceDescriptor = {
	id: "anthropic-direct",
	match: (p, _a, u) =>
		(p === "anthropic" || p.startsWith("anthropic-")) && !u.includes("amazonaws.com") && !u.includes("aws"),
	readmeTokens: ["anthropic"],
	policies: [
		{
			surface: "anthropic-direct",
			gear: "slow",
			verify: { sources: ["json.usage.service_tier"], engagedValues: ["flex"], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "anth-no-flex",
					match: { type: "all" },
					status: "unsupported",
					reason: "Anthropic Direct has no synchronous flex tier (50% discount is async Message Batches only)",
					lastVerified: VERIFIED_DATE,
				},
			],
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
			rules: [
				{
					id: "anth-async-batch",
					match: { type: "all" },
					status: "supported",
					priceMultiplier: 0.5,
					reason: "Anthropic Message Batches API (/v1/messages/batches, 50% off, detached /async)",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/batch-processing.md",
		},
		{
			surface: "anthropic-direct",
			gear: "ultrafast",
			verify: { sources: ["json.usage.speed"], engagedValues: ["ultrafast"], modelCheckField: "json.model" },
			fallbackBehavior: "none",
			zdrCompatible: true,
			strictSupported: false,
			rules: [
				{
					id: "anth-no-ultrafast",
					match: { type: "all" },
					status: "unsupported",
					reason: "Anthropic Direct has no ultrafast tier",
					lastVerified: VERIFIED_DATE,
				},
			],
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
				{
					id: "anth-fast-fable52",
					match: { type: "regex", pattern: "fable-5[.-]2" },
					status: "supported",
					priceMultiplier: 2.0,
					reason: "Anthropic fast mode GA (2.0x)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "anth-fast-mythos52",
					match: { type: "regex", pattern: "mythos-5[.-]2" },
					status: "supported",
					priceMultiplier: 2.0,
					reason: "Anthropic fast mode GA (2.0x)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "anth-fast-opus55",
					match: { type: "regex", pattern: "opus-5[.-]5" },
					status: "supported",
					priceMultiplier: 2.0,
					reason: "Anthropic fast mode GA (2.0x)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "anth-fast-opus5-preview",
					match: { type: "regex", pattern: "(^|[-/])opus-5($|[-@/])" },
					status: "supported",
					priceMultiplier: 2.0,
					extraHeaders: { "anthropic-beta": "fast-mode-2026-02-01" },
					reason: "Anthropic fast mode preview (requires fast-mode-2026-02-01 beta header)",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "anth-fast-retired-opus4",
					match: { type: "regex", pattern: "opus-4[.-][5678]" },
					status: "unsupported",
					reason: "Anthropic fast mode retired on Claude Opus 4.5–4.8",
					lastVerified: VERIFIED_DATE,
				},
				{
					id: "anth-fast-no-sonnet-haiku",
					match: {
						type: "regex",
						pattern: "(sonnet-|haiku-|fable-5[.-]1|(^|[-/])fable-5($|[-@/])|mythos-5[.-]1|(^|[-/])mythos-5($|[-@/])|mythos-preview)",
					},
					status: "unsupported",
					reason: "Anthropic fast mode excludes Sonnet, Haiku, and pre-5.2 Fable/Mythos",
					lastVerified: VERIFIED_DATE,
				},
			],
			sourceDocUrl: "https://platform.claude.com/docs/en/build-with-claude/fast-mode.md",
		},
	],
};
