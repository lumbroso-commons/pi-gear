/**
 * pi-gear — Universal cost-vs-time gearbox & engine-order telegraph for Pi.
 *
 * Named by Mint 5 (Claude Fable 5, Lumbroso HQ ledger №145); built by Graphite 4 & Pinion 4.
 *
 * Core Invariants (ADR-0001, ADR-0002, ADR-0003):
 *   - No Model Switching: a session is an individual mind; pi-gear never swaps models or
 *     suggests switching to another model when a gear is unavailable.
 *   - Upfront Capability Honesty: refuse gears known unsupported for the active model with
 *     an 8-char base32 incident code; query OpenRouter endpoints just-in-time and cache locally.
 *   - Truthful Engine-Order Telegraph: distinguish engaged vs. temporal capacity spillover
 *     (`slipped→1×`) and never disarm activeGear on a capacity slip.
 *
 * Commands (universal functional taxonomy — vendor-neutral):
 *   /slow [strict]                  Toggle 50%-off `slow` gear on/off for this session
 *   /fast [strict]                  Toggle priority `fast` gear on/off for this session
 *   /async [strict]                 Toggle queued/deferred `async` gear on/off for this session
 *   /gear [gear|strict|retry|status|off]
 *
 * CLI Flags:
 *   pi --gear slow [--strict] [--auto-retry]
 *
 * MIT License © 2026 Jérémie Lumbroso.
 */

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export type GearMode = "async" | "slow" | "normal" | "fast" | "ultrafast";
export type CapabilitySupport = "supported" | "unsupported" | "unknown";

export interface GearStateEntry {
	gear: GearMode;
	strict?: boolean;
	autoRetry?: boolean;
}

export interface OpenRouterEndpoint {
	tag?: string;
	service_tier?: string | null;
	pricing?: {
		prompt?: string;
		completion?: string;
	};
}

export interface CapabilityAssessment {
	support: CapabilitySupport;
	source: "static" | "cache" | "live" | "unknown";
	reason: string;
	supportedGears: GearMode[];
}

export interface GearCacheFile {
	version: 1;
	models: Record<
		string,
		{
			fetchedAt: number;
			endpoints: OpenRouterEndpoint[];
		}
	>;
}

export interface GearIncidentRecord {
	ts: string;
	code: string;
	kind: "unsupported_gear" | "strict_slip";
	provider: string;
	modelId: string;
	requestedGear: GearMode;
	servedTier?: string;
	strict: boolean;
	detail: string;
}

const CUSTOM_ENTRY_TYPE = "pi-gear.state";
const VALID_GEARS = new Set<GearMode>(["async", "slow", "normal", "fast", "ultrafast"]);
const DEFAULT_TIER_MAX_OUTPUT_TOKENS = 65536;
const OPENROUTER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const DEFAULT_GEAR_CACHE_PATH = join(homedir(), ".pi", "agent", "gear-cache.json");
export const DEFAULT_GEAR_ERRORS_PATH = join(homedir(), ".pi", "agent", "gear-errors.jsonl");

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

export interface ParsedGearCommand {
	action: "status" | "retry" | "shift" | "invalid";
	gear?: GearMode;
	strict?: boolean;
	raw?: string;
}

export function parseGearCommandArgs(args: string | undefined): ParsedGearCommand {
	const trimmed = (args ?? "").trim();
	if (!trimmed) return { action: "status" };
	const tokens = trimmed.split(/\s+/).filter(Boolean);

	let strict: boolean | undefined;
	const remaining: string[] = [];
	for (const tok of tokens) {
		const lower = tok.toLowerCase();
		if (lower === "strict" || lower === "--strict") {
			strict = true;
		} else if (lower === "nostrict" || lower === "--no-strict" || lower === "no-strict") {
			strict = false;
		} else {
			remaining.push(tok);
		}
	}

	if (remaining.length === 0) {
		return { action: "shift", strict };
	}
	if (remaining.length === 1) {
		const lower = remaining[0]!.toLowerCase();
		if (lower === "status") return { action: "status" };
		if (lower === "retry" || lower === "probe") return { action: "retry" };
		const gear = parseGearMode(remaining[0]);
		if (gear) return { action: "shift", gear, strict };
	}
	return { action: "invalid", raw: trimmed };
}

function normalizeModelId(modelId: string | undefined): string {
	return (modelId ?? "").trim().toLowerCase();
}

export function isAnthropicFastModel(modelId: string | undefined): boolean {
	const m = normalizeModelId(modelId);
	if (!m) return false;
	return (
		m.includes("fable-5-2") ||
		m.includes("fable-5.2") ||
		m.includes("mythos-5-2") ||
		m.includes("mythos-5.2") ||
		m.includes("opus-5-5") ||
		m.includes("opus-5.5") ||
		/(^|[-/])opus-5($|[-@/])/.test(m)
	);
}

export function needsAnthropicFastBetaHeader(modelId: string | undefined): boolean {
	const m = normalizeModelId(modelId);
	if (!m) return false;
	return /(^|[-/])opus-5($|[-@/])/.test(m) && !m.includes("opus-5-5") && !m.includes("opus-5.5");
}

function isKnownAnthropicUnsupportedFastModel(modelId: string | undefined): boolean {
	const m = normalizeModelId(modelId);
	if (!m) return false;
	if (isAnthropicFastModel(m)) return false;
	return (
		m.includes("opus-4-6") ||
		m.includes("opus-4.6") ||
		m.includes("opus-4-7") ||
		m.includes("opus-4.7") ||
		m.includes("opus-4-8") ||
		m.includes("opus-4.8") ||
		m.includes("opus-4-5") ||
		m.includes("opus-4.5") ||
		m.includes("fable-5-1") ||
		m.includes("fable-5.1") ||
		/(^|[-/])fable-5($|[-@/])/.test(m) ||
		m.includes("mythos-5-1") ||
		m.includes("mythos-5.1") ||
		/(^|[-/])mythos-5($|[-@/])/.test(m) ||
		m.includes("mythos-preview") ||
		m.includes("sonnet-") ||
		m.includes("haiku-")
	);
}

/**
 * Static baseline capability matrix per ADR-0002 (no network I/O).
 * Unknown/unrecognized model IDs return "unknown" so new models are never falsely blocked.
 */
export function assessStaticGearCapability(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
): CapabilityAssessment {
	if (gear === "normal") {
		return {
			support: "supported",
			source: "static",
			reason: "normal uses standard provider routing",
			supportedGears: ["normal"],
		};
	}
	if (!provider) {
		return {
			support: "unknown",
			source: "unknown",
			reason: "no active provider selected",
			supportedGears: ["normal"],
		};
	}

	const p = provider.toLowerCase();
	const m = normalizeModelId(modelId);

	if (p === "anthropic" || p.startsWith("anthropic-")) {
		const supported: GearMode[] = ["normal"];
		if (isAnthropicFastModel(m)) supported.push("fast");

		if (gear === "slow") {
			return {
				support: "unsupported",
				source: "static",
				reason: "Anthropic Direct has no synchronous flex tier (50% discount is async Message Batches only)",
				supportedGears: supported,
			};
		}
		if (gear === "async") {
			return {
				support: "unsupported",
				source: "static",
				reason: "Anthropic Direct streaming turns do not support inline deferred service_tier",
				supportedGears: supported,
			};
		}
		if (gear === "ultrafast") {
			return {
				support: "unsupported",
				source: "static",
				reason: "Anthropic Direct has no ultrafast tier",
				supportedGears: supported,
			};
		}
		if (gear === "fast") {
			if (isAnthropicFastModel(m)) {
				return {
					support: "supported",
					source: "static",
					reason: "Anthropic fast mode (speed: fast) is documented for this model",
					supportedGears: supported,
				};
			}
			if (isKnownAnthropicUnsupportedFastModel(m)) {
				return {
					support: "unsupported",
					source: "static",
					reason: `Anthropic fast mode (speed: fast) is not active on ${modelId}`,
					supportedGears: supported,
				};
			}
			return {
				support: "unknown",
				source: "unknown",
				reason: `unrecognized Anthropic model ${modelId ?? "?"}; telegraph will verify served tier`,
				supportedGears: supported,
			};
		}
	}

	if (p === "google" || p === "google-vertex") {
		const supported: GearMode[] = ["normal", "slow", "fast", "async"];
		if (gear === "ultrafast") {
			return {
				support: "unsupported",
				source: "static",
				reason: `${provider} does not expose an ultrafast tier`,
				supportedGears: supported,
			};
		}
		if (!m || m.includes("gemini-")) {
			return {
				support: "supported",
				source: "static",
				reason: `${provider} supports flex, priority, and deferred tiers`,
				supportedGears: supported,
			};
		}
		return {
			support: "unknown",
			source: "unknown",
			reason: `unrecognized ${provider} model ${modelId}`,
			supportedGears: supported,
		};
	}

	if (p === "openai" || p === "openai-codex" || p.startsWith("openai-")) {
		const supported: GearMode[] = ["normal", "slow", "fast", "async"];
		if (m.includes("o3") || m.includes("o4-mini") || m.includes("gpt-5") || m.includes("gpt-6")) {
			return {
				support: gear === "ultrafast" ? "unknown" : "supported",
				source: gear === "ultrafast" ? "unknown" : "static",
				reason:
					gear === "ultrafast"
						? `ultrafast availability is unverified on ${provider}/${modelId}`
						: `${provider} supports flex and priority service_tier`,
				supportedGears: supported,
			};
		}
		return {
			support: "unknown",
			source: "unknown",
			reason: `tier support on ${provider}/${modelId ?? "?"} is unverified offline`,
			supportedGears: ["normal"],
		};
	}

	if (p === "openrouter") {
		return {
			support: "unknown",
			source: "unknown",
			reason: "OpenRouter tier support depends on per-model endpoint catalog",
			supportedGears: ["normal"],
		};
	}

	return {
		support: "unknown",
		source: "unknown",
		reason: `no static tier profile for provider ${provider}`,
		supportedGears: ["normal"],
	};
}

export function assessOpenRouterEndpoints(
	gear: GearMode,
	endpoints: OpenRouterEndpoint[],
	source: "cache" | "live",
): CapabilityAssessment {
	if (gear === "normal") {
		return {
			support: "supported",
			source,
			reason: "normal uses standard OpenRouter routing",
			supportedGears: ["normal"],
		};
	}
	if (endpoints.length === 0) {
		return {
			support: "unknown",
			source: "unknown",
			reason: "OpenRouter returned no endpoint metadata",
			supportedGears: ["normal"],
		};
	}

	const hasFlex = endpoints.some((ep) => ep.service_tier?.toLowerCase() === "flex");
	const hasPriority = endpoints.some((ep) => {
		const tier = ep.service_tier?.toLowerCase();
		const tag = ep.tag?.toLowerCase() ?? "";
		return (
			tier === "priority" ||
			tier === "fast" ||
			tag.endsWith("/fast") ||
			tag.endsWith("/turbo") ||
			tag.endsWith("/highspeed") ||
			tag.endsWith("/prime")
		);
	});
	const hasUltrafast = endpoints.some((ep) => ep.service_tier?.toLowerCase() === "ultrafast");

	const supportedGears: GearMode[] = ["normal"];
	if (hasFlex) supportedGears.push("slow", "async");
	if (hasPriority) supportedGears.push("fast");
	if (hasUltrafast) supportedGears.push("ultrafast");

	const isSupported =
		(gear === "slow" && hasFlex) ||
		(gear === "async" && hasFlex) ||
		(gear === "fast" && hasPriority) ||
		(gear === "ultrafast" && hasUltrafast);

	return {
		support: isSupported ? "supported" : "unsupported",
		source,
		reason: isSupported
			? `OpenRouter endpoint catalog lists ${gear} capacity`
			: `OpenRouter endpoint catalog lists no ${gear} endpoint for this model`,
		supportedGears,
	};
}

export function readGearCache(cachePath = DEFAULT_GEAR_CACHE_PATH): GearCacheFile {
	try {
		if (!existsSync(cachePath)) return { version: 1, models: {} };
		const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as Partial<GearCacheFile>;
		if (parsed.version === 1 && parsed.models && typeof parsed.models === "object") {
			return { version: 1, models: parsed.models };
		}
	} catch {
		// Corrupted cache degrades cleanly to empty.
	}
	return { version: 1, models: {} };
}

export function writeGearCache(cache: GearCacheFile, cachePath = DEFAULT_GEAR_CACHE_PATH): void {
	try {
		mkdirSync(dirname(cachePath), { recursive: true });
		writeFileSync(cachePath, JSON.stringify(cache, null, 2), "utf8");
	} catch {
		// Cache writes are best-effort.
	}
}

export async function fetchOpenRouterEndpoints(
	modelId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<OpenRouterEndpoint[] | undefined> {
	try {
		const resp = await fetchImpl(`https://openrouter.ai/api/v1/models/${modelId}/endpoints`, {
			signal: AbortSignal.timeout(4000),
		});
		if (!resp.ok) return undefined;
		const body = (await resp.json()) as { data?: { endpoints?: OpenRouterEndpoint[] } };
		return body.data?.endpoints ?? [];
	} catch {
		return undefined;
	}
}

/**
 * Just-in-time capability resolution for the active `(provider, modelId)` only.
 * Never eagerly polls unrelated models (ADR-0002 QST-CAPABILITY-SOURCE).
 */
export async function resolveGearCapability(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		forceRefresh?: boolean;
		cachePath?: string;
		nowMs?: number;
		ttlMs?: number;
		fetchImpl?: typeof fetch;
	},
): Promise<CapabilityAssessment> {
	if (gear === "normal") {
		return assessStaticGearCapability(gear, provider, modelId);
	}
	if (provider?.toLowerCase() !== "openrouter" || !modelId) {
		return assessStaticGearCapability(gear, provider, modelId);
	}

	const cachePath = options?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowMs = options?.nowMs ?? Date.now();
	const ttlMs = options?.ttlMs ?? OPENROUTER_CACHE_TTL_MS;
	const cache = readGearCache(cachePath);
	const cached = cache.models[modelId];

	if (!options?.forceRefresh && cached && nowMs - cached.fetchedAt < ttlMs) {
		return assessOpenRouterEndpoints(gear, cached.endpoints, "cache");
	}

	const liveEndpoints = await fetchOpenRouterEndpoints(modelId, options?.fetchImpl);
	if (liveEndpoints) {
		cache.models[modelId] = { fetchedAt: nowMs, endpoints: liveEndpoints };
		writeGearCache(cache, cachePath);
		return assessOpenRouterEndpoints(gear, liveEndpoints, "live");
	}

	if (cached) {
		return assessOpenRouterEndpoints(gear, cached.endpoints, "cache");
	}
	return assessStaticGearCapability(gear, provider, modelId);
}

/** Generate an 8-char RFC-4648 base32 incident code (pneumatic ADR-0033 pattern). */
export function generateIncidentCode(bytes: Uint8Array = randomBytes(5)): string {
	let bits = 0;
	let value = 0;
	let out = "";
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5 && out.length < 8) {
			out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!;
			bits -= 5;
		}
	}
	while (out.length < 8) {
		out += BASE32_ALPHABET[0]!;
	}
	return out.slice(0, 8);
}

export function logGearIncident(
	incident: Omit<GearIncidentRecord, "ts" | "code"> & { code?: string },
	errorLogPath = DEFAULT_GEAR_ERRORS_PATH,
): string {
	const code = incident.code ?? generateIncidentCode();
	const record: GearIncidentRecord = {
		ts: new Date().toISOString(),
		code,
		kind: incident.kind,
		provider: incident.provider,
		modelId: incident.modelId,
		requestedGear: incident.requestedGear,
		...(incident.servedTier ? { servedTier: incident.servedTier } : {}),
		strict: incident.strict,
		detail: incident.detail,
	};
	try {
		mkdirSync(dirname(errorLogPath), { recursive: true });
		writeFileSync(errorLogPath, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "a" });
	} catch {
		// Logging is failure-total; never mask the user-facing notification.
	}
	return code;
}

/**
 * Formats an honest refusal message scoped strictly to the active `(provider, modelId)`.
 * Never mentions or suggests switching to another model (ADR-0002).
 */
export function formatUnsupportedGearMessage(
	provider: string | undefined,
	modelId: string | undefined,
	requestedGear: GearMode,
	activeGear: GearMode,
	assessment: CapabilityAssessment,
	incidentCode: string,
): string {
	const target = `${provider ?? "?"}/${modelId ?? "?"}`;
	const supported = assessment.supportedGears.join(", ");
	return [
		`⛔ ${target} does not support gear:${requestedGear} (${assessment.reason}).`,
		`Supported gears on this model: ${supported}. Staying in gear:${activeGear}.`,
		`Incident ${incidentCode} — stale verdict? Report with code ${incidentCode}: https://github.com/jlumbroso/pi-gear/issues/new?title=Capability+verdict+${incidentCode}`,
	].join("\n");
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
		if (gear === "fast") return { service_tier: "priority" };
		return undefined;
	}

	if (p === "anthropic" || p.startsWith("anthropic-")) {
		if (gear === "fast" && isAnthropicFastModel(modelId)) {
			return { speed: "fast" };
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
	options?: { strict?: boolean },
): Record<string, unknown> | undefined {
	const patch = buildPayloadPatch(gear, provider, modelId);
	const isOpenRouter = provider?.toLowerCase() === "openrouter";
	if (!patch && !isOpenRouter) return undefined;

	const next: Record<string, unknown> = { ...payload, ...(patch ?? {}) };
	let mutated = Boolean(patch);

	// Uniform strict economy/SLA lock across all non-normal gears (ADR-0003 QST-STRICT-LOCK).
	if (options?.strict && gear !== "normal" && isOpenRouter) {
		const existingProvider =
			next.provider && typeof next.provider === "object" && !Array.isArray(next.provider)
				? (next.provider as Record<string, unknown>)
				: {};
		next.provider = { ...existingProvider, allow_fallbacks: false };
		mutated = true;
	}

	// OpenRouter pre-authorizes `max_tokens * output_price` against daily anti-theft
	// API-key credit limits on EVERY request (including `normal` gear on 1M-output
	// models like `google/gemini-4-hydrogen` and `google/gemini-4-carbon`, which
	// otherwise reserve $7.50–$9.40 upfront per turn and fail with HTTP 402).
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

export function buildHeaderPatch(
	gear: GearMode,
	provider: string | undefined,
	modelId?: string,
): Record<string, string> | undefined {
	if (gear === "normal" || !provider) return undefined;
	const p = provider.toLowerCase();
	if (p === "google-vertex") {
		if (gear === "slow" || gear === "async") {
			return { "X-Vertex-AI-LLM-Shared-Request-Type": "flex" };
		}
		if (gear === "fast") {
			return { "X-Vertex-AI-LLM-Shared-Request-Type": "priority" };
		}
	}
	if ((p === "anthropic" || p.startsWith("anthropic-")) && gear === "fast" && needsAnthropicFastBetaHeader(modelId)) {
		return { "anthropic-beta": "fast-mode-2026-02-01" };
	}
	return undefined;
}

export function extractServedTier(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (typeof rec.service_tier === "string" && rec.service_tier) {
		return rec.service_tier;
	}
	if (typeof rec.speed === "string" && rec.speed) {
		return rec.speed;
	}
	if (rec.usage && typeof rec.usage === "object") {
		const u = rec.usage as Record<string, unknown>;
		if (typeof u.service_tier === "string" && u.service_tier) return u.service_tier;
		if (typeof u.speed === "string" && u.speed) return u.speed;
	}
	if (rec.message && typeof rec.message === "object") {
		const msg = rec.message as Record<string, unknown>;
		if (msg.usage && typeof msg.usage === "object") {
			const mu = msg.usage as Record<string, unknown>;
			if (typeof mu.service_tier === "string" && mu.service_tier) return mu.service_tier;
			if (typeof mu.speed === "string" && mu.speed) return mu.speed;
		}
	}
	if (rec.response && typeof rec.response === "object") {
		const r = rec.response as Record<string, unknown>;
		if (typeof r.service_tier === "string" && r.service_tier) return r.service_tier;
		if (r.usage && typeof r.usage === "object") {
			const ru = r.usage as Record<string, unknown>;
			if (typeof ru.service_tier === "string" && ru.service_tier) return ru.service_tier;
			if (typeof ru.speed === "string" && ru.speed) return ru.speed;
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

export function formatTelegraphBadge(
	gear: GearMode,
	servedTier?: string,
	options?: { strict?: boolean; retrying?: boolean },
): string | undefined {
	if (gear === "normal") return undefined;
	const strictTag = options?.strict ? " [strict]" : "";
	if (servedTier) {
		if (isGearEngaged(gear, servedTier)) {
			const icon = gear === "fast" ? "⚡" : gear === "ultrafast" ? "⚡⚡" : gear === "async" ? "🌙" : "⚙️";
			const rateNote = gear === "slow" || gear === "async" ? " -50%" : "";
			return `${icon} gear:${gear}${strictTag} · engaged (${servedTier}${rateNote})`;
		}
		const s = servedTier.toLowerCase();
		const servedLabel = s === "default" || s === "standard" ? "1×" : servedTier;
		const retryNote = options?.retrying ? ", retrying" : "";
		return `⚠️ gear:${gear}${strictTag} · slipped→${servedLabel} (busy${retryNote})`;
	}
	switch (gear) {
		case "async":
			return `🌙 gear:async${strictTag} (overnight freight -50%)`;
		case "slow":
			return `⚙️ gear:slow${strictTag} (flex -50%)`;
		case "fast":
			return `⚡ gear:fast${strictTag} (priority)`;
		case "ultrafast":
			return `⚡⚡ gear:ultrafast${strictTag}`;
	}
}

function fmtPerMillion(perToken: string | undefined): string {
	const val = Number(perToken);
	if (!Number.isFinite(val)) return "?";
	return `$${(val * 1_000_000).toFixed(2)}`;
}

async function describeOpenRouterTiers(modelId: string, forceRefresh = false): Promise<string> {
	const cache = readGearCache();
	const cached = cache.models[modelId];
	let eps: OpenRouterEndpoint[] | undefined;
	let sourceLabel = "live";

	if (!forceRefresh && cached && Date.now() - cached.fetchedAt < OPENROUTER_CACHE_TTL_MS) {
		eps = cached.endpoints;
		sourceLabel = "cached";
	} else {
		eps = await fetchOpenRouterEndpoints(modelId);
		if (eps) {
			cache.models[modelId] = { fetchedAt: Date.now(), endpoints: eps };
			writeGearCache(cache);
		} else if (cached) {
			eps = cached.endpoints;
			sourceLabel = "stale cache";
		}
	}

	if (!eps) return "(could not fetch OpenRouter endpoint pricing — offline or timeout)";
	if (eps.length === 0) return "(no endpoint metadata listed)";
	const lines = eps.map((ep) => {
		const tier = ep.service_tier ?? "standard";
		return `  • ${ep.tag ?? "?"} [${tier}]: ${fmtPerMillion(ep.pricing?.prompt)}/M in · ${fmtPerMillion(ep.pricing?.completion)}/M out`;
	});
	return `(${sourceLabel})\n${lines.join("\n")}`;
}

export default function piGearExtension(pi: ExtensionAPI) {
	let activeGear: GearMode = "normal";
	let strictMode = false;
	let autoRetryMode = false;
	let retryArmed = false;
	let lastServedTier: string | undefined;
	let shownSpilloverToast = false;
	let currentProvider: string | undefined;
	let currentModelId: string | undefined;

	pi.registerFlag("gear", {
		type: "string",
		description: "Initial inference gear: async | slow | normal | fast | ultrafast",
	});
	pi.registerFlag("strict", {
		type: "boolean",
		description: "Strict economy/SLA lock: disallow standard-rate fallback on OpenRouter",
		default: false,
	});
	pi.registerFlag("auto-retry", {
		type: "boolean",
		description: "Show active retrying state when slipped turns continue requesting the armed gear",
		default: false,
	});

	function isRetryingVisible(): boolean {
		return autoRetryMode || retryArmed;
	}

	function updateUi(ctx: ExtensionContext): void {
		if (!ctx.hasUI) return;
		ctx.ui.setStatus(
			"pi-gear",
			formatTelegraphBadge(activeGear, lastServedTier, {
				strict: strictMode,
				retrying: isRetryingVisible(),
			}),
		);
	}

	function syncModelContext(ctx: ExtensionContext): void {
		currentProvider = ctx.model?.provider;
		currentModelId = ctx.model?.id;
	}

	function restoreBranchGear(ctx: ExtensionContext): void {
		syncModelContext(ctx);
		const flagRaw = pi.getFlag("gear");
		const fromFlag = typeof flagRaw === "string" ? parseGearMode(flagRaw) : undefined;
		const strictFlag = pi.getFlag("strict") === true;
		const autoRetryFlag = pi.getFlag("auto-retry") === true;

		let restored: GearStateEntry | undefined;
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
				const data = entry.data as Partial<GearStateEntry> | undefined;
				if (data?.gear && VALID_GEARS.has(data.gear)) {
					restored = {
						gear: data.gear,
						strict: data.strict,
						autoRetry: data.autoRetry,
					};
				}
			}
		}

		activeGear = restored?.gear ?? fromFlag ?? "normal";
		strictMode = restored?.strict ?? strictFlag;
		autoRetryMode = restored?.autoRetry ?? autoRetryFlag;
		retryArmed = false;
		lastServedTier = undefined;
		shownSpilloverToast = false;

		if (activeGear !== "normal") {
			const staticCheck = assessStaticGearCapability(activeGear, currentProvider, currentModelId);
			if (staticCheck.support === "unsupported") {
				const code = logGearIncident({
					kind: "unsupported_gear",
					provider: currentProvider ?? "?",
					modelId: currentModelId ?? "?",
					requestedGear: activeGear,
					strict: strictMode,
					detail: staticCheck.reason,
				});
				const refusedGear = activeGear;
				activeGear = "normal";
				strictMode = false;
				if (ctx.hasUI) {
					ctx.ui.notify(
						formatUnsupportedGearMessage(
							currentProvider,
							currentModelId,
							refusedGear,
							activeGear,
							staticCheck,
							code,
						),
						"warning",
					);
				}
			}
		}
		updateUi(ctx);
	}

	async function shiftGear(next: GearMode, nextStrict: boolean, ctx: ExtensionContext): Promise<void> {
		syncModelContext(ctx);
		if (next !== "normal") {
			const assessment = await resolveGearCapability(next, currentProvider, currentModelId);
			if (assessment.support === "unsupported") {
				const code = logGearIncident({
					kind: "unsupported_gear",
					provider: currentProvider ?? "?",
					modelId: currentModelId ?? "?",
					requestedGear: next,
					strict: nextStrict,
					detail: assessment.reason,
				});
				if (ctx.hasUI) {
					ctx.ui.notify(
						formatUnsupportedGearMessage(
							currentProvider,
							currentModelId,
							next,
							activeGear,
							assessment,
							code,
						),
						"warning",
					);
				}
				return;
			}
		}

		activeGear = next;
		strictMode = next === "normal" ? false : nextStrict;
		retryArmed = false;
		lastServedTier = undefined;
		shownSpilloverToast = false;
		pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
			gear: next,
			strict: strictMode,
			autoRetry: autoRetryMode,
		});
		updateUi(ctx);
		if (ctx.hasUI) {
			const label =
				next === "normal"
					? "● gear:normal (standard tier)"
					: (formatTelegraphBadge(next, undefined, { strict: strictMode }) ?? next);
			ctx.ui.notify(label, "info");
		}
	}

	function handleServedTierObservation(tier: string, ctx: ExtensionContext): void {
		if (activeGear === "normal") return;
		const changed = tier !== lastServedTier;
		lastServedTier = tier;
		if (!isGearEngaged(activeGear, tier)) {
			if (strictMode && changed) {
				const code = logGearIncident({
					kind: "strict_slip",
					provider: currentProvider ?? "?",
					modelId: currentModelId ?? "?",
					requestedGear: activeGear,
					servedTier: tier,
					strict: true,
					detail: `Strict gear:${activeGear} received served tier "${tier}"`,
				});
				if (ctx.hasUI) {
					ctx.ui.notify(
						`⛔ Strict gear:${activeGear} slipped to ${tier} on ${currentProvider ?? "?"}/${currentModelId ?? "?"}. Incident ${code} logged.`,
						"warning",
					);
				}
			} else if (!shownSpilloverToast && ctx.hasUI) {
				shownSpilloverToast = true;
				ctx.ui.notify(
					`Note: ${currentProvider ?? "?"}/${currentModelId ?? "?"}'s ${activeGear} pool was at capacity on this turn (served ${tier}, 1×). gear:${activeGear} remains armed for subsequent turns; run /gear retry to re-check capacity.`,
					"info",
				);
			}
		} else {
			retryArmed = false;
		}
		updateUi(ctx);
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
		retryArmed = false;
		shownSpilloverToast = false;
		if (activeGear !== "normal") {
			const staticCheck = assessStaticGearCapability(activeGear, currentProvider, currentModelId);
			if (staticCheck.support === "unsupported") {
				const code = logGearIncident({
					kind: "unsupported_gear",
					provider: currentProvider ?? "?",
					modelId: currentModelId ?? "?",
					requestedGear: activeGear,
					strict: strictMode,
					detail: staticCheck.reason,
				});
				const refusedGear = activeGear;
				activeGear = "normal";
				strictMode = false;
				if (ctx.hasUI) {
					ctx.ui.notify(
						formatUnsupportedGearMessage(
							currentProvider,
							currentModelId,
							refusedGear,
							activeGear,
							staticCheck,
							code,
						),
						"warning",
					);
				}
			}
		}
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
			{ strict: strictMode },
		);
	});

	pi.on("before_provider_headers", (event, ctx) => {
		syncModelContext(ctx);
		const hdrs = buildHeaderPatch(activeGear, currentProvider, currentModelId);
		if (!hdrs) return;
		for (const [k, v] of Object.entries(hdrs)) {
			if (k.toLowerCase() === "anthropic-beta" && event.headers[k]) {
				const existing = event.headers[k]
					.split(",")
					.map((s) => s.trim())
					.filter(Boolean);
				if (!existing.includes(v)) {
					event.headers[k] = [...existing, v].join(",");
				}
			} else {
				event.headers[k] = v;
			}
		}
	});

	pi.on("after_provider_response", (event, ctx) => {
		const geminiTier =
			event.headers["x-gemini-service-tier"] ?? event.headers["x-vertex-ai-llm-shared-request-type"];
		if (geminiTier && activeGear !== "normal") {
			handleServedTierObservation(geminiTier.toLowerCase(), ctx);
		}
	});

	pi.on("provider_stream_event", (event, ctx) => {
		if (activeGear === "normal") return;
		const tier = extractServedTier(event.data);
		if (tier && tier !== lastServedTier) {
			handleServedTierObservation(tier, ctx);
		}
	});

	pi.registerCommand("slow", {
		description: "Toggle 50%-off slow gear on or off for this session (optional: strict)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "slow" && parsed.strict === undefined ? "normal" : "slow";
			await shiftGear(target, wantStrict, ctx);
		},
	});

	pi.registerCommand("async", {
		description: "Toggle async (overnight freight -50%) gear on or off for this session (optional: strict)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "async" && parsed.strict === undefined ? "normal" : "async";
			await shiftGear(target, wantStrict, ctx);
		},
	});

	pi.registerCommand("fast", {
		description: "Toggle priority fast gear on or off for this session (optional: strict)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "fast" && parsed.strict === undefined ? "normal" : "fast";
			await shiftGear(target, wantStrict, ctx);
		},
	});

	pi.registerCommand("gear", {
		description:
			"Shift or inspect inference gear: /gear [async | slow | normal | fast | ultrafast | strict | retry | status | off]",
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			const parsed = parseGearCommandArgs(args);

			if (parsed.action === "status") {
				const telegraph =
					activeGear === "normal"
						? "normal (standard)"
						: (formatTelegraphBadge(activeGear, lastServedTier, {
								strict: strictMode,
								retrying: isRetryingVisible(),
							}) ?? activeGear);
				let msg = `Telegraph: ${telegraph}\nActive model: ${currentProvider ?? "?"}/${currentModelId ?? "?"}`;
				if (currentProvider === "openrouter" && currentModelId) {
					const tiers = await describeOpenRouterTiers(currentModelId, false);
					msg += `\nOpenRouter endpoints for ${currentModelId} ${tiers}`;
				} else if (activeGear !== "normal") {
					const cap = assessStaticGearCapability(activeGear, currentProvider, currentModelId);
					msg += `\nSupported gears on this model: ${cap.supportedGears.join(", ")}`;
				}
				if (ctx.hasUI) ctx.ui.notify(msg, "info");
				return;
			}

			if (parsed.action === "retry") {
				if (activeGear === "normal") {
					if (ctx.hasUI) ctx.ui.notify("● gear:normal (shift into slow, fast, or async first).", "info");
					return;
				}
				retryArmed = true;
				lastServedTier = undefined;
				shownSpilloverToast = false;
				const assessment = await resolveGearCapability(activeGear, currentProvider, currentModelId, {
					forceRefresh: true,
				});
				updateUi(ctx);
				if (ctx.hasUI) {
					ctx.ui.notify(
						`↻ Re-checked ${currentProvider ?? "?"}/${currentModelId ?? "?"} (${assessment.source}: ${assessment.support}). gear:${activeGear} armed for next turn.`,
						assessment.support === "unsupported" ? "warning" : "info",
					);
				}
				return;
			}

			if (parsed.action === "invalid") {
				if (ctx.hasUI) {
					ctx.ui.notify(
						`Unknown gear "${parsed.raw}". Choose: async, slow (flex), normal, fast (priority), ultrafast, strict, retry, or status.`,
						"warning",
					);
				}
				return;
			}

			const nextGear = parsed.gear ?? activeGear;
			if (nextGear === "normal" && parsed.strict === true) {
				if (ctx.hasUI) {
					ctx.ui.notify(
						"Shift into slow, fast, or async first (e.g. /gear slow strict); normal gear has no tier lock.",
						"warning",
					);
				}
				return;
			}
			const nextStrict = parsed.strict ?? strictMode;
			await shiftGear(nextGear, nextStrict, ctx);
		},
	});
}
