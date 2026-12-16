import { execFile as nodeExecFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { generateIncidentCode, readGearCache } from "./cache.ts";
import { assessOpenRouterEndpoints, getEndpointQuantizationStatus } from "./openrouter.ts";
import type { BranchReceiptSummary } from "./receipts.ts";
import {
	COMPATIBILITY_MATRIX_LAST_VERIFIED,
	assessStaticGearCapability,
	findModelMatrixRows,
	findSurfaceGearPolicy,
	getCompatibilityMatrixAgeDays,
	resolveSurfaceId,
} from "./surfaces.ts";
import {
	DEFAULT_GEAR_CACHE_PATH,
	DEFAULT_GEAR_ERRORS_PATH,
	DEFAULT_GEAR_REPORTED_PATH,
	type GearConfigFile,
	type GearIncidentKind,
	type GearIncidentRecord,
	type GearMode,
	type ModelRef,
	type SurfaceId,
} from "./types.ts";

const execFileAsync = promisify(nodeExecFile);

export const DEFAULT_REPORT_REPO = "lumbroso-commons/pi-gear";
export const TRANSPORT_ISSUE_TEMPLATE = "transport-issue.yml";
export const REPORT_SCHEMA_VERSION = "pi-gear-report/v1";
export const MAX_GITHUB_URL_LENGTH = 7200;
export const DEFAULT_GEAR_REPORTS_DIR = join(homedir(), ".pi", "agent", "gear-reports");
export const DEFAULT_AUTONOMOUS_REPORT_MAX_PER_24H = 3;
export const AUTONOMOUS_REPORT_DEDUP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_MODEL_NOTE_CHARS = 400;

/**
 * Strict named allowlist of tier/capability response headers safe to include in public reports.
 * Deliberately excludes correlatable account/trace identifiers (`x-request-id`, `cf-ray`,
 * `x-ratelimit-remaining-*`, cookies, auth headers) per ADR-0011 Iteration 2 review.
 */
export const SAFE_DIAGNOSTIC_RESPONSE_HEADERS = new Set([
	"x-gemini-service-tier",
	"x-vertex-ai-llm-shared-request-type",
	"retry-after",
]);

export type ReportIncidentKind = GearIncidentKind | "manual_observation";

export type ReportExecFile = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: ReportExecFile = async (file, args) => {
	const res = await execFileAsync(file, args, { timeout: 15_000, maxBuffer: 1024 * 1024 });
	return { stdout: String(res.stdout ?? ""), stderr: String(res.stderr ?? "") };
};

export interface GearReportSafeConfig {
	zdrRequired?: boolean;
	blockHumanReview?: boolean;
	preferSwitchableFamily?: boolean;
	allowCrossEndpointMigrate?: boolean;
	allowAutonomousGearShifting?: boolean;
	allowAutonomousTransportReports?: boolean;
	autoSlowWindow?: string;
}

export interface GearReportRoutingContext {
	unlockWatermark: number | null;
	unlockPending: boolean;
	lastUnlockStrippedMessages?: number;
	outboundMessageCount?: number;
	turnHasOutboundEncryptedPin?: boolean;
	selectedSwitchableStandardTag?: string;
}

export interface GearReportBundle {
	schema: typeof REPORT_SCHEMA_VERSION;
	generatedAt: string;
	environment: {
		piGearVersion: string;
		piAiVersion: string;
		nodeVersion: string;
		platform: string;
		arch: string;
	};
	target: {
		provider: string;
		surface: SurfaceId | "unknown";
		api?: string;
		baseUrlHost?: string;
		modelId: string;
		isUsingOAuth: boolean;
	};
	gearState: {
		activeGear: GearMode;
		strict: boolean;
		lastServedTier?: string;
		slipCause?: string;
		autoSlowActive: boolean;
	};
	policyVerdict: {
		support: string;
		source: string;
		matchedRuleId?: string;
		matchedRuleLastVerified?: string;
		ruleAgeDays?: number;
		effectiveWireKind?: string;
		sourceDocUrl?: string;
		supportedGears: GearMode[];
	};
	configFlags: GearReportSafeConfig;
	incident: {
		code: string;
		ts: string;
		kind: ReportIncidentKind;
		requestedGear: GearMode;
		servedTier?: string;
		strict: boolean;
		httpStatus?: number;
		safeResponseHeaders?: Record<string, string>;
		detail: string;
	};
	recentIncidents: Array<{
		code: string;
		ts: string;
		kind: GearIncidentKind;
		surface?: string;
		modelId: string;
		requestedGear: GearMode;
		servedTier?: string;
	}>;
	openRouterCatalogAgeHours?: number;
	openRouterCatalog?: Array<{
		tag: string;
		tier: string;
		quantization: string;
		zdr: "zdr" | "non-zdr" | "unknown";
		maxOut?: number | null;
	}>;
	receiptSummary?: {
		turns: number;
		verifiedTurns: number;
		slippedTurns: number;
		billedToStickerRatio?: number;
	};
	modelAttribution?: {
		author: string;
		note?: string;
	};
	routingContext?: GearReportRoutingContext;
	matrixDiagnostics?: {
		matrixLastVerified: string;
		matrixAgeDays: number;
		knownSourcesForModel: Array<{
			source: string;
			slow: string;
			fast: string;
			async: string;
		}>;
	};
}

export interface ReportedLedgerRecord {
	ts: string;
	signature: string;
	incidentCode: string;
	kind: ReportIncidentKind;
	surface: string;
	modelId: string;
	author: string;
	issueUrl: string;
	localReportPath: string;
}

/**
 * Defense-in-depth redaction for transport reports.
 * Never allows API keys, auth headers, JWTs, query secrets, or local usernames to leave the machine.
 */
export function sanitizeReportText(raw: string): string {
	if (!raw) return "";
	let out = raw;
	// Authorization / API key headers
	out = out.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s"',;}\]]+/gi, "$1[REDACTED]");
	out = out.replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1[REDACTED]");
	out = out.replace(/((?:x-api-key|x-goog-api-key|api-key|apikey)\s*[:=]\s*["']?)[^\s"',;}\]]+/gi, "$1[REDACTED]");
	// Known provider token prefixes
	out = out.replace(
		/\b(?:sk-or-v1-[A-Za-z0-9_-]{12,}|sk-ant-[A-Za-z0-9_-]{12,}|sk-proj-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9_-]{16,}|csk-[A-Za-z0-9_-]{16,}|fw_[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
		"[REDACTED_KEY]",
	);
	// JWTs
	out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]");
	// Secret query params in URLs
	out = out.replace(/([?&](?:api_key|apikey|key|token|access_token|auth)=)[^&\s"'<>]+/gi, "$1[REDACTED]");
	// Local user home directories (macOS, Linux, Windows)
	out = out.replace(/\/Users\/[^/\s"'`<>]+/g, "~");
	out = out.replace(/\/home\/[^/\s"'`<>]+/g, "~");
	out = out.replace(/[A-Za-z]:\\Users\\[^\\\s"'`<>]+/g, "~");
	return out;
}

export function extractSafeDiagnosticHeaders(
	headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
	if (!headers || typeof headers !== "object") return undefined;
	const safe: Record<string, string> = {};
	for (const [k, v] of Object.entries(headers)) {
		const lower = k.trim().toLowerCase();
		if (!SAFE_DIAGNOSTIC_RESPONSE_HEADERS.has(lower)) continue;
		if (typeof v !== "string" || !v.trim()) continue;
		safe[lower] = sanitizeReportText(v.trim()).slice(0, 128);
	}
	return Object.keys(safe).length > 0 ? safe : undefined;
}

export function extractHttpStatusFromDetail(detail: string | undefined): number | undefined {
	if (!detail) return undefined;
	const match = detail.match(/(?:^|\b(?:http|status|code)\s*[:=]?\s*|\b)([45]\d{2})(?:\b|:)/i);
	if (!match) return undefined;
	const n = Number(match[1]);
	return Number.isInteger(n) && n >= 400 && n <= 599 ? n : undefined;
}

export function extractSafeBaseUrlHost(baseUrl: string | undefined): string | undefined {
	if (!baseUrl) return undefined;
	try {
		const u = new URL(baseUrl);
		return u.host || undefined;
	} catch {
		return undefined;
	}
}

export function readInstalledPiAiVersion(): string {
	try {
		const here = dirname(fileURLToPath(import.meta.url));
		const candidates = [
			join(here, "..", "node_modules", "@earendil-works", "pi-ai", "package.json"),
			join(here, "..", "..", "@earendil-works", "pi-ai", "package.json"),
		];
		for (const p of candidates) {
			if (!existsSync(p)) continue;
			const parsed = JSON.parse(readFileSync(p, "utf8")) as { version?: string };
			if (typeof parsed.version === "string" && parsed.version) return parsed.version;
		}
	} catch {
		// Best-effort lookup
	}
	return "unknown";
}

export function readGearIncidents(
	errorLogPath = DEFAULT_GEAR_ERRORS_PATH,
	limit = 25,
): GearIncidentRecord[] {
	if (!existsSync(errorLogPath)) return [];
	let raw: string;
	try {
		raw = readFileSync(errorLogPath, "utf8");
	} catch {
		return [];
	}
	const records: GearIncidentRecord[] = [];
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			const parsed = JSON.parse(trimmed) as Partial<GearIncidentRecord>;
			if (
				parsed &&
				typeof parsed.code === "string" &&
				typeof parsed.kind === "string" &&
				typeof parsed.provider === "string" &&
				typeof parsed.modelId === "string" &&
				typeof parsed.requestedGear === "string"
			) {
				const safeHeaders = extractSafeDiagnosticHeaders(parsed.safeResponseHeaders);
				records.push({
					ts: typeof parsed.ts === "string" ? parsed.ts : "",
					code: parsed.code,
					kind: parsed.kind as GearIncidentKind,
					provider: parsed.provider,
					...(parsed.surface ? { surface: parsed.surface } : {}),
					modelId: parsed.modelId,
					requestedGear: parsed.requestedGear as GearMode,
					...(parsed.servedTier ? { servedTier: parsed.servedTier } : {}),
					strict: Boolean(parsed.strict),
					detail: typeof parsed.detail === "string" ? parsed.detail : "",
					...(safeHeaders ? { safeResponseHeaders: safeHeaders } : {}),
				});
			}
		} catch {
			// Skip malformed JSONL lines cleanly
		}
	}
	// Newest first
	records.reverse();
	return limit > 0 ? records.slice(0, limit) : records;
}

export function findGearIncidentByCode(
	code: string,
	errorLogPath = DEFAULT_GEAR_ERRORS_PATH,
): GearIncidentRecord | undefined {
	const needle = code.trim().toUpperCase();
	if (!needle) return undefined;
	return readGearIncidents(errorLogPath, 0).find((r) => r.code.toUpperCase() === needle);
}

export function formatIncidentList(incidents: GearIncidentRecord[]): string {
	if (incidents.length === 0) {
		return "No logged incidents in gear-errors.jsonl. Run /gear report to capture current session state as a manual observation.";
	}
	const lines = [`Recent pi-gear incidents (${incidents.length}, newest first):`];
	for (const inc of incidents) {
		const tsShort = inc.ts ? inc.ts.replace("T", " ").slice(0, 19) + "Z" : "?";
		const target = `${inc.surface ?? inc.provider}/${inc.modelId}`;
		const served = inc.servedTier ? `→${inc.servedTier}` : "";
		lines.push(`  • ${inc.code}  [${tsShort}]  ${inc.kind}  ${target}  (${inc.requestedGear}${served})`);
	}
	lines.push("File any entry: /gear report <CODE> [--open | --gh]");
	return lines.join("\n");
}

export interface CollectDiagnosticBundleInput {
	piGearVersion: string;
	piAiVersion?: string;
	currentModel: ModelRef;
	activeGear: GearMode;
	strict: boolean;
	lastServedTier?: string;
	slipCause?: string;
	autoSlowActive?: boolean;
	config?: GearConfigFile;
	cachePath?: string;
	errorLogPath?: string;
	incidentCode?: string;
	receiptSummary?: BranchReceiptSummary;
	safeResponseHeaders?: Record<string, string>;
	modelAttribution?: { author: string; note?: string };
	routingContext?: GearReportRoutingContext;
	nowMs?: number;
}

export function collectDiagnosticBundle(input: CollectDiagnosticBundleInput): GearReportBundle {
	const errorLogPath = input.errorLogPath ?? DEFAULT_GEAR_ERRORS_PATH;
	const cachePath = input.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowMs = input.nowMs ?? Date.now();
	const nowIso = new Date(nowMs).toISOString();

	const allRecent = readGearIncidents(errorLogPath, 10);
	const matchedIncident = input.incidentCode
		? findGearIncidentByCode(input.incidentCode, errorLogPath)
		: allRecent[0];

	const effectiveProvider = matchedIncident?.provider ?? input.currentModel.provider ?? "unknown";
	const effectiveModelId = matchedIncident?.modelId ?? input.currentModel.id ?? "unknown";
	const effectiveGear = matchedIncident?.requestedGear ?? input.activeGear;
	const resolvedSurface =
		matchedIncident?.surface ??
		resolveSurfaceId(effectiveProvider, input.currentModel.api, input.currentModel.baseUrl);

	let assessment = assessStaticGearCapability(effectiveGear, effectiveProvider, effectiveModelId, {
		api: input.currentModel.api,
		baseUrl: input.currentModel.baseUrl,
		config: input.config,
		isUsingOAuth: input.currentModel.isUsingOAuth,
		cachePath,
		nowMs,
	});
	const policy = findSurfaceGearPolicy(resolvedSurface, effectiveGear);

	let ruleAgeDays: number | undefined;
	if (assessment.matchedRule?.lastVerified) {
		const verifiedMs = Date.parse(`${assessment.matchedRule.lastVerified}T00:00:00Z`);
		if (Number.isFinite(verifiedMs)) {
			ruleAgeDays = Math.max(0, Math.floor((nowMs - verifiedMs) / (24 * 60 * 60 * 1000)));
		}
	}

	let openRouterCatalog: GearReportBundle["openRouterCatalog"];
	let openRouterCatalogAgeHours: number | undefined;
	if (resolvedSurface === "openrouter" && effectiveModelId && effectiveModelId !== "unknown") {
		const cache = readGearCache(cachePath);
		const modelCache = cache.models[effectiveModelId];
		const eps = modelCache?.endpoints;
		if (eps && eps.length > 0 && effectiveGear !== "normal" && effectiveGear !== "async") {
			// Issue #1 fix: resolve OpenRouter verdict from cached catalog instead of reporting "unknown"
			assessment = assessOpenRouterEndpoints(effectiveGear, eps, "cache");
		}
		if (modelCache && typeof modelCache.fetchedAt === "number" && Number.isFinite(modelCache.fetchedAt)) {
			openRouterCatalogAgeHours = Number(Math.max(0, (nowMs - modelCache.fetchedAt) / (60 * 60 * 1000)).toFixed(2));
		}
		const zdrSet = cache.zdr?.tagsByModel[effectiveModelId]
			? new Set(cache.zdr.tagsByModel[effectiveModelId])
			: undefined;
		if (eps && eps.length > 0) {
			openRouterCatalog = eps.slice(0, 20).map((ep) => ({
				tag: ep.tag ?? "?",
				tier: ep.service_tier ?? "standard",
				quantization:
					getEndpointQuantizationStatus(ep) === "banned-fp4"
						? `${ep.quantization ?? "fp4"} (BANNED)`
						: (ep.quantization ?? "unknown"),
				zdr: !zdrSet ? "unknown" : ep.tag && zdrSet.has(ep.tag) ? "zdr" : "non-zdr",
				maxOut: ep.max_completion_tokens ?? null,
			}));
		}
	}

	const cfg = input.config ?? {};
	const configFlags: GearReportSafeConfig = {
		...(cfg.zdrRequired !== undefined ? { zdrRequired: Boolean(cfg.zdrRequired) } : {}),
		...(cfg.blockHumanReview !== undefined ? { blockHumanReview: Boolean(cfg.blockHumanReview) } : {}),
		...(cfg.preferSwitchableFamily !== undefined
			? { preferSwitchableFamily: Boolean(cfg.preferSwitchableFamily) }
			: {}),
		...(cfg.allowCrossEndpointMigrate !== undefined
			? { allowCrossEndpointMigrate: Boolean(cfg.allowCrossEndpointMigrate) }
			: {}),
		...(cfg.allowAutonomousGearShifting !== undefined
			? { allowAutonomousGearShifting: Boolean(cfg.allowAutonomousGearShifting) }
			: {}),
		...(cfg.allowAutonomousTransportReports !== undefined
			? { allowAutonomousTransportReports: Boolean(cfg.allowAutonomousTransportReports) }
			: {}),
		...(typeof cfg.autoSlowWindow === "string" && cfg.autoSlowWindow
			? { autoSlowWindow: sanitizeReportText(cfg.autoSlowWindow) }
			: {}),
	};

	const safeHeaders = extractSafeDiagnosticHeaders(
		matchedIncident?.safeResponseHeaders ?? input.safeResponseHeaders,
	);
	const detailText = matchedIncident
		? sanitizeReportText(matchedIncident.detail).slice(0, 1200)
		: "Manual transport / provider service-tier observation filed via /gear report.";
	const httpStatus = matchedIncident ? extractHttpStatusFromDetail(matchedIncident.detail) : undefined;

	const incident: GearReportBundle["incident"] = matchedIncident
		? {
				code: matchedIncident.code,
				ts: matchedIncident.ts,
				kind: matchedIncident.kind,
				requestedGear: matchedIncident.requestedGear,
				...(matchedIncident.servedTier ? { servedTier: matchedIncident.servedTier } : {}),
				strict: matchedIncident.strict,
				...(httpStatus !== undefined ? { httpStatus } : {}),
				...(safeHeaders ? { safeResponseHeaders: safeHeaders } : {}),
				detail: detailText,
			}
		: {
				code: input.incidentCode ? input.incidentCode.trim().toUpperCase() : generateIncidentCode(),
				ts: nowIso,
				kind: "manual_observation",
				requestedGear: input.activeGear,
				...(input.lastServedTier ? { servedTier: input.lastServedTier } : {}),
				strict: input.strict,
				...(safeHeaders ? { safeResponseHeaders: safeHeaders } : {}),
				detail: detailText,
			};

	const receiptSummary =
		input.receiptSummary && input.receiptSummary.total.turns > 0
			? {
					turns: input.receiptSummary.total.turns,
					verifiedTurns: input.receiptSummary.total.verifiedTurns,
					slippedTurns: input.receiptSummary.total.slippedTurns,
					...(input.receiptSummary.total.stickerCost > 0
						? {
								billedToStickerRatio: Number(
									(
										input.receiptSummary.total.billedCost / input.receiptSummary.total.stickerCost
									).toFixed(3),
								),
							}
						: {}),
				}
			: undefined;

	const modelAttribution = input.modelAttribution?.author?.trim()
		? {
				author: sanitizeReportText(input.modelAttribution.author.trim()).slice(0, 120),
				...(input.modelAttribution.note?.trim()
					? {
							note: sanitizeReportText(input.modelAttribution.note.trim()).slice(0, MAX_MODEL_NOTE_CHARS),
						}
					: {}),
			}
		: undefined;

	const routingContext = input.routingContext
		? {
				unlockWatermark:
					typeof input.routingContext.unlockWatermark === "number" ? input.routingContext.unlockWatermark : null,
				unlockPending: Boolean(input.routingContext.unlockPending),
				...(typeof input.routingContext.lastUnlockStrippedMessages === "number"
					? { lastUnlockStrippedMessages: input.routingContext.lastUnlockStrippedMessages }
					: {}),
				...(typeof input.routingContext.outboundMessageCount === "number"
					? { outboundMessageCount: input.routingContext.outboundMessageCount }
					: {}),
				...(typeof input.routingContext.turnHasOutboundEncryptedPin === "boolean"
					? { turnHasOutboundEncryptedPin: input.routingContext.turnHasOutboundEncryptedPin }
					: {}),
				...(input.routingContext.selectedSwitchableStandardTag
					? {
							selectedSwitchableStandardTag: sanitizeReportText(
								input.routingContext.selectedSwitchableStandardTag,
							).slice(0, 128),
						}
					: {}),
			}
		: undefined;

	const matrixRows = findModelMatrixRows(effectiveModelId);
	const matrixDiagnostics = {
		matrixLastVerified: COMPATIBILITY_MATRIX_LAST_VERIFIED,
		matrixAgeDays: getCompatibilityMatrixAgeDays(nowMs),
		knownSourcesForModel: matrixRows.map((r) => ({
			source: r.sourceLabel ?? r.source,
			slow: r.slow.status === "supported" ? r.slow.summary : r.slow.status,
			fast: r.fast.status === "supported" ? r.fast.summary : r.fast.status,
			async: r.async.status === "supported" ? r.async.summary : r.async.status,
		})),
	};

	return {
		schema: REPORT_SCHEMA_VERSION,
		generatedAt: nowIso,
		environment: {
			piGearVersion: input.piGearVersion,
			piAiVersion: input.piAiVersion ?? readInstalledPiAiVersion(),
			nodeVersion: process.version,
			platform: process.platform,
			arch: process.arch,
		},
		target: {
			provider: sanitizeReportText(effectiveProvider),
			surface: resolvedSurface ?? "unknown",
			...(input.currentModel.api ? { api: sanitizeReportText(input.currentModel.api) } : {}),
			...(extractSafeBaseUrlHost(input.currentModel.baseUrl)
				? { baseUrlHost: extractSafeBaseUrlHost(input.currentModel.baseUrl) }
				: {}),
			modelId: sanitizeReportText(effectiveModelId),
			isUsingOAuth: Boolean(input.currentModel.isUsingOAuth),
		},
		gearState: {
			activeGear: input.activeGear,
			strict: input.strict,
			...(input.lastServedTier ? { lastServedTier: input.lastServedTier } : {}),
			...(input.slipCause ? { slipCause: input.slipCause } : {}),
			autoSlowActive: Boolean(input.autoSlowActive),
		},
		policyVerdict: {
			support: assessment.support,
			source: assessment.source,
			...(assessment.matchedRule?.id ? { matchedRuleId: assessment.matchedRule.id } : {}),
			...(assessment.matchedRule?.lastVerified
				? { matchedRuleLastVerified: assessment.matchedRule.lastVerified }
				: {}),
			...(ruleAgeDays !== undefined ? { ruleAgeDays } : {}),
			...(assessment.effectiveWire?.kind ? { effectiveWireKind: assessment.effectiveWire.kind } : {}),
			...(policy?.sourceDocUrl ? { sourceDocUrl: policy.sourceDocUrl } : {}),
			supportedGears: assessment.supportedGears,
		},
		configFlags,
		incident,
		recentIncidents: allRecent.slice(0, 3).map((r) => ({
			code: r.code,
			ts: r.ts,
			kind: r.kind,
			...(r.surface ? { surface: r.surface } : {}),
			modelId: sanitizeReportText(r.modelId),
			requestedGear: r.requestedGear,
			...(r.servedTier ? { servedTier: r.servedTier } : {}),
		})),
		...(openRouterCatalogAgeHours !== undefined ? { openRouterCatalogAgeHours } : {}),
		...(openRouterCatalog ? { openRouterCatalog } : {}),
		...(receiptSummary ? { receiptSummary } : {}),
		...(modelAttribution ? { modelAttribution } : {}),
		...(routingContext ? { routingContext } : {}),
		matrixDiagnostics,
	};
}

export function formatReportTitle(bundle: GearReportBundle): string {
	const surface = bundle.target.surface !== "unknown" ? bundle.target.surface : bundle.target.provider;
	const arrow = bundle.incident.servedTier
		? `${bundle.incident.requestedGear}→${bundle.incident.servedTier}`
		: bundle.incident.requestedGear;
	const raw = `[transport] ${surface}/${bundle.target.modelId}: ${bundle.incident.kind} (${arrow}) [${bundle.incident.code}]`;
	return raw.length > 120 ? `${raw.slice(0, 117)}...` : raw;
}

export function formatReportMarkdown(
	bundle: GearReportBundle,
	options?: { compactJson?: boolean },
): string {
	const env = bundle.environment;
	const ruleAgePart =
		bundle.policyVerdict.ruleAgeDays !== undefined ? `, age: ${bundle.policyVerdict.ruleAgeDays}d` : "";
	const httpPart = bundle.incident.httpStatus !== undefined ? ` · HTTP ${bundle.incident.httpStatus}` : "";
	const lines: string[] = [
		`### Transport Diagnostic Summary (\`${bundle.incident.code}\`)`,
		"",
		`- **Incident Kind**: \`${bundle.incident.kind}\` (${bundle.incident.ts})${httpPart}`,
		`- **Target**: \`${bundle.target.provider}/${bundle.target.modelId}\` (surface: \`${bundle.target.surface}\`${bundle.target.api ? `, api: \`${bundle.target.api}\`` : ""}${bundle.target.baseUrlHost ? `, host: \`${bundle.target.baseUrlHost}\`` : ""}, oauth: \`${bundle.target.isUsingOAuth}\`)`,
		`- **Gear State**: \`${bundle.incident.requestedGear}\` (strict: \`${bundle.incident.strict}\`, served: \`${bundle.incident.servedTier ?? bundle.gearState.lastServedTier ?? "unverified"}\`)`,
		`- **Policy Verdict**: \`${bundle.policyVerdict.support}\` via \`${bundle.policyVerdict.source}\`${bundle.policyVerdict.matchedRuleId ? ` (rule \`${bundle.policyVerdict.matchedRuleId}\`, verified \`${bundle.policyVerdict.matchedRuleLastVerified ?? "?"}\`${ruleAgePart})` : ""}`,
		`- **Runtime**: \`pi-gear ${env.piGearVersion}\` · \`pi-ai ${env.piAiVersion}\` · \`node ${env.nodeVersion}\` · \`${env.platform}/${env.arch}\``,
	];

	if (bundle.incident.safeResponseHeaders && Object.keys(bundle.incident.safeResponseHeaders).length > 0) {
		const hdrPairs = Object.entries(bundle.incident.safeResponseHeaders)
			.map(([k, v]) => `\`${k}: ${v}\``)
			.join(" · ");
		lines.push(`- **Allowlisted Tier Headers**: ${hdrPairs}`);
	}

	if (bundle.routingContext) {
		const rc = bundle.routingContext;
		const rcParts = [
			`unlockWatermark: \`${rc.unlockWatermark === null ? "null" : rc.unlockWatermark}\``,
			`unlockPending: \`${rc.unlockPending}\``,
			...(rc.lastUnlockStrippedMessages !== undefined
				? [`strippedMessages: \`${rc.lastUnlockStrippedMessages}\``]
				: []),
			...(rc.outboundMessageCount !== undefined
				? [`outboundMessages: \`${rc.outboundMessageCount}\``]
				: []),
			...(rc.turnHasOutboundEncryptedPin !== undefined
				? [`residualEncryptedPin: \`${rc.turnHasOutboundEncryptedPin}\``]
				: []),
			...(rc.selectedSwitchableStandardTag
				? [`switchablePref: \`${rc.selectedSwitchableStandardTag}\``]
				: []),
		];
		lines.push(`- **Routing & Unlock Context**: ${rcParts.join(" · ")}`);
	}

	lines.push(
		"",
		`### Sanitized Incident Detail`,
		"",
		"```text",
		sanitizeReportText(bundle.incident.detail || "(none)"),
		"```",
	);

	if (bundle.modelAttribution) {
		lines.push(
			"",
			`### Model-Authored Note (Unverified · Autonomous Opt-In)`,
			"",
			`- **Attributed Author**: \`${bundle.modelAttribution.author}\``,
			`- **Trust Boundary**: Prose below is model-authored and unverified; structured diagnostics above come directly from harness logs.`,
		);
		if (bundle.modelAttribution.note) {
			lines.push("", `> ${sanitizeReportText(bundle.modelAttribution.note).replace(/\r?\n/g, "\n> ")}`);
		}
	}

	if (bundle.openRouterCatalog && bundle.openRouterCatalog.length > 0) {
		const ageLabel =
			bundle.openRouterCatalogAgeHours !== undefined ? ` · cache age: ${bundle.openRouterCatalogAgeHours}h` : "";
		lines.push("", `### Cached OpenRouter Endpoints (Public Catalog${ageLabel})`, "");
		for (const ep of bundle.openRouterCatalog) {
			lines.push(
				`- \`${ep.tag}\` [tier: ${ep.tier}] [${ep.zdr}] [q: ${ep.quantization}]${ep.maxOut ? ` [maxOut: ${ep.maxOut}]` : ""}`,
			);
		}
	}

	if (bundle.receiptSummary) {
		const r = bundle.receiptSummary;
		lines.push(
			"",
			`### Branch Billing Summary (Zero Prompt Content)`,
			`- turns: ${r.turns} · verified: ${r.verifiedTurns} · slipped: ${r.slippedTurns}${r.billedToStickerRatio !== undefined ? ` · billed/sticker: ${r.billedToStickerRatio.toFixed(3)}×` : ""}`,
		);
	}

	lines.push(
		"",
		`### Machine-Readable Bundle (\`${REPORT_SCHEMA_VERSION}\`)`,
		"",
		"```json",
		options?.compactJson ? JSON.stringify(bundle) : JSON.stringify(bundle, null, 2),
		"```",
	);

	return sanitizeReportText(lines.join("\n"));
}

/** Parse a `pi-gear-report/v1` JSON payload back out of a generated markdown report (used by tests & triage). */
export function parseReportBundleFromMarkdown(markdown: string): GearReportBundle | undefined {
	const match = markdown.match(/```json\s*\n([\s\S]*?)\n```/);
	if (!match) return undefined;
	try {
		const parsed = JSON.parse(match[1]!) as Partial<GearReportBundle>;
		if (parsed && parsed.schema === REPORT_SCHEMA_VERSION && parsed.incident && parsed.target) {
			return parsed as GearReportBundle;
		}
	} catch {
		return undefined;
	}
	return undefined;
}

export function buildGitHubIssueUrl(
	bundle: GearReportBundle,
	repoSlug = DEFAULT_REPORT_REPO,
	options?: { savedFilePath?: string; maxLength?: number },
): { url: string; truncated: boolean; urlExceededLimit?: boolean } {
	const limit = options?.maxLength ?? MAX_GITHUB_URL_LENGTH;
	const base = `https://github.com/${repoSlug}/issues/new`;
	const env = bundle.environment;
	const gearStateStr = `gear=${bundle.incident.requestedGear} strict=${bundle.incident.strict} served=${bundle.incident.servedTier ?? bundle.gearState.lastServedTier ?? "unverified"} oauth=${bundle.target.isUsingOAuth}`;
	const versionStr = `pi-gear ${env.piGearVersion} · pi-ai ${env.piAiVersion} · node ${env.nodeVersion} · ${env.platform}/${env.arch}`;
	// Issue #1 fix: use compact JSON in browser query-param URLs so full bundles (incl. matrixDiagnostics)
	// fit untruncated under MAX_GITHUB_URL_LENGTH; local 0o600 files keep pretty-printed 2-space JSON.
	const fullMarkdown = formatReportMarkdown(bundle, { compactJson: true });

	const makeUrl = (diagnosticsText: string) => {
		const params = new URLSearchParams();
		params.set("template", TRANSPORT_ISSUE_TEMPLATE);
		params.set("title", formatReportTitle(bundle));
		params.set("labels", "transport-issue,provider-drift");
		params.set("incident_kind", bundle.incident.kind);
		params.set("surface", bundle.target.surface !== "unknown" ? bundle.target.surface : bundle.target.provider);
		params.set("model_id", bundle.target.modelId);
		params.set("gear_state", gearStateStr);
		params.set("pi_gear_version", versionStr);
		params.set("incident_code", bundle.incident.code);
		if (diagnosticsText) {
			params.set("diagnostics", diagnosticsText);
		}
		return `${base}?${params.toString()}`;
	};

	const fullUrl = makeUrl(fullMarkdown);
	if (fullUrl.length <= limit) {
		return { url: fullUrl, truncated: false };
	}

	const suffix = options?.savedFilePath
		? `\n\n[Truncated for URL length — full sanitized report saved at ${sanitizeReportText(options.savedFilePath)}]`
		: "\n\n[Truncated for URL length — paste full report from ~/.pi/agent/gear-reports/]";

	// Verify the zero-body floor before binary searching (ADR-0011 Gleaner catch)
	const suffixOnlyUrl = makeUrl(suffix.trim());
	if (suffixOnlyUrl.length > limit) {
		const minimalUrl = makeUrl("");
		return {
			url: minimalUrl,
			truncated: true,
			...(minimalUrl.length > limit ? { urlExceededLimit: true } : {}),
		};
	}

	let lo = 0;
	let hi = fullMarkdown.length;
	let best = suffixOnlyUrl;
	while (lo <= hi) {
		const mid = Math.floor((lo + hi) / 2);
		const candidate = makeUrl(fullMarkdown.slice(0, mid) + suffix);
		if (candidate.length <= limit) {
			best = candidate;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	return { url: best, truncated: true };
}

export function writeReportFile(
	bundle: GearReportBundle,
	options?: { reportsDir?: string; outputPath?: string },
): string {
	const dir = options?.reportsDir ?? DEFAULT_GEAR_REPORTS_DIR;
	const stamp = bundle.generatedAt.replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
	const safeCode = bundle.incident.code.replace(/[^A-Za-z0-9_-]/g, "");
	const targetPath = options?.outputPath ?? join(dir, `${stamp}-${safeCode}.md`);
	mkdirSync(dirname(targetPath), { recursive: true });
	const content = `# ${formatReportTitle(bundle)}\n\n${formatReportMarkdown(bundle)}\n`;
	writeFileSync(targetPath, content, { encoding: "utf8", mode: 0o600 });
	try {
		chmodSync(targetPath, 0o600);
	} catch {
		// Windows / restricted FS best-effort
	}
	return targetPath;
}

export async function openIssueUrlInBrowser(
	url: string,
	options?: { platform?: NodeJS.Platform; execFileImpl?: ReportExecFile },
): Promise<{ ok: true } | { ok: false; reason: string }> {
	const execFn = options?.execFileImpl ?? defaultExecFile;
	const plat = options?.platform ?? process.platform;
	try {
		if (plat === "darwin") {
			await execFn("open", [url]);
		} else if (plat === "win32") {
			await execFn("cmd", ["/c", "start", "", url]);
		} else {
			await execFn("xdg-open", [url]);
		}
		return { ok: true };
	} catch (err) {
		return { ok: false, reason: err instanceof Error ? err.message : String(err) };
	}
}

export async function submitReportViaGhCli(
	bundle: GearReportBundle,
	options?: {
		repoSlug?: string;
		bodyFilePath: string;
		execFileImpl?: ReportExecFile;
	},
): Promise<{ ok: true; issueUrl: string } | { ok: false; code: "gh_missing" | "gh_error"; reason: string }> {
	const execFn = options?.execFileImpl ?? defaultExecFile;
	const repoSlug = options?.repoSlug ?? DEFAULT_REPORT_REPO;
	const bodyFilePath = options?.bodyFilePath;
	if (!bodyFilePath) {
		return { ok: false, code: "gh_error", reason: "Missing bodyFilePath for gh issue create" };
	}
	try {
		const res = await execFn("gh", [
			"issue",
			"create",
			"--repo",
			repoSlug,
			"--title",
			formatReportTitle(bundle),
			"--label",
			"transport-issue",
			"--label",
			"provider-drift",
			"--body-file",
			bodyFilePath,
		]);
		const urlMatch = res.stdout.match(/https:\/\/github\.com\/[^\s]+/);
		const issueUrl = urlMatch ? urlMatch[0] : res.stdout.trim();
		return { ok: true, issueUrl };
	} catch (err) {
		const rec = err as { code?: string; stderr?: string; message?: string };
		if (rec?.code === "ENOENT") {
			return {
				ok: false,
				code: "gh_missing",
				reason: "GitHub CLI (`gh`) is not installed on PATH",
			};
		}
		const detail = sanitizeReportText(String(rec?.stderr || rec?.message || err));
		return {
			ok: false,
			code: "gh_error",
			reason: detail.trim() || "gh issue create failed",
		};
	}
}

// ─── ADR-0011 Iteration 2: Opt-In Model-Initiated Transport Reporting ────────

/**
 * Compute offline-first deduplication signature.
 * Prefers `matchedRuleId` over raw `requestedGear` when available so two gears hitting the same
 * underlying rule drift collapse to one signature (Gleaner 5 review catch).
 */
export function computeIncidentSignature(bundle: GearReportBundle): string {
	const surface = bundle.target.surface !== "unknown" ? bundle.target.surface : bundle.target.provider;
	const ruleOrGear = bundle.policyVerdict.matchedRuleId ?? bundle.incident.requestedGear;
	return `${surface}:${bundle.target.modelId}:${ruleOrGear}:${bundle.incident.kind}`.toLowerCase();
}

export function readReportedLedger(reportedLogPath = DEFAULT_GEAR_REPORTED_PATH): ReportedLedgerRecord[] {
	if (!existsSync(reportedLogPath)) return [];
	let raw: string;
	try {
		raw = readFileSync(reportedLogPath, "utf8");
	} catch {
		return [];
	}
	const out: ReportedLedgerRecord[] = [];
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			const parsed = JSON.parse(trimmed) as Partial<ReportedLedgerRecord>;
			if (parsed && typeof parsed.signature === "string" && typeof parsed.ts === "string") {
				out.push(parsed as ReportedLedgerRecord);
			}
		} catch {
			// Skip malformed lines
		}
	}
	return out;
}

export function appendReportedLedger(
	record: ReportedLedgerRecord,
	reportedLogPath = DEFAULT_GEAR_REPORTED_PATH,
): void {
	try {
		mkdirSync(dirname(reportedLogPath), { recursive: true });
		writeFileSync(reportedLogPath, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "a", mode: 0o600 });
	} catch {
		// Failure-soft ledger write
	}
}

export async function checkOpenGitHubDuplicateBestEffort(
	bundle: GearReportBundle,
	options?: { repoSlug?: string; execFileImpl?: ReportExecFile },
): Promise<{ duplicateUrl?: string }> {
	const execFn = options?.execFileImpl ?? defaultExecFile;
	const repoSlug = options?.repoSlug ?? DEFAULT_REPORT_REPO;
	const surface = bundle.target.surface !== "unknown" ? bundle.target.surface : bundle.target.provider;
	const query = `${surface}/${bundle.target.modelId} ${bundle.incident.kind} in:title`;
	try {
		const res = await execFn("gh", [
			"issue",
			"list",
			"--repo",
			repoSlug,
			"--state",
			"open",
			"--label",
			"transport-issue",
			"--search",
			query,
			"--json",
			"url,title",
			"--limit",
			"3",
		]);
		const items = JSON.parse(res.stdout || "[]") as Array<{ url?: string; title?: string }>;
		if (Array.isArray(items) && items.length > 0 && typeof items[0]?.url === "string") {
			return { duplicateUrl: items[0].url };
		}
	} catch {
		// Secondary best-effort check only; local spool is the primary gate.
	}
	return {};
}

export type AutonomousReportOutcome =
	| {
			ok: true;
			issueUrl: string;
			savedPath: string;
			incidentCode: string;
			signature: string;
	  }
	| {
			ok: false;
			code:
				| "disabled_by_default"
				| "missing_author"
				| "unknown_incident_code"
				| "deduplicated_local"
				| "deduplicated_remote"
				| "rate_limited_24h"
				| "gh_missing"
				| "gh_error";
			reason: string;
			savedPath?: string;
			existingIssueUrl?: string;
			prefilledUrl?: string;
	  };

export async function executeAutonomousTransportReport(input: {
	incidentCode: string;
	author: string;
	modelNote?: string;
	piGearVersion: string;
	currentModel: ModelRef;
	activeGear: GearMode;
	strict: boolean;
	lastServedTier?: string;
	slipCause?: string;
	autoSlowActive?: boolean;
	config?: GearConfigFile;
	cachePath?: string;
	errorLogPath?: string;
	reportsDir?: string;
	reportedLogPath?: string;
	receiptSummary?: BranchReceiptSummary;
	routingContext?: GearReportRoutingContext;
	repoSlug?: string;
	execFileImpl?: ReportExecFile;
	nowMs?: number;
}): Promise<AutonomousReportOutcome> {
	const nowMs = input.nowMs ?? Date.now();
	const cfg = input.config ?? {};
	const errorLogPath = input.errorLogPath ?? DEFAULT_GEAR_ERRORS_PATH;
	const reportedLogPath = input.reportedLogPath ?? DEFAULT_GEAR_REPORTED_PATH;
	const repoSlug = input.repoSlug ?? DEFAULT_REPORT_REPO;

	// 1. Strict opt-in authorization gate (default false)
	if (cfg.allowAutonomousTransportReports !== true) {
		return {
			ok: false,
			code: "disabled_by_default",
			reason:
				'Autonomous transport reporting is OFF by default. To authorize models to file sanitized reports on your behalf, add `"allowAutonomousTransportReports": true` to ~/.pi/agent/gear.json — or run `/gear report <CODE> --open` manually.',
		};
	}

	// 2. Write-tool attribution discipline: explicit author required, no silent default
	const author = (input.author ?? "").trim();
	if (!author) {
		return {
			ok: false,
			code: "missing_author",
			reason: "Refused: explicit non-empty `author` attribution (model/seat identifier) is required.",
		};
	}

	// 3. Prompt-injection guardrail: MUST reference a real harness-logged incident in gear-errors.jsonl
	const cleanCode = (input.incidentCode ?? "").trim().toUpperCase();
	if (!cleanCode || !findGearIncidentByCode(cleanCode, errorLogPath)) {
		return {
			ok: false,
			code: "unknown_incident_code",
			reason: `Refused: incident code "${cleanCode || "(empty)"}" does not exist in gear-errors.jsonl. Models may only file reports backed by harness-logged transport incidents.`,
		};
	}

	const bundle = collectDiagnosticBundle({
		piGearVersion: input.piGearVersion,
		currentModel: input.currentModel,
		activeGear: input.activeGear,
		strict: input.strict,
		lastServedTier: input.lastServedTier,
		slipCause: input.slipCause,
		autoSlowActive: input.autoSlowActive,
		config: cfg,
		cachePath: input.cachePath,
		errorLogPath,
		incidentCode: cleanCode,
		receiptSummary: input.receiptSummary,
		routingContext: input.routingContext,
		modelAttribution: {
			author,
			...(input.modelNote?.trim() ? { note: input.modelNote.trim() } : {}),
		},
		nowMs,
	});

	const signature = computeIncidentSignature(bundle);
	const prior = readReportedLedger(reportedLogPath);

	// 4. Offline-first signature dedup (rolling 7 days)
	const existing = prior.find((rec) => {
		if (rec.signature !== signature) return false;
		const tsMs = Date.parse(rec.ts);
		return Number.isFinite(tsMs) && nowMs - tsMs < AUTONOMOUS_REPORT_DEDUP_WINDOW_MS;
	});
	if (existing) {
		return {
			ok: false,
			code: "deduplicated_local",
			reason: `Already reported signature "${signature}" on ${existing.ts} (${existing.issueUrl}); skipping duplicate submission.`,
			existingIssueUrl: existing.issueUrl,
		};
	}

	// 5. Flat rolling 24h rate cap backstop against distinct-code retry loops
	const maxPer24h =
		typeof cfg.autonomousReportMaxPer24h === "number" && cfg.autonomousReportMaxPer24h >= 1
			? Math.floor(cfg.autonomousReportMaxPer24h)
			: DEFAULT_AUTONOMOUS_REPORT_MAX_PER_24H;
	const recent24h = prior.filter((rec) => {
		const tsMs = Date.parse(rec.ts);
		return Number.isFinite(tsMs) && nowMs - tsMs < 24 * 60 * 60 * 1000;
	});
	if (recent24h.length >= maxPer24h) {
		return {
			ok: false,
			code: "rate_limited_24h",
			reason: `Autonomous report rate cap reached (${recent24h.length}/${maxPer24h} in last 24h). Human can still file manually with /gear report ${cleanCode} --open.`,
		};
	}

	// 6. Unconditional 0o600 local spool write BEFORE any network attempt
	const savedPath = writeReportFile(bundle, { reportsDir: input.reportsDir });
	const { url: prefilledUrl } = buildGitHubIssueUrl(bundle, repoSlug, { savedFilePath: savedPath });

	// 7. Secondary best-effort open-issue duplicate check via gh CLI
	const remoteDup = await checkOpenGitHubDuplicateBestEffort(bundle, {
		repoSlug,
		execFileImpl: input.execFileImpl,
	});
	if (remoteDup.duplicateUrl) {
		appendReportedLedger(
			{
				ts: new Date(nowMs).toISOString(),
				signature,
				incidentCode: cleanCode,
				kind: bundle.incident.kind,
				surface: bundle.target.surface,
				modelId: bundle.target.modelId,
				author,
				issueUrl: remoteDup.duplicateUrl,
				localReportPath: savedPath,
			},
			reportedLogPath,
		);
		return {
			ok: false,
			code: "deduplicated_remote",
			reason: `An open transport issue for "${signature}" already exists (${remoteDup.duplicateUrl}); skipped duplicate filing.`,
			savedPath,
			existingIssueUrl: remoteDup.duplicateUrl,
		};
	}

	// 8. Submit via gh CLI (honest failure reporting — never records ledger or claims success on failure)
	const sub = await submitReportViaGhCli(bundle, {
		repoSlug,
		bodyFilePath: savedPath,
		execFileImpl: input.execFileImpl,
	});
	if (!sub.ok) {
		return {
			ok: false,
			code: sub.code,
			reason: `Local report saved at ${savedPath}, but GitHub submission did NOT succeed (${sub.reason}). Human can submit via /gear report ${cleanCode} --open.`,
			savedPath,
			prefilledUrl,
		};
	}

	appendReportedLedger(
		{
			ts: new Date(nowMs).toISOString(),
			signature,
			incidentCode: cleanCode,
			kind: bundle.incident.kind,
			surface: bundle.target.surface,
			modelId: bundle.target.modelId,
			author,
			issueUrl: sub.issueUrl,
			localReportPath: savedPath,
		},
		reportedLogPath,
	);

	return {
		ok: true,
		issueUrl: sub.issueUrl,
		savedPath,
		incidentCode: cleanCode,
		signature,
	};
}
