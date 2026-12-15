import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
	BASE32_ALPHABET,
	DEFAULT_GEAR_CACHE_PATH,
	DEFAULT_GEAR_ERRORS_PATH,
	OPENROUTER_CACHE_TTL_MS,
	type GearCacheFile,
	type GearIncidentRecord,
	type GearMode,
	type ModelRef,
	type OpenRouterEndpoint,
	type SurfaceId,
} from "./types.ts";

export function readGearCache(cachePath = DEFAULT_GEAR_CACHE_PATH): GearCacheFile {
	try {
		if (!existsSync(cachePath)) return { version: 1, models: {} };
		const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as Partial<GearCacheFile>;
		if (parsed.version === 1 && parsed.models && typeof parsed.models === "object") {
			return {
				version: 1,
				models: parsed.models,
				...(parsed.zdr && typeof parsed.zdr === "object" ? { zdr: parsed.zdr } : {}),
				...(parsed.rejectedGears && typeof parsed.rejectedGears === "object"
					? { rejectedGears: parsed.rejectedGears }
					: {}),
			};
		}
	} catch {
		// Corrupted cache degrades cleanly.
	}
	return { version: 1, models: {} };
}

export function recordRejectedGear(
	cachePath: string,
	entry: {
		surface?: SurfaceId;
		provider: string;
		modelId: string;
		gear: GearMode;
		isUsingOAuth?: boolean;
		reason: string;
	},
): void {
	const cache = readGearCache(cachePath);
	const key = `${entry.surface ?? entry.provider}:${entry.modelId}:${entry.gear}:${entry.isUsingOAuth ? "oauth" : "key"}`;
	cache.rejectedGears = cache.rejectedGears ?? {};
	cache.rejectedGears[key] = {
		gear: entry.gear,
		...(entry.surface ? { surface: entry.surface } : {}),
		modelId: entry.modelId,
		reason: entry.reason,
		rejectedAt: Date.now(),
	};
	writeGearCache(cache, cachePath);
}

export function writeGearCache(cache: GearCacheFile, cachePath = DEFAULT_GEAR_CACHE_PATH): void {
	try {
		mkdirSync(dirname(cachePath), { recursive: true });
		writeFileSync(cachePath, JSON.stringify(cache, null, 2), "utf8");
	} catch {
		// Cache writes are best-effort.
	}
}

export function isCacheEntryFresh(
	entry: { fetchedAt: number; validUntil?: string },
	nowMs: number,
	ttlMs: number,
): boolean {
	if (nowMs - entry.fetchedAt >= ttlMs) return false;
	// Shipwright 5 Missed Mode 1: expire at min(entry TTL, rule validUntil).
	if (entry.validUntil) {
		const expiryMs = Date.parse(`${entry.validUntil}T23:59:59Z`);
		if (Number.isFinite(expiryMs) && nowMs > expiryMs) return false;
	}
	return true;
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

export async function fetchOpenRouterZdrTags(
	fetchImpl: typeof fetch = fetch,
): Promise<Record<string, string[]> | undefined> {
	try {
		const resp = await fetchImpl("https://openrouter.ai/api/v1/endpoints/zdr", {
			signal: AbortSignal.timeout(4000),
		});
		if (!resp.ok) return undefined;
		const body = (await resp.json()) as { data?: Array<{ model_id?: string; tag?: string }> };
		const rows = Array.isArray(body.data) ? body.data : [];
		const tagsByModel: Record<string, string[]> = {};
		for (const row of rows) {
			if (!row.model_id || !row.tag) continue;
			const list = tagsByModel[row.model_id] ?? [];
			if (!list.includes(row.tag)) list.push(row.tag);
			tagsByModel[row.model_id] = list;
		}
		return tagsByModel;
	} catch {
		return undefined;
	}
}

export async function resolveOpenRouterZdrTags(
	modelId: string,
	options?: {
		forceRefresh?: boolean;
		cachePath?: string;
		nowMs?: number;
		ttlMs?: number;
		fetchImpl?: typeof fetch;
	},
): Promise<{ tags?: string[]; source: "cache" | "live" | "unknown" }> {
	const cachePath = options?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowMs = options?.nowMs ?? Date.now();
	const ttlMs = options?.ttlMs ?? OPENROUTER_CACHE_TTL_MS;
	const cache = readGearCache(cachePath);

	if (!options?.forceRefresh && cache.zdr && nowMs - cache.zdr.fetchedAt < ttlMs) {
		return { tags: cache.zdr.tagsByModel[modelId] ?? [], source: "cache" };
	}

	const tagsByModel = await fetchOpenRouterZdrTags(options?.fetchImpl);
	if (tagsByModel) {
		const latest = readGearCache(cachePath);
		latest.zdr = { fetchedAt: nowMs, tagsByModel };
		writeGearCache(latest, cachePath);
		return { tags: tagsByModel[modelId] ?? [], source: "live" };
	}

	if (cache.zdr) {
		return { tags: cache.zdr.tagsByModel[modelId] ?? [], source: "cache" };
	}
	return { source: "unknown" };
}

/** Estimate prompt-cache rebuild cost ($) when crossing cachePool boundaries (ADR-0004 QST-CACHE-PARTITION-WARNING). */
export function estimateCacheRebuildCostUsd(
	tokens: number | null | undefined,
	cost?: ModelRef["cost"],
): number | undefined {
	if (!tokens || tokens <= 0 || !cost) return undefined;
	const writeRate = typeof cost.cacheWrite === "number" && cost.cacheWrite > 0 ? cost.cacheWrite : cost.input;
	const readRate = typeof cost.cacheRead === "number" ? cost.cacheRead : 0;
	if (typeof writeRate !== "number" || !Number.isFinite(writeRate)) return undefined;
	const deltaPerM = Math.max(0, writeRate - readRate);
	return (tokens / 1_000_000) * deltaPerM;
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
		...(incident.surface ? { surface: incident.surface } : {}),
		modelId: incident.modelId,
		requestedGear: incident.requestedGear,
		...(incident.servedTier ? { servedTier: incident.servedTier } : {}),
		strict: incident.strict,
		detail: incident.detail,
		...(incident.safeResponseHeaders && Object.keys(incident.safeResponseHeaders).length > 0
			? { safeResponseHeaders: incident.safeResponseHeaders }
			: {}),
	};
	try {
		mkdirSync(dirname(errorLogPath), { recursive: true });
		writeFileSync(errorLogPath, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "a" });
	} catch {
		// Logging is failure-total.
	}
	return code;
}
