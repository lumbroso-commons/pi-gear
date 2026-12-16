import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { resolveAutonomousConfig } from "./autonomous.ts";
import { readGearCache } from "./cache.ts";
import {
	describeOpenRouterTiers,
	findSwitchableProviderPreference,
	getEndpointQuantizationStatus,
	inferVendorZdrToggleLabel,
	isBannedQuantizationEndpoint,
} from "./openrouter.ts";
import { hasBranchEncryptedReasoning } from "./payload.ts";
import { readGearIncidents } from "./report.ts";
import {
	COMPATIBILITY_MATRIX_LAST_VERIFIED,
	COMPATIBILITY_MATRIX_STALE_DAYS,
	assessStaticGearCapability,
	formatSameModelAlternateRouteHint,
	getCompatibilityMatrixAgeDays,
	resolveSurfaceId,
} from "./surfaces.ts";
import {
	DEFAULT_GEAR_CACHE_PATH,
	DEFAULT_GEAR_CONFIG_PATH,
	DEFAULT_GEAR_ERRORS_PATH,
	OPENROUTER_CACHE_TTL_MS,
	resolveDefaultAgentDir,
	resolveDefaultSettingsPath,
	type GearConfigFile,
	type GearMode,
	type ModelRef,
	type PiServiceTierStateEvent,
	type SurfaceId,
} from "./types.ts";

/**
 * ADR-0013 `/gear doctor [--fix]` & `gear_doctor` tool — Six Deterministic Day-One Checks.
 *
 * Strictly read-only by default. `--fix` previews the exact minimal JSON patch for
 * Pi's `~/.pi/agent/settings.json` (`httpIdleTimeoutMs: 900000`,
 * `retry: { enabled: true, maxRetries: 6, baseDelayMs: 3000, maxAgentDelayMs: 60000 }`),
 * refuses to clobber JSONC/commented files, and asks explicit confirmation before atomic write.
 */

export type DoctorCheckStatus = "pass" | "warn" | "fail" | "info";

export interface DoctorCheckResult {
	id:
		| "pi_settings"
		| "model_auth_surface"
		| "openrouter_readiness"
		| "gear_config_posture"
		| "matrix_cache_health"
		| "ecosystem_siblings";
	title: string;
	status: DoctorCheckStatus;
	summary: string;
	details: string[];
	fixAvailable?: boolean;
}

export interface SettingsPatchPreview {
	settingsPath: string;
	needsFix: boolean;
	parseableJson: boolean;
	parseError?: string;
	changes: Array<{ key: string; current: unknown; target: unknown }>;
	snippetJson: string;
}

export interface DoctorReport {
	version: string;
	checkedAt: string;
	overallStatus: DoctorCheckStatus;
	checks: DoctorCheckResult[];
	settingsPatch: SettingsPatchPreview;
}

export const RECOMMENDED_HTTP_IDLE_TIMEOUT_MS = 900_000;
export const RECOMMENDED_RETRY_SETTINGS = {
	enabled: true,
	maxRetries: 6,
	baseDelayMs: 3000,
	maxAgentDelayMs: 60_000,
} as const;

export const KNOWN_GEAR_CONFIG_KEYS = new Set<string>([
	"zdrRequired",
	"blockHumanReview",
	"allowDataCollection",
	"allowCrossEndpointMigrate",
	"preferSwitchableFamily",
	"quietNotices",
	"quietZdrNotice",
	"anthropicPriorityCommitted",
	"cacheWarningMinUsd",
	"quietCacheNotice",
	"autoSlowWindow",
	"allowAutonomousGearShifting",
	"enableGearShiftTool",
	"gearSpeedBaseline",
	"gearSpeedBaselineDynamic",
	"allowDiscretionaryGearDownShift",
	"allowDiscretionaryGearUpShift",
	"gearMaxAutonomousSpeed",
	"autoDownShift",
	"autoGearSpeedTarget",
	"humanOverrideLockMode",
	"humanOverrideGraceMinutes",
	"humanOverrideGraceTurns",
	"gearShiftCooldownTurns",
	"shiftRequiresReason",
	"autonomousUpShiftTTLTurns",
	"autonomousUpShiftTTLMinutes",
	"autonomousUpShiftBudgetUsd",
	"autonomousUpShiftBudgetMode",
	"earnedCreditRatio",
	"autonomousUpShiftBudgetMaxUsd",
	"earnedCreditMinIdleSeconds",
	"allowAutonomousUnlock",
	"subAgentGearInheritance",
	"allowAutonomousTransportReports",
	"autonomousReportMaxPer24h",
	"savingsLedger",
	"disableModelDoctorFix",
]);

function readJsonStrict(filePath: string): { exists: boolean; ok: boolean; value?: Record<string, unknown>; error?: string } {
	if (!existsSync(filePath)) return { exists: false, ok: true, value: {} };
	try {
		const raw = readFileSync(filePath, "utf8");
		const parsed = JSON.parse(raw) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return { exists: true, ok: false, error: "root value is not a JSON object" };
		}
		return { exists: true, ok: true, value: parsed as Record<string, unknown> };
	} catch (err) {
		return { exists: true, ok: false, error: err instanceof Error ? err.message : String(err) };
	}
}

export function buildSettingsPatchPreview(settingsPath = resolveDefaultSettingsPath()): SettingsPatchPreview {
	const parsed = readJsonStrict(settingsPath);
	if (!parsed.ok) {
		return {
			settingsPath,
			needsFix: true,
			parseableJson: false,
			parseError: parsed.error,
			changes: [],
			snippetJson: JSON.stringify(
				{
					httpIdleTimeoutMs: RECOMMENDED_HTTP_IDLE_TIMEOUT_MS,
					retry: RECOMMENDED_RETRY_SETTINGS,
				},
				null,
				2,
			),
		};
	}

	const cur = parsed.value ?? {};
	const curIdle = typeof cur.httpIdleTimeoutMs === "number" ? cur.httpIdleTimeoutMs : undefined;
	const curRetry =
		cur.retry && typeof cur.retry === "object" && !Array.isArray(cur.retry)
			? (cur.retry as Record<string, unknown>)
			: {};

	const changes: Array<{ key: string; current: unknown; target: unknown }> = [];
	if (curIdle === undefined || curIdle < RECOMMENDED_HTTP_IDLE_TIMEOUT_MS) {
		changes.push({
			key: "httpIdleTimeoutMs",
			current: curIdle ?? "(unset, default 300000)",
			target: RECOMMENDED_HTTP_IDLE_TIMEOUT_MS,
		});
	}
	if (curRetry.enabled !== true) {
		changes.push({ key: "retry.enabled", current: curRetry.enabled ?? "(unset)", target: true });
	}
	if (typeof curRetry.maxRetries !== "number" || curRetry.maxRetries < RECOMMENDED_RETRY_SETTINGS.maxRetries) {
		changes.push({
			key: "retry.maxRetries",
			current: curRetry.maxRetries ?? "(unset, default 3)",
			target: RECOMMENDED_RETRY_SETTINGS.maxRetries,
		});
	}
	if (typeof curRetry.baseDelayMs !== "number" || curRetry.baseDelayMs < RECOMMENDED_RETRY_SETTINGS.baseDelayMs) {
		changes.push({
			key: "retry.baseDelayMs",
			current: curRetry.baseDelayMs ?? "(unset, default 2000)",
			target: RECOMMENDED_RETRY_SETTINGS.baseDelayMs,
		});
	}
	if (
		typeof curRetry.maxAgentDelayMs !== "number" ||
		curRetry.maxAgentDelayMs < RECOMMENDED_RETRY_SETTINGS.maxAgentDelayMs
	) {
		changes.push({
			key: "retry.maxAgentDelayMs",
			current: curRetry.maxAgentDelayMs ?? "(unset)",
			target: RECOMMENDED_RETRY_SETTINGS.maxAgentDelayMs,
		});
	}

	return {
		settingsPath,
		needsFix: changes.length > 0,
		parseableJson: true,
		changes,
		snippetJson: JSON.stringify(
			{
				httpIdleTimeoutMs:
					curIdle !== undefined && curIdle >= RECOMMENDED_HTTP_IDLE_TIMEOUT_MS
						? curIdle
						: RECOMMENDED_HTTP_IDLE_TIMEOUT_MS,
				retry: {
					enabled: true,
					maxRetries:
						typeof curRetry.maxRetries === "number" && curRetry.maxRetries >= RECOMMENDED_RETRY_SETTINGS.maxRetries
							? curRetry.maxRetries
							: RECOMMENDED_RETRY_SETTINGS.maxRetries,
					baseDelayMs:
						typeof curRetry.baseDelayMs === "number" && curRetry.baseDelayMs >= RECOMMENDED_RETRY_SETTINGS.baseDelayMs
							? curRetry.baseDelayMs
							: RECOMMENDED_RETRY_SETTINGS.baseDelayMs,
					maxAgentDelayMs:
						typeof curRetry.maxAgentDelayMs === "number" &&
						curRetry.maxAgentDelayMs >= RECOMMENDED_RETRY_SETTINGS.maxAgentDelayMs
							? curRetry.maxAgentDelayMs
							: RECOMMENDED_RETRY_SETTINGS.maxAgentDelayMs,
				},
			},
			null,
			2,
		),
	};
}

export function applySettingsPatch(
	settingsPath = resolveDefaultSettingsPath(),
): { ok: true; changed: boolean; backupPath?: string; changes: SettingsPatchPreview["changes"] } | { ok: false; reason: string } {
	const preview = buildSettingsPatchPreview(settingsPath);
	if (!preview.parseableJson) {
		return {
			ok: false,
			reason: `Refusing to auto-edit ${settingsPath}: strict JSON parse failed (${preview.parseError ?? "comments/JSONC?"}). Apply the printed snippet manually.`,
		};
	}
	if (!preview.needsFix) {
		return { ok: true, changed: false, changes: [] };
	}

	const parsed = readJsonStrict(settingsPath);
	const nextObj: Record<string, unknown> = { ...(parsed.value ?? {}) };
	const curIdle = typeof nextObj.httpIdleTimeoutMs === "number" ? nextObj.httpIdleTimeoutMs : 0;
	if (curIdle < RECOMMENDED_HTTP_IDLE_TIMEOUT_MS) {
		nextObj.httpIdleTimeoutMs = RECOMMENDED_HTTP_IDLE_TIMEOUT_MS;
	}
	const prevRetry =
		nextObj.retry && typeof nextObj.retry === "object" && !Array.isArray(nextObj.retry)
			? { ...(nextObj.retry as Record<string, unknown>) }
			: {};
	prevRetry.enabled = true;
	if (typeof prevRetry.maxRetries !== "number" || prevRetry.maxRetries < RECOMMENDED_RETRY_SETTINGS.maxRetries) {
		prevRetry.maxRetries = RECOMMENDED_RETRY_SETTINGS.maxRetries;
	}
	if (typeof prevRetry.baseDelayMs !== "number" || prevRetry.baseDelayMs < RECOMMENDED_RETRY_SETTINGS.baseDelayMs) {
		prevRetry.baseDelayMs = RECOMMENDED_RETRY_SETTINGS.baseDelayMs;
	}
	if (
		typeof prevRetry.maxAgentDelayMs !== "number" ||
		prevRetry.maxAgentDelayMs < RECOMMENDED_RETRY_SETTINGS.maxAgentDelayMs
	) {
		prevRetry.maxAgentDelayMs = RECOMMENDED_RETRY_SETTINGS.maxAgentDelayMs;
	}
	nextObj.retry = prevRetry;

	let backupPath: string | undefined;
	if (existsSync(settingsPath)) {
		backupPath = `${settingsPath}.bak`;
		try {
			writeFileSync(backupPath, readFileSync(settingsPath, "utf8"), "utf8");
		} catch {
			backupPath = undefined;
		}
	}

	mkdirSync(dirname(settingsPath), { recursive: true });
	const tmp = `${settingsPath}.${randomBytes(4).toString("hex")}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(nextObj, null, 2)}\n`, "utf8");
	renameSync(tmp, settingsPath);
	return { ok: true, changed: true, ...(backupPath ? { backupPath } : {}), changes: preview.changes };
}

function collectUnknownKeys(filePath: string): { exists: boolean; parseError?: string; unknownKeys: string[] } {
	if (!existsSync(filePath)) return { exists: false, unknownKeys: [] };
	const parsed = readJsonStrict(filePath);
	if (!parsed.ok) return { exists: true, parseError: parsed.error, unknownKeys: [] };
	const unknownKeys = Object.keys(parsed.value ?? {}).filter((k) => !KNOWN_GEAR_CONFIG_KEYS.has(k));
	return { exists: true, unknownKeys };
}

export async function runGearDoctor(options: {
	version: string;
	currentModel: ModelRef;
	activeGear: GearMode;
	strict: boolean;
	unlockPending: boolean;
	unlockWatermark?: number;
	branchEntries?: ReadonlyArray<unknown>;
	config: GearConfigFile;
	configPath?: string;
	cwd?: string;
	settingsPath?: string;
	cachePath?: string;
	errorsPath?: string;
	liveRefresh?: boolean;
	peerActiveTiers?: ReadonlyMap<string, PiServiceTierStateEvent>;
	bearingsActive?: boolean;
	piEvents?: { emit?: (channel: string, data: unknown) => void; on?: (channel: string, fn: (data: unknown) => void) => (() => void) | void };
	nowMs?: number;
}): Promise<DoctorReport> {
	const nowMs = options.nowMs ?? Date.now();
	const settingsPath = options.settingsPath ?? resolveDefaultSettingsPath();
	const configPath = options.configPath ?? DEFAULT_GEAR_CONFIG_PATH;
	const cachePath = options.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const errorsPath = options.errorsPath ?? DEFAULT_GEAR_ERRORS_PATH;
	const cwd = options.cwd ?? process.cwd();
	const surface: SurfaceId | undefined = resolveSurfaceId(
		options.currentModel.provider,
		options.currentModel.api,
		options.currentModel.baseUrl,
	);

	// 1. Pi Retry & Idle Timeout
	const settingsPatch = buildSettingsPatchPreview(settingsPath);
	let check1: DoctorCheckResult;
	if (!settingsPatch.parseableJson) {
		check1 = {
			id: "pi_settings",
			title: "Pi Retry & HTTP Idle Timeout",
			status: "warn",
			summary: `Cannot auto-parse ${settingsPath} (${settingsPatch.parseError ?? "JSONC/comments"}); apply manual snippet.`,
			details: [settingsPatch.snippetJson],
			fixAvailable: false,
		};
	} else if (settingsPatch.needsFix) {
		check1 = {
			id: "pi_settings",
			title: "Pi Retry & HTTP Idle Timeout",
			status: "warn",
			summary: `${settingsPatch.changes.length} setting(s) below recommended flex-congestion resilience in ${settingsPath}`,
			details: settingsPatch.changes.map((c) => `${c.key}: ${String(c.current)} -> ${String(c.target)}`),
			fixAvailable: true,
		};
	} else {
		check1 = {
			id: "pi_settings",
			title: "Pi Retry & HTTP Idle Timeout",
			status: "pass",
			summary: `httpIdleTimeoutMs >= 900000 & retry.maxRetries >= 6 configured in ${settingsPath}`,
			details: [],
		};
	}

	// 2. Active Model & Auth Surface
	const supportedGears: GearMode[] = [];
	const allGears: GearMode[] = ["async", "slow", "normal", "fast", "ultrafast"];
	for (const g of allGears) {
		const res = assessStaticGearCapability(g, options.currentModel.provider, options.currentModel.id, {
			api: options.currentModel.api,
			baseUrl: options.currentModel.baseUrl,
			config: options.config,
			isUsingOAuth: options.currentModel.isUsingOAuth,
			cachePath,
			nowMs,
		});
		if (res.support === "supported") supportedGears.push(g);
	}
	const authLabel = options.currentModel.isUsingOAuth ? "Subscription OAuth" : "API key / metered";
	const modelDetails: string[] = [];
	let modelStatus: DoctorCheckStatus = "pass";
	if (surface === "openrouter" && options.currentModel.id) {
		const cache = readGearCache(cachePath);
		const eps = cache.models[options.currentModel.id]?.endpoints ?? [];
		const openRouterSupported: GearMode[] = ["async", "normal"];
		if (eps.some((ep) => !isBannedQuantizationEndpoint(ep) && ep.service_tier?.toLowerCase() === "flex")) {
			openRouterSupported.push("slow");
		}
		if (eps.some((ep) => !isBannedQuantizationEndpoint(ep) && ep.service_tier?.toLowerCase() === "priority")) {
			openRouterSupported.push("fast");
		}
		if (eps.some((ep) => !isBannedQuantizationEndpoint(ep) && ep.service_tier?.toLowerCase() === "ultrafast")) {
			openRouterSupported.push("ultrafast");
		}
		modelDetails.push(`Supported gears on this route: ${openRouterSupported.join(", ")}`);
	} else {
		modelDetails.push(`Supported gears on this route: ${supportedGears.length > 0 ? supportedGears.join(", ") : "normal"}`);
	}
	if (!supportedGears.includes("slow")) {
		const slowAssessment = assessStaticGearCapability("slow", options.currentModel.provider, options.currentModel.id, {
			api: options.currentModel.api,
			baseUrl: options.currentModel.baseUrl,
			config: options.config,
			isUsingOAuth: options.currentModel.isUsingOAuth,
			cachePath,
			nowMs,
		});
		if (surface !== "openrouter") {
			modelDetails.push(`/slow status: ${slowAssessment.support} (${slowAssessment.reason})`);
		}
		const altHint = formatSameModelAlternateRouteHint(options.currentModel.id, surface, "slow", nowMs);
		if (altHint) modelDetails.push(altHint);
		if (options.currentModel.isUsingOAuth) modelStatus = "info";
	}
	const check2: DoctorCheckResult = {
		id: "model_auth_surface",
		title: "Active Model & Auth Surface",
		status: modelStatus,
		summary: `${options.currentModel.provider ?? "?"}/${options.currentModel.id ?? "?"} [${surface ?? "generic"} · ${authLabel}]`,
		details: modelDetails,
	};

	// 3. OpenRouter Privacy, BAN FP4, & Switchable Domain
	let check3: DoctorCheckResult;
	if (surface === "openrouter" && options.currentModel.id) {
		await describeOpenRouterTiers(options.currentModel.id, Boolean(options.liveRefresh), cachePath);
		const cache = readGearCache(cachePath);
		const modelCache = cache.models[options.currentModel.id];
		const eps = modelCache?.endpoints ?? [];
		const zdrTags = cache.zdr?.tagsByModel[options.currentModel.id];
		const zdrSet = zdrTags ? new Set(zdrTags) : undefined;
		const bannedCount = eps.filter((ep) => getEndpointQuantizationStatus(ep) === "banned-fp4").length;
		const switchPref = findSwitchableProviderPreference(eps, zdrTags, options.config.zdrRequired);
		const branchHasPin =
			options.branchEntries && options.unlockWatermark === undefined && !options.unlockPending
				? hasBranchEncryptedReasoning(options.branchEntries)
				: false;
		const fmtRate = (perTok: string | undefined): string => {
			const v = Number(perTok);
			return Number.isFinite(v) ? `$${(v * 1_000_000).toFixed(2)}` : "?";
		};
		const epRows: string[] = [];
		const nonZdrTierTags: string[] = [];
		if (eps.length > 0) {
			const rawRows = eps.map((ep) => {
				const tag = ep.tag ?? "?";
				const tier = `[${ep.service_tier ?? "standard"}]`;
				const zdr = `[${!zdrSet ? "ZDR?" : zdrSet.has(tag) ? "ZDR" : "non-ZDR"}]`;
				const qSt = getEndpointQuantizationStatus(ep);
				const quant =
					qSt === "banned-fp4"
						? `[${ep.quantization ?? "fp4"} BANNED]`
						: qSt === "unverified"
							? "[unverified]"
							: `[${ep.quantization ?? "verified"}]`;
				const rates = `${fmtRate(ep.pricing?.prompt)}/M in · ${fmtRate(ep.pricing?.completion)}/M out`;
				if (Boolean(ep.service_tier) && zdrSet && ep.tag && !zdrSet.has(ep.tag) && !isBannedQuantizationEndpoint(ep)) {
					nonZdrTierTags.push(ep.tag);
				}
				return { tag, tier, zdr, quant, rates };
			});
			const wTag = Math.max(...rawRows.map((r) => r.tag.length), 16);
			const wTier = Math.max(...rawRows.map((r) => r.tier.length), 10);
			const wZdr = Math.max(...rawRows.map((r) => r.zdr.length), 9);
			const wQuant = Math.max(...rawRows.map((r) => r.quant.length), 12);
			for (const r of rawRows) {
				epRows.push(
					`  • ${r.tag.padEnd(wTag)}  ${r.tier.padEnd(wTier)}  ${r.zdr.padEnd(wZdr)}  ${r.quant.padEnd(wQuant)}  ${r.rates}`,
				);
			}
		}
		const orDetails = [
			`Privacy: blockHumanReview=${options.config.blockHumanReview !== false} (data_collection="deny") · zdrRequired=${Boolean(options.config.zdrRequired)}`,
			`Pin state: unlockWatermark=${options.unlockWatermark ?? "unset"} · unlockPending=${options.unlockPending}${branchHasPin ? " (branch carries pre-unlock encrypted pin — run /slow unlock)" : ""}`,
			...(epRows.length > 0 ? ["Endpoints (cached):", ...epRows] : ["Endpoints: (not cached / offline)"]),
			...(nonZdrTierTags.length > 0
				? [
						`ZDR note: ${nonZdrTierTags.join(", ")} are [non-ZDR] (disabled if ${inferVendorZdrToggleLabel(options.currentModel.id)} is ON at openrouter.ai/settings/privacy; pi-gear keeps data_collection="deny").`,
					]
				: []),
		];
		check3 = {
			id: "openrouter_readiness",
			title: "OpenRouter Privacy, BAN FP4, & Pin Status",
			status: branchHasPin && options.activeGear === "slow" ? "warn" : "pass",
			summary: branchHasPin
				? "Session carries an un-unlocked encrypted pin (run /slow unlock to migrate endpoints)"
				: `BAN FP4 active (${bannedCount} filtered) · ZDR=${Boolean(options.config.zdrRequired)} · switchable=${switchPref?.standardTag ?? "none"}`,
			details: orDetails,
		};
	} else {
		check3 = {
			id: "openrouter_readiness",
			title: "OpenRouter Privacy, BAN FP4, & Pin Status",
			status: "info",
			summary: `Not on OpenRouter (active surface: ${surface ?? "generic"}); OpenRouter ZDR/FP4 checks skipped.`,
			details: [],
		};
	}

	// 4. Layered Config & Autonomous Posture
	const globalScan = collectUnknownKeys(configPath);
	const projPath = join(cwd, ".pi", "gear.json");
	const projScan = collectUnknownKeys(projPath);
	const autoCfg = resolveAutonomousConfig(options.config);
	const configWarnings: string[] = [];
	if (globalScan.parseError) configWarnings.push(`${configPath}: JSON parse error (${globalScan.parseError})`);
	if (projScan.parseError) configWarnings.push(`${projPath}: JSON parse error (${projScan.parseError})`);
	if (globalScan.unknownKeys.length > 0) {
		configWarnings.push(`${configPath} unknown key(s): ${globalScan.unknownKeys.join(", ")}`);
	}
	if (projScan.unknownKeys.length > 0) {
		configWarnings.push(`${projPath} unknown key(s): ${projScan.unknownKeys.join(", ")}`);
	}
	const loadedPaths = [globalScan.exists ? configPath : null, projScan.exists ? projPath : null].filter(Boolean);
	const check4: DoctorCheckResult = {
		id: "gear_config_posture",
		title: "Layered Config & Autonomous Posture",
		status: configWarnings.length > 0 ? "warn" : "pass",
		summary:
			configWarnings.length > 0
				? `${configWarnings.length} config issue(s) found`
				: loadedPaths.length > 0
					? `Valid config (${loadedPaths.join(" + ")})`
					: "Using built-in defaults (no gear.json overrides)",
		details: [
			...configWarnings,
			`Autonomous set_gear: ${autoCfg.enabled ? "enabled" : "disabled"} · downShift=${autoCfg.allowDiscretionaryGearDownShift} · upShift=${autoCfg.allowDiscretionaryGearUpShift} (${autoCfg.autonomousUpShiftBudgetMode}) · allowAutonomousUnlock=${autoCfg.allowAutonomousUnlock}`,
			`Doctor tool fix: ${options.config.disableModelDoctorFix ? "disabled (disableModelDoctorFix=true)" : "enabled (requires confirmation)"} · savingsLedger=${options.config.savingsLedger !== false} · autoSlowWindow=${options.config.autoSlowWindow ?? "off"}`,
		],
	};

	// 5. Compatibility Matrix & Cache Freshness
	const matrixAgeDays = getCompatibilityMatrixAgeDays(nowMs);
	const cache = readGearCache(cachePath);
	const modelEntry = options.currentModel.id ? cache.models[options.currentModel.id] : undefined;
	const cacheAgeHours = modelEntry ? Math.round((nowMs - modelEntry.fetchedAt) / 3_600_000) : undefined;
	const rejectedCount = Object.keys(cache.rejectedGears ?? {}).length;
	const recentIncidents = readGearIncidents(errorsPath, 10);
	const matrixStale = matrixAgeDays > COMPATIBILITY_MATRIX_STALE_DAYS;
	const cacheStale = modelEntry !== undefined && nowMs - modelEntry.fetchedAt >= OPENROUTER_CACHE_TTL_MS;
	const check5: DoctorCheckResult = {
		id: "matrix_cache_health",
		title: "Compatibility Matrix, Cache, & Incidents",
		status: matrixStale ? "warn" : "pass",
		summary: `Matrix verified ${COMPATIBILITY_MATRIX_LAST_VERIFIED} (${matrixAgeDays}d old) · ${rejectedCount} negative cache entry(s) · ${recentIncidents.length} recent incident(s)`,
		details: [
			`Catalog cache: ${cacheAgeHours !== undefined ? `${cacheAgeHours}h old${cacheStale ? " (due for refresh via /gear probe)" : ""}` : "empty / not yet cached"}`,
			...(recentIncidents.length > 0
				? [`Recent incidents logged in ${errorsPath} — run /gear report list to inspect or file.`]
				: []),
		],
	};

	// 6. Ecosystem Composition (pi.events + settings packages)
	const detectedPeers = new Set<string>();
	if (options.bearingsActive) detectedPeers.add("pi-bearings");
	if (options.peerActiveTiers) {
		for (const src of options.peerActiveTiers.keys()) detectedPeers.add(src);
	}

	// Probe live responders synchronously via pi.events query channels if supplied
	const liveTierControllers: string[] = [];
	let liveBearingsResponder = Boolean(options.bearingsActive);
	if (options.piEvents?.emit && options.piEvents?.on) {
		const stopTier = options.piEvents.on("pi:service-tier:state", (msg) => {
			const evt = msg as Partial<PiServiceTierStateEvent> | undefined;
			if (evt?.protocol === 1 && evt.source && evt.source !== "pi-gear") {
				detectedPeers.add(evt.source);
				if (evt.requestedTier && evt.requestedTier !== "standard" && !evt.paused) {
					liveTierControllers.push(`${evt.source} (${evt.requestedTier})`);
				}
			}
		});
		const stopBearings = options.piEvents.on("pi:bearings:turn", (msg) => {
			const evt = msg as { protocol?: number; source?: string } | undefined;
			if (evt?.protocol === 1 && evt.source === "pi-bearings") {
				liveBearingsResponder = true;
				detectedPeers.add("pi-bearings");
			}
		});
		options.piEvents.emit("pi:service-tier:query", { protocol: 1, requester: "pi-gear:doctor" });
		options.piEvents.emit("pi:bearings:query", { protocol: 1, requester: "pi-gear:doctor" });
		if (typeof stopTier === "function") stopTier();
		if (typeof stopBearings === "function") stopBearings();
	}

		const settingsStrict = readJsonStrict(settingsPath);
		const packagesRaw = Array.isArray(settingsStrict.value?.packages) ? settingsStrict.value!.packages : [];
	const pkgNames = packagesRaw
		.map((p) => (typeof p === "string" ? p : (p as { source?: string })?.source ?? ""))
		.filter(Boolean);
	const knownSiblingFragments = [
		"pi-bearings",
		"pi-fancy-footer",
		"pi-agents",
		"pi-token-speed",
		"pi-gauge",
		"pi-cache-graph",
		"pi-openai-codex-compat",
		"pi-faster",
		"pi-service-tier",
		"pi-speed",
	];
	for (const pkg of pkgNames) {
		for (const frag of knownSiblingFragments) {
			if (pkg.toLowerCase().includes(frag)) detectedPeers.add(frag);
		}
	}
	if (liveBearingsResponder) detectedPeers.add("pi-bearings");

	const conflictingControllers = [...detectedPeers].filter((name) =>
		["pi-faster", "pi-service-tier", "pi-speed", "pi-openai-codex-compat", "pi-fast-lane", "pi-llm-speed"].some((c) =>
			name.toLowerCase().includes(c),
		),
	);
	const activeCollision = liveTierControllers.length > 0 && options.activeGear !== "normal";
	const check6: DoctorCheckResult = {
		id: "ecosystem_siblings",
		title: "Ecosystem Composition (pi.events & packages)",
		status: activeCollision ? "warn" : conflictingControllers.length > 0 ? "info" : "pass",
		summary: activeCollision
			? `Active tier controller overlap: ${liveTierControllers.join(", ")}`
			: detectedPeers.size > 0
				? `Detected ${detectedPeers.size} sibling(s): ${[...detectedPeers].join(", ")}`
				: `No competing service-tier controllers detected (${resolveDefaultAgentDir()})`,
		details: [
			...(conflictingControllers.length > 0
				? [
						`Peer tier controller(s) present (${conflictingControllers.join(", ")}). Only keep one controller driving service_tier actively.`,
					]
				: []),
		],
	};

	const checks = [check1, check2, check3, check4, check5, check6];
	const overallStatus: DoctorCheckStatus = checks.some((c) => c.status === "fail")
		? "fail"
		: checks.some((c) => c.status === "warn")
			? "warn"
			: "pass";

	return {
		version: options.version,
		checkedAt: new Date(nowMs).toISOString(),
		overallStatus,
		checks,
		settingsPatch,
	};
}

export function formatGearDoctorReport(report: DoctorReport): string {
	const home = homedir();
	const shorten = (s: string): string => (home ? s.replaceAll(home, "~") : s);
	const statusTag = (s: DoctorCheckStatus): string =>
		s === "pass" ? "✓ PASS" : s === "warn" ? "⚠︎ WARN" : s === "fail" ? "✗ FAIL" : "● INFO";
	const rule = "──────────────────────────────────────────────────────────────────────────────";
	const lines: string[] = [
		`PI-GEAR DOCTOR v${report.version}  ·  ${report.checks.length} CHECKS  ·  OVERALL: ${report.overallStatus.toUpperCase()}`,
		rule,
	];

	for (let i = 0; i < report.checks.length; i++) {
		const c = report.checks[i]!;
		const badge = `[${statusTag(c.status)}]`;
		const header = `${i + 1}. ${c.title.toUpperCase()}`;
		const pad = Math.max(2, 54 - header.length);
		lines.push(`${header}${" ".repeat(pad)}${badge}`);
		lines.push(`   ${shorten(c.summary)}`);
		for (const rawDetail of c.details) {
			for (const subLine of rawDetail.split("\n")) {
				lines.push(`   ${shorten(subLine)}`);
			}
		}
		if (i < report.checks.length - 1) {
			lines.push("");
		}
	}

	if (report.settingsPatch.needsFix && report.settingsPatch.parseableJson) {
		lines.push(rule, `ACTION: Run \`/gear doctor --fix\` to preview and apply the Pi settings.json patch.`);
	} else {
		lines.push(rule);
	}
	return lines.join("\n");
}
