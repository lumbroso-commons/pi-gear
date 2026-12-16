import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import piGearExtension, {
	ALLOWED_NON_FP4_QUANTIZATIONS,
	ASYNC_TEACHING_BRIDGE,
	BATCH_CAPABILITIES_EVENT,
	BATCH_COLLECT_EVENT,
	BATCH_COMPLETED_EVENT,
	BATCH_STATUS_EVENT,
	BATCH_SUBMIT_EVENT,
	applyGearPayloadPatch,
	assessOpenRouterEndpoints,
	assessStaticGearCapability,
	buildHeaderPatch,
	buildPayloadPatch,
	buildSpilloverToastMessage,
	cancelProviderBatch,
	classifyOpenRouterSlipCause,
	classifyServedTier,
	estimateCacheRebuildCostUsd,
	evaluateRuleEligibility,
	extractBranchGearState,
	extractModelVersion,
	extractServedTier,
	extractStreamProvider,
	findSurfaceGearPolicy,
	findSwitchableProviderPreference,
	formatFriendlyOpenRouterError,
	formatGearReceipt,
	formatOpenRouterEndpointLines,
	formatTelegraphBadge,
	formatUnsupportedGearMessage,
	generateIncidentCode,
	getEndpointQuantizationStatus,
	getTargetEndpointMaxCompletionTokens,
	getTierEndpointTags,
	hasBranchEncryptedReasoning,
	hasOutboundEncryptedReasoning,
	isModelVersionDrift,
	isProviderBoundReasoningDetail,
	isUnsupportedServiceTierError,
	parseAsyncCommandArgs,
	parseGearCommandArgs,
	parseGearMode,
	pollProviderBatch,
	readGearCache,
	readGearJob,
	resolveGearCapability,
	resolveOpenRouterZdrTags,
	resolveSurfaceId,
	stripOutboundReasoningBeforeWatermark,
	submitProviderBatch,
	summarizeBranchReceipts,
	writeGearCache,
	writeGearJob,
} from "../src/index.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-gear-test-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("pi-gear gearbox & engine-order telegraph", () => {
	it("normalizes gear aliases and compound /gear arguments cleanly", () => {
		expect(parseGearMode("flex")).toBe("slow");
		expect(parseGearMode("economy")).toBe("slow");
		expect(parseGearMode("batch")).toBe("async");
		expect(parseGearMode("nitro")).toBe("fast");
		expect(parseGearMode("priority")).toBe("fast");
		expect(parseGearMode("off")).toBe("normal");
		expect(parseGearMode("bogus")).toBeUndefined();

		expect(parseGearCommandArgs("slow strict")).toEqual({ action: "shift", gear: "slow", strict: true });
		expect(parseGearCommandArgs("slow strict unlock")).toEqual({
			action: "shift",
			gear: "slow",
			strict: true,
			unlock: true,
		});
		expect(parseGearCommandArgs("unlock")).toEqual({ action: "shift", unlock: true });
		expect(parseGearCommandArgs("--strict fast")).toEqual({ action: "shift", gear: "fast", strict: true });
		expect(parseGearCommandArgs("nostrict")).toEqual({ action: "shift", strict: false });
		expect(parseGearCommandArgs("retry")).toEqual({ action: "retry" });
		expect(parseGearCommandArgs("probe")).toEqual({ action: "retry" });
		expect(parseGearCommandArgs("receipt")).toEqual({ action: "receipt", receiptLimit: 5 });
		expect(parseGearCommandArgs("receipt 10")).toEqual({ action: "receipt", receiptLimit: 10 });
		expect(parseGearCommandArgs("status")).toEqual({ action: "status" });
	});

	it("summarizes /gear receipt with uncached input + cached tokens + output and exact sticker vs billed ratio", () => {
		const entries = [
			{
				type: "message",
				message: {
					role: "assistant",
					model: "google/gemini-4-hydrogen",
					usage: {
						input: 2000,
						output: 400,
						cacheRead: 400_000,
						cacheWrite: 0,
						totalTokens: 402_400,
						cost: { input: 0.003, output: 0.003, cacheRead: 0.03, cacheWrite: 0, total: 0.036, totalFromProvider: true },
					},
				},
			},
			{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", strict: true } },
			{
				type: "message",
				message: {
					role: "assistant",
					model: "google/gemini-4-hydrogen",
					usage: {
						input: 2667,
						output: 355,
						cacheRead: 572_854,
						cacheWrite: 0,
						totalTokens: 575_876,
						cost: {
							input: 0.0040005,
							output: 0.0026625,
							cacheRead: 0.04296405,
							cacheWrite: 0,
							total: 0.024813525,
							totalFromProvider: true,
						},
					},
				},
			},
		];
		const summary = summarizeBranchReceipts(entries, 5);
		expect(summary.total.turns).toBe(2);
		expect(summary.byGear.slow?.turns).toBe(1);
		expect(summary.byGear.slow?.billedCost).toBeCloseTo(0.024813525, 6);

		const text = formatGearReceipt(summary, "slow", true);
		expect(text).toContain("In gear:slow (1 turns · 2.7k in + 572.9k cached + 355 out)");
		expect(text).toContain("0.500×");
		expect(text).toContain("provider-verified");
		expect(text).toContain("[slow] 2.7k in + 572.9k cached (99.5%) + 355 out");
		expect(text).toContain("0.500×, verified");
	});

	it("pins OpenRouter normal to default, bans fp4 quantizations, bounds max_tokens (402 guard), and enforces strict", () => {
		const normalPatched = applyGearPayloadPatch(
			{ model: "google/gemini-4-hydrogen", max_tokens: 1048576 },
			"normal",
			"openrouter",
			"google/gemini-4-hydrogen",
		);
		expect(normalPatched).toEqual({
			model: "google/gemini-4-hydrogen",
			service_tier: "default",
			provider: {
				quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
				data_collection: "deny",
			},
			max_tokens: 65536,
		});
		expect(ALLOWED_NON_FP4_QUANTIZATIONS).not.toContain("fp4");
		expect(ALLOWED_NON_FP4_QUANTIZATIONS).not.toContain("mxfp4");
		expect(ALLOWED_NON_FP4_QUANTIZATIONS).not.toContain("nvfp4");
		expect(ALLOWED_NON_FP4_QUANTIZATIONS).not.toContain("int4");
		expect(ALLOWED_NON_FP4_QUANTIZATIONS).toContain("unknown");

		// Does not overwrite another extension's explicit service_tier on normal
		const preserveExisting = applyGearPayloadPatch(
			{ model: "openai/gpt-oss-120b", service_tier: "flex" },
			"normal",
			"openrouter",
			"openai/gpt-oss-120b",
		);
		expect(preserveExisting?.service_tier).toBe("flex");

		// Uniform strict lock preserves existing provider routing keys
		for (const gear of ["async", "slow", "fast", "ultrafast"] as const) {
			const strictPatched = applyGearPayloadPatch(
				{ model: "google/gemini-4-carbon", provider: { data_collection: "deny" } },
				gear,
				"openrouter",
				"google/gemini-4-carbon",
				{ strict: true },
			);
			expect(strictPatched?.provider).toEqual({
				data_collection: "deny",
				quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
				allow_fallbacks: false,
			});
		}

		const allowTrainingOptOut = applyGearPayloadPatch(
			{ model: "google/gemini-4-hydrogen" },
			"normal",
			"openrouter",
			"google/gemini-4-hydrogen",
			{ config: { blockHumanReview: false } },
		);
		expect((allowTrainingOptOut?.provider as Record<string, unknown>)?.data_collection).toBeUndefined();
	});

	it("labels [ZDR] vs [non-ZDR] cleanly in /gear status and surfaces ZDR-aware spillover guidance", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		let zdrFetches = 0;
		const mockFetch = (async () => {
			zdrFetches += 1;
			return new Response(
				JSON.stringify({
					data: [
						{ model_id: "google/gemini-4-hydrogen", tag: "google-vertex/global" },
						{ model_id: "google/gemini-4-hydrogen", tag: "google-vertex/global/priority" },
					],
				}),
				{ status: 200 },
			);
		}) as unknown as typeof fetch;

		const liveZdr = await resolveOpenRouterZdrTags("google/gemini-4-hydrogen", {
			cachePath,
			nowMs: 1000,
			fetchImpl: mockFetch,
		});
		expect(liveZdr.source).toBe("live");
		expect(liveZdr.tags).toEqual(["google-vertex/global", "google-vertex/global/priority"]);

		const cachedZdr = await resolveOpenRouterZdrTags("google/gemini-4-hydrogen", {
			cachePath,
			nowMs: 2000,
			fetchImpl: mockFetch,
		});
		expect(cachedZdr.source).toBe("cache");
		expect(zdrFetches).toBe(1);

		const eps = [
			{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown", pricing: { prompt: "0.00000075", completion: "0.00000375" } },
			{ tag: "google-vertex/global", service_tier: null, quantization: "unknown", pricing: { prompt: "0.0000015", completion: "0.0000075" } },
			{ tag: "parasail/fast", service_tier: "priority", quantization: "fp4", pricing: { prompt: "0.000002", completion: "0.000008" } },
		];
		const lines = formatOpenRouterEndpointLines(eps, liveZdr.tags);
		expect(lines[0]).toContain("[non-ZDR] [quantization unverified]");
		expect(lines[1]).toContain("[ZDR] [quantization unverified]");
		expect(lines[2]).toContain("[non-ZDR] [fp4 BANNED]");

		const zdrSlipToast = buildSpilloverToastMessage(
			"openrouter",
			"google/gemini-4-hydrogen",
			"slow",
			"default",
			eps,
			liveZdr.tags,
		);
		expect(zdrSlipToast).toContain("[non-ZDR]");
		expect(zdrSlipToast).toContain("google-ai-studio/flex");
		expect(zdrSlipToast).toContain("Google ZDR");
		expect(zdrSlipToast).toContain("usually your Google ZDR privacy setting");
		expect(zdrSlipToast).toContain("https://openrouter.ai/settings/privacy");
		expect(zdrSlipToast).toContain('data_collection: "deny"');

		const busySlipToast = buildSpilloverToastMessage(
			"openrouter",
			"google/gemini-4-hydrogen",
			"fast",
			"default",
			[
				{ tag: "google-vertex/global/priority", service_tier: "priority", quantization: "unknown" },
				{ tag: "google-vertex/global", service_tier: null, quantization: "unknown" },
			],
			liveZdr.tags,
		);
		expect(busySlipToast).toContain("at capacity on this turn");
		expect(busySlipToast).toContain("/gear probe");
	});

	it("rejects fp4 endpoints even when slug omits fp4 (live openai/gpt-oss-120b parasail/fast case) and flags unverified quantizations", () => {
		const eps = [
			{ tag: "parasail/fast", service_tier: "priority", quantization: "fp4" },
			{ tag: "deepinfra/bf16", service_tier: null, quantization: "bf16" },
			{ tag: "google-vertex/global", service_tier: null, quantization: "unknown" },
		];
		expect(getEndpointQuantizationStatus(eps[0]!)).toBe("banned-fp4");
		expect(getEndpointQuantizationStatus(eps[1]!)).toBe("verified");
		expect(getEndpointQuantizationStatus(eps[2]!)).toBe("unverified");

		const fastAssessment = assessOpenRouterEndpoints("fast", eps, "live");
		expect(fastAssessment.support).toBe("unsupported");
		expect(fastAssessment.reason).toContain("fp4 is banned");
	});

	it("separates Pi Model<Api> surfaces (google-dev config.serviceTier, google-vertex, azure vs openai, bedrock)", () => {
		expect(resolveSurfaceId("openai", "azure-openai-responses", "https://my.openai.azure.com")).toBe("azure-openai");
		expect(resolveSurfaceId("anthropic", "anthropic-messages", "https://bedrock-runtime.us-east-1.amazonaws.com")).toBe(
			"claude-platform-aws",
		);
		expect(resolveSurfaceId("amazon-bedrock", "bedrock-converse-stream")).toBe("aws-bedrock");

		// google-dev uses params.config.serviceTier (NOT top-level service_tier)
		const gdevPatch = applyGearPayloadPatch(
			{ model: "gemini-4-carbon", config: { temperature: 0.2 } },
			"slow",
			"google",
			"gemini-4-carbon",
			{ api: "google-generative-ai" },
		);
		expect(gdevPatch).toEqual({
			model: "gemini-4-carbon",
			config: { temperature: 0.2, serviceTier: "flex" },
		});
		expect(gdevPatch?.service_tier).toBeUndefined();

		// google-vertex excludes Gemini 4 from PayGo flex, allows Gemini 3.8 with dual headers, allows Gemini 4 fast
		expect(assessStaticGearCapability("slow", "google-vertex", "gemini-4-carbon").support).toBe("unsupported");
		expect(assessStaticGearCapability("slow", "google-vertex", "gemini-3.8-flash").support).toBe("supported");
		expect(buildHeaderPatch("slow", "google-vertex", "gemini-3.8-flash")).toEqual({
			"X-Vertex-AI-LLM-Request-Type": "shared",
			"X-Vertex-AI-LLM-Shared-Request-Type": "flex",
		});
		expect(buildHeaderPatch("fast", "google-vertex", "gemini-4-carbon")).toEqual({
			"X-Vertex-AI-LLM-Request-Type": "shared",
			"X-Vertex-AI-LLM-Shared-Request-Type": "priority",
		});
		expect(extractServedTier({ usageMetadata: { trafficType: "ON_DEMAND_FLEX" } })).toBe("ON_DEMAND_FLEX");
		expect(extractModelVersion({ modelVersion: "gemini-4-carbon-001" })).toBe("gemini-4-carbon-001");

		// Vertex deferred blocked under zdrRequired
		expect(
			assessStaticGearCapability("async", "google-vertex", "gemini-4-carbon", { config: { zdrRequired: true } }).support,
		).toBe("unsupported");

		// openai-direct excludes gpt-6.2 from flex while azure-openai supports it + Foundry -fast bridge
		expect(assessStaticGearCapability("slow", "openai", "gpt-6.2-sol").support).toBe("unsupported");
		expect(assessStaticGearCapability("slow", "azure", "gpt-6.2-sol").support).toBe("supported");
		expect(buildPayloadPatch("fast", "azure", "claude-opus-5-5")).toEqual({ model: "claude-opus-5-5-fast" });

		// Secondary vendors: Groq 1.0x flex trap blocked, Fireworks spot, Bedrock excludes Claude
		expect(assessStaticGearCapability("slow", "groq", "llama-3.3-70b").support).toBe("unsupported");
		expect(buildPayloadPatch("slow", "fireworks", "accounts/fireworks/models/deepseek-v4")).toEqual({
			service_tier: "spot",
		});
		expect(assessStaticGearCapability("slow", "amazon-bedrock", "anthropic.claude-opus-5-5").support).toBe("unsupported");
		expect(buildPayloadPatch("slow", "amazon-bedrock", "amazon.nova-pro-v1")).toEqual({
			serviceTier: { type: "flex" },
		});
	});

	it("maps Anthropic direct fast mode accurately and adds beta header only for Opus 5 preview", () => {
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-5-5")).toEqual({ speed: "fast" });
		expect(buildPayloadPatch("fast", "anthropic", "claude-fable-5.2")).toEqual({ speed: "fast" });
		expect(buildPayloadPatch("fast", "anthropic", "claude-mythos-5-2")).toEqual({ speed: "fast" });
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-5")).toEqual({ speed: "fast" });

		expect(buildHeaderPatch("fast", "anthropic", "claude-opus-5")).toEqual({
			"anthropic-beta": "fast-mode-2026-02-01",
		});
		expect(buildHeaderPatch("fast", "anthropic", "claude-opus-5-5")).toBeUndefined();
		expect(extractServedTier({ usage: { speed: "fast" } })).toBe("fast");
		expect(extractServedTier({ message: { usage: { speed: "standard" } } })).toBe("standard");
	});

	it("formats engaged, strict, alias, and slipped->1x telegraph badges (never wearing wire words when armed)", () => {
		expect(formatTelegraphBadge("slow")).toBe("⚙︎ gear:slow (-50%)");
		expect(formatTelegraphBadge("fast")).toBe("⚡︎ gear:fast");
		expect(formatTelegraphBadge("slow", "flex")).toBe("⚙︎ gear:slow · engaged (flex -50%)");
		expect(formatTelegraphBadge("slow", "flex", { strict: true })).toBe(
			"⚙︎ gear:slow [strict] · engaged (flex -50%)",
		);
		expect(formatTelegraphBadge("fast", "fast", { aliasedDeployment: "claude-opus-5-5-fast" })).toBe(
			"⚡︎ gear:fast via claude-opus-5-5-fast · engaged (fast)",
		);
		expect(formatTelegraphBadge("fast", "default")).toBe("⚠︎ gear:fast · slipped→1× (busy)");
		expect(formatTelegraphBadge("slow", "default", { slipCause: "zdr" })).toBe("⚠︎ gear:slow · slipped→1× (zdr)");
		expect(formatTelegraphBadge("slow", "default", { slipCause: "pinned" })).toBe(
			"⚠︎ gear:slow · slipped→1× (pinned · /slow unlock)",
		);
		expect(formatTelegraphBadge("slow", "standard", { retrying: true })).toBe(
			"⚠︎ gear:slow · slipped→1× (busy, retrying)",
		);
		const fwSpotPolicy = findSurfaceGearPolicy("fireworks", "slow");
		expect(classifyServedTier("slow", undefined, fwSpotPolicy)).toBe("unverified");
		expect(classifyServedTier("slow", "default", fwSpotPolicy)).toBe("slipped");
	});

	it("handles rule expiry (validUntil -> unknown / post-promo multiplier) and min(TTL, validUntil) cache expiry", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");

		// Rule without afterValidUntil expires to "unknown"
		const expiredRes = evaluateRuleEligibility(
			[
				{
					id: "tmp-rule",
					match: { type: "all" },
					status: "supported",
					reason: "promo",
					lastVerified: "2026-12-01",
					validUntil: "2026-12-05",
				},
			],
			"any-model",
			{},
			Date.parse("2026-12-08T00:00:00Z"),
		);
		expect(expiredRes.support).toBe("unknown");

		// GPT-6.2 ultrafast transitions from 3.0x promo to 6.0x supported after 2027-02-28
		const oaiUltrafast = findSurfaceGearPolicy("openai-direct", "ultrafast")!;
		const postPromo = evaluateRuleEligibility(
			oaiUltrafast.rules,
			"gpt-6.2-sol",
			{},
			Date.parse("2027-03-05T00:00:00Z"),
		);
		expect(postPromo.support).toBe("supported");
		expect(postPromo.priceMultiplier).toBe(6.0);

		// Cache entry carrying validUntil expires at validUntil even within 6h TTL
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-carbon": {
						fetchedAt: Date.parse("2026-12-08T10:00:00Z"),
						validUntil: "2026-12-07",
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);
		let liveFetched = false;
		const res = await resolveGearCapability("slow", "openrouter", "google/gemini-4-carbon", {
			cachePath,
			nowMs: Date.parse("2026-12-08T11:00:00Z"),
			fetchImpl: (async () => {
				liveFetched = true;
				return new Response(
					JSON.stringify({
						data: { endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }] },
					}),
					{ status: 200 },
				);
			}) as unknown as typeof fetch,
		});
		expect(liveFetched).toBe(true);
		expect(res.source).toBe("live");
	});

	it("computes cache rebuild cost and refuses unsupported gears with 8-char incident code & zero model switches", () => {
		// 781k tokens on ~$4 write vs $0.20 read => ~$2.97 rebuild cost (triggers $0.50 warning)
		const cost = estimateCacheRebuildCostUsd(781_000, { input: 4, cacheRead: 0.2, cacheWrite: 4 });
		expect(cost).toBeCloseTo(2.9678, 3);
		// 50k tokens on cheap $0.15/M model => ~$0.007 (does NOT spam noisy alarms)
		const cheapCost = estimateCacheRebuildCostUsd(50_000, { input: 0.15, cacheRead: 0.015 });
		expect(cheapCost).toBeLessThan(0.01);

		const assessment = assessStaticGearCapability("slow", "anthropic", "claude-sonnet-4-5");
		expect(assessment.support).toBe("unsupported");
		const code = generateIncidentCode(Uint8Array.from([0x12, 0x34, 0x56, 0x78, 0x9a]));
		expect(code).toMatch(/^[A-Z2-7]{8}$/);

		const msg = formatUnsupportedGearMessage(
			"anthropic",
			"claude-sonnet-4-5",
			"slow",
			"normal",
			assessment,
			code,
		);
		expect(msg).toContain("anthropic/claude-sonnet-4-5 does not support gear:slow");
		expect(msg).toContain(`Incident ${code}`);
		expect(msg.toLowerCase()).not.toContain("switch");
		expect(msg.toLowerCase()).not.toContain("opus");
		expect(msg.toLowerCase()).not.toContain("gemini");
	});
});

describe("Regression tests", () => {
	it("rewrites transient MALFORMED_RESPONSE / empty-stream drops on slow/async into calm unbilled $0.00 preemption guidance", async () => {
		// Regression (Graphite 4 live flex burst, 2026-12-08): AI Studio flex burst dropped streams with
		// `Provider finish_reason: error (native_finish_reason: MALFORMED_RESPONSE)` (in=0, cost=$0.00).
		const rawErr = "Provider finish_reason: error (native_finish_reason: MALFORMED_RESPONSE)";
		const formatted = formatFriendlyOpenRouterError(
			rawErr,
			"slow",
			false,
			"google/gemini-4-carbon",
			"PREM1234",
		);
		expect(formatted).toContain("upstream economy pool dropped the stream during congestion");
		expect(formatted).toContain("MALFORMED_RESPONSE · unbilled $0.00");
		expect(formatted).toContain("/gear normal");
		expect(formatted).toContain("Incident PREM1234");
		// Does not hijack non-economy normal gear errors
		expect(
			formatFriendlyOpenRouterError(rawErr, "normal", false, "google/gemini-4-carbon", "PREM1234"),
		).toBeUndefined();

		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-carbon": {
						fetchedAt: Date.now(),
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);
		piGearExtension(
			{
				registerFlag() {},
				getFlag() {
					return undefined;
				},
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath, configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);
		const ctx = {
			hasUI: true,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-carbon",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => [] },
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_048_576, percent: 0.1 }),
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};
		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("slow")!("", ctx);
		const res = await handlers.get("message_end")![0](
			{
				type: "message_end",
				message: { role: "assistant", stopReason: "error", errorMessage: "returned an empty response" },
			},
			ctx,
		);
		expect(res?.message?.errorMessage).toContain("upstream economy pool dropped the stream");
		expect(res?.message?.errorMessage).toContain('"httpIdleTimeoutMs": 900000');
		expect(res?.message?.errorMessage).toContain('"maxRetries": 6');
		expect(readFileSync(errorsPath, "utf8")).toContain("economy_stream_preempted");
		expect(notifications.some((n) => n.msg.includes("MALFORMED_RESPONSE · unbilled $0.00"))).toBe(true);
	});

	it("detects Anthropic reasoning.text.signature (Amazon Bedrock <-> anthropic/fast) and ignores unsigned reasoning.summary", async () => {
		// Bug (Graphite 4 catch, 2026-12-08): Anthropic on OpenRouter uses type:"reasoning.text" with
		// a cryptographic .signature (not "reasoning.encrypted"), while unsigned "reasoning.summary" is NOT pinned.
		const unsignedSummaryOnly = [
			{
				role: "assistant",
				content: "ok",
				reasoning_details: [{ type: "reasoning.summary", summary: "unsigned summary" }],
			},
		];
		expect(hasOutboundEncryptedReasoning(unsignedSummaryOnly)).toBe(false);
		expect(
			stripOutboundReasoningBeforeWatermark([{ role: "user", content: "hi" }, ...unsignedSummaryOnly, { role: "user", content: "next" }], 2)
				.strippedCount,
		).toBe(0);

		const anthropicSignedDetail = {
			type: "reasoning.text",
			text: "checking",
			signature: "EqoBCkYICxgCKkB...",
		};
		expect(isProviderBoundReasoningDetail(anthropicSignedDetail)).toBe(true);
		expect(
			hasOutboundEncryptedReasoning([{ role: "assistant", reasoning_details: [anthropicSignedDetail] }]),
		).toBe(true);
		expect(
			hasBranchEncryptedReasoning([
				{
					type: "message",
					message: {
						role: "assistant",
						content: [{ type: "thinking", thinking: "checking", thinkingSignature: JSON.stringify([anthropicSignedDetail]) }],
					},
				},
			]),
		).toBe(true);

		const bedrockToAnthropicFastEps = [
			{ tag: "amazon-bedrock", provider_name: "Amazon Bedrock", service_tier: null, quantization: "unknown" },
			{ tag: "anthropic", provider_name: "Anthropic", service_tier: null, quantization: "unknown" },
			{ tag: "anthropic/fast", provider_name: "Anthropic", service_tier: "priority", quantization: "unknown" },
		];
		const zdrTags = ["amazon-bedrock"];
		expect(classifyOpenRouterSlipCause("fast", bedrockToAnthropicFastEps, zdrTags, true, "Amazon Bedrock")).toBe(
			"pinned",
		);

		// End-to-end: Bedrock-signed Opus 5.5 -> /fast slips as (pinned), then /fast unlock strips signature cleanly
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const statuses: Array<string | undefined> = [];
		const notifications: Array<{ msg: string; level: string }> = [];
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		writeGearCache(
			{
				version: 1,
				models: { "anthropic/claude-opus-5.5": { fetchedAt: Date.now(), endpoints: bedrockToAnthropicFastEps } },
				zdr: { fetchedAt: Date.now(), tagsByModel: { "anthropic/claude-opus-5.5": zdrTags } },
			},
			cachePath,
		);

		piGearExtension(
			{
				registerFlag() {},
				getFlag() {
					return undefined;
				},
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath: join(dir, "gear-errors.jsonl"), configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);

		const ctx = {
			hasUI: true,
			model: {
				provider: "openrouter",
				id: "anthropic/claude-opus-5.5",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: {
				getBranch: () => [
					{
						type: "message",
						message: {
							role: "assistant",
							content: [{ type: "thinking", thinking: "checking", thinkingSignature: JSON.stringify([anthropicSignedDetail]) }],
						},
					},
				],
			},
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_000_000, percent: 0.1 }),
			ui: {
				setStatus(_id: string, text: string | undefined) {
					statuses.push(text);
				},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("fast")!("", ctx);
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "anthropic/claude-opus-5.5",
					messages: [
						{ role: "user", content: "old" },
						{ role: "assistant", content: "prior", reasoning_details: [anthropicSignedDetail] },
						{ role: "user", content: "go fast" },
					],
				},
			},
			ctx,
		);
		handlers.get("provider_stream_event")![0](
			{ model: "anthropic/claude-opus-5.5", data: { provider: "Amazon Bedrock", usage: { service_tier: "default" } } },
			ctx,
		);
		expect(statuses.at(-1)).toBe("⚠︎ gear:fast · slipped→1× (pinned · /fast unlock)");
		expect(notifications.at(-1)?.msg).toContain("Amazon Bedrock");
		expect(notifications.at(-1)?.msg).toContain("/fast unlock");

		await commands.get("fast")!("unlock", ctx);
		await handlers.get("turn_start")![0]({}, ctx);
		const unlockedReq = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "anthropic/claude-opus-5.5",
					messages: [
						{ role: "user", content: "old" },
						{ role: "assistant", content: "prior", reasoning_details: [anthropicSignedDetail] },
						{ role: "user", content: "go fast unlocked" },
					],
				},
			},
			ctx,
		);
		expect((unlockedReq?.messages?.[1] as Record<string, unknown>).reasoning_details).toBeUndefined();
	});

	it("diagnoses existing Vertex-encrypted branch + non-strict /slow as slipped->1x (pinned) with /slow unlock guidance, never blaming ZDR (Graphite 4 2031 catch)", async () => {
		// Regression (Graphite 4 dogfood catch, 2026-12-08): when Google ZDR is OFF, running non-strict
		// /slow inside an existing session with Vertex reasoning_details fell back to Google ("google-vertex/global")
		// due to Filter by Encrypted Payload Endpoint, yet pi-gear falsely emitted slipped->1x (zdr).
		const eps = [
			{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown" },
			{ tag: "google-vertex/global", provider_name: "Google", service_tier: null, quantization: "unknown" },
		];
		const zdrTags = ["google-vertex/global"];
		expect(classifyOpenRouterSlipCause("slow", eps, zdrTags, true, "Google")).toBe("pinned");
		expect(classifyOpenRouterSlipCause("slow", eps, zdrTags, false, "Google")).toBe("zdr");

		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const statuses: Array<string | undefined> = [];
		const notifications: Array<{ msg: string; level: string }> = [];
		const turnEvents: any[] = [];
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		writeGearCache(
			{
				version: 1,
				models: { "google/gemini-4-carbon": { fetchedAt: Date.now(), endpoints: eps } },
				zdr: { fetchedAt: Date.now(), tagsByModel: { "google/gemini-4-carbon": zdrTags } },
			},
			cachePath,
		);

		piGearExtension(
			{
				events: {
					emit(ch: string, data: any) {
						if (ch === "pi:service-tier:turn") turnEvents.push(data);
					},
					on() {
						return () => {};
					},
				},
				registerFlag() {},
				getFlag() {
					return undefined;
				},
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath: join(dir, "gear-errors.jsonl"), configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);

		const ctx = {
			hasUI: true,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-carbon",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: {
				getBranch: () => [
					{
						type: "message",
						message: {
							role: "assistant",
							content: [
								{ type: "thinking", thinking: "...", thinkingSignature: '[{"type":"reasoning.encrypted","data":"abc"}]' },
							],
						},
					},
				],
				getSessionId: () => "sess-carbon-existing",
			},
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_048_576, percent: 0.1 }),
			ui: {
				setStatus(_id: string, text: string | undefined) {
					statuses.push(text);
				},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("slow")!("", ctx);
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-carbon",
					messages: [
						{ role: "user", content: "old" },
						{
							role: "assistant",
							content: "prior",
							reasoning_details: [{ type: "reasoning.encrypted", data: "vertex-blob" }],
						},
						{ role: "user", content: "now slow" },
					],
				},
			},
			ctx,
		);
		handlers.get("provider_stream_event")![0](
			{
				model: "google/gemini-4-carbon",
				data: { provider: "Google", usage: { service_tier: "default" } },
			},
			ctx,
		);
		await handlers.get("message_end")![0](
			{ type: "message_end", message: { role: "assistant", stopReason: "stop", timestamp: 1796700001000 } },
			ctx,
		);

		expect(statuses.at(-1)).toBe("⚠︎ gear:slow · slipped→1× (pinned · /slow unlock)");
		expect(turnEvents[0]?.slipCause).toBe("bound");
		expect(turnEvents[0]?.attribution).toBe("human");
		const toast = notifications.at(-1)?.msg ?? "";
		expect(toast).toContain("encrypted reasoning is bound to Google");
		expect(toast).toContain("/slow unlock");
		expect(toast).not.toContain("Google ZDR");
	});

	it("excludes pi-openai-codex-fast custom providers from openai-direct surface matching (Prism 4 catch)", () => {
		// Bug: p.startsWith("openai-") matched "openai-codex-fast" and "openai-codex-ultrafast"
		// from the sibling pi-openai-codex-fast extension, injecting unwanted service_tier fields.
		expect(resolveSurfaceId("openai-codex")).toBe("openai-direct");
		expect(resolveSurfaceId("openai-codex-fast")).toBeUndefined();
		expect(resolveSurfaceId("openai-codex-ultrafast")).toBeUndefined();
		expect(applyGearPayloadPatch({ model: "gpt-5" }, "fast", "openai-codex-fast", "gpt-5")).toBeUndefined();
	});

	it("clamps max_tokens to 32,768 on google-ai-studio standard so OpenRouter never disqualifies switchable normal (Carbon Catch A)", () => {
		// Bug (ADR-0005 Catch A): google/gemini-4-carbon's google-ai-studio standard endpoint has
		// max_completion_tokens=32768. Sending max_tokens=65536 alongside provider.order=["google-ai-studio"]
		// disqualified AI Studio and silently routed to google-vertex/global, falsely triggering ZDR warnings.
		const eps = [
			{
				tag: "google-ai-studio",
				provider_name: "Google AI Studio",
				service_tier: null,
				quantization: "unknown",
				max_completion_tokens: 32768,
			},
			{
				tag: "google-ai-studio/flex",
				provider_name: "Google AI Studio",
				service_tier: "flex",
				quantization: "unknown",
				max_completion_tokens: 943718,
			},
			{
				tag: "google-vertex/global",
				provider_name: "Google",
				service_tier: null,
				quantization: "unknown",
				max_completion_tokens: 943718,
			},
		];
		const zdrTags = ["google-vertex/global"];
		const pref = findSwitchableProviderPreference(eps, zdrTags, false);
		expect(pref).toEqual({
			prefix: "google-ai-studio",
			providerName: "Google AI Studio",
			standardTag: "google-ai-studio",
			maxCompletionTokens: 32768,
		});

		const patched = applyGearPayloadPatch(
			{ model: "google/gemini-4-carbon", max_tokens: 65536 },
			"normal",
			"openrouter",
			"google/gemini-4-carbon",
			{
				switchablePref: pref,
				targetMaxCompletionTokens: getTargetEndpointMaxCompletionTokens(eps, [pref!.standardTag]),
			},
		);
		expect(patched?.provider).toEqual({
			quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
			data_collection: "deny",
			order: ["google-ai-studio"],
		});
		expect(patched?.max_tokens).toBe(32768);

		// When zdrRequired is true, enforces provider.zdr: true and skips [non-ZDR] AI Studio
		const zdrPref = findSwitchableProviderPreference(eps, zdrTags, true);
		expect(zdrPref).toBeUndefined();
		const zdrPatched = applyGearPayloadPatch(
			{ model: "google/gemini-4-carbon" },
			"normal",
			"openrouter",
			"google/gemini-4-carbon",
			{ config: { zdrRequired: true } },
		);
		expect(zdrPatched?.provider).toEqual({
			quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
			data_collection: "deny",
			zdr: true,
		});
	});

	it("watermark-strips pre-unlock encrypted reasoning without stripping post-unlock active tool loops or mutating input (Carbon Catch B & C)", async () => {
		const originalVertexMsg = {
			role: "assistant",
			content: "Checking",
			reasoning_details: [{ type: "reasoning.encrypted", data: "vertex-secret" }],
		};
		const freshAiStudioToolMsg = {
			role: "assistant",
			tool_calls: [{ id: "tc1", type: "function", function: { name: "read", arguments: "{}" } }],
			reasoning_details: [{ type: "reasoning.encrypted", data: "aistudio-fresh" }],
		};
		const msgs = [
			{ role: "user", content: "Turn 1" },
			originalVertexMsg,
			{ role: "user", content: "Turn 2" },
			freshAiStudioToolMsg,
			{ role: "tool", tool_call_id: "tc1", content: "ok" },
		];

		// Watermark=2 strips index 1 (Vertex) while preserving index 3 (post-final-user AI Studio tool loop)
		const stripped = stripOutboundReasoningBeforeWatermark(msgs, 2);
		expect(stripped.strippedCount).toBe(1);
		expect((stripped.messages[1] as Record<string, unknown>).reasoning_details).toBeUndefined();
		expect((stripped.messages[3] as Record<string, unknown>).reasoning_details).toEqual([
			{ type: "reasoning.encrypted", data: "aistudio-fresh" },
		]);
		// Never mutates persisted/caller objects
		expect(originalVertexMsg.reasoning_details).toHaveLength(1);

		// Verify end-to-end passive chunk.provider notice + watermark resolution in extension
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{
								tag: "google-ai-studio",
								provider_name: "Google AI Studio",
								service_tier: null,
								quantization: "unknown",
								max_completion_tokens: 65536,
							},
							{
								tag: "google-ai-studio/flex",
								provider_name: "Google AI Studio",
								service_tier: "flex",
								quantization: "unknown",
								max_completion_tokens: 943718,
							},
							{
								tag: "google-vertex/global",
								provider_name: "Google",
								service_tier: null,
								quantization: "unknown",
								max_completion_tokens: 943718,
							},
						],
					},
				},
				zdr: {
					fetchedAt: Date.now(),
					tagsByModel: { "google/gemini-4-hydrogen": ["google-vertex/global"] },
				},
			},
			cachePath,
		);

		piGearExtension(
			{
				registerFlag() {},
				getFlag() {
					return undefined;
				},
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath: join(dir, "gear-errors.jsonl"), configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);

		const ctx = {
			hasUI: true,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => [] },
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_048_576, percent: 0.1 }),
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		// Turn 1 in normal: orders google-ai-studio, receives chunk.provider="Google" -> honest passive notice
		const req1 = handlers.get("before_provider_request")![0](
			{ payload: { model: "google/gemini-4-hydrogen", messages: [{ role: "user", content: "hi" }] } },
			ctx,
		);
		expect(req1?.provider?.order).toEqual(["google-ai-studio"]);
		expect(extractStreamProvider({ provider: "Google" })).toBe("Google");
		handlers.get("provider_stream_event")![0]({ data: { provider: "Google" } }, ctx);
		expect(notifications.some((n) => n.msg.includes("Served by Google [ZDR]"))).toBe(true);

		// User runs /gear slow strict unlock -> Turn 2 strips Turn 1 Vertex reasoning, keeps Turn 2 AI Studio tool loop
		await commands.get("gear")!("slow strict unlock", ctx);
		const req2 = handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
					messages: [{ role: "user", content: "hi" }, originalVertexMsg, { role: "user", content: "go slow" }],
				},
			},
			ctx,
		);
		expect((req2?.messages?.[1] as Record<string, unknown>).reasoning_details).toBeUndefined();

		const req2Step2 = handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
					messages: [
						{ role: "user", content: "hi" },
						originalVertexMsg,
						{ role: "user", content: "go slow" },
						freshAiStudioToolMsg,
						{ role: "tool", tool_call_id: "tc1", content: "ok" },
					],
				},
			},
			ctx,
		);
		expect((req2Step2?.messages?.[1] as Record<string, unknown>).reasoning_details).toBeUndefined();
		expect((req2Step2?.messages?.[3] as Record<string, unknown>).reasoning_details).toEqual([
			{ type: "reasoning.encrypted", data: "aistudio-fresh" },
		]);
	});

	it("rewrites raw OpenRouter 404 ZDR JSON into a user-friendly message preserving the privacy settings link", async () => {
		const rawError =
			'404: {"message":"0 endpoints out of 1 requested are available matching your guardrail restrictions and data policy. We removed them for the following reasons (an endpoint may have matched multiple reasons):\\nZDR violation (account settings): 1 endpoint excluded; configurable at https://openrouter.ai/settings/privacy","code":404,"metadata":{"input_endpoint_count":1,"ineligibility_reasons":[{"reason":"zdr-violation-by-account","endpoint_count":1,"configure_url":"https://openrouter.ai/settings/privacy"}],"failed_routing_step":"Filter by Guardrails"}}';

		const direct = formatFriendlyOpenRouterError(
			rawError,
			"slow",
			true,
			"google/gemini-4-hydrogen",
			"ABCD2345",
			["google-ai-studio/flex"],
		);
		expect(direct).toContain("Zero Data Retention setting excludes");
		expect(direct).toContain("google-ai-studio/flex");
		expect(direct).toContain("Google ZDR OFF");
		expect(direct).toContain("https://openrouter.ai/settings/privacy");
		expect(direct).toContain("https://openrouter.ai/settings/guardrails");
		expect(direct).toContain('data_collection: "deny"');
		expect(direct).toContain("/slow nostrict · /gear normal");
		expect(direct).toContain("Incident ABCD2345");

		// Verify message_end replaces event.message.errorMessage cleanly without touching ~/.pi
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);

		piGearExtension(
			{
				registerFlag() {},
				getFlag() {
					return undefined;
				},
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath, configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);

		const ctx = {
			hasUI: true,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => [] },
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_048_576, percent: 0.1 }),
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};
		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("slow")!("strict", ctx);
		const res = await handlers.get("message_end")![0](
			{
				type: "message_end",
				message: { role: "assistant", stopReason: "error", errorMessage: rawError },
			},
			ctx,
		);
		expect(res?.message?.errorMessage).toContain("https://openrouter.ai/settings/privacy");
		expect(res?.message?.errorMessage).not.toContain("failed_routing_step");
		expect(readFileSync(errorsPath, "utf8")).toContain("strict_zdr_blocked");
		expect(notifications.some((n) => n.msg.includes("https://openrouter.ai/settings/privacy"))).toBe(true);
	});

	it("explains OpenRouter 400 Filter by Encrypted Payload Endpoint when encrypted reasoning pins an earlier session to google-vertex/global", () => {
		const rawEncryptedPin =
			'400: {"message":"Your request contains encrypted reasoning or compaction content that can only be processed by the provider that created it (google-vertex/global), but your request\'s provider.only preference excludes that provider.","code":400,"metadata":{"pinned_provider_slug":"google-vertex/global","accepting_provider_slugs":"google-vertex/global","excluding_preferences":["request_only"],"failed_routing_step":"Filter by Encrypted Payload Endpoint"}}';

		const friendly = formatFriendlyOpenRouterError(
			rawEncryptedPin,
			"slow",
			true,
			"google/gemini-4-hydrogen",
			"ENCR1234",
			["google-ai-studio/flex"],
		);
		expect(friendly).toContain("encrypted reasoning is bound to google-vertex/global");
		expect(friendly).toContain("pi --gear slow --strict");
		expect(friendly).toContain("/slow nostrict · /gear normal");
		expect(friendly).toContain("Incident ENCR1234");
	});

	it("pins OpenRouter provider.only alongside allow_fallbacks: false in strict mode (fixes X5BWFDEX)", () => {
		// Bug (live incident X5BWFDEX, 2026-12-08): allow_fallbacks:false alone still let OpenRouter
		// fall back from google-ai-studio/flex (excluded by account ZDR) to google-vertex/global (default, 1x).
		// Pinning provider.only to the non-fp4 tier slugs forces OpenRouter to honor strict tier isolation.
		const tags = getTierEndpointTags("slow", [
			{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" },
			{ tag: "deepinfra/fp4/flex", service_tier: "flex", quantization: "fp4" },
			{ tag: "google-vertex/global", service_tier: null, quantization: "unknown" },
		]);
		expect(tags).toEqual(["google-ai-studio/flex"]);

		const patched = applyGearPayloadPatch(
			{ model: "google/gemini-4-hydrogen" },
			"slow",
			"openrouter",
			"google/gemini-4-hydrogen",
			{ strict: true, tierEndpointTags: tags },
		);
		expect(patched?.provider).toEqual({
			quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
			data_collection: "deny",
			allow_fallbacks: false,
			only: ["google-ai-studio/flex"],
		});
	});

	it("catches Gemini Argon -> Carbon modelVersion drift without false positives on date suffixes", () => {
		// Bug: matching .some() on expectedTokens let shared family token "gemini" mask "argon" -> "carbon" reroutes.
		expect(isModelVersionDrift("google/gemini-4-argon", "gemini-4-carbon-001")).toBe(true);
		expect(isModelVersionDrift("google/gemini-4-carbon", "gemini-4-carbon-20261110")).toBe(false);
		expect(isModelVersionDrift("claude-opus-5-5", "claude-opus-5-5-20261021")).toBe(false);
	});

	it("never sends speed: fast to retired Opus 4.6/4.8 or invalid service_tier: priority on Anthropic", () => {
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-4-8")).toBeUndefined();
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-4-6")).toBeUndefined();
		expect(buildPayloadPatch("fast", "anthropic", "claude-sonnet-4-5")).toBeUndefined();
		expect(buildPayloadPatch("slow", "anthropic", "claude-opus-5-5")).toBeUndefined();
		expect(assessStaticGearCapability("fast", "anthropic", "claude-opus-4-8").support).toBe("unsupported");
		expect(assessStaticGearCapability("fast", "anthropic", "claude-sonnet-4-5").support).toBe("unsupported");
		expect(assessStaticGearCapability("fast", "anthropic", "claude-opus-7").support).toBe("unknown");
	});

	it("keeps slow armed across capacity spillover turns and recovers automatically (2026-12-08 live incident)", async () => {
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const flags = new Map<string, boolean | string>();
		const statuses: Array<string | undefined> = [];
		const notifications: Array<{ msg: string; level: string }> = [];

		const piStub = {
			registerFlag(name: string, opts: { default?: boolean | string }) {
				if (opts.default !== undefined) flags.set(name, opts.default);
			},
			getFlag(name: string) {
				return flags.get(name);
			},
			on(name: string, fn: (event: any, ctx: any) => any) {
				const arr = handlers.get(name) ?? [];
				arr.push(fn);
				handlers.set(name, arr);
			},
			registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
				commands.set(name, opts.handler);
			},
			appendEntry() {},
		};

		const dir = makeTempDir();
		const testCachePath = join(dir, "gear-cache.json");
		const testErrorsPath = join(dir, "gear-errors.jsonl");
		const testConfigPath = join(dir, "gear.json");

		piGearExtension(piStub as any, {
			cachePath: testCachePath,
			errorsPath: testErrorsPath,
			configPath: testConfigPath,
			jobsDir: join(dir, "gear-jobs"),
		});

		const ctx = {
			hasUI: true,
			model: {
				provider: "google",
				id: "gemini-4-carbon",
				api: "google-generative-ai",
				baseUrl: "https://generativelanguage.googleapis.com",
				cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 4 },
			},
			sessionManager: { getBranch: () => [] },
			getContextUsage: () => ({ tokens: 200_000, contextWindow: 1_048_576, percent: 19 }),
			ui: {
				setStatus(_id: string, text: string | undefined) {
					statuses.push(text);
				},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("slow")!("", ctx);
		expect(statuses.at(-1)).toBe("⚙︎ gear:slow (-50%)");

		// Turn 1: google-dev uses params.config.serviceTier (not top-level service_tier)
		const req1 = handlers.get("before_provider_request")![0]({ payload: { model: "gemini-4-carbon" } }, ctx);
		expect(req1).toEqual({ model: "gemini-4-carbon", config: { serviceTier: "flex" } });

		handlers.get("provider_stream_event")![0]({ data: { usageMetadata: { serviceTier: "standard" } } }, ctx);
		expect(statuses.at(-1)).toBe("⚠︎ gear:slow · slipped→1× (busy)");
		expect(notifications.at(-1)?.msg).toContain("at capacity on this turn");

		// Turn 2: slow remains armed and still injects config.serviceTier: "flex"
		const req2 = handlers.get("before_provider_request")![0]({ payload: { model: "gemini-4-carbon" } }, ctx);
		expect(req2).toEqual({ model: "gemini-4-carbon", config: { serviceTier: "flex" } });

		// User explicitly activates /gear probe (or alias retry) -> retrying shows truthfully on subsequent slip
		await commands.get("gear")!("probe", ctx);
		handlers.get("provider_stream_event")![0]({ data: { usageMetadata: { serviceTier: "standard" } } }, ctx);
		expect(statuses.at(-1)).toBe("⚠︎ gear:slow · slipped→1× (busy, retrying)");

		// Turn 3: flex clears -> flips back to engaged
		handlers.get("provider_stream_event")![0]({ data: { usageMetadata: { serviceTier: "flex" } } }, ctx);
		expect(statuses.at(-1)).toBe("⚙︎ gear:slow · engaged (flex -50%)");

		// Cache-pool warning triggers on high rebuild cost when shifting to openrouter (crossing pools)
		const origFetch = globalThis.fetch;
		globalThis.fetch = (async (url: string | URL) => {
			if (String(url).includes("/endpoints/zdr")) {
				return new Response(
					JSON.stringify({ data: [{ model_id: "google/gemini-4-argon", tag: "google-ai-studio/priority" }] }),
					{ status: 200 },
				);
			}
			return new Response(
				JSON.stringify({
					data: {
						endpoints: [{ tag: "google-ai-studio/priority", service_tier: "priority", quantization: "unknown" }],
					},
				}),
				{ status: 200 },
			);
		}) as unknown as typeof fetch;
		try {
			ctx.model = {
				provider: "openrouter",
				id: "google/gemini-4-argon",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
				cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 4 },
			};
			await handlers.get("model_select")![0]({ model: ctx.model }, ctx);
			await commands.get("gear")!("fast strict", ctx);
			expect(notifications.some((n) => n.msg.includes("crosses prompt-cache pools"))).toBe(true);

			// Strict overrides spillover loudly + catches modelVersion drift (argon -> carbon)
			handlers.get("provider_stream_event")![0](
				{ data: { modelVersion: "gemini-4-carbon-001", usage: { service_tier: "default" } } },
				ctx,
			);
			expect(notifications.some((n) => n.msg.includes("modelVersion"))).toBe(true);
			expect(notifications.some((n) => n.msg.includes("Strict gear:fast slipped"))).toBe(true);
			expect(existsSync(testErrorsPath)).toBe(true);
			expect(readFileSync(testErrorsPath, "utf8")).toContain("model_drift");
			expect(existsSync(testCachePath)).toBe(true);
		} finally {
			globalThis.fetch = origFetch;
		}
	});

	it("emits RFC-0001 Rev 3 dual-channel pi.events, isolates cacheWarmer/sidecar turns, yields on normal to peers, and integrates pi-fancy-footer & pi-agents", async () => {
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const eventListeners = new Map<string, Array<(data: any) => void>>();
		const emittedEvents: Array<{ channel: string; data: any }> = [];
		const notifications: Array<{ msg: string; level: string }> = [];

		const bus = {
			emit(channel: string, data: any) {
				emittedEvents.push({ channel, data });
				for (const fn of eventListeners.get(channel) ?? []) {
					fn(data);
				}
			},
			on(channel: string, fn: (data: any) => void) {
				const arr = eventListeners.get(channel) ?? [];
				arr.push(fn);
				eventListeners.set(channel, arr);
				return () => {
					const cur = eventListeners.get(channel) ?? [];
					eventListeners.set(
						channel,
						cur.filter((f) => f !== fn),
					);
				};
			},
		};

		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", service_tier: null, quantization: "unknown" },
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown" },
						],
					},
				},
			},
			cachePath,
		);

		piGearExtension(
			{
				events: bus,
				registerFlag() {},
				getFlag() {
					return undefined;
				},
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath: join(dir, "gear-errors.jsonl"), configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);

		const ctx = {
			hasUI: true,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
				cost: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0.15 },
			},
			sessionManager: {
				getBranch: () => [],
				getSessionId: () => "sess-hydrogen-1",
			},
			getContextUsage: () => ({ tokens: 200_000, contextWindow: 1_048_576, percent: 19 }),
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);

		// 1. Peer-yield rule in normal gear: when pi-faster is active, pi-gear yields instead of pinning default
		bus.emit("pi:service-tier:state", {
			protocol: 1,
			source: "pi-faster",
			requestedTier: "priority",
			verification: "unverified",
			timestamp: Date.now(),
		});
		const yielded = await handlers.get("before_provider_request")![0](
			{ payload: { model: "google/gemini-4-hydrogen" } },
			ctx,
		);
		expect(yielded).toBeUndefined();

		// Clear peer and shift into slow unlock -> emits state + cache-pool-shift + unlock(armed) + fancy-footer widget
		bus.emit("pi:service-tier:state", {
			protocol: 1,
			source: "pi-faster",
			requestedTier: "standard",
			verification: "idle",
			timestamp: Date.now(),
		});
		await commands.get("gear")!("slow strict unlock", ctx);
		expect(emittedEvents.some((e) => e.channel === "pi-gear:cache-pool-shift")).toBe(true);
		expect(emittedEvents.some((e) => e.channel === "pi-gear:unlock" && e.data.phase === "armed")).toBe(true);
		expect(
			emittedEvents.some(
				(e) =>
					e.channel === "pi:service-tier:state" &&
					e.data.requestedTier === "flex" &&
					e.data.displayLabel === "slow" &&
					e.data.sessionId === "sess-hydrogen-1",
			),
		).toBe(true);
		expect(
			emittedEvents.some(
				(e) => e.channel === "pi-fancy-footer:widget" && e.data.widget?.id === "pi-gear.telegraph",
			),
		).toBe(true);

		// Query replay & pi-fancy-footer:ready replay
		const prevLen = emittedEvents.length;
		bus.emit("pi:service-tier:query", { protocol: 1, requester: "pi-token-speed" });
		bus.emit("pi-fancy-footer:ready", { protocol: 1 });
		expect(emittedEvents.slice(prevLen).some((e) => e.channel === "pi:service-tier:state")).toBe(true);
		expect(emittedEvents.slice(prevLen).some((e) => e.channel === "pi-fancy-footer:widget")).toBe(true);

		// 2. Background cacheWarmer event (inAgentTurn=false) & sidecar event.model mismatch do NOT pollute Turn 1
		handlers.get("provider_stream_event")![0](
			{ model: "google/gemini-4-hydrogen", data: { service_tier: "default" } },
			ctx,
		);

		// Real Turn 1 starts: detects conflicting service_tier already set by another controller
		await handlers.get("turn_start")![0]({}, ctx);
		const req1 = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
					service_tier: "priority",
					messages: [
						{ role: "user", content: "hi" },
						{ role: "assistant", content: "ok", reasoning_details: [{ type: "reasoning.encrypted", data: "x" }] },
						{ role: "user", content: "slow" },
					],
				},
			},
			ctx,
		);
		expect(req1).toBeDefined();
		expect(notifications.some((n) => n.msg.includes('already set "priority"'))).toBe(true);
		expect(emittedEvents.some((e) => e.channel === "pi-gear:unlock" && e.data.phase === "bound")).toBe(true);

		// Sidecar model ("claude-haiku-4-5") chunk is ignored; real model chunk updates state immediately BEFORE message_end
		handlers.get("provider_stream_event")![0](
			{ model: "claude-haiku-4-5", data: { service_tier: "default" } },
			ctx,
		);
		handlers.get("provider_stream_event")![0](
			{ model: "google/gemini-4-hydrogen", data: { usage: { service_tier: "flex" } } },
			ctx,
		);
		expect(
			emittedEvents.some(
				(e) =>
					e.channel === "pi:service-tier:state" &&
					e.data.verification === "engaged" &&
					e.data.servedTier === "flex",
			),
		).toBe(true);

		await handlers.get("message_end")![0](
			{
				type: "message_end",
				message: {
					role: "assistant",
					stopReason: "stop",
					responseId: "resp_001",
					timestamp: 1796700000123,
					usage: {
						cost: { input: 0.004, output: 0.004, cacheRead: 0.04, cacheWrite: 0, total: 0.024, totalFromProvider: true },
					},
				},
			},
			ctx,
		);
		const turn1 = emittedEvents.find((e) => e.channel === "pi:service-tier:turn")?.data;
		expect(turn1).toMatchObject({
			protocol: 1,
			source: "pi-gear",
			sessionId: "sess-hydrogen-1",
			turnSeq: 1,
			responseId: "resp_001",
			messageTimestamp: 1796700000123,
			requestedTier: "flex",
			servedTier: "flex",
			verification: "engaged",
		});
		expect(turn1.billedMultiplier).toBeCloseTo(0.5, 4);

		// Turn 2 receives NO tier echo -> emits "unverified" (never leaks Turn 1's "engaged")
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("before_provider_request")![0]({ payload: { model: "google/gemini-4-hydrogen" } }, ctx);
		await handlers.get("message_end")![0](
			{ type: "message_end", message: { role: "assistant", stopReason: "stop", timestamp: 1796700000999 } },
			ctx,
		);
		const turns = emittedEvents.filter((e) => e.channel === "pi:service-tier:turn").map((e) => e.data);
		expect(turns[1]?.verification).toBe("unverified");
		expect(turns[1]?.turnSeq).toBe(2);

		// 3. pi-agents:hooks:discover inherits parent gear and patches child request
		let registeredHooks: any;
		bus.emit("pi-agents:hooks:discover", {
			protocol: 1,
			register(h: any) {
				registeredHooks = h;
			},
		});
		expect(registeredHooks?.namespace).toBe("pi-gear");
		const childState = registeredHooks.onAgentCreate({
			parent: { branch: [{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", strict: true } }] },
		});
		expect(childState).toMatchObject({ version: 1, gear: "slow", strict: true });
		const childReq = registeredHooks.onAgentRequest(
			{ state: childState, model: ctx.model },
			{ model: "google/gemini-4-hydrogen" },
		);
		expect(childReq?.service_tier).toBe("flex");

		// 4. session_shutdown cleans up fancy-footer widget
		await handlers.get("session_shutdown")![0]({}, ctx);
		expect(
			emittedEvents.at(-1),
		).toEqual({
			channel: "pi-fancy-footer:widget",
			data: { protocol: 1, type: "remove", id: "pi-gear.telegraph" },
		});
	});
});

describe("ADR-0008 v0.6.0 detached /async spool, teaching bridge, 4 adapters, & pi-gear:batch:* bus", () => {
	function makeEventBus() {
		const listeners = new Map<string, Set<(data: any) => void>>();
		const emitted: Array<{ channel: string; data: any }> = [];
		return {
			emitted,
			on(ch: string, fn: (data: any) => void) {
				const set = listeners.get(ch) ?? new Set();
				set.add(fn);
				listeners.set(ch, set);
				return () => set.delete(fn);
			},
			emit(ch: string, data: any) {
				emitted.push({ channel: ch, data });
				for (const fn of listeners.get(ch) ?? []) fn(data);
			},
		};
	}

	it("abolishes async -> sync flex/deferred streaming fallbacks and serves Mint 5 Strike 149 bridge on /gear async & --gear async", async () => {
		expect(buildPayloadPatch("async", "openrouter", "google/gemini-4-carbon")).toBeUndefined();
		expect(buildPayloadPatch("async", "google-vertex", "gemini-4-carbon", { api: "google-vertex" })).toBeUndefined();
		expect(buildPayloadPatch("async", "openai", "gpt-6.1-sol", { api: "openai-responses" })).toBeUndefined();

		const dir = makeTempDir();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		let gearFlag: string | undefined = "async";

		piGearExtension(
			{
				registerFlag() {},
				getFlag: (name: string) => (name === "gear" ? gearFlag : undefined),
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir: join(dir, "gear-jobs"),
			},
		);

		const ctx = {
			hasUI: true,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => [] },
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		// --gear async never arms a fake sticky mode; shows teaching bridge
		await handlers.get("session_start")![0]({}, ctx);
		expect(notifications.some((n) => n.msg === ASYNC_TEACHING_BRIDGE)).toBe(true);
		const reqFromFlag = await handlers.get("before_provider_request")![0](
			{ payload: { model: "google/gemini-4-hydrogen" } },
			ctx,
		);
		expect(reqFromFlag?.service_tier).toBe("default");

		// /gear async also emits teaching bridge without altering active gear
		notifications.length = 0;
		gearFlag = undefined;
		await commands.get("gear")!("async", ctx);
		expect(notifications.some((n) => n.msg === ASYNC_TEACHING_BRIDGE)).toBe(true);
	});

	it("parses /async commands cleanly and supports full OpenRouter dispatch -> completion -> broadcast once -> /batch collect", async () => {
		expect(parseAsyncCommandArgs("")).toEqual({ action: "list" });
		expect(parseAsyncCommandArgs('"Review ADR-0008 overnight"')).toEqual({
			action: "submit",
			prompt: "Review ADR-0008 overnight",
		});
		expect(parseAsyncCommandArgs("collect bg-12345678 --out out/report.md")).toEqual({
			action: "collect",
			jobId: "bg-12345678",
			outFile: "out/report.md",
		});

		const dir = makeTempDir();
		const jobsDir = join(dir, "gear-jobs");
		const bus = makeEventBus();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		const sentMessages: Array<any> = [];
		const appendedUsages: Array<any> = [];
		let remoteCompleted = false;
		let capturedSubmitBodyOrder: string[] = [];
		let capturedSubmitPayload: any;

		const mockFetch = (async (url: string | URL, init?: RequestInit) => {
			const u = String(url);
			if (u.endsWith("/api/v1/batches") && init?.method === "POST") {
				const rawBody = String(init.body);
				capturedSubmitBodyOrder = [...rawBody.matchAll(/"([a-z_]+)":/g)].map((m) => m[1]!);
				capturedSubmitPayload = JSON.parse(rawBody);
				return new Response(
					JSON.stringify({ id: "batch-or-999", status: "validating" }),
					{ status: 202, headers: { "Content-Type": "application/json" } },
				);
			}
			if (u.endsWith("/api/v1/batches/batch-or-999")) {
				if (!remoteCompleted) {
					return new Response(
						JSON.stringify({ id: "batch-or-999", status: "in_progress", request_counts: { total: 1, completed: 0, failed: 0 } }),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					);
				}
				return new Response(
					JSON.stringify({
						id: "batch-or-999",
						status: "completed",
						request_counts: { total: 1, completed: 1, failed: 0 },
						usage: { cost: 0.0042 },
						results: [
							{
								custom_id: "prompt-1",
								response: {
									status_code: 200,
									body: {
										choices: [{ message: { content: "Diaeresis holds across all 4 gears." } }],
										usage: { prompt_tokens: 120, completion_tokens: 45, cost: 0.0042 },
									},
								},
								error: null,
							},
						],
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			return new Response("not found", { status: 404 });
		}) as typeof fetch;

		piGearExtension(
			{
				events: bus,
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
				sendMessage(msg: any) {
					sentMessages.push(msg);
				},
				appendUsage(rec: any) {
					appendedUsages.push(rec);
				},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir,
				fetchImpl: mockFetch,
			},
		);

		const ctx = {
			hasUI: true,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
				cost: { input: 1.5, output: 7.5 },
			},
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "sk-or-test" }),
			},
			sessionManager: {
				getBranch: () => [],
				getSessionId: () => "sess-pinion-w2",
			},
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("async")!('"Verify diaeresis"', ctx);

		// OpenRouter streaming key order + /api/v1/batches key allowlist (no provider.quantizations or data_collection) + 16k pre-auth cap
		expect(capturedSubmitPayload.model).toBe("google/gemini-4-hydrogen");
		expect(capturedSubmitPayload.provider).toBeUndefined();
		expect(capturedSubmitPayload.requests[0].body.max_tokens).toBe(16384);
		expect(capturedSubmitBodyOrder.indexOf("endpoint")).toBeLessThan(capturedSubmitBodyOrder.indexOf("requests"));
		expect(capturedSubmitBodyOrder.indexOf("model")).toBeLessThan(capturedSubmitBodyOrder.indexOf("requests"));

		const dispatchMsg = notifications.find((n) => n.msg.includes("Dispatched bg-"))?.msg ?? "";
		const jobId = dispatchMsg.match(/bg-[0-9a-f]{8}/)?.[0]!;
		expect(jobId).toBeTruthy();
		expect(dispatchMsg).toContain("batch -50%");
		expect(dispatchMsg).toContain("cold-cache");
		expect(statSync(join(jobsDir, `${jobId}.json`)).mode & 0o777).toBe(0o600);

		// While running -> not completed yet
		await commands.get("async")!(`status ${jobId}`, ctx);
		expect(bus.emitted.filter((e) => e.channel === BATCH_COMPLETED_EVENT)).toHaveLength(0);

		// Flip remote to completed -> status observes, persists outputs immediately, & fires pi-gear:batch:completed ONCE
		remoteCompleted = true;
		await commands.get("async")!(`status ${jobId}`, ctx);
		await commands.get("async")!(`status ${jobId}`, ctx);
		const completedEvents = bus.emitted.filter((e) => e.channel === BATCH_COMPLETED_EVENT);
		expect(completedEvents).toHaveLength(1);
		expect(completedEvents[0]!.data).toMatchObject({
			protocol: 1,
			jobId,
			providerJobId: "batch-or-999",
			wireMechanism: "batch",
			succeededCount: 1,
			failedCount: 0,
		});
		expect(readGearJob(jobsDir, jobId)?.items?.[0]).toMatchObject({
			customId: "prompt-1",
			ok: true,
			text: "Diaeresis holds across all 4 gears.",
		});

		// /batch alias collects into session CustomMessage + pi.appendUsage AND --out writes Markdown
		await commands.get("batch")!(`collect ${jobId}`, ctx);
		expect(sentMessages).toHaveLength(1);
		expect(sentMessages[0].customType).toBe("pi-gear-async-result");
		expect(sentMessages[0].content).toContain("☾ async · engaged (batch -50%)");
		expect(sentMessages[0].content).toContain("Diaeresis holds across all 4 gears.");
		expect(appendedUsages).toHaveLength(1);
		expect(appendedUsages[0]).toMatchObject({ kind: "pi_gear_async", provider: "openrouter" });

		const mdOut = join(dir, "out/result.md");
		await commands.get("batch")!(`collect ${jobId} --out ${mdOut}`, ctx);
		expect(readFileSync(mdOut, "utf8")).toContain("Diaeresis holds across all 4 gears.");
	});

	it("blocks OpenRouter Batch on zdrRequired, flags pre-ZDR stragglers, dedupes idempotencyKey, enforces cross-process collect, and blocks tool_call tampering", async () => {
		const dir = makeTempDir();
		const jobsDir = join(dir, "gear-jobs");
		const configPath = join(dir, "gear.json");
		const bus1 = makeEventBus();
		const handlers1 = new Map<string, Array<(event: any, ctx: any) => any>>();
		let submitCount = 0;

		const mockFetch = (async () => {
			submitCount += 1;
			return new Response(
				JSON.stringify({
					id: `batch-idem-${submitCount}`,
					status: "completed",
					request_counts: { total: 1, completed: 1, failed: 0 },
					results: [
						{
							custom_id: "tc_1",
							response: { status_code: 200, body: { choices: [{ message: { content: "LGTM" } }] } },
							error: null,
						},
					],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}) as typeof fetch;

		writeFileSync(configPath, JSON.stringify({ zdrRequired: false }));
		piGearExtension(
			{
				events: bus1,
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers1.get(name) ?? [];
					arr.push(fn);
					handlers1.set(name, arr);
				},
				registerCommand() {},
				appendEntry() {},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath,
				jobsDir,
				fetchImpl: mockFetch,
			},
		);

		const ctx = {
			hasUI: false,
			cwd: dir,
			model: { provider: "openrouter", id: "google/gemini-4-carbon", api: "openai-completions" },
			modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "sk-or-test" }) },
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-tribune-1" },
		};
		await handlers1.get("session_start")![0]({}, ctx);

		// 1. capabilities channel
		let caps: any;
		bus1.emit(BATCH_CAPABILITIES_EVENT, { protocol: 1, reply: (c: any) => (caps = c) });
		expect(caps.protocols).toEqual([1]);
		expect(caps.surfaces).toContain("openrouter");
		expect(caps.surfaces).toContain("anthropic-direct");
		expect(caps.surfaces).toContain("openai-direct");
		expect(caps.surfaces).toContain("google-dev");

		// 2. idempotencyKey prevents crash-resubmit double billing
		const submit1 = await new Promise<any>((resolve) =>
			bus1.emit(BATCH_SUBMIT_EVENT, {
				protocol: 1,
				consumer: "pi-tribune",
				idempotencyKey: "tribune:case-42",
				modelRef: "openrouter/google/gemini-4-carbon",
				items: [{ customId: "tc_1", userMessage: "Audit diff" }],
				reply: resolve,
			}),
		);
		const submit2 = await new Promise<any>((resolve) =>
			bus1.emit(BATCH_SUBMIT_EVENT, {
				protocol: 1,
				consumer: "pi-tribune",
				idempotencyKey: "tribune:case-42",
				modelRef: "openrouter/google/gemini-4-carbon",
				items: [{ customId: "tc_1", userMessage: "Audit diff" }],
				reply: resolve,
			}),
		);
		expect(submit1.ok).toBe(true);
		expect(submit2).toMatchObject({ ok: true, deduped: true, jobId: submit1.jobId });
		expect(submitCount).toBe(1);

		// 3. Flip ZDR on -> new OpenRouter batch blocked AND existing job flagged as preZdrStraggler
		writeFileSync(configPath, JSON.stringify({ zdrRequired: true }));
		const zdrBlocked = await new Promise<any>((resolve) =>
			bus1.emit(BATCH_SUBMIT_EVENT, {
				protocol: 1,
				consumer: "pi-tribune",
				modelRef: "openrouter/google/gemini-4-carbon",
				items: [{ customId: "tc_2", userMessage: "Should block" }],
				reply: resolve,
			}),
		);
		expect(zdrBlocked).toMatchObject({ ok: false, code: "zdr_blocked" });

		const statusRes = await new Promise<any>((resolve) =>
			bus1.emit(BATCH_STATUS_EVENT, { protocol: 1, consumer: "pi-tribune", reply: resolve }),
		);
		expect(statusRes.ok).toBe(true);
		expect(statusRes.jobs[0].preZdrStraggler).toBe(true);

		// 4. tool_call self-protection blocks Worker mutation/shell access to gear-jobs/**
		const toolCall = handlers1.get("tool_call")![0];
		expect(await toolCall({ toolName: "write", input: { path: join(jobsDir, `${submit1.jobId}.json`) } }, ctx)).toMatchObject({
			block: true,
		});
		expect(await toolCall({ toolName: "bash", input: { command: `rm -rf ${jobsDir}` } }, ctx)).toMatchObject({
			block: true,
		});
		expect(await toolCall({ toolName: "write", input: { path: join(dir, "src/app.ts") } }, ctx)).toBeUndefined();

		// 5. Cross-process pull-only collect from a SECOND fresh extension instance
		const bus2 = makeEventBus();
		const handlers2 = new Map<string, Array<(event: any, ctx: any) => any>>();
		piGearExtension(
			{
				events: bus2,
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers2.get(name) ?? [];
					arr.push(fn);
					handlers2.set(name, arr);
				},
				registerCommand() {},
				appendEntry() {},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath,
				jobsDir,
				fetchImpl: mockFetch,
			},
		);
		await handlers2.get("session_start")![0]({}, { ...ctx, sessionManager: { getBranch: () => [], getSessionId: () => "sess-fresh-2" } });
		const collected = await new Promise<any>((resolve) =>
			bus2.emit(BATCH_COLLECT_EVENT, {
				protocol: 1,
				consumer: "pi-tribune",
				jobId: submit1.jobId,
				reply: resolve,
			}),
		);
		expect(collected).toMatchObject({
			ok: true,
			status: "completed",
			originSessionId: "sess-tribune-1",
			items: [{ customId: "tc_1", ok: true, text: "LGTM" }],
		});
	});

	it("wires Anthropic, OpenAI (gpt-6.2-*), and Google Gemini Dev primary-source Batch REST adapters cleanly", async () => {
		// Anthropic custom_id sanitization & JSONL results
		let anthCaptured: any;
		const anthFetch = (async (url: string | URL, init?: RequestInit) => {
			const u = String(url);
			if (u.endsWith("/v1/messages/batches") && init?.method === "POST") {
				anthCaptured = { headers: init.headers, body: JSON.parse(String(init.body)) };
				return new Response(JSON.stringify({ id: "msgbatch_01", processing_status: "in_progress" }), { status: 200 });
			}
			if (u.endsWith("/v1/messages/batches/msgbatch_01")) {
				return new Response(
					JSON.stringify({
						id: "msgbatch_01",
						processing_status: "ended",
						results_url: "https://api.anthropic.com/v1/messages/batches/msgbatch_01/results",
					}),
					{ status: 200 },
				);
			}
			if (u.endsWith("/v1/messages/batches/msgbatch_01/results")) {
				const wireId = anthCaptured.body.requests[0].custom_id;
				const line = JSON.stringify({
					custom_id: wireId,
					result: { type: "succeeded", message: { content: [{ type: "text", text: "Anth OK" }], usage: { input_tokens: 10, output_tokens: 5 } } },
				});
				return new Response(line + "\n", { status: 200 });
			}
			return new Response("", { status: 404 });
		}) as typeof fetch;

		const anthSub = await submitProviderBatch({
			surface: "anthropic-direct",
			modelId: "claude-opus-5-5",
			items: [{ customId: "call:with/slashes", userMessage: "Hello" }],
			auth: { apiKey: "sk-ant-test" },
			blockHumanReview: true,
			quantizations: [],
			consumer: "pi-tribune",
			fetchFn: anthFetch,
		});
		expect(anthSub.ok).toBe(true);
		if (!anthSub.ok) throw new Error("expected ok");
		expect(anthCaptured.body.requests[0].custom_id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
		const anthPoll = await pollProviderBatch({
			surface: "anthropic-direct",
			providerJobId: anthSub.providerJobId,
			customIdMap: anthSub.customIdMap,
			auth: { apiKey: "sk-ant-test" },
			fetchFn: anthFetch,
		});
		expect(anthPoll).toMatchObject({
			ok: true,
			status: "completed",
			items: [{ customId: "call:with/slashes", ok: true, text: "Anth OK", usage: { input: 10, output: 5 } }],
		});

		// OpenAI multipart upload + /v1/batches + output_file_id + error_file_id
		const oaiFetch = (async (url: string | URL, init?: RequestInit) => {
			const u = String(url);
			if (u.endsWith("/v1/files") && init?.method === "POST") {
				return new Response(JSON.stringify({ id: "file-in-1" }), { status: 200 });
			}
			if (u.endsWith("/v1/batches") && init?.method === "POST") {
				return new Response(JSON.stringify({ id: "batch_oai_1", status: "validating" }), { status: 200 });
			}
			if (u.endsWith("/v1/batches/batch_oai_1")) {
				return new Response(
					JSON.stringify({ id: "batch_oai_1", status: "completed", output_file_id: "file-out-1", error_file_id: "file-err-1" }),
					{ status: 200 },
				);
			}
			if (u.endsWith("/v1/files/file-out-1/content")) {
				return new Response(
					JSON.stringify({
						custom_id: "c1",
						response: { status_code: 200, body: { choices: [{ message: { content: "OAI OK" } }], usage: { prompt_tokens: 8, completion_tokens: 3 } } },
						error: null,
					}) + "\n",
					{ status: 200 },
				);
			}
			if (u.endsWith("/v1/files/file-err-1/content")) {
				return new Response(
					JSON.stringify({
						custom_id: "c2",
						response: null,
						error: { type: "batch_expired", message: "timed out" },
					}) + "\n",
					{ status: 200 },
				);
			}
			return new Response("", { status: 404 });
		}) as typeof fetch;

		const oaiSub = await submitProviderBatch({
			surface: "openai-direct",
			modelId: "gpt-6.2-sol",
			items: [
				{ customId: "c1", userMessage: "One" },
				{ customId: "c2", userMessage: "Two" },
			],
			auth: { apiKey: "sk-oai-test" },
			blockHumanReview: true,
			quantizations: [],
			consumer: "pi-tribune",
			fetchFn: oaiFetch,
		});
		expect(oaiSub.ok).toBe(true);
		const oaiPoll = await pollProviderBatch({
			surface: "openai-direct",
			providerJobId: (oaiSub as any).providerJobId,
			auth: { apiKey: "sk-oai-test" },
			fetchFn: oaiFetch,
		});
		expect(oaiPoll).toMatchObject({
			ok: true,
			status: "completed",
			items: [
				{ customId: "c1", ok: true, text: "OAI OK" },
				{ customId: "c2", ok: false, code: "batch_expired", reason: "timed out" },
			],
		});

		// Google Gemini Dev batchGenerateContent + inlinedResponses + cancel
		const gemFetch = (async (url: string | URL) => {
			const u = String(url);
			if (u.includes(":batchGenerateContent")) {
				return new Response(JSON.stringify({ name: "batches/gem-1", metadata: { state: "BATCH_STATE_PENDING" } }), { status: 200 });
			}
			if (u.endsWith("/batches/gem-1")) {
				return new Response(
					JSON.stringify({
						done: true,
						metadata: { state: "BATCH_STATE_SUCCEEDED" },
						response: {
							inlinedResponses: {
								inlinedResponses: [
									{
										metadata: { key: "g1" },
										response: {
											candidates: [{ content: { parts: [{ text: "Gemini OK" }] } }],
											usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 4 },
										},
									},
								],
							},
						},
					}),
					{ status: 200 },
				);
			}
			if (u.endsWith("/batches/gem-1:cancel")) {
				return new Response("{}", { status: 200 });
			}
			return new Response("", { status: 404 });
		}) as typeof fetch;

		const gemSub = await submitProviderBatch({
			surface: "google-dev",
			modelId: "gemini-4-hydrogen",
			items: [{ customId: "g1", userMessage: "Hi" }],
			auth: { apiKey: "AIza-test" },
			blockHumanReview: true,
			quantizations: [],
			consumer: "pi-gear-cli",
			fetchFn: gemFetch,
		});
		expect(gemSub.ok).toBe(true);
		const gemPoll = await pollProviderBatch({
			surface: "google-dev",
			providerJobId: (gemSub as any).providerJobId,
			inputCustomIds: ["g1"],
			auth: { apiKey: "AIza-test" },
			fetchFn: gemFetch,
		});
		expect(gemPoll).toMatchObject({
			ok: true,
			status: "completed",
			items: [{ customId: "g1", ok: true, text: "Gemini OK", usage: { input: 15, output: 4 } }],
		});
		expect(await cancelProviderBatch({ surface: "google-dev", providerJobId: "batches/gem-1", auth: { apiKey: "AIza-test" }, fetchFn: gemFetch })).toEqual({ ok: true });
	});

	it("surfaces session_start doorbell for uncollected completed jobs and >28d expiry warning once", async () => {
		const dir = makeTempDir();
		const jobsDir = join(dir, "gear-jobs");
		const notifications: Array<{ msg: string; level: string }> = [];
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();

		writeGearJob(jobsDir, {
			version: 1,
			jobId: "bg-old12345",
			providerJobId: "batch-old",
			consumer: "pi-gear-cli",
			cwd: dir,
			modelRef: "anthropic/claude-opus-5-5",
			provider: "anthropic",
			modelId: "claude-opus-5-5",
			surface: "anthropic-direct",
			wireMechanism: "batch",
			status: "completed",
			zdrAtSubmit: true,
			itemCount: 1,
			submittedAt: Date.now() - 29 * 24 * 60 * 60 * 1000,
			completedAt: Date.now() - 28 * 24 * 60 * 60 * 1000,
			items: [{ customId: "prompt-1", ok: true, text: "Done" }],
		});

		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand() {},
				appendEntry() {},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir,
			},
		);

		const ctx = {
			hasUI: true,
			cwd: dir,
			model: { provider: "anthropic", id: "claude-opus-5-5", api: "anthropic-messages" },
			sessionManager: { getBranch: () => [] },
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		expect(notifications.some((n) => n.msg.includes("bg-old12345") && n.msg.includes("/async collect"))).toBe(true);
		expect(notifications.filter((n) => n.msg.includes(">28 days old"))).toHaveLength(1);

		// Second startup does not repeat the >28d expiry warning
		notifications.length = 0;
		await handlers.get("session_start")![0]({}, ctx);
		expect(notifications.filter((n) => n.msg.includes(">28 days old"))).toHaveLength(0);
	});

	it("Regression (Graphite 4 0156 catches): uses provider.only when fp4 exists on /api/v1/batches, closes symlink-ancestor bypasses, blocks --out & powershell, and prints in headless pi -p", async () => {
		const dir = makeTempDir();
		const jobsDir = join(dir, "gear-jobs");
		const cachePath = join(dir, "gear-cache.json");
		const bus = makeEventBus();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		let lastBody: any;

		// 1. Seed cache with one fp4 endpoint and one bf16 endpoint -> OpenRouter batch should emit ONLY provider: { only: ["deepinfra/bf16"] }
		writeGearCache(
			{
				version: 1,
				models: {
					"openai/gpt-oss-120b": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "parasail/fp4", quantization: "fp4", max_completion_tokens: 32768 },
							{ tag: "deepinfra/bf16", quantization: "bf16", max_completion_tokens: 8192 },
						],
					},
					"vendor/fp4-only": {
						fetchedAt: Date.now(),
						endpoints: [{ tag: "parasail/fp4", quantization: "fp4" }],
					},
				},
			},
			cachePath,
		);

		const mockFetch = (async (_url: string | URL, init?: RequestInit) => {
			lastBody = JSON.parse(String(init?.body ?? "{}"));
			return new Response(JSON.stringify({ id: "batch-fp4-guarded", status: "validating" }), { status: 202 });
		}) as typeof fetch;

		piGearExtension(
			{
				events: bus,
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{
				cachePath,
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir,
				fetchImpl: mockFetch,
			},
		);

		const ctxHeadless = {
			hasUI: false,
			cwd: dir,
			model: { provider: "openrouter", id: "openai/gpt-oss-120b", api: "openai-completions" },
			modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "sk-or-test" }) },
			sessionManager: { getBranch: () => [] },
		};
		await handlers.get("session_start")![0]({}, ctxHeadless);

		const okRes = await new Promise<any>((resolve) =>
			bus.emit(BATCH_SUBMIT_EVENT, {
				protocol: 1,
				consumer: "pi-tribune",
				modelRef: "openrouter/openai/gpt-oss-120b",
				items: [{ customId: "r1", userMessage: "Hi" }],
				reply: resolve,
			}),
		);
		expect(okRes.ok).toBe(true);
		expect(lastBody.provider).toEqual({ only: ["deepinfra/bf16"] });
		expect(lastBody.provider.quantizations).toBeUndefined();
		expect(lastBody.provider.data_collection).toBeUndefined();
		expect(lastBody.requests[0].body.max_tokens).toBe(8192);

		// 100% fp4 model is refused upfront
		const fp4Blocked = await new Promise<any>((resolve) =>
			bus.emit(BATCH_SUBMIT_EVENT, {
				protocol: 1,
				consumer: "pi-tribune",
				modelRef: "openrouter/vendor/fp4-only",
				items: [{ customId: "r2", userMessage: "Hi" }],
				reply: resolve,
			}),
		);
		expect(fp4Blocked).toMatchObject({ ok: false, code: "unsupported_surface" });

		// 2. Ancestor symlink bypass + powershell + --out inside gear-jobs
		mkdirSync(jobsDir, { recursive: true });
		const symlinkAlias = join(dir, "alias-jobs");
		symlinkSync(jobsDir, symlinkAlias);
		const toolCall = handlers.get("tool_call")![0];
		expect(
			await toolCall({ toolName: "write", input: { path: join(symlinkAlias, "nested/nonexistent/bg-evil.json") } }, ctxHeadless),
		).toMatchObject({ block: true });
		expect(
			await toolCall({ toolName: "powershell", input: { command: "Remove-Item $HOME/.pi/agent/gear-jobs" } }, ctxHeadless),
		).toMatchObject({ block: true });

		writeGearJob(jobsDir, {
			version: 1,
			jobId: "bg-collect1",
			providerJobId: "b-1",
			consumer: "pi-gear-cli",
			cwd: dir,
			modelRef: "openrouter/openai/gpt-oss-120b",
			provider: "openrouter",
			modelId: "openai/gpt-oss-120b",
			surface: "openrouter",
			wireMechanism: "batch",
			status: "completed",
			zdrAtSubmit: false,
			itemCount: 1,
			submittedAt: Date.now(),
			items: [{ customId: "prompt-1", ok: true, text: "Safe" }],
		});

		// 3. Headless pi -p stdout output for /gear async, /async status, and refused --out inside gear-jobs
		const logs: string[] = [];
		const origLog = console.log;
		console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
		try {
			await commands.get("gear")!("async", ctxHeadless);
			await commands.get("async")!("status", ctxHeadless);
			await commands.get("async")!(`collect bg-collect1 --out ${join(symlinkAlias, "out.md")}`, ctxHeadless);
		} finally {
			console.log = origLog;
		}
		expect(logs.some((l) => l === ASYNC_TEACHING_BRIDGE)).toBe(true);
		expect(logs.some((l) => l.includes("bg-collect1"))).toBe(true);
		expect(logs.some((l) => l.includes("Refusing --out inside protected gear-jobs"))).toBe(true);
		expect(existsSync(join(jobsDir, "out.md"))).toBe(false);
	});

	it("Regression (workprint 2026-12-15 429 catch): disambiguates upstream model rate limits from gear:slow and avoids futile /gear normal & /gear probe advice", async () => {
		const rawUpstream429 =
			'429: {"message":"Provider returned error","code":429,"metadata":{"raw":"google/gemini-4-carbon is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok","provider_name":"Google AI Studio","is_byok":false,"provider_error_code":"429","limit_source":"upstream_provider_shared_pool","remedy_hint":"Retry shortly..."}}';

		// Non-strict gear:slow: 429 is an upstream model/shared-pool rate limit, NEVER blamed on gear:slow
		const friendlyNonStrict = formatFriendlyOpenRouterError(
			rawUpstream429,
			"slow",
			false,
			"google/gemini-4-carbon",
			"DEAAIBLN",
		);
		expect(friendlyNonStrict).toContain("Upstream rate limit (429) on google/gemini-4-carbon (Google AI Studio · shared pool)");
		expect(friendlyNonStrict).toContain("NOT caused by gear:slow");
		expect(friendlyNonStrict).toContain("temporarily rate-limited upstream");
		expect(friendlyNonStrict).toContain("Shifting to /gear normal hits the same upstream limit and forfeits your 50% discount");
		expect(friendlyNonStrict).not.toContain("/gear probe");
		expect(friendlyNonStrict).not.toContain("gear:slow blocked");

		// Strict capacity 429 without shared-pool model outage suggests /slow nostrict instead of /gear probe
		const strictTier429 = '429: {"message":"Flex capacity exhausted","code":429}';
		const friendlyStrict = formatFriendlyOpenRouterError(
			strictTier429,
			"slow",
			true,
			"google/gemini-4-carbon",
			"CAPA1234",
		);
		expect(friendlyStrict).toContain("gear:slow [strict] capacity unavailable (429)");
		expect(friendlyStrict).toContain("/slow nostrict");
		expect(friendlyStrict).not.toContain("/gear probe");

		// End-to-end message_end logs kind: "upstream_rate_limited" (not "strict_capacity_blocked")
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-carbon": {
						fetchedAt: Date.now(),
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);
		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath, configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);
		const ctx = {
			hasUI: true,
			model: { provider: "openrouter", id: "google/gemini-4-carbon", api: "openai-completions" },
			sessionManager: { getBranch: () => [] },
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_048_576, percent: 0.1 }),
			ui: { setStatus() {}, notify() {} },
		};
		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("slow")!("", ctx);
		const res = await handlers.get("message_end")![0](
			{ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: rawUpstream429 } },
			ctx,
		);
		expect(res?.message?.errorMessage).toContain("NOT caused by gear:slow");
		expect(readFileSync(errorsPath, "utf8")).toContain("upstream_rate_limited");
		expect(readFileSync(errorsPath, "utf8")).not.toContain("strict_capacity_blocked");

		// Google Dev OAuth (e.g. Google AI Ultra / Code Assist OAuth) is also guarded upfront
		expect(
			assessStaticGearCapability("slow", "google", "gemini-4-carbon", {
				api: "google-generative-ai",
				isUsingOAuth: true,
			}).support,
		).toBe("unsupported");
	});

	it("Regression (Graphite 4 0550 v0.6.1 catches): blocks OAuth ChatGPT flex upfront, auto-disengages universal 400 Unsupported service_tier, and respects PI_GEAR precedence", async () => {
		// 1. Static OAuth vs API key check on openai/gpt-6-astra & gpt-6.1-sol
		const oauthBlocked = assessStaticGearCapability("slow", "openai", "gpt-6-astra", {
			api: "openai-responses",
			isUsingOAuth: true,
		});
		expect(oauthBlocked.support).toBe("unsupported");
		expect(oauthBlocked.reason).toContain("ChatGPT subscription sign-in (OAuth)");
		expect(
			buildPayloadPatch("slow", "openai", "gpt-6-astra", { api: "openai-responses", isUsingOAuth: true }),
		).toBeUndefined();
		expect(
			assessStaticGearCapability("fast", "openai", "gpt-6-astra", {
				api: "openai-responses",
				isUsingOAuth: true,
			}).support,
		).toBe("unsupported");
		expect(
			assessStaticGearCapability("ultrafast", "openai", "gpt-6.2-astra", {
				api: "openai-responses",
				isUsingOAuth: true,
			}).support,
		).toBe("unsupported");

		// OpenAI Responses SSE non-terminal "auto" placeholders are ignored until response.completed
		expect(
			extractServedTier({ type: "response.created", response: { status: "in_progress", service_tier: "auto" } }),
		).toBeUndefined();
		expect(
			extractServedTier({ type: "response.in_progress", response: { status: "in_progress", service_tier: "auto" } }),
		).toBeUndefined();
		expect(
			extractServedTier({ type: "response.completed", response: { status: "completed", service_tier: "priority" } }),
		).toBe("priority");

		// /gear probe is only suggested on probe-capable surfaces (openrouter, google-dev)
		expect(buildSpilloverToastMessage("openai", "gpt-6-astra", "fast", "auto")).not.toContain("/gear probe");
		expect(buildSpilloverToastMessage("openrouter", "google/gemini-4-carbon", "slow", "default")).toContain(
			"/gear probe",
		);
		expect(buildSpilloverToastMessage("google", "gemini-4-carbon", "slow", "standard")).toContain("/gear probe");

		const apiKeyAllowed = assessStaticGearCapability("slow", "openai", "gpt-6-astra", {
			api: "openai-responses",
			isUsingOAuth: false,
		});
		expect(apiKeyAllowed.support).toBe("supported");
		expect(apiKeyAllowed.matchedRule?.priceMultiplier).toBe(0.5);
		expect(
			buildPayloadPatch("slow", "openai", "gpt-6.1-sol", { api: "openai-responses", isUsingOAuth: false }),
		).toEqual({ service_tier: "flex" });

		// 2. Live extension: OAuth /slow refuses upfront before sending a failing turn
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const bus = makeEventBus();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const appendedEntries: Array<any> = [];
		const notifications: Array<{ msg: string; level: string }> = [];
		let branchEntries: Array<any> = [];
		let gearFlag: string | undefined;

		piGearExtension(
			{
				events: bus,
				registerFlag() {},
				getFlag: (n: string) => (n === "gear" ? gearFlag : undefined),
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				appendEntry(customType: string, data: any) {
					appendedEntries.push({ type: "custom", customType, data });
				},
			} as any,
			{
				cachePath,
				errorsPath,
				configPath: join(dir, "gear.json"),
				jobsDir: join(dir, "gear-jobs"),
			},
		);

		let usingOAuth = true;
		const openaiCtx = {
			hasUI: true,
			cwd: dir,
			model: { provider: "openai", id: "gpt-6-astra", api: "openai-responses" },
			modelRegistry: { isUsingOAuth: () => usingOAuth },
			sessionManager: { getBranch: () => branchEntries },
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_000_000, percent: 0.1 }),
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, openaiCtx);
		await commands.get("slow")!("", openaiCtx);
		expect(notifications.some((n) => n.msg.includes("ChatGPT subscription sign-in (OAuth)"))).toBe(true);
		await commands.get("fast")!("", openaiCtx);
		expect(notifications.some((n) => n.msg.includes("managed 'auto' plan scheduler"))).toBe(true);
		expect(
			await handlers.get("before_provider_request")![0]({ payload: { model: "gpt-6-astra" } }, openaiCtx),
		).toBeUndefined();

		// Persisted branch gear:fast on an OAuth session auto-heals to gear:normal on session_start /reload
		branchEntries = [{ type: "custom", customType: "pi-gear.state", data: { gear: "fast", strict: false } }];
		appendedEntries.length = 0;
		notifications.length = 0;
		await handlers.get("session_start")![0]({}, openaiCtx);
		expect(appendedEntries.at(-1)?.data).toMatchObject({ gear: "normal", strict: false });
		expect(notifications.some((n) => n.msg.includes("managed 'auto' plan scheduler"))).toBe(true);
		branchEntries = [];

		// 3. Universal non-OpenRouter 400 "Unsupported service_tier: flex" auto-disengages, caches negative verdict, emits changed events, & rewrites error
		usingOAuth = false;
		notifications.length = 0;
		bus.emitted.length = 0;
		await commands.get("slow")!("", openaiCtx);
		expect(
			await handlers.get("before_provider_request")![0]({ payload: { model: "gpt-6-astra" } }, openaiCtx),
		).toMatchObject({ service_tier: "flex" });

		const raw400 = 'OpenAI API error (400): 400 {"detail":"Unsupported service_tier: flex"}';
		expect(isUnsupportedServiceTierError(raw400)).toBe(true);
		const msgEndRes = await handlers.get("message_end")![0](
			{ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: raw400 } },
			openaiCtx,
		);
		expect(msgEndRes?.message?.errorMessage).toContain("shifted automatically to gear:normal (1×)");
		expect(appendedEntries.at(-1)?.data).toMatchObject({ gear: "normal", strict: false });
		expect(bus.emitted.some((e) => e.channel === "pi:service-tier:changed")).toBe(false);
		expect(bus.emitted.some((e) => e.channel === "pi-gear:changed" && e.data.previousGear === "slow")).toBe(true);
		expect(readFileSync(errorsPath, "utf8")).toContain("unsupported_service_tier_rejected");
		expect(readGearCache(cachePath).rejectedGears?.["openai-direct:gpt-6-astra:slow:key"]).toBeDefined();

		// Immediate retry sends NO service_tier, and subsequent /slow refuses from negative cache
		expect(
			await handlers.get("before_provider_request")![0]({ payload: { model: "gpt-6-astra" } }, openaiCtx),
		).toBeUndefined();
		notifications.length = 0;
		await commands.get("slow")!("", openaiCtx);
		expect(notifications.some((n) => n.msg.includes("does not support gear:slow"))).toBe(true);

		// 4. PI_GEAR env fallback precedence: restored branch > --gear > PI_GEAR > normal
		const prevPiGear = process.env.PI_GEAR;
		const cleanModelCtx = {
			...openaiCtx,
			model: { provider: "openai", id: "gpt-6.1-sol", api: "openai-responses" },
		};
		try {
			process.env.PI_GEAR = "slow";
			gearFlag = undefined;
			branchEntries = [];
			await handlers.get("session_start")![0]({}, cleanModelCtx);
			expect(
				await handlers.get("before_provider_request")![0]({ payload: { model: "gpt-6.1-sol" } }, cleanModelCtx),
			).toMatchObject({ service_tier: "flex" });

			// --gear overrides PI_GEAR
			gearFlag = "fast";
			await handlers.get("session_start")![0]({}, cleanModelCtx);
			expect(
				await handlers.get("before_provider_request")![0]({ payload: { model: "gpt-6.1-sol" } }, cleanModelCtx),
			).toMatchObject({ service_tier: "priority" });

			// persisted branch entry overrides both --gear and PI_GEAR
			branchEntries = [{ type: "custom", customType: "pi-gear.state", data: { gear: "normal" } }];
			await handlers.get("session_start")![0]({}, cleanModelCtx);
			expect(
				await handlers.get("before_provider_request")![0]({ payload: { model: "gpt-6.1-sol" } }, cleanModelCtx),
			).toBeUndefined();
		} finally {
			if (prevPiGear === undefined) delete process.env.PI_GEAR;
			else process.env.PI_GEAR = prevPiGear;
		}
	});
});

describe("ADR-0009 v0.7.0 autonomous agent gear-shifting (set_gear) & autoSlowWindow scheduling", () => {
	function makeEventBus() {
		const listeners = new Map<string, Set<(data: any) => void>>();
		const emitted: Array<{ channel: string; data: any }> = [];
		return {
			emitted,
			on(ch: string, fn: (data: any) => void) {
				const set = listeners.get(ch) ?? new Set();
				set.add(fn);
				listeners.set(ch, set);
				return () => set.delete(fn);
			},
			emit(ch: string, data: any) {
				emitted.push({ channel: ch, data });
				for (const fn of listeners.get(ch) ?? []) fn(data);
			},
		};
	}

	it("enforces human vs. model baseline, graceWindow, return-to-baseline permission, TTL/budget breakers, & subAgentGearInheritance", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const configPath = join(dir, "gear.json");
		const projDir = join(dir, "proj");
		mkdirSync(join(projDir, ".pi"), { recursive: true });
		// Global enables upshifts with 2-turn TTL and $0.05 upshift budget; project overrides baseline to "normal"
		writeFileSync(
			configPath,
			JSON.stringify({
				allowAutonomousGearShifting: true,
				allowDiscretionaryGearUpShift: false,
				gearShiftCooldownTurns: 2,
				autonomousUpShiftTTLTurns: 2,
				autonomousUpShiftBudgetUsd: 0.05,
			}),
		);
		writeFileSync(
			join(projDir, ".pi", "gear.json"),
			JSON.stringify({
				gearSpeedBaseline: "normal",
				humanOverrideGraceMinutes: 10,
				humanOverrideGraceTurns: 2,
			}),
		);
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio", quantization: "unknown" },
							{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" },
							{ tag: "google-ai-studio/priority", service_tier: "priority", quantization: "unknown" },
						],
					},
				},
			},
			cachePath,
		);

		let nowMs = 1_797_000_000_000;
		const bus = makeEventBus();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const tools = new Map<string, any>();
		const statuses: Array<string | undefined> = [];
		const notifications: Array<{ msg: string; level: string }> = [];

		piGearExtension(
			{
				events: bus,
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool(def: any) {
					tools.set(def.name, def);
				},
				appendEntry() {},
			} as any,
			{
				cachePath,
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath,
				jobsDir: join(dir, "gear-jobs"),
				nowFn: () => nowMs,
			},
		);

		const ctx = {
			hasUI: true,
			cwd: projDir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => [] },
			getContextUsage: () => ({ tokens: 2000, contextWindow: 1_048_576, percent: 0.2 }),
			ui: {
				setStatus(_id: string, text: string | undefined) {
					statuses.push(text);
				},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		const setGear = tools.get("set_gear");
		expect(setGear).toBeDefined();

		// 1. Human shifts to normal -> graceWindow locks out immediate autonomous shift
		await commands.get("gear")!("normal", ctx);
		const blockedGrace = await setGear.execute("tc-1", { gear: "slow", reason: "overnight batch" }, undefined, undefined, ctx);
		expect(blockedGrace.isError).toBe(true);
		expect(blockedGrace.details.code).toBe("human_override_locked");

		// Advance past graceWindow (11m + 2 turns)
		nowMs += 11 * 60 * 1000;
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("turn_start")![0]({}, ctx);

		// 2. Requires reason when shiftRequiresReason=true
		const missingReason = await setGear.execute("tc-2", { gear: "slow", reason: "" }, undefined, undefined, ctx);
		expect(missingReason.details.code).toBe("reason_required");

		// 3. Refuses upshift above baseline when allowDiscretionaryGearUpShift=false
		const blockedUp = await setGear.execute("tc-3", { gear: "fast", reason: "urgent" }, undefined, undefined, ctx);
		expect(blockedUp.details.code).toBe("upshift_disabled");

		// 4. Allows discretionary downshift to slow and shows attribution in UI badge
		const downRes = await setGear.execute("tc-4", { gear: "slow", reason: "overnight test audit" }, undefined, undefined, ctx);
		expect(downRes.isError).toBeUndefined();
		expect(downRes.details).toMatchObject({ ok: true, gear: "slow", baseline: "normal" });
		expect(statuses.at(-1)).toContain("· auto: overnight test audit");

		// 5. Returning to baseline ("normal") is ALWAYS allowed even with allowDiscretionaryGearUpShift=false & inside cooldown!
		const returnRes = await setGear.execute("tc-5", { gear: "normal", reason: "human waiting" }, undefined, undefined, ctx);
		expect(returnRes.isError).toBeUndefined();
		expect(returnRes.details).toMatchObject({ ok: true, gear: "normal", baseline: "normal" });

		// 5b. Calling set_gear for the already-active gear is an idempotent no-op (never overwrites human attribution or strictMode)
		const noopRes = await setGear.execute("tc-5b", { gear: "normal", reason: "no-op check" }, undefined, undefined, ctx);
		expect(noopRes.isError).toBeUndefined();
		expect(noopRes.details).toMatchObject({ ok: true, unchanged: true, gear: "normal", baseline: "normal" });

		// 6. Enable discretionary upshift -> verify subAgentGearInheritance="baseline" keeps child on "normal" AND TTL auto-reverts
		writeFileSync(
			join(projDir, ".pi", "gear.json"),
			JSON.stringify({
				allowDiscretionaryGearUpShift: true,
				gearShiftCooldownTurns: 0,
				autonomousUpShiftTTLTurns: 2,
				subAgentGearInheritance: "baseline",
			}),
		);
		const upRes = await setGear.execute("tc-6", { gear: "fast", reason: "live emergency" }, undefined, undefined, ctx);
		expect(upRes.isError).toBeUndefined();

		let registeredHooks: any;
		bus.emit("pi-agents:hooks:discover", {
			protocol: 1,
			register(h: any) {
				registeredHooks = h;
			},
		});
		const childState = registeredHooks.onAgentCreate({ parent: { branch: [] } });
		// Parent is in transitory model fast, but child inherits human baseline ("normal")!
		expect(childState.gear).toBe("normal");

		// After 2 turns, before_agent_start reverts expired upshift back to baseline
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("before_agent_start")![0]({ messageType: "custom" }, ctx);
		expect(notifications.some((n) => n.msg.includes("Autonomous upshift reverted to baseline (normal)"))).toBe(true);

		// 7. Manual set_gear return from an upshift (fast -> baseline) also clears model attribution back to human
		const upRes2 = await setGear.execute("tc-7a", { gear: "fast", reason: "burst again" }, undefined, undefined, ctx);
		expect(upRes2.isError).toBeUndefined();
		expect(statuses.at(-1)).toContain("· auto: burst again");
		const backDown = await setGear.execute("tc-7b", { gear: "normal", reason: "burst finished" }, undefined, undefined, ctx);
		expect(backDown.isError).toBeUndefined();
		expect(statuses.at(-1)).toBeUndefined();
	});

	it("suppresses autoDownShift reminders on OAuth/unsupported/hard-locked surfaces and tail-injects telemetry cleanly on supported models", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const configPath = join(dir, "gear.json");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);

		let nowMs = 1_797_000_000_000;
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand() {},
				registerTool() {},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath: join(dir, "gear-errors.jsonl"), configPath, jobsDir: join(dir, "gear-jobs"), nowFn: () => nowMs },
		);

		const ctxSupported = {
			hasUI: false,
			cwd: dir,
			model: { provider: "openrouter", id: "google/gemini-4-hydrogen", api: "openai-completions" },
			modelRegistry: { isUsingOAuth: () => false },
			sessionManager: { getBranch: () => [] },
		};
		await handlers.get("session_start")![0]({}, ctxSupported);
		await handlers.get("before_agent_start")![0]({ messageType: "custom" }, ctxSupported);
		nowMs += 120_000; // 2m idle

		const baseMsgs = [{ role: "user", content: "audit files" }];
		const ctxResult = await handlers.get("context")![0]({ type: "context", messages: baseMsgs }, ctxSupported);
		// Prefix untouched; telemetry appended into final user/toolResult message (never creating a standalone custom->user turn)
		expect(ctxResult.messages).toHaveLength(1);
		expect(ctxResult.messages[0].role).toBe("user");
		expect(ctxResult.messages[0].content).toContain("audit files");
		expect(ctxResult.messages[0].content).toContain("trigger_source=custom_trigger");
		expect(ctxResult.messages[0].content).toContain("human_idle_seconds=120");
		expect(ctxResult.messages[0].content).toContain('set_gear(gear="slow"');

		// Also works cleanly on array-content toolResult messages without adding an extra user turn
		const toolMsgs = [
			{ role: "user", content: "audit files" },
			{ role: "assistant", content: [{ type: "toolCall", id: "t1", name: "bash", arguments: {} }] },
			{ role: "toolResult", toolCallId: "t1", toolName: "bash", content: [{ type: "text", text: "ok" }] },
		];
		const toolCtxRes = await handlers.get("context")![0]({ type: "context", messages: toolMsgs }, ctxSupported);
		expect(toolCtxRes.messages).toHaveLength(3);
		expect(toolCtxRes.messages[2].role).toBe("toolResult");
		expect(toolCtxRes.messages[2].content[0]).toEqual({ type: "text", text: "ok" });
		expect(toolCtxRes.messages[2].content[1].text).toContain("active_gear=");

		// OAuth subscription model (openai/gpt-6-astra) NEVER receives unfollowable downshift reminder
		const ctxOAuth = {
			hasUI: false,
			cwd: dir,
			model: { provider: "openai", id: "gpt-6-astra", api: "openai-responses" },
			modelRegistry: { isUsingOAuth: () => true },
			sessionManager: { getBranch: () => [] },
		};
		await handlers.get("model_select")![0]({ model: ctxOAuth.model }, ctxOAuth);
		for (let i = 0; i < 5; i++) await handlers.get("turn_start")![0]({}, ctxOAuth);
		const oauthCtxRes = await handlers.get("context")![0]({ type: "context", messages: baseMsgs }, ctxOAuth);
		expect(oauthCtxRes.messages[0].content).not.toContain('set_gear(gear="slow"');

		// allowAutonomousGearShifting=false disables tail injection completely
		writeFileSync(configPath, JSON.stringify({ allowAutonomousGearShifting: false }));
		expect(await handlers.get("context")![0]({ type: "context", messages: baseMsgs }, ctxSupported)).toBeUndefined();
	});

	it("evaluates opt-in autoSlowWindow (midnight wrap-around) before Turn 1, respects manual overrides & encrypted pins, and restores morning normal", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const configPath = join(dir, "gear.json");
		writeFileSync(configPath, JSON.stringify({ autoSlowWindow: "23:00-07:00" }));
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);

		// 23:30 local time (inside 23:00-07:00 window)
		let currentDate = new Date();
		currentDate.setHours(23, 30, 0, 0);

		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const statuses: Array<string | undefined> = [];
		let branchEntries: Array<any> = [];

		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool() {},
				appendEntry() {},
			} as any,
			{
				cachePath,
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath,
				jobsDir: join(dir, "gear-jobs"),
				nowFn: () => currentDate.getTime(),
			},
		);

		const ctx = {
			hasUI: true,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => branchEntries },
			getContextUsage: () => ({ tokens: 1000, contextWindow: 1_048_576, percent: 0.1 }),
			ui: {
				setStatus(_id: string, text: string | undefined) {
					statuses.push(text);
				},
				notify() {},
			},
		};

		// 1. Starts inside window -> auto-engages ☾ gear:auto-slow before Turn 1
		await handlers.get("session_start")![0]({}, ctx);
		expect(statuses.at(-1)).toContain("☾ gear:auto-slow");
		expect(
			await handlers.get("before_provider_request")![0]({ payload: { model: "google/gemini-4-hydrogen" } }, ctx),
		).toMatchObject({ service_tier: "flex" });

		// 2. Next morning (08:15 local time) -> before_agent_start restores normal cleanly
		currentDate = new Date(currentDate.getTime());
		currentDate.setHours(8, 15, 0, 0);
		await handlers.get("before_agent_start")![0]({ messageType: "user" }, ctx);
		expect(statuses.at(-1)).toBeUndefined();
		expect(
			await handlers.get("before_provider_request")![0]({ payload: { model: "google/gemini-4-hydrogen" } }, ctx),
		).toMatchObject({ service_tier: "default" });

		// 3. Inside window again, but human runs /gear normal manually -> autoSlowWindow yields to human override
		currentDate.setHours(23, 45, 0, 0);
		await commands.get("gear")!("normal", ctx);
		await handlers.get("before_agent_start")![0]({ messageType: "user" }, ctx);
		expect(statuses.at(-1)).toBeUndefined();
	});

	it("supports /gear version, /gear about, /gear help, and includes version in /gear status", async () => {
		const dir = makeTempDir();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];

		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool() {},
				appendEntry() {},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir: join(dir, "gear-jobs"),
			},
		);

		const ctx = {
			hasUI: true,
			cwd: dir,
			model: { provider: "anthropic", id: "claude-opus-5-5", api: "anthropic-messages" },
			sessionManager: { getBranch: () => [] },
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};
		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("gear")!("version", ctx);
		await commands.get("gear")!("about", ctx);
		await commands.get("gear")!("help", ctx);
		await commands.get("gear")!("status", ctx);

		expect(notifications[0]!.msg).toMatch(/pi-gear v\d+\.\d+\.\d+/);
		expect(notifications[1]!.msg).toMatch(/pi-gear v\d+\.\d+\.\d+/);
		expect(notifications[2]!.msg).toContain("Synchronous turn gears");
		expect(notifications[2]!.msg).toContain("/gear version | help");
		expect(notifications[3]!.msg).toMatch(/pi-gear v\d+\.\d+\.\d+ · Telegraph:/);
	});

	it("Regression (Azimuth 4 pi-bearings catch): un-caps /gear receipt [N|all], suppresses -0 surcharge noise, marks slipped->1x turns, and surfaces /slow unlock in pinned footer", () => {
		// 1. Pinned footer badge exposes actionable unlock command even after toast scrolls off
		expect(
			formatTelegraphBadge("slow", "default", { slipCause: "pinned" }),
		).toBe("⚠︎ gear:slow · slipped→1× (pinned · /slow unlock)");

		// 2. 40 turns + floating-point -2e-16 zero-epsilon + slipped slow turn at 1.000x
		const branch: Array<any> = [];
		for (let i = 0; i < 33; i++) {
			branch.push({
				type: "message",
				message: {
					role: "assistant",
					model: "google/gemini-4-hydrogen",
					usage: {
						input: 2000,
						output: 200,
						cacheRead: 200_000,
						cacheWrite: 0,
						totalTokens: 202_200,
						cost: { input: 0.003, output: 0.0015, cacheRead: 0.015, cacheWrite: 0, total: 0.019500000000000003, totalFromProvider: true },
					},
				},
			});
		}
		branch.push({
			type: "custom",
			customType: "pi-gear.state",
			data: { gear: "slow", humanGear: "slow" },
		});
		for (let i = 0; i < 7; i++) {
			branch.push({
				type: "message",
				message: {
					role: "assistant",
					model: "google/gemini-4-hydrogen",
					usage: {
						input: 2500,
						output: 160,
						cacheRead: 263_000,
						cacheWrite: 0,
						totalTokens: 265_660,
						cost: { input: 0.00375, output: 0.0012, cacheRead: 0.019725, cacheWrite: 0, total: 0.024675, totalFromProvider: true },
					},
				},
			});
		}

		// Explicit N > 25 works and "all" returns all 40 turns
		const parsed50 = parseGearCommandArgs("receipt 50");
		expect(parsed50).toEqual({ action: "receipt", receiptLimit: 50 });
		const parsedAll = parseGearCommandArgs("receipt all");
		expect(parsedAll.receiptLimit).toBeGreaterThanOrEqual(40);

		const summary = summarizeBranchReceipts(branch, 50);
		expect(summary.recentTurns).toHaveLength(40);
		const formatted = formatGearReceipt(summary, "slow", false);
		expect(formatted).not.toContain("surcharge +$0.00000");
		expect(formatted).toContain("saved $0.0000");
		expect(formatted).toContain("7/7 slipped→1×");
		expect(formatted).toContain("[slow · slipped→1×]");
		expect(formatted).toContain("Last 40 turn(s):");
	});

	it("ADR-0010: attributes human vs. model savings in /gear receipt (invisible to model context) and enforces earned upshift budgets", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const configPath = join(dir, "gear.json");
		writeFileSync(
			configPath,
			JSON.stringify({
				allowAutonomousGearShifting: true,
				allowDiscretionaryGearUpShift: true,
				autonomousUpShiftBudgetMode: "earned",
				earnedCreditRatio: 0.5,
				gearShiftCooldownTurns: 0,
				humanOverrideLockMode: "none",
			}),
		);
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio", quantization: "unknown" },
							{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" },
							{ tag: "google-ai-studio/priority", service_tier: "priority", quantization: "unknown" },
						],
					},
				},
			},
			cachePath,
		);

		let nowMs = 1_797_300_000_000;
		const branch: Array<any> = [];
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const tools = new Map<string, any>();
		const notifications: Array<{ msg: string; level: string }> = [];

		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool(def: any) {
					tools.set(def.name, def);
				},
				appendEntry(customType: string, data: any) {
					branch.push({ type: "custom", customType, data });
				},
			} as any,
			{
				cachePath,
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath,
				jobsDir: join(dir, "gear-jobs"),
				nowFn: () => nowMs,
			},
		);

		const ctx = {
			hasUI: true,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => branch },
			getContextUsage: () => ({ tokens: 2000, contextWindow: 1_048_576, percent: 0.2 }),
			ui: {
				setStatus() {},
				notify(msg: string, level: string) {
					notifications.push({ msg, level });
				},
			},
		};

		await handlers.get("session_start")![0]({}, ctx);
		const setGear = tools.get("set_gear");

		// 1. Before any proactive slow savings, "earned" mode blocks fast upshift
		const noCreditYet = await setGear.execute("eg-1", { gear: "fast", reason: "want speed" }, undefined, undefined, ctx);
		expect(noCreditYet.isError).toBe(true);
		expect(noCreditYet.details.code).toBe("upshift_budget_exhausted");

		// 2. Human manually sets slow and saves $0.10 -> human-set slow earns ZERO model fast credit!
		await commands.get("gear")!("slow", ctx);
		await handlers.get("turn_start")![0]({}, ctx);
		await handlers.get("before_agent_start")![0]({ messageType: "custom" }, ctx);
		const humanSlowMsg = {
			role: "assistant",
			model: "google/gemini-4-hydrogen",
			stopReason: "stop",
			usage: { input: 1000, output: 100, cacheRead: 100_000, cacheWrite: 0, totalTokens: 101_100, cost: { input: 0.1, output: 0.1, cacheRead: 0, cacheWrite: 0, total: 0.1, totalFromProvider: true } },
		};
		branch.push({ type: "message", message: humanSlowMsg });
		await handlers.get("message_end")![0]({ type: "message_end", message: humanSlowMsg }, ctx);

		// Reset human baseline back to normal -> fast is STILL blocked because human-slow didn't earn model credit
		await commands.get("gear")!("normal", ctx);
		const stillBlocked = await setGear.execute("eg-2", { gear: "fast", reason: "still zero earned" }, undefined, undefined, ctx);
		expect(stillBlocked.isError).toBe(true);
		expect(stillBlocked.details.code).toBe("upshift_budget_exhausted");

		// 3. Model proactively downshifts to slow during unattended loop -> saves $0.20 (earns $0.10 credit at 0.5x)
		await setGear.execute("eg-3", { gear: "slow", reason: "unattended audit" }, undefined, undefined, ctx);
		await handlers.get("before_agent_start")![0]({ messageType: "custom" }, ctx);
		await handlers.get("turn_start")![0]({}, ctx);
		handlers.get("provider_stream_event")![0]({ model: "google/gemini-4-hydrogen", data: { service_tier: "flex" } }, ctx);
		const modelSlowMsg = {
			role: "assistant",
			model: "google/gemini-4-hydrogen",
			stopReason: "stop",
			usage: { input: 1000, output: 100, cacheRead: 100_000, cacheWrite: 0, totalTokens: 101_100, cost: { input: 0.2, output: 0.2, cacheRead: 0, cacheWrite: 0, total: 0.2, totalFromProvider: true } },
		};
		branch.push({ type: "message", message: modelSlowMsg });
		await handlers.get("message_end")![0]({ type: "message_end", message: modelSlowMsg }, ctx);

		// Model context tail telemetry NEVER exposes a thrift scoreboard (Goodhart prevention)
		const ctxOut = await handlers.get("context")![0]({ type: "context", messages: [{ role: "user", content: "continue" }] }, ctx);
		expect(ctxOut.messages[0].content).not.toContain("saved");

		// Now fast upshift IS permitted from earned $0.10 credit!
		const earnedFast = await setGear.execute("eg-4", { gear: "fast", reason: "critical final check" }, undefined, undefined, ctx);
		expect(earnedFast.isError).toBeUndefined();
		expect(earnedFast.details).toMatchObject({ ok: true, gear: "fast" });

		// Human-facing /gear receipt clearly separates human vs model-initiated savings
		notifications.length = 0;
		await commands.get("gear")!("receipt", ctx);
		const receiptText = notifications.at(-1)?.msg ?? "";
		expect(receiptText).toContain("By initiative: human saved $0.1000 (1 turns) · model-initiated saved $0.2000 (1 turns)");
		expect(receiptText).toContain("[slow · auto]");
	});

	it("v0.8.0: empowers models with encrypted-pin tail notice + set_gear(unlock=true) (disableable via allowAutonomousUnlock) and integrates pi:bearings:turn", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const configPath = join(dir, "gear.json");
		const bus = makeEventBus();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const tools = new Map<string, any>();
		const emittedState: Array<any> = [];

		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", quantization: "unknown" },
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown" },
							{ tag: "google-vertex/global", provider_name: "Google", quantization: "unknown" },
						],
					},
				},
			},
			cachePath,
		);

		piGearExtension(
			{
				events: {
					on: bus.on,
					emit(ch: string, data: any) {
						if (ch === "pi:service-tier:state") emittedState.push(data);
						bus.emit(ch, data);
					},
				},
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool(def: any) {
					tools.set(def.name, def);
				},
				appendEntry() {},
			} as any,
			{
				cachePath,
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath,
				jobsDir: join(dir, "gear-jobs"),
			},
		);

		const branch: Array<any> = [
			{
				type: "message",
				message: {
					role: "assistant",
					content: [{ type: "thinking", thinking: "...", thinkingSignature: '[{"type":"reasoning.encrypted","data":"vtx-blob"}]' }],
				},
			},
		];

		const ctx = {
			hasUI: false,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => branch, getSessionId: () => "sess-unlock-1" },
		};

		await handlers.get("session_start")![0]({}, ctx);
		expect(bus.emitted.some((e) => e.channel === "pi:bearings:query")).toBe(true);

		// 1. Activate pi-bearings via pi:bearings:turn -> yields duplicate situational telemetry on normal unless pinned
		bus.emit("pi:bearings:turn", {
			protocol: 1,
			source: "pi-bearings",
			triggerSource: "peer_wake",
			humanIdleMs: 600_000,
			paneAttached: true,
			terminalFocused: false,
			timestamp: Date.now(),
		});

		// Human shifts to slow -> slips to 1x (pinned UI, wire slipCause: "bound")
		await commands.get("slow")!("", ctx);
		expect(emittedState.at(-1)).toMatchObject({ baselineTier: "flex", attribution: "human" });
		handlers.get("provider_stream_event")![0](
			{ model: "google/gemini-4-hydrogen", data: { provider: "Google", service_tier: "default" } },
			ctx,
		);

		// While bearings is active & pinned, context injects concise [pi-gear advisory ...] with unlock=true hint (not duplicate bearings telemetry)
		const pinnedCtxRes = await handlers.get("context")![0](
			{ type: "context", messages: [{ role: "user", content: "check" }] },
			ctx,
		);
		const injected = pinnedCtxRes.messages[0].content;
		expect(injected).toContain("[pi-gear advisory");
		expect(injected).toContain("unlock=true");
		expect(injected).not.toContain("human_idle_seconds=");

		// 2. When allowAutonomousUnlock=false, set_gear(unlock=true) refuses cleanly
		const setGear = tools.get("set_gear");
		writeFileSync(configPath, JSON.stringify({ allowAutonomousUnlock: false }));
		const lockedOut = await setGear.execute("un-1", { gear: "slow", unlock: true, reason: "migrate" }, undefined, undefined, ctx);
		expect(lockedOut.isError).toBe(true);
		expect(lockedOut.details.code).toBe("unlock_disabled");

		// 3. Default allowAutonomousUnlock=true allows same-gear slow unlock & strips pre-unlock encrypted blob
		writeFileSync(configPath, JSON.stringify({}));
		const unlocked = await setGear.execute("un-2", { gear: "slow", unlock: true, reason: "migrate onto flex" }, undefined, undefined, ctx);
		expect(unlocked.isError).toBeUndefined();
		expect(unlocked.details).toMatchObject({ ok: true, gear: "slow", unlockArmed: true });

		const nextReq = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
					messages: [
						{ role: "user", content: "old" },
						{ role: "assistant", content: "prior", reasoning_details: [{ type: "reasoning.encrypted", data: "vtx-blob" }] },
						{ role: "user", content: "next" },
					],
				},
			},
			ctx,
		);
		expect(nextReq?.messages[1].reasoning_details).toBeUndefined();
		expect(nextReq?.provider?.order).toEqual(["google-ai-studio/flex"]);
	});

	it("Regression (Fathom 4 pi-soundings + Azimuth 4 Turn-1 catches): prefers flex-capable google-ai-studio over priority-only google-vertex/global AND strips mid-tool-loop Vertex blobs on /slow unlock", async () => {
		// 1. Even when google-vertex/global (which has priority-only, NO flex) precedes google-ai-studio in endpoints[],
		// findSwitchableProviderPreference MUST pick google-ai-studio!
		const pref = findSwitchableProviderPreference([
			{ tag: "google-vertex/global", provider_name: "Google", service_tier: null, quantization: "unknown", max_completion_tokens: 943718 },
			{ tag: "google-vertex/global/priority", provider_name: "Google", service_tier: "priority", quantization: "unknown", max_completion_tokens: 943718 },
			{ tag: "google-ai-studio", provider_name: "Google AI Studio", service_tier: null, quantization: "unknown", max_completion_tokens: 65536 },
			{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown", max_completion_tokens: 943718 },
			{ tag: "google-ai-studio/priority", provider_name: "Google AI Studio", service_tier: "priority", quantization: "unknown", max_completion_tokens: 943718 },
		]);
		expect(pref?.standardTag).toBe("google-ai-studio");

		// 2. Mid-tool-loop /slow unlock (Fathom scenario: lastUserIdx was 0, Vertex tool calls at 1 & 3!)
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-vertex/global", provider_name: "Google", service_tier: null, quantization: "unknown" },
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", service_tier: null, quantization: "unknown" },
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown" },
						],
					},
				},
			},
			cachePath,
		);
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool() {},
				appendEntry() {},
			} as any,
			{ cachePath, errorsPath: join(dir, "gear-errors.jsonl"), configPath: join(dir, "gear.json"), jobsDir: join(dir, "gear-jobs") },
		);

		const ctx = {
			hasUI: false,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => [] },
		};
		await handlers.get("session_start")![0]({}, ctx);
		await commands.get("slow")!("unlock", ctx);

		// User message at 0, TWO Vertex tool-loop assistant messages at 1 & 3 (all AFTER lastUserIdx=0!)
		const midLoopReq = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
					messages: [
						{ role: "user", content: "turn 1" },
						{ role: "assistant", tool_calls: [], reasoning_details: [{ type: "reasoning.encrypted", data: "vtx-1" }] },
						{ role: "tool", tool_call_id: "t1", content: "ok" },
						{ role: "assistant", tool_calls: [], reasoning_details: [{ type: "reasoning.encrypted", data: "vtx-2" }] },
						{ role: "tool", tool_call_id: "t2", content: "ok" },
					],
				},
			},
			ctx,
		);
		// BOTH pre-unlock Vertex blobs MUST be stripped & provider.order steered to google-ai-studio/flex!
		expect(midLoopReq?.messages[1].reasoning_details).toBeUndefined();
		expect(midLoopReq?.messages[3].reasoning_details).toBeUndefined();
		expect(midLoopReq?.provider?.order).toEqual(["google-ai-studio/flex"]);

		// Subsequent step in the NEW unlocked tool loop preserves fresh AI Studio reasoning at index 5!
		const postUnlockStep = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
					messages: [
						{ role: "user", content: "turn 1" },
						{ role: "assistant", tool_calls: [], reasoning_details: [{ type: "reasoning.encrypted", data: "vtx-1" }] },
						{ role: "tool", tool_call_id: "t1", content: "ok" },
						{ role: "assistant", tool_calls: [], reasoning_details: [{ type: "reasoning.encrypted", data: "vtx-2" }] },
						{ role: "tool", tool_call_id: "t2", content: "ok" },
						{ role: "assistant", tool_calls: [], reasoning_details: [{ type: "reasoning.encrypted", data: "aistudio-new" }] },
						{ role: "tool", tool_call_id: "t3", content: "ok" },
					],
				},
			},
			ctx,
		);
		expect(postUnlockStep?.messages[1].reasoning_details).toBeUndefined();
		expect(postUnlockStep?.messages[3].reasoning_details).toBeUndefined();
		expect(postUnlockStep?.messages[5].reasoning_details).toEqual([{ type: "reasoning.encrypted", data: "aistudio-new" }]);
	});

	it("RFC-0001 Rev 6 code parity: pi-virtual routing, session-scoped peers/bearings, query filter, idle precedence, & payload-as-truth peer-yield", async () => {
		const dir = makeTempDir();
		const bus = makeEventBus();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const emittedState: Array<any> = [];
		const emittedTurns: Array<any> = [];

		piGearExtension(
			{
				events: {
					on: bus.on,
					emit(ch: string, data: any) {
						if (ch === "pi:service-tier:state") emittedState.push(data);
						if (ch === "pi:service-tier:turn") emittedTurns.push(data);
						bus.emit(ch, data);
					},
				},
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand(name: string, opts: { handler: (args: string, ctx: any) => Promise<void> }) {
					commands.set(name, opts.handler);
				},
				registerTool() {},
				appendEntry() {},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir: join(dir, "gear-jobs"),
				ledgerPath: join(dir, "gear-ledger.jsonl"),
				settingsPath: join(dir, "settings.json"),
				sessionsDir: join(dir, "sessions"),
			},
		);

		const physicalModel = {
			provider: "openai",
			id: "gpt-6.1-sol",
			api: "openai-responses",
			cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
		};
		const virtualCtx = {
			hasUI: false,
			cwd: dir,
			model: { provider: "virtual", id: "auto", api: "pi-virtual" },
			modelRegistry: {
				getAll: () => [
					{ provider: "virtual", id: "auto", api: "pi-virtual" },
					physicalModel,
				],
				isUsingOAuth: () => false,
			},
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-main-1" },
		};

		await handlers.get("session_start")![0]({}, virtualCtx);
		// idle precedence: normal (standard) always emits verification: "idle"
		expect(emittedState.at(-1)).toMatchObject({
			requestedTier: "standard",
			verification: "idle",
			attribution: "human",
		});

		// Payload-as-truth peer-yield: even with zero prior peer state events, an outbound payload
		// carrying service_tier: "priority" keeps normal gear silent (does not stamp "default").
		const yieldedPayload = await handlers.get("before_provider_request")![0](
			{ payload: { model: "gpt-6.1-sol", service_tier: "priority" } },
			virtualCtx,
		);
		expect(yieldedPayload).toBeUndefined();

		// Session-scoped query filtering + protocols check
		const beforeQueryCount = emittedState.length;
		bus.emit("pi:service-tier:query", { protocol: 1, source: "pi-gauge", sessionId: "other-subagent" });
		expect(emittedState.length).toBe(beforeQueryCount);
		bus.emit("pi:service-tier:query", { protocol: 1, source: "pi-gauge", protocols: [2] });
		expect(emittedState.length).toBe(beforeQueryCount);
		bus.emit("pi:service-tier:query", { protocol: 1, source: "pi-gauge", protocols: [1, 2], sessionId: "sess-main-1" });
		expect(emittedState.length).toBe(beforeQueryCount + 1);

		// Session-scoped peer state isolation: peer event for "other-subagent" does NOT pollute "sess-main-1"
		bus.emit("pi:service-tier:state", {
			protocol: 1,
			source: "pi-faster",
			sessionId: "other-subagent",
			requestedTier: "priority",
			verification: "unverified",
			timestamp: Date.now(),
		});
		const unpollutedNormal = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-hydrogen",
				},
			},
			{
				...virtualCtx,
				model: { provider: "openrouter", id: "google/gemini-4-hydrogen", api: "openai-completions", baseUrl: "https://openrouter.ai/api/v1" },
			},
		);
		expect(unpollutedNormal).toBeDefined();

		const beforeNormalTurnCount = emittedTurns.length;
		// Inactive normal controller MUST NOT emit pi:service-tier:turn (RFC-0001 Rev 7 Rule 3)
		await handlers.get("turn_start")![0]({}, virtualCtx);
		await handlers.get("message_end")![0](
			{
				type: "message_end",
				message: {
					role: "assistant",
					stopReason: "stop",
					responseId: "resp-norm-1",
					timestamp: 1796700001000,
					usage: { input: 100, output: 50 },
				},
			},
			virtualCtx,
		);
		expect(emittedTurns.length).toBe(beforeNormalTurnCount);

		// Stale peer controller (>10m TTL) expires and stops suppressing normal pinning
		const staleNow = Date.now();
		bus.emit("pi:service-tier:state", {
			protocol: 1,
			source: "pi-crashed",
			sessionId: "sess-main-1",
			requestedTier: "priority",
			verification: "unverified",
			timestamp: staleNow - 11 * 60 * 1000,
		});
		const afterStaleNormal = await handlers.get("before_provider_request")![0](
			{ payload: { model: "google/gemini-4-hydrogen" } },
			{
				...virtualCtx,
				model: { provider: "openrouter", id: "google/gemini-4-hydrogen", api: "openai-completions", baseUrl: "https://openrouter.ai/api/v1" },
			},
		);
		expect(afterStaleNormal?.service_tier).toBe("default");

		// Virtual model ("pi-virtual") routing into slow gear resolves physical gpt-6.1-sol, matches stream, & emits virtualModelId
		await commands.get("slow")!("", virtualCtx);
		await handlers.get("turn_start")![0]({}, virtualCtx);
		const patchedVirtual = await handlers.get("before_provider_request")![0](
			{ payload: { model: "gpt-6.1-sol" } },
			virtualCtx,
		);
		expect(patchedVirtual).toMatchObject({ service_tier: "flex" });

		handlers.get("provider_stream_event")![0](
			{ model: "gpt-6.1-sol", data: { service_tier: "flex" } },
			virtualCtx,
		);
		expect(emittedState.at(-1)).toMatchObject({
			requestedTier: "flex",
			verification: "engaged",
			provider: "openai",
			modelId: "gpt-6.1-sol",
			attribution: "human",
		});

		await handlers.get("message_end")![0](
			{
				type: "message_end",
				message: {
					role: "assistant",
					stopReason: "stop",
					responseId: "resp-virt-1",
					timestamp: 1796700011000,
					usage: { input: 100, output: 50, cost: { input: 0.01, output: 0.01, total: 0.01, totalFromProvider: true } },
				},
			},
			virtualCtx,
		);
		expect(emittedTurns.at(-1)).toMatchObject({
			provider: "openai",
			modelId: "gpt-6.1-sol",
			virtualModelId: "auto",
			requestedTier: "flex",
			attribution: "human",
			verification: "engaged",
		});
	});

	it("Regression (Graphite 4 consulate compaction bug): clears stale unlockWatermark across compaction, persists on session_compact, and clamps out-of-bounds watermarks", async () => {
		// 1. extractBranchGearState MUST clear pre-compaction unlockWatermark/unlockPending on compaction or branch_summary
		const restored = extractBranchGearState([
			{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", unlockPending: true, unlockWatermark: 693 } },
			{ type: "compaction", summary: "Compacted history", firstKeptEntryId: "m1", tokensBefore: 500_000 },
		]);
		expect(restored).toBeDefined();
		expect(restored?.gear).toBe("slow");
		expect(restored?.unlockWatermark).toBeUndefined();
		expect(restored?.unlockPending).toBe(false);

		// A fresh unlock armed AFTER compaction IS preserved
		const postCompact = extractBranchGearState([
			{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", unlockWatermark: 693 } },
			{ type: "compaction", summary: "Compacted history", firstKeptEntryId: "m1", tokensBefore: 500_000 },
			{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", unlockWatermark: 4 } },
		]);
		expect(postCompact?.unlockWatermark).toBe(4);

		// 2. session_compact persists cleared watermark to branch AND runtime before_provider_request
		// drops stale out-of-bounds watermark (> messages.length) before stripping live reasoning_details!
		const dir = makeTempDir();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const appendedEntries: Array<any> = [];
		const branch: Array<any> = [
			{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", unlockWatermark: 693 } },
		];

		piGearExtension(
			{
				registerFlag() {},
				getFlag: () => undefined,
				on(name: string, fn: (event: any, ctx: any) => any) {
					const arr = handlers.get(name) ?? [];
					arr.push(fn);
					handlers.set(name, arr);
				},
				registerCommand() {},
				registerTool() {},
				appendEntry(customType: string, data: any) {
					appendedEntries.push({ type: "custom", customType, data });
				},
			} as any,
			{
				cachePath: join(dir, "gear-cache.json"),
				errorsPath: join(dir, "gear-errors.jsonl"),
				configPath: join(dir, "gear.json"),
				jobsDir: join(dir, "gear-jobs"),
				ledgerPath: join(dir, "gear-ledger.jsonl"),
				settingsPath: join(dir, "settings.json"),
				sessionsDir: join(dir, "sessions"),
			},
		);

		const ctx = {
			hasUI: false,
			cwd: dir,
			model: {
				provider: "openrouter",
				id: "google/gemini-4-carbon",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			sessionManager: { getBranch: () => branch, getSessionId: () => "sess-consulate-1" },
		};

		// Restore pre-compaction state with watermark=693, then simulate a shrunk 3-message payload (e.g. /tree rewind or resume)
		await handlers.get("session_start")![0]({}, ctx);
		const liveBlob = [{ type: "reasoning.encrypted", data: "live-window5-thought-sig" }];
		const res = await handlers.get("before_provider_request")![0](
			{
				payload: {
					model: "google/gemini-4-carbon",
					messages: [
						{ role: "user", content: "turn 1" },
						{ role: "assistant", tool_calls: [], reasoning_details: liveBlob },
						{ role: "tool", tool_call_id: "t1", content: "ok" },
					],
				},
			},
			ctx,
		);
		// Out-of-bounds watermark=693 MUST be cleared instead of stripping live message index 1!
		expect(res?.messages?.[1]?.reasoning_details).toEqual(liveBlob);
		expect(appendedEntries.at(-1)?.data?.unlockWatermark).toBeUndefined();

		// Now verify session_compact persists cleared watermark when unlockWatermark was active
		branch.push({ type: "custom", customType: "pi-gear.state", data: { gear: "slow", unlockWatermark: 10 } });
		await handlers.get("session_start")![0]({}, ctx);
		appendedEntries.length = 0;
		await handlers.get("session_compact")![0]({}, ctx);
		expect(appendedEntries.at(-1)?.data).toMatchObject({ gear: "slow", unlockPending: false });
		expect(appendedEntries.at(-1)?.data?.unlockWatermark).toBeUndefined();
	});
});
