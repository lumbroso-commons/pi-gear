import { getTierEndpointTags, inferVendorZdrToggleLabel, isZdrPrunedTier } from "./openrouter.ts";
import { findSurfaceGearPolicy, resolveSurfaceId } from "./surfaces.ts";
import {
	normalizeModelId,
	type GearMode,
	type OpenRouterEndpoint,
	type SurfaceGearPolicy,
	type SurfaceId,
} from "./types.ts";

export function extractServedTier(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	// Ignore non-terminal OpenAI Responses SSE lifecycle chunks whose response.service_tier is an "auto" placeholder
	if (
		rec.type === "response.created" ||
		rec.type === "response.in_progress" ||
		rec.type === "response.queued"
	) {
		return undefined;
	}
	if (typeof rec.service_tier === "string" && rec.service_tier) return rec.service_tier;
	if (rec.serviceTier && typeof rec.serviceTier === "object") {
		const st = rec.serviceTier as Record<string, unknown>;
		if (typeof st.type === "string" && st.type) return st.type;
	}
	if (rec.metadata && typeof rec.metadata === "object") {
		const md = rec.metadata as Record<string, unknown>;
		if (md.serviceTier && typeof md.serviceTier === "object") {
			const st = md.serviceTier as Record<string, unknown>;
			if (typeof st.type === "string" && st.type) return st.type;
		}
	}
	if (typeof rec.speed === "string" && rec.speed) return rec.speed;
	if (rec.usage && typeof rec.usage === "object") {
		const u = rec.usage as Record<string, unknown>;
		if (typeof u.service_tier === "string" && u.service_tier) return u.service_tier;
		if (typeof u.speed === "string" && u.speed) return u.speed;
	}
	if (rec.usageMetadata && typeof rec.usageMetadata === "object") {
		const um = rec.usageMetadata as Record<string, unknown>;
		if (typeof um.trafficType === "string" && um.trafficType) return um.trafficType;
		if (typeof um.serviceTier === "string" && um.serviceTier) return um.serviceTier;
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
		if (typeof r.status === "string" && r.status !== "completed" && r.status !== "incomplete") {
			return undefined;
		}
		if (typeof r.service_tier === "string" && r.service_tier) return r.service_tier;
		if (r.usage && typeof r.usage === "object") {
			const ru = r.usage as Record<string, unknown>;
			if (typeof ru.service_tier === "string" && ru.service_tier) return ru.service_tier;
			if (typeof ru.speed === "string" && ru.speed) return ru.speed;
		}
	}
	return undefined;
}

export function isModelVersionDrift(expectedModelId: string, observedModelVersion: string): boolean {
	const stripProvider = (s: string) => {
		const idx = s.indexOf("/");
		return idx >= 0 ? s.slice(idx + 1) : s;
	};
	const expected = stripProvider(normalizeModelId(expectedModelId));
	const actual = stripProvider(normalizeModelId(observedModelVersion));
	if (!expected || !actual) return false;

	const ignoreTokens = new Set(["latest", "preview", "exp", "experimental", "beta"]);
	const expectedTokens = expected
		.split(/[:@_.-]+/)
		.filter((t) => t.length > 0 && !ignoreTokens.has(t) && !/^\d{6,8}$/.test(t));
	if (expectedTokens.length === 0) return false;
	return !expectedTokens.every((tok) => actual.includes(tok));
}

export function extractStreamProvider(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (typeof rec.provider === "string" && rec.provider) return rec.provider;
	return undefined;
}

export function extractModelVersion(data: unknown): string | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (typeof rec.modelVersion === "string" && rec.modelVersion) return rec.modelVersion;
	if (typeof rec.model === "string" && rec.model) return rec.model;
	if (rec.response && typeof rec.response === "object") {
		const r = rec.response as Record<string, unknown>;
		if (typeof r.modelVersion === "string" && r.modelVersion) return r.modelVersion;
	}
	return undefined;
}

/** True when the engine room's reply pointer (`servedTier`) matches the bridge's order (`gear`). */
export function isGearEngaged(gear: GearMode, servedTier: string): boolean {
	const s = servedTier.toLowerCase();
	switch (gear) {
		case "async":
			return s === "deferred" || s === "flex" || s === "batch" || s === "on_demand_flex";
		case "slow":
			return s === "flex" || s === "spot" || s === "on_demand_flex";
		case "fast":
			return (
				s === "priority" ||
				s === "fast" ||
				s === "turbo" ||
				s === "highspeed" ||
				s === "prime" ||
				s === "on_demand_priority"
			);
		case "ultrafast":
			return s === "ultrafast";
		case "normal":
			return s === "default" || s === "standard" || s === "standard_only" || s === "on_demand";
	}
}

export type TelegraphOutcome = "engaged" | "slipped" | "unverified";

export function classifyServedTier(
	gear: GearMode,
	servedTier: string | undefined,
	policy?: SurfaceGearPolicy,
): TelegraphOutcome {
	if (!servedTier) return "unverified";
	if (isGearEngaged(gear, servedTier)) return "engaged";
	const lower = servedTier.toLowerCase();
	if (policy?.verify.slippedValues) {
		const knownSlips = new Set(policy.verify.slippedValues.map((v) => v.toLowerCase()));
		if (!knownSlips.has(lower)) {
			// Unknown non-engaged value still signals slip rather than silent success
			return "slipped";
		}
	}
	return "slipped";
}

export function formatTelegraphBadge(
	gear: GearMode,
	servedTier?: string,
	options?: {
		strict?: boolean;
		retrying?: boolean;
		aliasedDeployment?: string;
		slipCause?: "busy" | "zdr" | "pinned";
		autoReason?: string;
		autoSlow?: boolean;
	},
): string | undefined {
	if (gear === "normal") return undefined;
	const strictTag = options?.strict ? " [strict]" : "";
	const aliasTag = options?.aliasedDeployment ? ` via ${options.aliasedDeployment}` : "";
	const gearDisplay = options?.autoSlow && gear === "slow" ? "auto-slow" : gear;
	const autoTag = options?.autoReason
		? ` · auto: ${options.autoReason.length > 36 ? `${options.autoReason.slice(0, 33)}...` : options.autoReason}`
		: "";

	if (servedTier) {
		if (isGearEngaged(gear, servedTier)) {
			const icon =
				options?.autoSlow && gear === "slow"
					? "☾"
					: gear === "fast"
						? "⚡︎"
						: gear === "ultrafast"
							? "⚡︎⚡︎"
							: gear === "async"
								? "☾"
								: "⚙︎";
			const rateNote = gear === "slow" || gear === "async" ? " -50%" : "";
			return `${icon} gear:${gearDisplay}${strictTag}${aliasTag} · engaged (${servedTier}${rateNote})${autoTag}`;
		}
		const s = servedTier.toLowerCase();
		const servedLabel = s === "default" || s === "standard" || s === "on_demand" ? "1×" : servedTier;
		const cause = options?.slipCause ?? "busy";
		const retryNote = options?.retrying ? ", retrying" : "";
		const unlockHint = cause === "pinned" && !options?.retrying ? ` · /${gear} unlock` : "";
		return `⚠︎ gear:${gearDisplay}${strictTag}${aliasTag} · slipped→${servedLabel} (${cause}${unlockHint}${retryNote})${autoTag}`;
	}
	// Strike №147: The armed label never wears the wire's word; the engaged label always does.
	if (options?.autoSlow && gear === "slow") {
		return `☾ gear:auto-slow${strictTag}${aliasTag} (-50%)${autoTag}`;
	}
	switch (gear) {
		case "async":
			return `☾ gear:async${strictTag}${aliasTag} (overnight freight -50%)${autoTag}`;
		case "slow":
			return `⚙︎ gear:slow${strictTag}${aliasTag} (-50%)${autoTag}`;
		case "fast":
			return `⚡︎ gear:fast${strictTag}${aliasTag}${autoTag}`;
		case "ultrafast":
			return `⚡︎⚡︎ gear:ultrafast${strictTag}${aliasTag}${autoTag}`;
	}
}

export function buildSpilloverToastMessage(
	provider: string | undefined,
	modelId: string | undefined,
	activeGear: GearMode,
	servedTier: string,
	endpoints?: OpenRouterEndpoint[],
	zdrTags?: string[],
	slipCause?: "busy" | "zdr" | "pinned",
	observedProvider?: string,
	surface?: SurfaceId,
): string {
	const target = `${provider ?? "?"}/${modelId ?? "?"}`;
	const resolvedSurface = surface ?? resolveSurfaceId(provider);
	if (provider?.toLowerCase() === "openrouter") {
		const tierTags = endpoints ? getTierEndpointTags(activeGear, endpoints) : [];
		const tagsLabel = tierTags.length > 0 ? tierTags.join(", ") : `${activeGear} tier`;
		if (slipCause === "pinned") {
			const pinnedLabel = observedProvider ?? "the initial endpoint";
			return [
				`Note: This session's earlier encrypted reasoning is bound to ${pinnedLabel}, so OpenRouter stayed on standard (1×) instead of crossing to ${modelId ?? target}'s ${activeGear} endpoint (${tagsLabel}).`,
				`Paths:`,
				`  • Migrate this session onto ${activeGear}: /${activeGear} unlock (omits pre-unlock encrypted blobs outbound; saved history intact; 1-turn cache rebuild)`,
				`  • Keep ${pinnedLabel} for this session: /gear normal (new sessions start switchable automatically)`,
			].join("\n");
		}
		const { pruned, tierTags: zdrTierTags } = isZdrPrunedTier(activeGear, endpoints, zdrTags);
		if (slipCause === "zdr" || pruned) {
			const vendorZdrToggle = inferVendorZdrToggleLabel(modelId);
			const listLabel = zdrTierTags.length > 0 ? zdrTierTags.join(", ") : tagsLabel;
			return `Note: ${modelId}'s ${activeGear} endpoints (${listLabel}) are [non-ZDR], while OpenRouter served [ZDR] standard (1×) — usually your ${vendorZdrToggle} privacy setting (or temporary ${activeGear} pool saturation; run /${activeGear} strict to verify). To allow [non-ZDR] ${activeGear} without enabling training or human review: turn ${vendorZdrToggle} OFF at https://openrouter.ai/settings/privacy (re-enforce per key: https://openrouter.ai/settings/guardrails); pi-gear keeps data_collection: "deny".`;
		}
	}
	const supportsProbe =
		resolvedSurface === "openrouter" ||
		resolvedSurface === "google-dev" ||
		Boolean(findSurfaceGearPolicy(resolvedSurface, activeGear)?.probe);
	const probeHint = supportsProbe ? "; run /gear probe to re-check capacity" : "";
	return `Note: ${target}'s ${activeGear} pool was at capacity on this turn (served ${servedTier}, 1×). gear:${activeGear} remains armed for subsequent turns${probeHint}.`;
}
