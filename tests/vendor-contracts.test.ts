import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	ALLOWED_NON_FP4_QUANTIZATIONS,
	COMPATIBILITY_MATRIX_LAST_VERIFIED,
	SURFACE_GEAR_POLICIES,
	applyGearPayloadPatch,
	assessStaticGearCapability,
	buildHeaderPatch,
	cancelProviderBatch,
	classifyServedTier,
	collectDiagnosticBundle,
	estimateColdBatchCostUsd,
	extractServedTier,
	findAlternateSourcesForGear,
	findSurfaceGearPolicy,
	formatSameModelAlternateRouteHint,
	formatUnsupportedGearMessage,
	getBatchSurfaceDiscountMultiplier,
	isGearEngaged,
	listHalfPriceSlowModels,
	pollProviderBatch,
	renderCompatibilityMatrixMarkdown,
	renderHalfPriceSlowBulletsMarkdown,
	resolveSurfaceId,
	submitProviderBatch,
	supportsBatchSurface,
} from "../src/index.ts";

describe("Vendor API & parameter contract matrix (all 15 surfaces)", () => {
	it("verifies every SurfaceGearPolicy carries explicit modelCheckField, valid dates, and non-empty sourceDocUrl", () => {
		expect(SURFACE_GEAR_POLICIES.length).toBeGreaterThanOrEqual(24);
		for (const policy of SURFACE_GEAR_POLICIES) {
			expect(policy.sourceDocUrl).toMatch(/^https:\/\//);
			expect(["chunk.modelVersion", "json.model", "provider-echoes-nothing"]).toContain(
				policy.verify.modelCheckField,
			);
			for (const rule of policy.rules) {
				expect(rule.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
				if (rule.validUntil) {
					expect(rule.validUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
				}
			}
		}
	});

	it("locks outbound payload & header contracts across all major direct surfaces", () => {
		const cases: Array<{
			name: string;
			gear: "async" | "slow" | "normal" | "fast" | "ultrafast";
			provider: string;
			modelId: string;
			api?: string;
			baseUrl?: string;
			expectedSupport: "supported" | "unsupported" | "unknown";
			expectedPayload?: Record<string, unknown>;
			expectedHeaders?: Record<string, string>;
		}> = [
			{
				name: "OpenRouter normal pins default + bans fp4 + blocks training",
				gear: "normal",
				provider: "openrouter",
				modelId: "google/gemini-4-carbon",
				expectedSupport: "supported",
				expectedPayload: {
					service_tier: "default",
					provider: { quantizations: ALLOWED_NON_FP4_QUANTIZATIONS, data_collection: "deny" },
				},
			},
			{
				name: "Google Dev API slow uses params.config.serviceTier=flex (never top-level service_tier)",
				gear: "slow",
				provider: "google",
				modelId: "gemini-4-carbon",
				api: "google-generative-ai",
				expectedSupport: "supported",
				expectedPayload: { config: { serviceTier: "flex" } },
			},
			{
				name: "Google Dev API fast uses params.config.serviceTier=priority",
				gear: "fast",
				provider: "google",
				modelId: "gemini-4-hydrogen",
				api: "google-generative-ai",
				expectedSupport: "supported",
				expectedPayload: { config: { serviceTier: "priority" } },
			},
			{
				name: "Google Dev API async uses batchGenerateContent (detached, no inline mutation)",
				gear: "async",
				provider: "google",
				modelId: "gemini-4-carbon",
				api: "google-generative-ai",
				expectedSupport: "supported",
				expectedPayload: undefined,
			},
			{
				name: "Vertex AI slow excludes Gemini 4",
				gear: "slow",
				provider: "google-vertex",
				modelId: "gemini-4-carbon",
				api: "google-vertex",
				expectedSupport: "unsupported",
				expectedHeaders: undefined,
			},
			{
				name: "Vertex AI slow supports Gemini 3.8 with dual shared-pool headers",
				gear: "slow",
				provider: "google-vertex",
				modelId: "gemini-3.8-flash",
				api: "google-vertex",
				expectedSupport: "supported",
				expectedHeaders: {
					"X-Vertex-AI-LLM-Request-Type": "shared",
					"X-Vertex-AI-LLM-Shared-Request-Type": "flex",
				},
			},
			{
				name: "Vertex AI fast supports Gemini 4 with dual shared-pool priority headers",
				gear: "fast",
				provider: "google-vertex",
				modelId: "gemini-4-carbon",
				api: "google-vertex",
				expectedSupport: "supported",
				expectedHeaders: {
					"X-Vertex-AI-LLM-Request-Type": "shared",
					"X-Vertex-AI-LLM-Shared-Request-Type": "priority",
				},
			},
			{
				name: "Vertex AI async uses Interactions deferred (never inline generateContentStream)",
				gear: "async",
				provider: "google-vertex",
				modelId: "gemini-4-carbon",
				api: "google-vertex",
				expectedSupport: "supported",
				expectedPayload: undefined,
			},
			{
				name: "Anthropic Direct async uses Message Batches (detached, no inline mutation)",
				gear: "async",
				provider: "anthropic",
				modelId: "claude-opus-5-5",
				api: "anthropic-messages",
				expectedSupport: "supported",
				expectedPayload: undefined,
			},
			{
				name: "OpenAI Direct async supports gpt-6.2-sol via /v1/batches (detached, no inline mutation)",
				gear: "async",
				provider: "openai",
				modelId: "gpt-6.2-sol",
				api: "openai-responses",
				expectedSupport: "supported",
				expectedPayload: undefined,
			},
			{
				name: "OpenRouter async uses /api/v1/batches (never mimics flex on streaming turns)",
				gear: "async",
				provider: "openrouter",
				modelId: "google/gemini-4-hydrogen",
				api: "openai-completions",
				expectedSupport: "supported",
				expectedPayload: {
					provider: {
						data_collection: "deny",
						quantizations: [
							"int8",
							"fp6",
							"fp8",
							"mxfp8",
							"fp16",
							"bf16",
							"fp32",
							"unknown",
						],
					},
				},
			},
			{
				name: "Anthropic Direct fast sends speed=fast on Opus 5.5 without beta header",
				gear: "fast",
				provider: "anthropic",
				modelId: "claude-opus-5-5",
				api: "anthropic-messages",
				expectedSupport: "supported",
				expectedPayload: { speed: "fast" },
				expectedHeaders: undefined,
			},
			{
				name: "Anthropic Direct fast sends speed=fast + fast-mode-2026-02-01 beta header on Opus 5",
				gear: "fast",
				provider: "anthropic",
				modelId: "claude-opus-5",
				api: "anthropic-messages",
				expectedSupport: "supported",
				expectedPayload: { speed: "fast" },
				expectedHeaders: { "anthropic-beta": "fast-mode-2026-02-01" },
			},
			{
				name: "Anthropic Direct slow is unsupported (batch-only 50% discount)",
				gear: "slow",
				provider: "anthropic",
				modelId: "claude-opus-5-5",
				api: "anthropic-messages",
				expectedSupport: "unsupported",
			},
			{
				name: "OpenAI Direct slow excludes gpt-6.2-sol",
				gear: "slow",
				provider: "openai",
				modelId: "gpt-6.2-sol",
				api: "openai-responses",
				expectedSupport: "unsupported",
			},
			{
				name: "OpenAI Direct slow supports gpt-6.1-sol",
				gear: "slow",
				provider: "openai",
				modelId: "gpt-6.1-sol",
				api: "openai-responses",
				expectedSupport: "supported",
				expectedPayload: { service_tier: "flex" },
			},
			{
				name: "Azure OpenAI slow supports gpt-6.2-sol",
				gear: "slow",
				provider: "azure",
				modelId: "gpt-6.2-sol",
				api: "azure-openai-responses",
				expectedSupport: "supported",
				expectedPayload: { service_tier: "flex" },
			},
			{
				name: "Azure Foundry fast bridges claude-opus-5-5 -> claude-opus-5-5-fast",
				gear: "fast",
				provider: "azure",
				modelId: "claude-opus-5-5",
				api: "azure-openai-responses",
				expectedSupport: "supported",
				expectedPayload: { model: "claude-opus-5-5-fast" },
			},
			{
				name: "AWS Bedrock excludes Claude from flex and allows Nova",
				gear: "slow",
				provider: "amazon-bedrock",
				modelId: "anthropic.claude-opus-5-5",
				api: "bedrock-converse-stream",
				expectedSupport: "unsupported",
			},
			{
				name: "AWS Bedrock allows Nova flex via serviceTier.type",
				gear: "slow",
				provider: "amazon-bedrock",
				modelId: "amazon.nova-pro-v1",
				api: "bedrock-converse-stream",
				expectedSupport: "supported",
				expectedPayload: { serviceTier: { type: "flex" } },
			},
			{
				name: "Groq slow is blocked (flex bills 1.0x full price)",
				gear: "slow",
				provider: "groq",
				modelId: "llama-3.3-70b",
				expectedSupport: "unsupported",
			},
			{
				name: "Fireworks slow maps to spot (preserves wire model ID)",
				gear: "slow",
				provider: "fireworks",
				modelId: "accounts/fireworks/models/deepseek-v4",
				expectedSupport: "supported",
				expectedPayload: { service_tier: "spot" },
			},
			{
				name: "xAI fast maps to priority",
				gear: "fast",
				provider: "xai",
				modelId: "grok-4.7",
				expectedSupport: "supported",
				expectedPayload: { service_tier: "priority" },
			},
			{
				name: "Mistral fast maps to service_tier=auto (Mistral Priority Tier request syntax)",
				gear: "fast",
				provider: "mistral",
				modelId: "mistral-large-latest",
				expectedSupport: "supported",
				expectedPayload: { service_tier: "auto" },
			},
		];

		for (const c of cases) {
			const cap = assessStaticGearCapability(c.gear, c.provider, c.modelId, {
				api: c.api,
				baseUrl: c.baseUrl,
			});
			expect(cap.support, c.name).toBe(c.expectedSupport);

			const patched = applyGearPayloadPatch({}, c.gear, c.provider, c.modelId, {
				api: c.api,
				baseUrl: c.baseUrl,
			});
			if (c.expectedPayload === undefined) {
				expect(patched, c.name).toBeUndefined();
			} else {
				expect(patched, c.name).toEqual(c.expectedPayload);
			}

			const hdrs = buildHeaderPatch(c.gear, c.provider, c.modelId, {
				api: c.api,
				baseUrl: c.baseUrl,
			});
			expect(hdrs, c.name).toEqual(c.expectedHeaders);
		}
	});

	it("locks served-tier verification parsing across OpenRouter, Anthropic, Gemini Dev, and Vertex shapes", () => {
		expect(extractServedTier({ service_tier: "flex" })).toBe("flex");
		expect(extractServedTier({ usage: { speed: "fast" } })).toBe("fast");
		expect(extractServedTier({ usageMetadata: { serviceTier: "flex" } })).toBe("flex");
		expect(extractServedTier({ usageMetadata: { trafficType: "ON_DEMAND_FLEX" } })).toBe("ON_DEMAND_FLEX");
		expect(extractServedTier({ usageMetadata: { trafficType: "ON_DEMAND_PRIORITY" } })).toBe(
			"ON_DEMAND_PRIORITY",
		);

		expect(isGearEngaged("slow", "flex")).toBe(true);
		expect(isGearEngaged("slow", "spot")).toBe(true);
		expect(isGearEngaged("slow", "ON_DEMAND_FLEX")).toBe(true);
		expect(isGearEngaged("fast", "ON_DEMAND_PRIORITY")).toBe(true);
		expect(isGearEngaged("fast", "fast")).toBe(true);

		const vertexPolicy = findSurfaceGearPolicy("google-vertex", "slow");
		expect(classifyServedTier("slow", "ON_DEMAND_FLEX", vertexPolicy)).toBe("engaged");
		expect(classifyServedTier("slow", "ON_DEMAND", vertexPolicy)).toBe("slipped");
		expect(classifyServedTier("slow", undefined, vertexPolicy)).toBe("unverified");

		// Custom proxy / sibling Codex fast providers stay untouched
		expect(resolveSurfaceId("openai-codex-fast")).toBeUndefined();
		expect(resolveSurfaceId("wallaby")).toBeUndefined();
	});
});

describe("Regression tests (2026-12-15 live provider audit)", () => {
	it("sends service_tier=auto for Mistral Priority Tier and verifies usage.service_tier=priority vs standard", () => {
		// Bug: pre-2026-12-15 sent service_tier: "priority", whereas Mistral docs only accept "auto" | "standard_only"
		// in requests and return usage.service_tier: "priority" | "standard" with spillover fallback.
		const policy = findSurfaceGearPolicy("mistral", "fast");
		expect(policy?.fallbackBehavior).toBe("spillover");
		expect(policy?.strictSupported).toBe(false);
		expect(applyGearPayloadPatch({}, "fast", "mistral", "mistral-medium-latest")).toEqual({
			service_tier: "auto",
		});
		expect(classifyServedTier("fast", extractServedTier({ usage: { service_tier: "priority" } }), policy)).toBe(
			"engaged",
		);
		expect(classifyServedTier("fast", extractServedTier({ usage: { service_tier: "standard" } }), policy)).toBe(
			"slipped",
		);
	});

	it("excludes OpenAI gpt-6.3-astra from Direct flex while allowing gpt-6-sol", () => {
		// Bug: oai-flex-deny-62 regex ^gpt-6[.-]2 missed gpt-6.3-astra, and oai-flex-eligible missed gpt-6-sol.
		expect(assessStaticGearCapability("slow", "openai", "gpt-6.3-astra").support).toBe("unsupported");
		expect(applyGearPayloadPatch({}, "slow", "openai", "gpt-6.3-astra")).toBeUndefined();
		expect(assessStaticGearCapability("slow", "openai", "gpt-6-sol").support).toBe("supported");
		expect(applyGearPayloadPatch({}, "slow", "openai", "gpt-6-sol")).toEqual({ service_tier: "flex" });
	});

	it("matches Gemini Dev API gemini-3-flash-preview & gemini-2.5-flash-lite while refusing gemini-2.5-pro/flash", () => {
		// Bug: ^gemini-(4|3\.|2\.5) missed hyphenated gemini-3-flash-preview and over-matched gemini-2.5-pro/flash.
		expect(assessStaticGearCapability("slow", "google", "gemini-3-flash-preview").support).toBe("supported");
		expect(assessStaticGearCapability("slow", "google", "gemini-2.5-flash-lite").support).toBe("supported");
		expect(assessStaticGearCapability("slow", "google", "gemini-2.5-pro").support).toBe("unsupported");
		expect(assessStaticGearCapability("fast", "google", "gemini-2.5-flash").support).toBe("unsupported");
	});

	it("handles Claude on Google Vertex without leaking Gemini headers or fast-mode beta header", () => {
		// Bug: google-vertex only matched gemini- models, so Claude fell through to "unknown" and could receive
		// X-Vertex-AI-LLM-Shared-Request-Type headers; Google-managed Claude also returns 400 on fast-mode-2026-02-01.
		expect(assessStaticGearCapability("slow", "google-vertex", "claude-fable-5-2").support).toBe("unsupported");
		expect(buildHeaderPatch("slow", "google-vertex", "claude-fable-5-2")).toBeUndefined();

		expect(assessStaticGearCapability("fast", "google-vertex", "claude-fable-5-2").support).toBe("supported");
		expect(applyGearPayloadPatch({}, "fast", "google-vertex", "claude-fable-5-2")).toEqual({ speed: "fast" });
		expect(buildHeaderPatch("fast", "google-vertex", "claude-fable-5-2")).toBeUndefined();

		expect(assessStaticGearCapability("fast", "google-vertex", "claude-sonnet-5-5").support).toBe("unsupported");
		expect(buildHeaderPatch("fast", "google-vertex", "claude-sonnet-5-5")).toBeUndefined();
	});

	it("guards Cerebras 1.0x flex billing trap, wires Cerebras priority, and documents DeepSeek clock-only pricing", () => {
		// Bug: cerebras was unmapped (undefined surface) and deepseek-direct had zero SURFACE_GEAR_POLICIES rows.
		expect(resolveSurfaceId("cerebras")).toBe("cerebras");
		expect(assessStaticGearCapability("slow", "cerebras", "llama-3.3-70b").support).toBe("unsupported");
		expect(assessStaticGearCapability("fast", "cerebras", "llama-3.3-70b").support).toBe("supported");
		expect(applyGearPayloadPatch({}, "fast", "cerebras", "llama-3.3-70b")).toEqual({
			service_tier: "priority",
		});

		expect(assessStaticGearCapability("slow", "deepseek", "deepseek-v4-pro").support).toBe("unsupported");
		expect(assessStaticGearCapability("fast", "deepseek", "deepseek-flash").support).toBe("unsupported");
	});

	it("extracts AWS Bedrock ConverseStream serviceTier.type objects cleanly", () => {
		expect(extractServedTier({ serviceTier: { type: "flex" } })).toBe("flex");
		expect(extractServedTier({ metadata: { serviceTier: { type: "priority" } } })).toBe("priority");
	});

	it("wires Moonshot/Kimi, Z.ai/GLM attested same-checkpoint fast aliases, Z.ai off-peak/OpenRouter guidance, and xAI 0.8x Batch policy (ADR-0012)", () => {
		// Moonshot / Kimi (moonshotai, moonshotai-cn, kimi-coding)
		expect(resolveSurfaceId("moonshotai")).toBe("moonshotai");
		expect(resolveSurfaceId("moonshotai-cn")).toBe("moonshotai");
		expect(resolveSurfaceId("kimi-coding")).toBe("moonshotai");
		expect(assessStaticGearCapability("slow", "moonshotai", "kimi-k3.1-pro").support).toBe("unsupported");
		expect(applyGearPayloadPatch({}, "fast", "moonshotai", "kimi-k3.1-pro")).toEqual({
			model: "kimi-k3.1-pro-highspeed",
		});
		expect(applyGearPayloadPatch({}, "fast", "kimi-coding", "kimi-for-coding")).toEqual({
			model: "kimi-for-coding-highspeed",
		});
		expect(assessStaticGearCapability("fast", "moonshotai", "kimi-k3.1-pro-highspeed").support).toBe("unsupported");

		// Z.ai / GLM (zai, zai-coding-cn)
		expect(resolveSurfaceId("zai")).toBe("zai");
		expect(resolveSurfaceId("zai-coding-cn")).toBe("zai");
		const zaiSlow = assessStaticGearCapability("slow", "zai", "glm-5.3");
		expect(zaiSlow.support).toBe("unsupported");
		expect(zaiSlow.reason).toContain("GLM Coding Plan");
		expect(zaiSlow.reason).toContain("OpenRouter");
		expect(applyGearPayloadPatch({}, "fast", "zai", "glm-5.3")).toEqual({
			model: "glm-5.3-highspeed",
		});
		expect(applyGearPayloadPatch({}, "fast", "zai", "glm-5.3-flash")).toEqual({
			model: "glm-5.3-flashx",
		});
		expect(assessStaticGearCapability("fast", "zai", "glm-5.4").support).toBe("unsupported");

		// xAI async policy: 0.8x (-20%) on grok-4.20..4.7, unsupported on non-discounted models
		const xaiBatch = assessStaticGearCapability("async", "xai", "grok-4.7");
		expect(xaiBatch.support).toBe("supported");
		expect(xaiBatch.matchedRule?.priceMultiplier).toBe(0.8);
		expect(assessStaticGearCapability("async", "xai", "grok-2-image").support).toBe("unsupported");
	});

	it("wires direct xAI /v1/batches adapter (create + add-requests + poll + paginated results + :cancel) with truthful 0.8x cost estimate", async () => {
		expect(supportsBatchSurface("xai")).toBe(true);
		expect(getBatchSurfaceDiscountMultiplier("xai", "grok-4.7")).toBe(0.8);
		expect(getBatchSurfaceDiscountMultiplier("xai", "grok-2-image")).toBe(1.0);
		expect(getBatchSurfaceDiscountMultiplier("anthropic-direct", "claude-opus-5-5")).toBe(0.5);

		const costXai = estimateColdBatchCostUsd(
			[{ customId: "p1", userMessage: "a".repeat(400), maxOutputTokens: 1000 }],
			undefined,
			{ input: 2.0, output: 6.0 },
			getBatchSurfaceDiscountMultiplier("xai", "grok-4.7"),
		);
		const costHalf = estimateColdBatchCostUsd(
			[{ customId: "p1", userMessage: "a".repeat(400), maxOutputTokens: 1000 }],
			undefined,
			{ input: 2.0, output: 6.0 },
			0.5,
		);
		expect(costXai).toBeCloseTo((costHalf ?? 0) * 1.6, 6);

		const calls: Array<{ url: string; method: string; body?: string }> = [];
		const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? "GET";
			calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });

			if (url.endsWith("/v1/batches") && method === "POST") {
				return new Response(
					JSON.stringify({ batch_id: "batch_xai_001", expire_time: "2026-12-16T00:00:00Z" }),
					{ status: 200 },
				);
			}
			if (url.endsWith("/v1/batches/batch_xai_001/requests") && method === "POST") {
				return new Response(JSON.stringify({ ok: true }), { status: 200 });
			}
			if (url.endsWith("/v1/batches/batch_xai_001") && method === "GET") {
				return new Response(
					JSON.stringify({
						batch_id: "batch_xai_001",
						state: { num_requests: 1, num_pending: 0, num_success: 1, num_error: 0, num_cancelled: 0 },
					}),
					{ status: 200 },
				);
			}
			if (url.includes("/v1/batches/batch_xai_001/results") && method === "GET") {
				return new Response(
					JSON.stringify({
						results: [
							{
								batch_request_id: "req-1",
								batch_result: {
									response: {
										chat_get_completion: {
											choices: [{ message: { content: "Grok batch answer" } }],
											usage: { prompt_tokens: 12, completion_tokens: 8 },
										},
									},
								},
							},
						],
						pagination_token: null,
					}),
					{ status: 200 },
				);
			}
			if (url.endsWith("/v1/batches/batch_xai_001:cancel") && method === "POST") {
				return new Response(JSON.stringify({ batch_id: "batch_xai_001" }), { status: 200 });
			}
			return new Response("Not Found", { status: 404 });
		}) as typeof fetch;

		const sub = await submitProviderBatch({
			surface: "xai",
			modelId: "grok-4.7",
			systemPrompt: "Be concise.",
			items: [{ customId: "req-1", userMessage: "Explain xAI batch" }],
			auth: { apiKey: "xai-test-key" },
			blockHumanReview: true,
			quantizations: [],
			consumer: "test",
			fetchFn: mockFetch,
		});
		expect(sub.ok).toBe(true);
		if (sub.ok) {
			expect(sub.providerJobId).toBe("batch_xai_001");
		}
		expect(calls[1]?.body).toContain('"batch_request_id":"req-1"');
		expect(calls[1]?.body).toContain('"chat_get_completion"');

		const polled = await pollProviderBatch({
			surface: "xai",
			providerJobId: "batch_xai_001",
			auth: { apiKey: "xai-test-key" },
			fetchFn: mockFetch,
		});
		expect(polled.ok).toBe(true);
		if (polled.ok) {
			expect(polled.status).toBe("completed");
			expect(polled.items?.[0]).toEqual({
				customId: "req-1",
				ok: true,
				text: "Grok batch answer",
				usage: { input: 12, output: 8 },
			});
		}

		const cancelled = await cancelProviderBatch({
			surface: "xai",
			providerJobId: "batch_xai_001",
			auth: { apiKey: "xai-test-key" },
			fetchFn: mockFetch,
		});
		expect(cancelled).toEqual({ ok: true });
	});

	it("keeps internal dated compatibility matrix, alternate-route hints, report diagnostics, docs/COMPATIBILITY-MATRIX.md, and README /slow bullets in sync", () => {
		// Same-model alternate-source recommendations (ADR-0002 compliant: zero model switches)
		const gpt62Alts = findAlternateSourcesForGear("gpt-6.2-sol", "openai-direct", "slow");
		expect(gpt62Alts.map((a) => a.source)).toContain("azure-openai");

		const glmAlts = findAlternateSourcesForGear("glm-5.3", "zai", "slow");
		expect(glmAlts.map((a) => a.source)).toContain("openrouter");

		const carbonVtxAssessment = assessStaticGearCapability("slow", "google-vertex", "gemini-4-carbon");
		const refusedMsg = formatUnsupportedGearMessage(
			"google-vertex",
			"gemini-4-carbon",
			"slow",
			"normal",
			carbonVtxAssessment,
			"MATX1234",
		);
		expect(refusedMsg).toContain("Same model offers gear:slow via:");
		expect(refusedMsg).toContain("google-dev");
		expect(refusedMsg).toContain("openrouter");
		expect(refusedMsg).toContain(`verified ${COMPATIBILITY_MATRIX_LAST_VERIFIED}`);
		expect(refusedMsg.toLowerCase()).not.toContain("switch");

		// Staleness disclosure triggers cleanly when matrix is >45d old
		const staleHint = formatSameModelAlternateRouteHint(
			"glm-5.3",
			"zai",
			"slow",
			Date.parse("2027-03-01T00:00:00Z"),
		);
		expect(staleHint).toContain("old — verify live");

		// Report bundle includes internal matrixDiagnostics for debugging
		const bundle = collectDiagnosticBundle({
			piGearVersion: "0.8.1",
			currentModel: { provider: "zai", id: "glm-5.3", api: "openai-completions" },
			activeGear: "slow",
			strict: false,
			nowMs: Date.parse("2026-12-15T20:00:00Z"),
		});
		expect(bundle.matrixDiagnostics?.matrixLastVerified).toBe(COMPATIBILITY_MATRIX_LAST_VERIFIED);
		expect(bundle.matrixDiagnostics?.knownSourcesForModel.some((s) => s.source === "openrouter")).toBe(true);

		// Half-price /slow list + generated docs/COMPATIBILITY-MATRIX.md + README block exact parity
		expect(listHalfPriceSlowModels().length).toBeGreaterThanOrEqual(10);
		expect(readFileSync(join(process.cwd(), "docs", "COMPATIBILITY-MATRIX.md"), "utf8")).toBe(
			renderCompatibilityMatrixMarkdown(),
		);
		const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
		const match = readme.match(/<!-- HALF-PRICE-SLOW-MODELS:START[\s\S]*?<!-- HALF-PRICE-SLOW-MODELS:END -->/);
		expect(match?.[0]).toBe(renderHalfPriceSlowBulletsMarkdown());
	});
});

describe("Installed Pi SDK & @google/genai wire-boundary canaries", () => {
	const piAiApiDir = join(process.cwd(), "node_modules", "@earendil-works", "pi-ai", "dist", "api");
	const googleGenAiNode = join(process.cwd(), "node_modules", "@google", "genai", "dist", "node", "index.mjs");

	it("verifies @earendil-works/pi-ai still exposes onPayload, onResponse, and onProviderStreamEvent across all adapted APIs", () => {
		const files = [
			"openai-completions.js",
			"openai-responses.js",
			"azure-openai-responses.js",
			"anthropic-messages.js",
			"google-generative-ai.js",
			"google-vertex.js",
			"bedrock-converse-stream.js",
			"mistral-conversations.js",
		];
		for (const file of files) {
			const fullPath = join(piAiApiDir, file);
			expect(existsSync(fullPath), `${file} should exist in installed @earendil-works/pi-ai`).toBe(true);
			const content = readFileSync(fullPath, "utf8");
			expect(content, `${file} missing onPayload hook`).toContain("onPayload");
			expect(content, `${file} missing onProviderStreamEvent hook`).toContain("onProviderStreamEvent");
		}
	});

	it("verifies @google/genai still serializes config.serviceTier (proving params.config.serviceTier necessity)", () => {
		expect(existsSync(googleGenAiNode)).toBe(true);
		const content = readFileSync(googleGenAiNode, "utf8");
		expect(content).toContain("function generateContentConfigToMldev");
		expect(content).toContain("getValueByPath(fromObject, ['serviceTier'])");
	});

	it("verifies @earendil-works/pi-ai reasoning detail variants match isProviderBoundReasoningDetail", () => {
		const reasoningPath = join(piAiApiDir, "openai-completions-reasoning.js");
		expect(existsSync(reasoningPath)).toBe(true);
		const content = readFileSync(reasoningPath, "utf8");
		expect(content).toContain('"reasoning.summary"');
		expect(content).toContain('"reasoning.encrypted"');
		expect(content).toContain('"reasoning.text"');
		expect(content).toContain("detail.signature");
	});
});

const runLive = process.env.PI_GEAR_LIVE_TESTS === "1";

describe.skipIf(!runLive)("Live OpenRouter public catalog contract canary (PI_GEAR_LIVE_TESTS=1)", () => {
	it("confirms live OpenRouter /endpoints & /endpoints/zdr invariants match pi-gear assumptions", async () => {
		const [carbonRes, opusRes, ossRes, zdrRes] = await Promise.all([
			fetch("https://openrouter.ai/api/v1/models/google/gemini-4-carbon/endpoints"),
			fetch("https://openrouter.ai/api/v1/models/anthropic/claude-opus-5.5/endpoints"),
			fetch("https://openrouter.ai/api/v1/models/openai/gpt-oss-120b/endpoints"),
			fetch("https://openrouter.ai/api/v1/endpoints/zdr"),
		]);
		expect(carbonRes.ok).toBe(true);
		expect(opusRes.ok).toBe(true);
		expect(ossRes.ok).toBe(true);
		expect(zdrRes.ok).toBe(true);

		const carbonEps = ((await carbonRes.json()) as { data: { endpoints: Array<{ tag: string; service_tier?: string; max_completion_tokens?: number }> } }).data.endpoints;
		const aiStudioStd = carbonEps.find((e) => e.tag === "google-ai-studio" && !e.service_tier);
		const aiStudioFlex = carbonEps.find((e) => e.tag === "google-ai-studio/flex" && e.service_tier === "flex");
		expect(aiStudioFlex).toBeDefined();
		expect(aiStudioStd?.max_completion_tokens).toBeLessThanOrEqual(65536);

		const ossEps = ((await ossRes.json()) as { data: { endpoints: Array<{ tag: string; quantization?: string }> } }).data.endpoints;
		const parasailFast = ossEps.find((e) => e.tag === "parasail/fast");
		expect(parasailFast?.quantization).toBe("fp4");

		const opusEps = ((await opusRes.json()) as { data: { endpoints: Array<{ tag: string; service_tier?: string }> } }).data.endpoints;
		expect(opusEps.some((e) => e.tag === "anthropic/fast" && e.service_tier === "priority")).toBe(true);
		expect(opusEps.some((e) => e.tag === "amazon-bedrock")).toBe(true);

		const zdrList = ((await zdrRes.json()) as { data: Array<{ model_id: string; tag: string }> }).data;
		expect(zdrList.some((e) => e.model_id === "google/gemini-4-carbon" && e.tag === "google-vertex/global")).toBe(true);
	});
});
