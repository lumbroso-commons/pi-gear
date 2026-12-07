/**
 * pi-gear — Universal cost-vs-time gearbox & engine-order telegraph for Pi.
 *
 * Named by Mint 5 (Claude Fable 5, Lumbroso HQ ledger №145); built by Graphite 4 (Gemini 4 Carbon).
 *
 * Commands (universal functional taxonomy — vendor-neutral):
 *   /slow                      Toggle 50%-off `slow` gear on/off for this session
 *   /fast                      Toggle priority `fast` gear on/off for this session
 *   /async                     Toggle queued/deferred `async` gear on/off for this session
 *   /gear [gear|status|off]    Shift or inspect gear (`async`, `slow`, `normal`, `fast`, `ultrafast`, `status`)
 *
 * CLI Flag:
 *   pi --gear slow
 *
 * MIT License © 2026 Jérémie Lumbroso.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export type GearMode = "async" | "slow" | "normal" | "fast" | "ultrafast";

interface GearStateEntry {
	gear: GearMode;
}

interface OpenRouterEndpoint {
	tag?: string;
	service_tier?: string | null;
	pricing?: {
		prompt?: string;
		completion?: string;
	};
}

const CUSTOM_ENTRY_TYPE = "pi-gear.state";
const VALID_GEARS = new Set<GearMode>(["async", "slow", "normal", "fast", "ultrafast"]);
const DEFAULT_TIER_MAX_OUTPUT_TOKENS = 65536;

const GEAR_ALIASES: Record<string, GearMode> = {
	async: "async",
	batch: "async",
	deferred: "async",
	slow: "slow",
	flex: "slow",
	economy: "slow",
	normal: "normal",
	standard: "normal",
	default: "normal",
	off: "normal",
	fast: "fast",
	priority: "fast",
	nitro: "fast",
	ultrafast: "ultrafast",
};

export function parseGearMode(raw: string | undefined): GearMode | undefined {
	if (!raw) return undefined;
	return GEAR_ALIASES[raw.trim().toLowerCase()];
}

export function buildPayloadPatch(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
): Record<string, unknown> | undefined {
	if (gear === "normal" || !provider) return undefined;
	const p = provider.toLowerCase();

	if (p === "openrouter") {
		if (gear === "slow" || gear === "async") return { service_tier: "flex" };
		if (gear === "fast") return { service_tier: "priority" };
		if (gear === "ultrafast") return { service_tier: "ultrafast" };
		return undefined;
	}

	if (p === "openai" || p === "openai-codex" || p.startsWith("openai-")) {
		if (gear === "slow" || gear === "async") return { service_tier: "flex" };
		if (gear === "fast") return { service_tier: "priority" };
		if (gear === "ultrafast") return { service_tier: "ultrafast" };
		return undefined;
	}

	if (p === "google") {
		if (gear === "async") return { service_tier: "deferred" };
		if (gear === "slow") return { service_tier: "flex" };
		if (gear === "fast" || gear === "ultrafast") return { service_tier: "priority" };
		return undefined;
	}

	if (p === "anthropic" || p.startsWith("anthropic-")) {
		if (gear === "fast" || gear === "ultrafast") {
			const m = (modelId ?? "").toLowerCase();
			if (
				m.includes("opus-4-8") ||
				m.includes("opus-4.8") ||
				m.includes("opus-5") ||
				m.includes("fable-5.2") ||
				m.includes("fable-5-2")
			) {
				return { speed: "fast" };
			}
			return { service_tier: "priority" };
		}
		return undefined;
	}

	return undefined;
}

export function applyGearPayloadPatch(
	payload: Record<string, unknown>,
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
): Record<string, unknown> | undefined {
	const patch = buildPayloadPatch(gear, provider, modelId);
	const isOpenRouter = provider?.toLowerCase() === "openrouter";
	if (!patch && !isOpenRouter) return undefined;

	const next: Record<string, unknown> = { ...payload, ...(patch ?? {}) };
	let mutated = Boolean(patch);

	// OpenRouter pre-authorizes `max_tokens * output_price` against daily anti-theft
	// API-key credit limits on EVERY request (including `normal` gear on 1M-output
	// models like `google/gemini-4-hydrogen` and `google/gemini-4-carbon`, which
	// otherwise reserve $7.50–$9.40 upfront per turn and fail with HTTP 402).
	// Bounding runaway >64k `max_tokens` keeps the user's daily safety cap working
	// without false 402 rejections.
	if (isOpenRouter) {
		if (typeof next.max_tokens === "number" && next.max_tokens > DEFAULT_TIER_MAX_OUTPUT_TOKENS) {
			next.max_tokens = DEFAULT_TIER_MAX_OUTPUT_TOKENS;
			mutated = true;
		} else if (
			patch &&
			next.max_tokens === undefined &&
			next.max_completion_tokens === undefined &&
			next.max_output_tokens === undefined
		) {
			next.max_tokens = DEFAULT_TIER_MAX_OUTPUT_TOKENS;
			mutated = true;
		}
		if (typeof next.max_completion_tokens === "number" && next.max_completion_tokens > DEFAULT_TIER_MAX_OUTPUT_TOKENS) {
			next.max_completion_tokens = DEFAULT_TIER_MAX_OUTPUT_TOKENS;
			mutated = true;
		}
		if (typeof next.max_output_tokens === "number" && next.max_output_tokens > DEFAULT_TIER_MAX_OUTPUT_TOKENS) {
			next.max_output_tokens = DEFAULT_TIER_MAX_OUTPUT_TOKENS;
			mutated = true;
		}
	}
	return mutated ? next : undefined;
}

export function buildHeaderPatch(gear: GearMode, provider: string | undefined): Record<string, string> | undefined {
	if (gear === "normal" || !provider) return undefined;
	if (provider.toLowerCase() === "google-vertex") {
		if (gear === "slow" || gear === "async") {
			return { "X-Vertex-AI-LLM-Shared-Request-Type": "flex" };
		}
		if (gear === "fast" || gear === "ultrafast") {
			return { "X-Vertex-AI-LLM-Shared-Request-Type": "priority" };
		}
	}
	return undefined;
}

export function extractServedTier(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (typeof rec.service_tier === "string" && rec.service_tier) {
		return rec.service_tier;
	}
	if (rec.usage && typeof rec.usage === "object") {
		const u = rec.usage as Record<string, unknown>;
		if (typeof u.service_tier === "string" && u.service_tier) {
			return u.service_tier;
		}
	}
	if (rec.response && typeof rec.response === "object") {
		const r = rec.response as Record<string, unknown>;
		if (typeof r.service_tier === "string" && r.service_tier) {
			return r.service_tier;
		}
	}
	return undefined;
}

/** True when the engine room's reply pointer (`servedTier`) matches the bridge's order (`gear`). */
export function isGearEngaged(gear: GearMode, servedTier: string): boolean {
	const s = servedTier.toLowerCase();
	switch (gear) {
		case "async":
			return s === "deferred" || s === "flex" || s === "batch";
		case "slow":
			return s === "flex";
		case "fast":
			return s === "priority" || s === "fast" || s === "turbo" || s === "highspeed" || s === "prime";
		case "ultrafast":
			return s === "ultrafast";
		case "normal":
			return s === "default" || s === "standard";
	}
}

export function formatTelegraphBadge(gear: GearMode, servedTier?: string): string | undefined {
	if (gear === "normal") return undefined;
	if (servedTier) {
		if (isGearEngaged(gear, servedTier)) {
			const icon = gear === "fast" ? "⚡" : gear === "ultrafast" ? "⚡⚡" : gear === "async" ? "🌙" : "⚙️";
			const rateNote = gear === "slow" || gear === "async" ? " -50%" : "";
			return `${icon} gear:${gear} · engaged (${servedTier}${rateNote})`;
		}
		return `⚠️ gear slipped (${gear} → served ${servedTier})`;
	}
	switch (gear) {
		case "async":
			return "🌙 gear:async (overnight freight -50%)";
		case "slow":
			return "⚙️ gear:slow (flex -50%)";
		case "fast":
			return "⚡ gear:fast (priority)";
		case "ultrafast":
			return "⚡⚡ gear:ultrafast";
	}
}

function fmtPerMillion(perToken: string | undefined): string {
	const val = Number(perToken);
	if (!Number.isFinite(val)) return "?";
	return `$${(val * 1_000_000).toFixed(2)}`;
}

async function describeOpenRouterTiers(modelId: string): Promise<string> {
	try {
		const resp = await fetch(`https://openrouter.ai/api/v1/models/${modelId}/endpoints`, {
			signal: AbortSignal.timeout(4000),
		});
		if (!resp.ok) return `(OpenRouter endpoints HTTP ${resp.status})`;
		const body = (await resp.json()) as { data?: { endpoints?: OpenRouterEndpoint[] } };
		const eps = body.data?.endpoints ?? [];
		if (eps.length === 0) return "(no endpoint metadata listed)";
		const lines = eps.map((ep) => {
			const tier = ep.service_tier ?? "standard";
			return `  • ${ep.tag ?? "?"} [${tier}]: ${fmtPerMillion(ep.pricing?.prompt)}/M in · ${fmtPerMillion(ep.pricing?.completion)}/M out`;
		});
		return lines.join("\n");
	} catch {
		return "(could not fetch OpenRouter endpoint pricing — offline or timeout)";
	}
}

export default function piGearExtension(pi: ExtensionAPI) {
	let activeGear: GearMode = "normal";
	let lastServedTier: string | undefined;
	let currentProvider: string | undefined;
	let currentModelId: string | undefined;

	pi.registerFlag("gear", {
		type: "string",
		description: "Initial inference gear: async | slow | normal | fast | ultrafast",
	});

	function updateUi(ctx: ExtensionContext): void {
		if (!ctx.hasUI) return;
		ctx.ui.setStatus("pi-gear", formatTelegraphBadge(activeGear, lastServedTier));
	}

	function syncModelContext(ctx: ExtensionContext): void {
		currentProvider = ctx.model?.provider;
		currentModelId = ctx.model?.id;
	}

	function restoreBranchGear(ctx: ExtensionContext): void {
		syncModelContext(ctx);
		const flagRaw = pi.getFlag("gear");
		const fromFlag = typeof flagRaw === "string" ? parseGearMode(flagRaw) : undefined;

		let restored: GearMode | undefined;
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
				const data = entry.data as Partial<GearStateEntry> | undefined;
				if (data?.gear && VALID_GEARS.has(data.gear)) {
					restored = data.gear;
				}
			}
		}

		activeGear = restored ?? fromFlag ?? "normal";
		lastServedTier = undefined;
		updateUi(ctx);
	}

	function shiftGear(next: GearMode, ctx: ExtensionContext): void {
		syncModelContext(ctx);
		activeGear = next;
		lastServedTier = undefined;
		pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, { gear: next });
		updateUi(ctx);
		if (ctx.hasUI) {
			const label = next === "normal" ? "● gear:normal (standard tier)" : (formatTelegraphBadge(next) ?? next);
			ctx.ui.notify(label, "info");
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		restoreBranchGear(ctx);
	});

	pi.on("session_tree", async (_event, ctx) => {
		restoreBranchGear(ctx);
	});

	pi.on("model_select", async (event, ctx) => {
		currentProvider = event.model.provider;
		currentModelId = event.model.id;
		lastServedTier = undefined;
		updateUi(ctx);
	});

	pi.on("before_provider_request", (event, ctx) => {
		syncModelContext(ctx);
		if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
			return undefined;
		}
		return applyGearPayloadPatch(
			event.payload as Record<string, unknown>,
			activeGear,
			currentProvider,
			currentModelId,
		);
	});

	pi.on("before_provider_headers", (event, ctx) => {
		syncModelContext(ctx);
		const hdrs = buildHeaderPatch(activeGear, currentProvider);
		if (!hdrs) return;
		for (const [k, v] of Object.entries(hdrs)) {
			event.headers[k] = v;
		}
	});

	pi.on("after_provider_response", (event, ctx) => {
		const geminiTier =
			event.headers["x-gemini-service-tier"] ?? event.headers["x-vertex-ai-llm-shared-request-type"];
		if (geminiTier && activeGear !== "normal") {
			lastServedTier = geminiTier.toLowerCase();
			updateUi(ctx);
		}
	});

	pi.on("provider_stream_event", (event, ctx) => {
		if (activeGear === "normal") return;
		const tier = extractServedTier(event.data);
		if (tier && tier !== lastServedTier) {
			lastServedTier = tier;
			updateUi(ctx);
		}
	});

	pi.registerCommand("slow", {
		description: "Toggle 50%-off slow gear on or off for this session",
		handler: async (_args, ctx) => {
			shiftGear(activeGear === "slow" ? "normal" : "slow", ctx);
		},
	});

	pi.registerCommand("async", {
		description: "Toggle async (overnight freight -50%) gear on or off for this session",
		handler: async (_args, ctx) => {
			shiftGear(activeGear === "async" ? "normal" : "async", ctx);
		},
	});

	pi.registerCommand("fast", {
		description: "Toggle priority fast gear on or off for this session",
		handler: async (_args, ctx) => {
			shiftGear(activeGear === "fast" ? "normal" : "fast", ctx);
		},
	});

	pi.registerCommand("gear", {
		description: "Shift or inspect inference gear: /gear [async | slow | normal | fast | ultrafast | status | off]",
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			const trimmed = (args ?? "").trim();
			if (!trimmed || trimmed.toLowerCase() === "status") {
				const telegraph =
					activeGear === "normal"
						? "normal (standard)"
						: (formatTelegraphBadge(activeGear, lastServedTier) ?? activeGear);
				let msg = `Telegraph: ${telegraph}\nActive model: ${currentProvider ?? "?"}/${currentModelId ?? "?"}`;
				if (currentProvider === "openrouter" && currentModelId) {
					const tiers = await describeOpenRouterTiers(currentModelId);
					msg += `\nOpenRouter endpoints for ${currentModelId}:\n${tiers}`;
				}
				if (ctx.hasUI) ctx.ui.notify(msg, "info");
				return;
			}
			const parsed = parseGearMode(trimmed);
			if (!parsed) {
				if (ctx.hasUI) {
					ctx.ui.notify(
						`Unknown gear "${trimmed}". Choose: async, slow (flex), normal, fast (priority), ultrafast, or status.`,
						"warning",
					);
				}
				return;
			}
			shiftGear(parsed, ctx);
		},
	});
}
