import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import piGearExtension, {
	applyGearPayloadPatch,
	assessOpenRouterEndpoints,
	assessStaticGearCapability,
	buildHeaderPatch,
	buildPayloadPatch,
	extractServedTier,
	formatTelegraphBadge,
	formatUnsupportedGearMessage,
	generateIncidentCode,
	parseGearCommandArgs,
	parseGearMode,
	resolveGearCapability,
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
		expect(parseGearCommandArgs("--strict fast")).toEqual({ action: "shift", gear: "fast", strict: true });
		expect(parseGearCommandArgs("nostrict")).toEqual({ action: "shift", strict: false });
		expect(parseGearCommandArgs("retry")).toEqual({ action: "retry" });
		expect(parseGearCommandArgs("probe")).toEqual({ action: "retry" });
		expect(parseGearCommandArgs("status")).toEqual({ action: "status" });
	});

	it("maps OpenRouter tiers, bounds runaway max_tokens (402 guard), and enforces strict allow_fallbacks: false uniformly", () => {
		const patched = applyGearPayloadPatch(
			{ model: "google/gemini-4-carbon", max_tokens: 938547 },
			"slow",
			"openrouter",
			"google/gemini-4-carbon",
		);
		expect(patched).toEqual({
			model: "google/gemini-4-carbon",
			service_tier: "flex",
			max_tokens: 65536,
		});

		const normalCapped = applyGearPayloadPatch(
			{ model: "google/gemini-4-hydrogen", max_tokens: 1048576 },
			"normal",
			"openrouter",
			"google/gemini-4-hydrogen",
		);
		expect(normalCapped).toEqual({
			model: "google/gemini-4-hydrogen",
			max_tokens: 65536,
		});

		// Uniform strict economy/SLA lock preserves existing provider routing keys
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
				allow_fallbacks: false,
			});
		}

		expect(buildPayloadPatch("fast", "openrouter", "anthropic/claude-opus-5")).toEqual({ service_tier: "priority" });
		expect(buildPayloadPatch("normal", "openrouter", "google/gemini-4-carbon")).toBeUndefined();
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

	it("maps Google Gemini async/slow/fast and Vertex shared-request headers", () => {
		expect(buildPayloadPatch("async", "google", "gemini-4-carbon")).toEqual({ service_tier: "deferred" });
		expect(buildPayloadPatch("slow", "google", "gemini-4-carbon")).toEqual({ service_tier: "flex" });
		expect(buildHeaderPatch("slow", "google-vertex")).toEqual({
			"X-Vertex-AI-LLM-Shared-Request-Type": "flex",
		});
	});

	it("formats engaged, strict, and slipped->1x telegraph badges truthfully", () => {
		expect(formatTelegraphBadge("slow", "flex")).toBe("⚙️ gear:slow · engaged (flex -50%)");
		expect(formatTelegraphBadge("slow", "flex", { strict: true })).toBe(
			"⚙️ gear:slow [strict] · engaged (flex -50%)",
		);
		expect(formatTelegraphBadge("fast", "priority")).toBe("⚡ gear:fast · engaged (priority)");
		expect(formatTelegraphBadge("fast", "default")).toBe("⚠️ gear:fast · slipped→1× (busy)");
		expect(formatTelegraphBadge("slow", "standard", { retrying: true })).toBe(
			"⚠️ gear:slow · slipped→1× (busy, retrying)",
		);
		expect(extractServedTier({ usage: { service_tier: "priority" } })).toBe("priority");
	});

	it("caches OpenRouter endpoints just-in-time per model and falls back cleanly offline", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		let fetchCount = 0;

		const liveFetch = (async () => {
			fetchCount += 1;
			return new Response(
				JSON.stringify({
					data: {
						endpoints: [
							{ tag: "google-ai-studio/flex", service_tier: "flex" },
							{ tag: "google-vertex/global", service_tier: null },
						],
					},
				}),
				{ status: 200 },
			);
		}) as unknown as typeof fetch;

		const first = await resolveGearCapability("slow", "openrouter", "google/gemini-4-carbon", {
			cachePath,
			nowMs: 1000,
			fetchImpl: liveFetch,
		});
		expect(first.support).toBe("supported");
		expect(first.source).toBe("live");
		expect(fetchCount).toBe(1);

		const second = await resolveGearCapability("fast", "openrouter", "google/gemini-4-carbon", {
			cachePath,
			nowMs: 2000,
			fetchImpl: liveFetch,
		});
		expect(second.support).toBe("unsupported");
		expect(second.source).toBe("cache");
		expect(fetchCount).toBe(1);

		// Offline on uncached model gracefully returns "unknown" instead of blocking
		const offlineFetch = (async () => {
			throw new Error("offline");
		}) as unknown as typeof fetch;
		const offlineResult = await resolveGearCapability("slow", "openrouter", "openai/gpt-6-astra", {
			cachePath,
			nowMs: 3000,
			fetchImpl: offlineFetch,
		});
		expect(offlineResult.support).toBe("unknown");
	});

	it("refuses unsupported gears truthfully with an 8-char base32 incident code and zero model-switching hints", () => {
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

		const orOnlyStd = assessOpenRouterEndpoints("slow", [{ tag: "openai/default", service_tier: null }], "live");
		expect(orOnlyStd.support).toBe("unsupported");
		expect(orOnlyStd.supportedGears).toEqual(["normal"]);
	});
});

describe("Regression tests", () => {
	it("never sends speed: fast to retired Opus 4.6/4.8 or invalid service_tier: priority on Anthropic", () => {
		// Bug: pre-ADR-0002 buildPayloadPatch sent speed: "fast" to claude-opus-4-8 (removed Nov 30, 2026)
		// and sent invalid service_tier: "priority" to other Anthropic models (Messages API only accepts auto/standard_only).
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-4-8")).toBeUndefined();
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-4-6")).toBeUndefined();
		expect(buildPayloadPatch("fast", "anthropic", "claude-sonnet-4-5")).toBeUndefined();
		expect(buildPayloadPatch("slow", "anthropic", "claude-opus-5-5")).toBeUndefined();
		expect(assessStaticGearCapability("fast", "anthropic", "claude-opus-4-8").support).toBe("unsupported");
		expect(assessStaticGearCapability("fast", "anthropic", "claude-sonnet-4-5").support).toBe("unsupported");
		// Unrecognized future Anthropic model passes through as "unknown" so new releases are not blocked
		expect(assessStaticGearCapability("fast", "anthropic", "claude-opus-7").support).toBe("unknown");
	});

	it("keeps slow armed across capacity spillover turns and recovers automatically (2026-12-08 live incident)", async () => {
		// Regression for consulate-graphite-seat incident: evening flex spillover returned served tier "default"
		// ($4/$20 instead of $2/$10). pi-gear must explain the spillover once, keep slow armed on every subsequent
		// turn, reflect /gear retry truthfully, and flip back to engaged as soon as flex capacity returns.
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

		piGearExtension(piStub as any);

		const ctx = {
			hasUI: true,
			model: { provider: "google", id: "gemini-4-carbon" },
			sessionManager: { getBranch: () => [] },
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
		expect(statuses.at(-1)).toBe("⚙️ gear:slow (flex -50%)");

		// Turn 1: provider spills over to default
		const req1 = handlers.get("before_provider_request")![0]({ payload: { model: "gemini-4-carbon" } }, ctx);
		expect(req1).toEqual({ model: "gemini-4-carbon", service_tier: "flex" });

		handlers.get("provider_stream_event")![0]({ data: { usage: { service_tier: "default" } } }, ctx);
		expect(statuses.at(-1)).toBe("⚠️ gear:slow · slipped→1× (busy)");
		expect(notifications.at(-1)?.msg).toContain("at capacity on this turn");

		// Turn 2: slow remains armed and still requests flex
		const req2 = handlers.get("before_provider_request")![0]({ payload: { model: "gemini-4-carbon" } }, ctx);
		expect(req2).toEqual({ model: "gemini-4-carbon", service_tier: "flex" });

		// User explicitly activates /gear retry -> retrying shows truthfully on subsequent slip
		await commands.get("gear")!("retry", ctx);
		handlers.get("provider_stream_event")![0]({ data: { usage: { service_tier: "default" } } }, ctx);
		expect(statuses.at(-1)).toBe("⚠️ gear:slow · slipped→1× (busy, retrying)");

		// Turn 3: flex pool clears -> flips back to engaged and clears retrying
		handlers.get("provider_stream_event")![0]({ data: { usage: { service_tier: "flex" } } }, ctx);
		expect(statuses.at(-1)).toBe("⚙️ gear:slow · engaged (flex -50%)");
	});
});
