import { execFile as nodeExecFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { generateIncidentCode, readGearCache } from "./cache.ts";
import { getEndpointQuantizationStatus } from "./openrouter.ts";
import type { BranchReceiptSummary } from "./receipts.ts";
import { assessStaticGearCapability, findSurfaceGearPolicy, resolveSurfaceId } from "./surfaces.ts";
import {
	DEFAULT_GEAR_CACHE_PATH,
	DEFAULT_GEAR_ERRORS_PATH,
	type GearConfigFile,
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

export type ReportIncidentKind = GearIncidentRecord["kind"] | "manual_observation";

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
	autoSlowWindow?: string;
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
		detail: string;
	};
	recentIncidents: Array<{
		code: string;
		ts: string;
		kind: GearIncidentRecord["kind"];
		surface?: string;
		modelId: string;
		requestedGear: GearMode;
		servedTier?: string;
	}>;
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
				records.push({
					ts: typeof parsed.ts === "string" ? parsed.ts : "",
					code: parsed.code,
					kind: parsed.kind as GearIncidentRecord["kind"],
					provider: parsed.provider,
					...(parsed.surface ? { surface: parsed.surface } : {}),
					modelId: parsed.modelId,
					requestedGear: parsed.requestedGear as GearMode,
					...(parsed.servedTier ? { servedTier: parsed.servedTier } : {}),
					strict: Boolean(parsed.strict),
					detail: typeof parsed.detail === "string" ? parsed.detail : "",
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
	nowMs?: number;
}

export function collectDiagnosticBundle(input: CollectDiagnosticBundleInput): GearReportBundle {
	const errorLogPath = input.errorLogPath ?? DEFAULT_GEAR_ERRORS_PATH;
	const cachePath = input.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();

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

	const assessment = assessStaticGearCapability(effectiveGear, effectiveProvider, effectiveModelId, {
		api: input.currentModel.api,
		baseUrl: input.currentModel.baseUrl,
		config: input.config,
		isUsingOAuth: input.currentModel.isUsingOAuth,
		cachePath,
		nowMs: input.nowMs,
	});
	const policy = findSurfaceGearPolicy(resolvedSurface, effectiveGear);

	let openRouterCatalog: GearReportBundle["openRouterCatalog"];
	if (resolvedSurface === "openrouter" && effectiveModelId && effectiveModelId !== "unknown") {
		const cache = readGearCache(cachePath);
		const eps = cache.models[effectiveModelId]?.endpoints;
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
		...(typeof cfg.autoSlowWindow === "string" && cfg.autoSlowWindow
			? { autoSlowWindow: sanitizeReportText(cfg.autoSlowWindow) }
			: {}),
	};

	const incident: GearReportBundle["incident"] = matchedIncident
		? {
				code: matchedIncident.code,
				ts: matchedIncident.ts,
				kind: matchedIncident.kind,
				requestedGear: matchedIncident.requestedGear,
				...(matchedIncident.servedTier ? { servedTier: matchedIncident.servedTier } : {}),
				strict: matchedIncident.strict,
				detail: sanitizeReportText(matchedIncident.detail).slice(0, 1200),
			}
		: {
				code: input.incidentCode ? input.incidentCode.trim().toUpperCase() : generateIncidentCode(),
				ts: nowIso,
				kind: "manual_observation",
				requestedGear: input.activeGear,
				...(input.lastServedTier ? { servedTier: input.lastServedTier } : {}),
				strict: input.strict,
				detail: "Manual transport / provider service-tier observation filed via /gear report.",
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
		...(openRouterCatalog ? { openRouterCatalog } : {}),
		...(receiptSummary ? { receiptSummary } : {}),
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

export function formatReportMarkdown(bundle: GearReportBundle): string {
	const env = bundle.environment;
	const lines: string[] = [
		`### Transport Diagnostic Summary (\`${bundle.incident.code}\`)`,
		"",
		`- **Incident Kind**: \`${bundle.incident.kind}\` (${bundle.incident.ts})`,
		`- **Target**: \`${bundle.target.provider}/${bundle.target.modelId}\` (surface: \`${bundle.target.surface}\`${bundle.target.api ? `, api: \`${bundle.target.api}\`` : ""}${bundle.target.baseUrlHost ? `, host: \`${bundle.target.baseUrlHost}\`` : ""}, oauth: \`${bundle.target.isUsingOAuth}\`)`,
		`- **Gear State**: \`${bundle.incident.requestedGear}\` (strict: \`${bundle.incident.strict}\`, served: \`${bundle.incident.servedTier ?? bundle.gearState.lastServedTier ?? "unverified"}\`)`,
		`- **Policy Verdict**: \`${bundle.policyVerdict.support}\` via \`${bundle.policyVerdict.source}\`${bundle.policyVerdict.matchedRuleId ? ` (rule \`${bundle.policyVerdict.matchedRuleId}\`, verified \`${bundle.policyVerdict.matchedRuleLastVerified ?? "?"}\`)` : ""}`,
		`- **Runtime**: \`pi-gear ${env.piGearVersion}\` · \`pi-ai ${env.piAiVersion}\` · \`node ${env.nodeVersion}\` · \`${env.platform}/${env.arch}\``,
		"",
		`### Sanitized Incident Detail`,
		"",
		"```text",
		sanitizeReportText(bundle.incident.detail || "(none)"),
		"```",
	];

	if (bundle.openRouterCatalog && bundle.openRouterCatalog.length > 0) {
		lines.push("", "### Cached OpenRouter Endpoints (Public Catalog)", "");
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
		JSON.stringify(bundle, null, 2),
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
	options?: { savedFilePath?: string },
): { url: string; truncated: boolean } {
	const base = `https://github.com/${repoSlug}/issues/new`;
	const env = bundle.environment;
	const gearStateStr = `gear=${bundle.incident.requestedGear} strict=${bundle.incident.strict} served=${bundle.incident.servedTier ?? bundle.gearState.lastServedTier ?? "unverified"} oauth=${bundle.target.isUsingOAuth}`;
	const versionStr = `pi-gear ${env.piGearVersion} · pi-ai ${env.piAiVersion} · node ${env.nodeVersion} · ${env.platform}/${env.arch}`;
	const fullMarkdown = formatReportMarkdown(bundle);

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
		params.set("diagnostics", diagnosticsText);
		return `${base}?${params.toString()}`;
	};

	const fullUrl = makeUrl(fullMarkdown);
	if (fullUrl.length <= MAX_GITHUB_URL_LENGTH) {
		return { url: fullUrl, truncated: false };
	}

	// Binary search a safe diagnostics length so the final encoded URL stays strictly <= MAX_GITHUB_URL_LENGTH
	const suffix = options?.savedFilePath
		? `\n\n[Truncated for URL length — full sanitized report saved at ${sanitizeReportText(options.savedFilePath)}]`
		: "\n\n[Truncated for URL length — paste full report from ~/.pi/agent/gear-reports/]";
	let lo = 200;
	let hi = fullMarkdown.length;
	let best = makeUrl(fullMarkdown.slice(0, lo) + suffix);
	while (lo <= hi) {
		const mid = Math.floor((lo + hi) / 2);
		const candidate = makeUrl(fullMarkdown.slice(0, mid) + suffix);
		if (candidate.length <= MAX_GITHUB_URL_LENGTH) {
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
