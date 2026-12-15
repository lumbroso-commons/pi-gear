import {
	fetchOpenRouterEndpoints,
	isCacheEntryFresh,
	readGearCache,
	resolveOpenRouterZdrTags,
	writeGearCache,
} from "./cache.ts";
import { assessStaticGearCapability, findSurfaceGearPolicy, resolveSurfaceId } from "./surfaces.ts";
import {
	BANNED_QUANTIZATIONS,
	DEFAULT_GEAR_CACHE_PATH,
	OPENROUTER_CACHE_TTL_MS,
	normalizeModelId,
	type CapabilityAssessment,
	type GearConfigFile,
	type GearMode,
	type OpenRouterEndpoint,
	type PiModelApi,
	type SwitchableProviderPreference,
} from "./types.ts";

export function getEndpointQuantizationStatus(ep: OpenRouterEndpoint): "banned-fp4" | "unverified" | "verified" {
	const q = (ep.quantization ?? "").trim().toLowerCase();
	if (q && BANNED_QUANTIZATIONS.has(q)) return "banned-fp4";
	const segments = (ep.tag ?? "").toLowerCase().split("/");
	if (segments.some((seg) => BANNED_QUANTIZATIONS.has(seg))) return "banned-fp4";
	if (!q || q === "unknown") return "unverified";
	return "verified";
}

export function isBannedQuantizationEndpoint(ep: OpenRouterEndpoint): boolean {
	return getEndpointQuantizationStatus(ep) === "banned-fp4";
}

const isFlexEndpoint = (ep: OpenRouterEndpoint) => ep.service_tier?.toLowerCase() === "flex";
const isPriorityEndpoint = (ep: OpenRouterEndpoint) => {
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
};
const isUltrafastEndpoint = (ep: OpenRouterEndpoint) => ep.service_tier?.toLowerCase() === "ultrafast";

export function getTierEndpointTags(gear: GearMode, endpoints: OpenRouterEndpoint[]): string[] {
	if (gear === "normal" || gear === "async") return [];
	const eligible = endpoints.filter((ep) => !isBannedQuantizationEndpoint(ep));
	const matched = eligible.filter((ep) => {
		if (gear === "slow") return isFlexEndpoint(ep);
		if (gear === "fast") return isPriorityEndpoint(ep);
		if (gear === "ultrafast") return isUltrafastEndpoint(ep);
		return false;
	});
	return matched.map((ep) => ep.tag).filter((t): t is string => Boolean(t));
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
			surface: "openrouter",
			cachePool: "openrouter-default",
			reason: "pins service_tier: default and bans fp4/int4",
			supportedGears: ["normal"],
		};
	}
	if (endpoints.length === 0) {
		return {
			support: "unknown",
			source: "unknown",
			surface: "openrouter",
			reason: "OpenRouter returned no endpoint metadata",
			supportedGears: ["normal"],
		};
	}

	const eligible = endpoints.filter((ep) => !isBannedQuantizationEndpoint(ep));
	const hasFlex = eligible.some(isFlexEndpoint);
	const hasPriority = eligible.some(isPriorityEndpoint);
	const hasUltrafast = eligible.some(isUltrafastEndpoint);

	const supportedGears: GearMode[] = ["normal"];
	if (hasFlex) supportedGears.push("slow");
	if (hasPriority) supportedGears.push("fast");
	if (hasUltrafast) supportedGears.push("ultrafast");

	const isSupported =
		(gear === "slow" && hasFlex) ||
		(gear === "fast" && hasPriority) ||
		(gear === "ultrafast" && hasUltrafast);

	let reason: string;
	if (isSupported) {
		reason = `OpenRouter endpoint catalog lists non-fp4 ${gear} capacity`;
	} else {
		const bannedOnly =
			(gear === "slow" && endpoints.some(isFlexEndpoint)) ||
			(gear === "async" && endpoints.some(isFlexEndpoint)) ||
			(gear === "fast" && endpoints.some(isPriorityEndpoint)) ||
			(gear === "ultrafast" && endpoints.some(isUltrafastEndpoint));
		reason = bannedOnly
			? `only fp4/4-bit-quantized endpoints exist for ${gear}; fp4 is banned to preserve model fidelity`
			: `OpenRouter endpoint catalog lists no ${gear} endpoint for this model`;
	}

	return {
		support: isSupported ? "supported" : "unsupported",
		source,
		surface: "openrouter",
		cachePool: findSurfaceGearPolicy("openrouter", gear)?.cachePool,
		reason,
		supportedGears,
	};
}

/**
 * Just-in-time capability resolution for the active model only (ADR-0002 + ADR-0004).
 */
export async function resolveGearCapability(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		forceRefresh?: boolean;
		cachePath?: string;
		nowMs?: number;
		ttlMs?: number;
		fetchImpl?: typeof fetch;
		isUsingOAuth?: boolean;
	},
): Promise<CapabilityAssessment> {
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	if (gear === "normal" || gear === "async") {
		return assessStaticGearCapability(gear, provider, modelId, options);
	}
	if (surface !== "openrouter" || !modelId) {
		return assessStaticGearCapability(gear, provider, modelId, options);
	}

	const cachePath = options?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowMs = options?.nowMs ?? Date.now();
	const ttlMs = options?.ttlMs ?? OPENROUTER_CACHE_TTL_MS;
	const cache = readGearCache(cachePath);
	const cached = cache.models[modelId];

	if (!options?.forceRefresh && cached && isCacheEntryFresh(cached, nowMs, ttlMs)) {
		if (!cache.zdr || nowMs - cache.zdr.fetchedAt >= ttlMs) {
			await resolveOpenRouterZdrTags(modelId, options);
		}
		return assessOpenRouterEndpoints(gear, cached.endpoints, "cache");
	}

	const [liveEndpoints] = await Promise.all([
		fetchOpenRouterEndpoints(modelId, options?.fetchImpl),
		resolveOpenRouterZdrTags(modelId, options),
	]);
	if (liveEndpoints) {
		const latest = readGearCache(cachePath);
		latest.models[modelId] = { fetchedAt: nowMs, endpoints: liveEndpoints };
		writeGearCache(latest, cachePath);
		return assessOpenRouterEndpoints(gear, liveEndpoints, "live");
	}

	if (cached) {
		return assessOpenRouterEndpoints(gear, cached.endpoints, "cache");
	}
	return assessStaticGearCapability(gear, provider, modelId, options);
}

export function findSwitchableProviderPreference(
	endpoints: OpenRouterEndpoint[],
	zdrTags?: string[],
	zdrRequired?: boolean,
): SwitchableProviderPreference | undefined {
	const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
	const eligible = endpoints.filter((ep) => {
		if (isBannedQuantizationEndpoint(ep)) return false;
		if (zdrRequired) {
			if (!zdrSet || !ep.tag || !zdrSet.has(ep.tag)) return false;
		}
		return true;
	});

	const standardByPrefix = new Map<string, OpenRouterEndpoint>();
	const tierFlagsByPrefix = new Map<string, { hasFlex: boolean; hasPriority: boolean }>();

	for (const ep of eligible) {
		if (!ep.tag) continue;
		const prefix = ep.tag.split("/")[0]?.toLowerCase();
		if (!prefix) continue;
		if (!ep.service_tier) {
			if (!standardByPrefix.has(prefix)) standardByPrefix.set(prefix, ep);
		} else {
			const tier = ep.service_tier.toLowerCase();
			const flags = tierFlagsByPrefix.get(prefix) ?? { hasFlex: false, hasPriority: false };
			if (tier === "flex") flags.hasFlex = true;
			if (tier === "priority" || tier === "fast") flags.hasPriority = true;
			if (flags.hasFlex || flags.hasPriority) {
				tierFlagsByPrefix.set(prefix, flags);
			}
		}
	}

	// Prefer a family that supports BOTH flex + priority (e.g. google-ai-studio) over priority-only (e.g. google-vertex/global),
	// so Turn-1 normal never accidentally pins a session away from 50%-off slow/flex!
	let best: { score: number; pref: SwitchableProviderPreference } | undefined;
	for (const [prefix, stdEp] of standardByPrefix.entries()) {
		const flags = tierFlagsByPrefix.get(prefix);
		if (!flags || !stdEp.tag) continue;
		const score = (flags.hasFlex ? 2 : 0) + (flags.hasPriority ? 1 : 0);
		if (!best || score > best.score) {
			best = {
				score,
				pref: {
					prefix,
					providerName: stdEp.provider_name,
					standardTag: stdEp.tag,
					maxCompletionTokens: stdEp.max_completion_tokens,
				},
			};
		}
	}
	return best?.pref;
}

export function getTargetEndpointMaxCompletionTokens(
	endpoints: OpenRouterEndpoint[],
	targetTags: string[],
): number | null | undefined {
	if (targetTags.length === 0) return undefined;
	const tagSet = new Set(targetTags);
	const caps = endpoints
		.filter((ep) => ep.tag && tagSet.has(ep.tag))
		.map((ep) => ep.max_completion_tokens)
		.filter((n): n is number => typeof n === "number" && n > 0);
	if (caps.length === 0) return undefined;
	return Math.max(...caps);
}

export function inferVendorZdrToggleLabel(modelId: string | undefined): string {
	const m = normalizeModelId(modelId);
	if (m.startsWith("google/") || m.includes("gemini-")) return "Google ZDR";
	if (m.startsWith("anthropic/") || m.includes("claude-")) return "Anthropic ZDR";
	if (m.startsWith("openai/") || m.includes("gpt-") || /^o[134]/.test(m)) return "OpenAI ZDR";
	return "provider ZDR";
}

export function isZdrPrunedTier(
	gear: GearMode,
	endpoints?: OpenRouterEndpoint[],
	zdrTags?: string[],
): { pruned: boolean; tierTags: string[] } {
	if (!endpoints || !zdrTags) return { pruned: false, tierTags: [] };
	const zdrSet = new Set(zdrTags);
	const tierTags = getTierEndpointTags(gear, endpoints);
	const allTierNonZdr = tierTags.length > 0 && tierTags.every((tag) => !zdrSet.has(tag));
	const hasZdrDefault = endpoints.some((ep) => !ep.service_tier && ep.tag && zdrSet.has(ep.tag));
	return { pruned: allTierNonZdr && hasZdrDefault, tierTags };
}

export function classifyOpenRouterSlipCause(
	gear: GearMode,
	endpoints: OpenRouterEndpoint[] | undefined,
	zdrTags: string[] | undefined,
	hasEncryptedPin: boolean,
	observedProvider?: string,
): "busy" | "zdr" | "pinned" {
	const tierTags = endpoints ? getTierEndpointTags(gear, endpoints) : [];
	if (hasEncryptedPin && endpoints && tierTags.length > 0) {
		const tierTagSet = new Set(tierTags);
		const tierProviders = endpoints
			.filter((ep) => ep.tag && tierTagSet.has(ep.tag) && ep.provider_name)
			.map((ep) => ep.provider_name!.toLowerCase());
		if (observedProvider) {
			const obs = observedProvider.toLowerCase();
			if (tierProviders.length > 0 && !tierProviders.includes(obs)) {
				return "pinned";
			}
		} else {
			const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
			const defaultProviders = endpoints
				.filter((ep) => !ep.service_tier && ep.provider_name && (!zdrSet || (ep.tag && zdrSet.has(ep.tag))))
				.map((ep) => ep.provider_name!.toLowerCase());
			if (tierProviders.length > 0 && defaultProviders.some((dp) => !tierProviders.includes(dp))) {
				return "pinned";
			}
		}
	}
	if (isZdrPrunedTier(gear, endpoints, zdrTags).pruned) return "zdr";
	return "busy";
}

function fmtPerMillion(perToken: string | undefined): string {
	const val = Number(perToken);
	if (!Number.isFinite(val)) return "?";
	return `$${(val * 1_000_000).toFixed(2)}`;
}

export function formatOpenRouterEndpointLines(
	endpoints: OpenRouterEndpoint[],
	zdrTags?: string[],
): string[] {
	const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
	return endpoints.map((ep) => {
		const tier = ep.service_tier ?? "standard";
		const zdrLabel = !zdrSet ? "ZDR unknown" : ep.tag && zdrSet.has(ep.tag) ? "ZDR" : "non-ZDR";
		const qStatus = getEndpointQuantizationStatus(ep);
		const qLabel =
			qStatus === "banned-fp4"
				? `${ep.quantization ?? "fp4"} BANNED`
				: qStatus === "unverified"
					? "quantization unverified"
					: (ep.quantization ?? "verified");
		const capTag =
			typeof ep.max_completion_tokens === "number" && ep.max_completion_tokens > 0 && ep.max_completion_tokens < 65536
				? ` [max out: ${Math.round(ep.max_completion_tokens / 1024)}k]`
				: "";
		return `  • ${ep.tag ?? "?"} [${tier}] [${zdrLabel}] [${qLabel}]${capTag}: ${fmtPerMillion(ep.pricing?.prompt)}/M in · ${fmtPerMillion(ep.pricing?.completion)}/M out`;
	});
}

export async function describeOpenRouterTiers(
	modelId: string,
	forceRefresh = false,
	cachePath = DEFAULT_GEAR_CACHE_PATH,
): Promise<string> {
	const cache = readGearCache(cachePath);
	const cached = cache.models[modelId];
	let eps: OpenRouterEndpoint[] | undefined;
	let sourceLabel = "live";

	const [zdrResult, fetchedEps] = await Promise.all([
		resolveOpenRouterZdrTags(modelId, { forceRefresh, cachePath }),
		!forceRefresh && cached && isCacheEntryFresh(cached, Date.now(), OPENROUTER_CACHE_TTL_MS)
			? Promise.resolve(undefined)
			: fetchOpenRouterEndpoints(modelId),
	]);

	if (!forceRefresh && cached && isCacheEntryFresh(cached, Date.now(), OPENROUTER_CACHE_TTL_MS)) {
		eps = cached.endpoints;
		sourceLabel = "cached";
	} else if (fetchedEps) {
		eps = fetchedEps;
		const latest = readGearCache(cachePath);
		latest.models[modelId] = { fetchedAt: Date.now(), endpoints: fetchedEps };
		writeGearCache(latest, cachePath);
	} else if (cached) {
		eps = cached.endpoints;
		sourceLabel = "stale cache";
	}

	if (!eps) return "(could not fetch OpenRouter endpoint pricing — offline or timeout)";
	if (eps.length === 0) return "(no endpoint metadata listed)";
	const lines = formatOpenRouterEndpointLines(eps, zdrResult.tags);
	const zdrSet = zdrResult.tags ? new Set(zdrResult.tags) : undefined;
	const nonZdrTierTags =
		zdrSet !== undefined
			? eps
					.filter((ep) => Boolean(ep.service_tier) && ep.tag && !zdrSet.has(ep.tag) && !isBannedQuantizationEndpoint(ep))
					.map((ep) => ep.tag!)
			: [];
	const vendorZdrToggle = inferVendorZdrToggleLabel(modelId);
	const guidance =
		nonZdrTierTags.length > 0
			? `\nNote: ${modelId}'s tiered endpoints (${nonZdrTierTags.join(", ")}) are [non-ZDR] — disabled when ${vendorZdrToggle} is enabled (even with "Allow Safety Retention"). To allow them without enabling training or human review: turn ${vendorZdrToggle} OFF at https://openrouter.ai/settings/privacy (re-enforce per key: https://openrouter.ai/settings/guardrails); pi-gear keeps data_collection: "deny".`
			: "";
	return `(${sourceLabel})\n${lines.join("\n")}${guidance}`;
}

export interface ParsedOpenRouterError {
	status?: number;
	kind: "zdr" | "encrypted_payload_pinned" | "stream_preempted" | "guardrail" | "upstream_rate_limit" | "capacity";
	message: string;
	configureUrl?: string;
	pinnedProviderSlug?: string;
	providerName?: string;
	limitSource?: string;
	byokUrl?: string;
	reasons: string[];
}

const STREAM_PREEMPTION_RE = /MALFORMED_RESPONSE|returned an empty response|stopped before completing/i;
const UNSUPPORTED_SERVICE_TIER_RE =
	/unsupported\s+service_tier|invalid\s+service_tier|unknown[^.\n]*service_tier|service_tier[^.\n]*not\s+supported|serviceTier[^.\n]*invalid|unsupported[^.\n]*serviceTier/i;

export function isUnsupportedServiceTierError(raw: string | undefined): boolean {
	if (!raw) return false;
	return UNSUPPORTED_SERVICE_TIER_RE.test(raw);
}

export function parseOpenRouterErrorMessage(
	raw: string | undefined,
	gear?: GearMode,
	strict?: boolean,
): ParsedOpenRouterError | undefined {
	if (!raw) return undefined;
	const isEconomyGear = gear === "slow" || gear === "async";
	if (isEconomyGear && STREAM_PREEMPTION_RE.test(raw)) {
		return {
			kind: "stream_preempted",
			message: raw,
			reasons: ["economy_stream_preempted"],
		};
	}

	const braceIdx = raw.indexOf("{");
	if (braceIdx < 0) return undefined;
	const prefix = raw.slice(0, braceIdx);
	const statusMatch = prefix.match(/\b(4\d{2}|5\d{2})\b/);
	const status = statusMatch ? Number(statusMatch[1]) : undefined;

	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(raw.slice(braceIdx)) as Record<string, unknown>;
	} catch {
		return undefined;
	}

	const errObj =
		parsed.error && typeof parsed.error === "object" && !Array.isArray(parsed.error)
			? (parsed.error as Record<string, unknown>)
			: parsed;
	const msg = typeof errObj.message === "string" ? errObj.message : "";
	const code = typeof errObj.code === "number" ? errObj.code : status;
	const meta =
		errObj.metadata && typeof errObj.metadata === "object" && !Array.isArray(errObj.metadata)
			? (errObj.metadata as Record<string, unknown>)
			: undefined;
	const inelig = Array.isArray(meta?.ineligibility_reasons) ? meta.ineligibility_reasons : [];

	const reasons: string[] = [];
	let configureUrl: string | undefined;
	let isZdr = false;

	for (const item of inelig) {
		if (!item || typeof item !== "object") continue;
		const rec = item as Record<string, unknown>;
		if (typeof rec.reason === "string") {
			reasons.push(rec.reason);
			if (rec.reason.toLowerCase().includes("zdr")) isZdr = true;
		}
		if (typeof rec.configure_url === "string" && !configureUrl) {
			configureUrl = rec.configure_url;
		}
	}

	if (!isZdr && /zdr violation/i.test(msg)) isZdr = true;
	if (!configureUrl) {
		const urlMatch = msg.match(/https:\/\/openrouter\.ai\/settings\/[^\s)"']+/);
		if (urlMatch) configureUrl = urlMatch[0];
	}

	if (isZdr) {
		return {
			status: code,
			kind: "zdr",
			message: msg || "Zero Data Retention (ZDR) excludes the requested endpoint(s).",
			configureUrl: configureUrl ?? "https://openrouter.ai/settings/privacy",
			reasons,
		};
	}

	if (
		meta?.failed_routing_step === "Filter by Encrypted Payload Endpoint" ||
		/encrypted reasoning or compaction content/i.test(msg)
	) {
		const pinnedProviderSlug =
			typeof meta?.pinned_provider_slug === "string" ? meta.pinned_provider_slug : undefined;
		return {
			status: code,
			kind: "encrypted_payload_pinned",
			message: msg || "Session history contains encrypted reasoning pinned to an earlier endpoint.",
			pinnedProviderSlug,
			reasons,
		};
	}

	if (code === 404 && (reasons.length > 0 || meta?.failed_routing_step || /guardrail|endpoint/i.test(msg))) {
		return {
			status: code,
			kind: "guardrail",
			message: msg || "No endpoints matched the strict routing constraints.",
			configureUrl,
			reasons,
		};
	}

	if (code === 429 || code === 503) {
		const providerName = typeof meta?.provider_name === "string" ? meta.provider_name : undefined;
		const limitSource = typeof meta?.limit_source === "string" ? meta.limit_source : undefined;
		const rawUpstream = typeof meta?.raw === "string" ? meta.raw.trim() : undefined;
		const remedyHint = typeof meta?.remedy_hint === "string" ? meta.remedy_hint : "";
		const byokMatch = `${rawUpstream ?? ""} ${remedyHint}`.match(/https:\/\/openrouter\.ai\/[^\s)"']*byok/);
		const byokUrl = byokMatch?.[0];
		const detailMessage = rawUpstream || msg || "Requested capacity is temporarily unavailable.";

		// Diaeresis between model/upstream pool outage vs. strict tier-mode lock:
		const isUpstreamPoolRateLimit =
			strict === false ||
			limitSource === "upstream_provider_shared_pool" ||
			/rate[- ]?limited upstream|upstream_provider_shared_pool/i.test(detailMessage);

		return {
			status: code,
			kind: isUpstreamPoolRateLimit ? "upstream_rate_limit" : "capacity",
			message: detailMessage,
			...(providerName ? { providerName } : {}),
			...(limitSource ? { limitSource } : {}),
			...(byokUrl ? { byokUrl } : {}),
			reasons,
		};
	}

	return undefined;
}

export function formatFriendlyOpenRouterError(
	rawErrorMessage: string | undefined,
	gear: GearMode,
	strict: boolean,
	modelId: string | undefined,
	incidentCode: string,
	tierEndpointTags?: string[],
): string | undefined {
	const parsed = parseOpenRouterErrorMessage(rawErrorMessage, gear, strict);
	if (!parsed) return undefined;

	const gearLabel = `gear:${gear}${strict ? " [strict]" : ""}`;
	const target = modelId ?? "this model";
	const endpointHint = tierEndpointTags && tierEndpointTags.length > 0 ? ` (${tierEndpointTags.join(", ")})` : "";
	const relaxCmd = strict && gear !== "normal" ? `/${gear} nostrict · /gear normal` : "/gear normal";
	const vendorZdrToggle = inferVendorZdrToggleLabel(modelId);

	if (parsed.kind === "stream_preempted") {
		return [
			`⚠︎ gear:${gear} stream interrupted: upstream economy pool dropped the stream during congestion (MALFORMED_RESPONSE · unbilled $0.00).`,
			`Paths:`,
			`  • Send a short follow-up to continue in ${gear} (pool typically recovers once the burst clears)`,
			`  • Or shift to standard if latency binds: /gear normal`,
			`  • Tip for long economy runs: Pi defaults to 3 fast retries (14s) and a 5m idle timeout; setting "httpIdleTimeoutMs": 900000 and "retry": { "maxRetries": 6, "baseDelayMs": 3000 } in ~/.pi/agent/settings.json rides through ~2.5m queue bursts automatically`,
			`Incident ${incidentCode} logged — run /gear report ${incidentCode} to share sanitized diagnostics.`,
		].join("\n");
	}

	if (parsed.kind === "zdr") {
		const privacyUrl = parsed.configureUrl ?? "https://openrouter.ai/settings/privacy";
		const guardrailsUrl = "https://openrouter.ai/settings/guardrails";
		return [
			`⚠︎ ${gearLabel} blocked: your Zero Data Retention setting excludes ${target}'s ${gear} endpoint${endpointHint}.`,
			`To use ${gear} without enabling training or human review:`,
			`  1. Turn ${vendorZdrToggle} OFF at ${privacyUrl} — "Allow Safety Retention" is not enough; pi-gear keeps data_collection: "deny" (no training, no human review) regardless.`,
			`  2. Optional: re-enforce ZDR per sensitive key at ${guardrailsUrl}.`,
			`Or keep strict ZDR: ${relaxCmd}. Incident ${incidentCode} logged (report: /gear report ${incidentCode}).`,
		].join("\n");
	}

	if (parsed.kind === "encrypted_payload_pinned") {
		const pinned = parsed.pinnedProviderSlug ?? "the initial provider";
		const unlockCmd = gear !== "normal" ? `/gear ${gear}${strict ? " strict" : ""} unlock` : "/gear slow unlock";
		return [
			`⚠︎ ${gearLabel} blocked: this conversation's encrypted reasoning is bound to ${pinned}; it cannot migrate mid-session to ${target}'s ${gear} endpoint${endpointHint}.`,
			`Paths:`,
			`  • Migrate anyway: ${unlockCmd} — pre-unlock encrypted blobs are omitted outbound (saved history intact; one-turn cache rebuild)`,
			`  • Start fresh in ${gear}: pi --gear ${gear}${strict ? " --strict" : ""}`,
			`  • Stay on ${pinned}: ${relaxCmd}`,
			`Incident ${incidentCode} logged (report: /gear report ${incidentCode}).`,
		].join("\n");
	}

	if (parsed.kind === "upstream_rate_limit") {
		const providerTag = parsed.providerName
			? ` (${parsed.providerName}${parsed.limitSource === "upstream_provider_shared_pool" ? " · shared pool" : ""})`
			: "";
		const discountNote = gear === "slow" || gear === "async" ? " and forfeits your 50% discount" : "";
		const byokNote = parsed.byokUrl ? `, or add your own provider key (${parsed.byokUrl})` : "";
		const lines = [
			`⚠︎ Upstream rate limit (${parsed.status ?? 429}) on ${target}${providerTag} — this is NOT caused by gear:${gear}.`,
			`Detail: ${parsed.message}`,
			`Next steps:`,
			`  • Shifting to /gear normal hits the same upstream limit${discountNote} — keep gear:${gear} armed and retry shortly${byokNote}`,
		];
		if (strict && gear !== "normal") {
			lines.push(`  • Or allow fallback to other standard endpoints of ${target}: /${gear} nostrict`);
		}
		lines.push(`Incident ${incidentCode} logged (report: /gear report ${incidentCode}).`);
		return lines.join("\n");
	}

	if (parsed.kind === "capacity") {
		return [
			`⚠︎ ${gearLabel} capacity unavailable (${parsed.status ?? 429}): ${parsed.message}`,
			`Next steps: allow fallback to 1× standard via /${gear} nostrict, or keep ${gearLabel} armed and retry shortly.`,
			`Incident ${incidentCode} logged (report: /gear report ${incidentCode}).`,
		].join("\n");
	}

	return [
		`⚠︎ ${gearLabel} blocked (${parsed.status ?? "routing"}): ${parsed.message}`,
		`Next steps: inspect endpoints with /gear status, or shift via ${relaxCmd}.`,
		`Incident ${incidentCode} logged (report: /gear report ${incidentCode}).`,
	].join("\n");
}
