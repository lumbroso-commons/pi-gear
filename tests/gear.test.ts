import { describe, expect, it } from "vitest";
import {
	applyGearPayloadPatch,
	buildHeaderPatch,
	buildPayloadPatch,
	extractServedTier,
	formatTelegraphBadge,
	parseGearMode,
} from "../src/index.ts";

describe("pi-gear gearbox & engine-order telegraph", () => {
	it("normalizes gear aliases cleanly", () => {
		expect(parseGearMode("flex")).toBe("slow");
		expect(parseGearMode("economy")).toBe("slow");
		expect(parseGearMode("batch")).toBe("async");
		expect(parseGearMode("nitro")).toBe("fast");
		expect(parseGearMode("priority")).toBe("fast");
		expect(parseGearMode("off")).toBe("normal");
		expect(parseGearMode("bogus")).toBeUndefined();
	});

	it("maps OpenRouter slow/fast/ultrafast to service_tier and bounds runaway max_tokens (402 guard)", () => {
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
		expect(buildPayloadPatch("fast", "openrouter", "anthropic/claude-opus-5")).toEqual({ service_tier: "priority" });
		expect(buildPayloadPatch("normal", "openrouter", "google/gemini-4-carbon")).toBeUndefined();
	});

	it("maps Anthropic direct fast mode to speed: fast on Opus 4.8+ / 5+ / Fable 5.2+ and omits flex", () => {
		expect(buildPayloadPatch("fast", "anthropic", "claude-opus-5")).toEqual({ speed: "fast" });
		expect(buildPayloadPatch("fast", "anthropic", "claude-fable-5.2")).toEqual({ speed: "fast" });
		expect(buildPayloadPatch("fast", "anthropic", "claude-sonnet-4-5")).toEqual({ service_tier: "priority" });
		expect(buildPayloadPatch("slow", "anthropic", "claude-opus-5")).toBeUndefined();
	});

	it("maps Google Gemini async/slow/fast and Vertex shared-request headers", () => {
		expect(buildPayloadPatch("async", "google", "gemini-4-carbon")).toEqual({ service_tier: "deferred" });
		expect(buildPayloadPatch("slow", "google", "gemini-4-carbon")).toEqual({ service_tier: "flex" });
		expect(buildHeaderPatch("slow", "google-vertex")).toEqual({
			"X-Vertex-AI-LLM-Shared-Request-Type": "flex",
		});
	});

	it("renders Mint 5's engaged vs. slipped engine-order telegraph states accurately", () => {
		expect(formatTelegraphBadge("slow", "flex")).toBe("⚙️ gear:slow · engaged (flex -50%)");
		expect(formatTelegraphBadge("fast", "priority")).toBe("⚡ gear:fast · engaged (priority)");
		expect(formatTelegraphBadge("fast", "default")).toBe("⚠️ gear slipped (fast → served default)");
		expect(formatTelegraphBadge("slow", "standard")).toBe("⚠️ gear slipped (slow → served standard)");
		expect(extractServedTier({ usage: { service_tier: "priority" } })).toBe("priority");
	});
});
