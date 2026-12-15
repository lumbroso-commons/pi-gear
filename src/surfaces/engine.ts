import { readGearCache } from "../cache.ts";
import {
	OPENROUTER_CACHE_TTL_MS,
	normalizeModelId,
	type AccountPredicate,
	type CapabilityAssessment,
	type CapabilitySupport,
	type GearConfigFile,
	type GearMode,
	type ModelEligibilityRule,
	type PiModelApi,
	type SurfaceGearPolicy,
	type SurfaceId,
} from "../types.ts";
import { formatSameModelAlternateRouteHint } from "./compatibility-matrix.ts";
import type { SameCheckpointAlias, SurfaceDescriptor } from "./types.ts";

/**
 * Pure, vendor-agnostic surface-policy evaluation kernel (ADR-0012 / Simon AoC).
 * Zero vendor imports: operates strictly over `SurfaceDescriptor[]` passed in by `src/surfaces/index.ts`.
 */

export function resolveSurfaceIdFromDescriptors(
	descriptors: readonly SurfaceDescriptor[],
	provider: string | undefined,
	api?: PiModelApi,
	baseUrl?: string,
): SurfaceId | undefined {
	const p = (provider ?? "").trim().toLowerCase();
	const a = (api ?? "").trim().toLowerCase();
	const u = (baseUrl ?? "").trim().toLowerCase();
	for (const desc of descriptors) {
		if (desc.match(p, a, u)) return desc.id;
	}
	return undefined;
}

export function findSurfaceGearPolicyInList(
	policies: readonly SurfaceGearPolicy[],
	surface: SurfaceId | undefined,
	gear: GearMode,
): SurfaceGearPolicy | undefined {
	if (!surface) return undefined;
	return policies.find((p) => p.surface === surface && p.gear === gear);
}

function matchesRule(rule: ModelEligibilityRule, modelId: string): boolean {
	const m = normalizeModelId(modelId);
	if (rule.match.type === "all") return true;
	const pat = rule.match.pattern ?? "";
	if (rule.match.type === "prefix") return m.startsWith(pat.toLowerCase());
	if (rule.match.type === "regex") {
		try {
			return new RegExp(pat, "i").test(m);
		} catch {
			return false;
		}
	}
	return false;
}

function isAccountPredicateSatisfied(
	predicate: AccountPredicate,
	config: GearConfigFile,
	isUsingOAuth = false,
): boolean {
	if (predicate === "zdr_required") return Boolean(config.zdrRequired);
	if (predicate === "anthropic_priority_committed") return Boolean(config.anthropicPriorityCommitted);
	if (predicate === "subscription_oauth") return Boolean(isUsingOAuth);
	return false;
}

function isRuleExpired(rule: ModelEligibilityRule, nowMs: number): boolean {
	if (!rule.validUntil) return false;
	const expiryMs = Date.parse(`${rule.validUntil}T23:59:59Z`);
	return Number.isFinite(expiryMs) && nowMs > expiryMs;
}

export function evaluateRuleEligibility(
	rules: ModelEligibilityRule[],
	modelId: string,
	config: GearConfigFile = {},
	nowMs: number = Date.now(),
	isUsingOAuth = false,
): {
	support: CapabilitySupport;
	rule?: ModelEligibilityRule;
	reason: string;
	priceMultiplier?: number;
} {
	for (const rule of rules) {
		if (rule.accountPredicate && !isAccountPredicateSatisfied(rule.accountPredicate, config, isUsingOAuth)) {
			continue;
		}
		if (!matchesRule(rule, modelId)) continue;

		if (isRuleExpired(rule, nowMs)) {
			if (rule.afterValidUntil) {
				return {
					support: rule.afterValidUntil.status,
					rule,
					reason: `${rule.reason} (post-${rule.validUntil})`,
					priceMultiplier: rule.afterValidUntil.priceMultiplier,
				};
			}
			// Shipwright 5 Ref 1: absent afterValidUntil => forced "unknown" at expiry.
			return {
				support: "unknown",
				rule,
				reason: `rule "${rule.id}" expired after ${rule.validUntil}; treating as unknown`,
			};
		}
		return {
			support: rule.status,
			rule,
			reason: rule.reason,
			priceMultiplier: rule.priceMultiplier,
		};
	}
	return { support: "unknown", reason: "unrecognized model for this surface; telegraph will verify served tier" };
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

export function resolveSameCheckpointAliasInMap(
	aliases: Readonly<Record<string, SameCheckpointAlias>>,
	surface: SurfaceId | undefined,
	gear: GearMode,
	modelId: string | undefined,
): { targetModelId: string; attestedBy: string } | undefined {
	if (!surface || !modelId) return undefined;
	const normalized = normalizeModelId(modelId);
	for (const entry of Object.values(aliases)) {
		if (entry.surface !== surface || entry.gear !== gear) continue;
		const baseStem = normalizeModelId(
			entry.sourceModelId ?? entry.targetModelId.replace(/-(fast|flex|highspeed)$/, ""),
		);
		if (normalized === baseStem || normalized.endsWith(`/${baseStem}`)) {
			return { targetModelId: entry.targetModelId, attestedBy: entry.attestedBy };
		}
	}
	return undefined;
}

export function assessStaticGearCapabilityWithRegistry(
	descriptors: readonly SurfaceDescriptor[],
	policies: readonly SurfaceGearPolicy[],
	aliases: Readonly<Record<string, SameCheckpointAlias>>,
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		nowMs?: number;
		isUsingOAuth?: boolean;
		cachePath?: string;
	},
): CapabilityAssessment {
	const surface = resolveSurfaceIdFromDescriptors(descriptors, provider, options?.api, options?.baseUrl);
	if (gear === "normal") {
		return {
			support: "supported",
			source: "static",
			surface,
			reason: surface === "openrouter" ? "pins service_tier: default and bans fp4" : "uses standard provider routing",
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

	const supportedGears: GearMode[] = ["normal"];
	if (surface) {
		for (const g of ["slow", "fast", "async", "ultrafast"] as const) {
			const pol = findSurfaceGearPolicyInList(policies, surface, g);
			if (!pol) continue;
			const evalRes = evaluateRuleEligibility(
				pol.rules,
				modelId ?? "",
				options?.config,
				options?.nowMs,
				options?.isUsingOAuth,
			);
			if (evalRes.support === "supported") supportedGears.push(g);
		}
	}

	if (options?.cachePath && gear !== "async") {
		const cache = readGearCache(options.cachePath);
		const key = `${surface ?? provider}:${modelId ?? "?"}:${gear}:${options.isUsingOAuth ? "oauth" : "key"}`;
		const rej = cache.rejectedGears?.[key];
		const now = options.nowMs ?? Date.now();
		if (rej && now - rej.rejectedAt < OPENROUTER_CACHE_TTL_MS) {
			return {
				support: "unsupported",
				source: "cache",
				surface,
				reason: rej.reason,
				supportedGears: supportedGears.filter((g) => g !== gear),
			};
		}
	}

	if (surface === "openrouter" && gear !== "async") {
		return {
			support: "unknown",
			source: "unknown",
			surface,
			cachePool: findSurfaceGearPolicyInList(policies, surface, gear)?.cachePool,
			reason: "OpenRouter tier support depends on per-model endpoint catalog",
			supportedGears,
		};
	}

	const policy = findSurfaceGearPolicyInList(policies, surface, gear);
	if (!policy) {
		return {
			support: "unknown",
			source: "unknown",
			surface,
			reason: `no static tier profile for ${surface ?? provider} ${gear}`,
			supportedGears,
		};
	}

	const evalRes = evaluateRuleEligibility(
		policy.rules,
		modelId ?? "",
		options?.config,
		options?.nowMs,
		options?.isUsingOAuth,
	);
	const effectiveWire = evalRes.rule?.wireOverride ?? policy.defaultWire;
	const alias =
		effectiveWire?.kind === "deployment-alias"
			? resolveSameCheckpointAliasInMap(aliases, surface, gear, modelId)
			: undefined;

	return {
		support: evalRes.support,
		source: evalRes.support === "unknown" ? "unknown" : "static",
		surface,
		matchedRule: evalRes.rule,
		effectiveWire,
		extraHeaders: evalRes.rule?.extraHeaders,
		aliasedDeployment: alias?.targetModelId,
		cachePool: policy.cachePool,
		reason: evalRes.reason,
		supportedGears,
	};
}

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
	const altHint = formatSameModelAlternateRouteHint(modelId, assessment.surface, requestedGear);
	return [
		`⚠︎ ${target} does not support gear:${requestedGear} (${assessment.reason}).`,
		`Supported gears on this model: ${supported}. Staying in gear:${activeGear}.`,
		...(altHint ? [altHint] : []),
		`Incident ${incidentCode} — stale verdict? Run /gear report ${incidentCode} --open (or report: https://github.com/lumbroso-commons/pi-gear/issues/new?template=transport-issue.yml&title=Capability+verdict+${incidentCode})`,
	].join("\n");
}
