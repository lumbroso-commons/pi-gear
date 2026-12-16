import { createHash, randomBytes } from "node:crypto";
import {
	appendFileSync,
	chmodSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, normalize, resolve } from "node:path";
import { getBatchSurfaceDiscountMultiplier } from "./batch/adapters.ts";
import { listGearJobs, resolveDefaultJobsDir, resolveExpandCandidatePath, writeGearJob } from "./batch/spool.ts";
import type { GearJobRecord } from "./batch/types.ts";
import { computeTurnCostMetrics } from "./receipts.ts";
import { resolveSurfaceId } from "./surfaces.ts";
import {
	CUSTOM_ENTRY_TYPE,
	VALID_GEARS,
	resolveDefaultLedgerPath,
	resolveDefaultSessionsDir,
	type GearMode,
	type GearStateEntry,
	type SurfaceId,
} from "./types.ts";

/**
 * ADR-0013 Granular Cross-Session Savings & Over-Cost Ledger (`$PI_CODING_AGENT_DIR/gear-ledger.jsonl`, `0o600`).
 *
 * Strictly human-facing (ADR-0010 Goodhart invariant):
 *   - Never injected into model `context` tail telemetry.
 *   - Excluded from `src/report.ts` diagnostic bundles.
 *   - Protected from Worker `tool_call` mutation (`write`, `edit`, `bash`, `powershell`).
 *   - Zero prompts, responses, credentials, or raw absolute filesystem paths.
 */

export type LedgerEntryKind = "sync_turn" | "async_batch";
export type LedgerAttribution = "human" | "model" | "auto-slow" | "batch";
export type SavingsTimeWindow = "today" | "7d" | "30d" | "all";

export interface GearLedgerRow {
	v: 1;
	ts: number;
	kind: LedgerEntryKind;
	projectId: string;
	projectLabel: string;
	sessionId?: string;
	turnKey?: string;
	jobId?: string;
	isOAuth?: boolean;
	surface?: SurfaceId;
	provider: string;
	modelId: string;
	gear: GearMode;
	attribution: LedgerAttribution;
	verification: "engaged" | "slipped" | "unverified";
	totalFromProvider: boolean;
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	stickerUsd: number;
	billedUsd: number;
	/** Signed USD impact: +positive = saved (slow/async); -negative = over-cost (fast/ultrafast). */
	netSavingsUsd: number;
}

export interface GearLedgerMetaRow {
	v: 1;
	kind: "ledger_meta";
	event: "enabled" | "disabled" | "reset";
	ts: number;
}

export type GearLedgerLine = GearLedgerRow | GearLedgerMetaRow;

export interface ProjectIdentity {
	projectId: string;
	projectLabel: string;
}

function findGitRoot(startDir: string): string | undefined {
	let cur = startDir;
	for (;;) {
		if (existsSync(join(cur, ".git"))) return cur;
		const parent = dirname(cur);
		if (parent === cur) break;
		cur = parent;
	}
	return undefined;
}

export function resolveProjectIdentity(cwd: string): ProjectIdentity {
	const raw = cwd || process.cwd();
	let canonical = normalize(resolve(raw));
	try {
		if (existsSync(canonical)) canonical = realpathSync(canonical);
	} catch {
		// Fall back to normalized path
	}
	const gitRoot = findGitRoot(canonical);
	const anchor = gitRoot ?? canonical;
	const projectId = createHash("sha256").update(anchor).digest("hex").slice(0, 12);
	const rawLabel = basename(anchor) || "workspace";
	const projectLabel = rawLabel.replace(/[\r\n\t]+/g, " ").trim() || "workspace";
	return { projectId, projectLabel };
}

export function isGearLedgerProtectedPath(targetPath: string, ledgerPath: string, cwd = process.cwd()): boolean {
	if (!targetPath) return false;
	const normTarget = resolveExpandCandidatePath(targetPath, cwd);
	let normLedger = normalize(resolve(ledgerPath));
	try {
		const parent = dirname(normLedger);
		if (existsSync(parent)) normLedger = join(realpathSync(parent), basename(normLedger));
	} catch {
		// Ignore
	}
	return normTarget === normLedger;
}

export function isBashTargetingGearLedger(command: string, ledgerPath: string): boolean {
	if (!command) return false;
	const normLedger = normalize(resolve(ledgerPath));
	const lower = command.toLowerCase();
	if (command.includes(normLedger) || command.includes(ledgerPath)) return true;
	if (lower.includes("gear-ledger.jsonl")) return true;
	return false;
}

export function readGearLedger(ledgerPath = resolveDefaultLedgerPath()): {
	rows: GearLedgerRow[];
	meta: GearLedgerMetaRow[];
	rawLineCount: number;
} {
	if (!existsSync(ledgerPath)) return { rows: [], meta: [], rawLineCount: 0 };
	let text = "";
	try {
		text = readFileSync(ledgerPath, "utf8");
	} catch {
		return { rows: [], meta: [], rawLineCount: 0 };
	}
	const rows: GearLedgerRow[] = [];
	const meta: GearLedgerMetaRow[] = [];
	const seenJobIds = new Set<string>();
	const seenTurnKeys = new Set<string>();
	const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
	for (const line of lines) {
		try {
			const parsed = JSON.parse(line) as Partial<GearLedgerLine>;
			if (!parsed || parsed.v !== 1 || typeof parsed.ts !== "number") continue;
			if (parsed.kind === "ledger_meta") {
				if (parsed.event === "enabled" || parsed.event === "disabled" || parsed.event === "reset") {
					meta.push(parsed as GearLedgerMetaRow);
				}
				continue;
			}
			if (parsed.kind !== "sync_turn" && parsed.kind !== "async_batch") continue;
			const row = parsed as GearLedgerRow;
			if (!row.projectId || !row.projectLabel || !row.gear) continue;
			if (row.kind === "async_batch" && row.jobId) {
				if (seenJobIds.has(row.jobId)) continue;
				seenJobIds.add(row.jobId);
			}
			if (row.turnKey) {
				if (seenTurnKeys.has(row.turnKey)) continue;
				seenTurnKeys.add(row.turnKey);
			}
			rows.push(row);
		} catch {
			// Skip malformed JSONL lines
		}
	}
	return { rows, meta, rawLineCount: lines.length };
}

function appendLedgerLine(lineObj: GearLedgerLine, ledgerPath: string): void {
	mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 });
	appendFileSync(ledgerPath, `${JSON.stringify(lineObj)}\n`, { encoding: "utf8", mode: 0o600 });
	try {
		chmodSync(ledgerPath, 0o600);
	} catch {
		// Best-effort on non-POSIX filesystems
	}
}

export function appendLedgerMeta(
	event: GearLedgerMetaRow["event"],
	ledgerPath = resolveDefaultLedgerPath(),
	ts = Date.now(),
): GearLedgerMetaRow {
	const metaRow: GearLedgerMetaRow = { v: 1, kind: "ledger_meta", event, ts };
	appendLedgerLine(metaRow, ledgerPath);
	return metaRow;
}

export function ensureLedgerEnabledMarker(
	ledgerPath = resolveDefaultLedgerPath(),
	ts = Date.now(),
): GearLedgerMetaRow | undefined {
	const { meta } = readGearLedger(ledgerPath);
	const last = meta[meta.length - 1];
	if (!last || last.event === "disabled" || last.event === "reset") {
		return appendLedgerMeta("enabled", ledgerPath, ts);
	}
	return undefined;
}

export function appendTurnLedgerRow(
	row: GearLedgerRow,
	ledgerPath = resolveDefaultLedgerPath(),
): { appended: boolean; reason?: string } {
	if (row.isOAuth) {
		return { appended: false, reason: "oauth_flat_rate" };
	}
	// Ensure initial enabled marker so `/gear savings` truthfully surfaces active-since date
	ensureLedgerEnabledMarker(ledgerPath, row.ts);
	if (row.turnKey) {
		const { rows } = readGearLedger(ledgerPath);
		if (rows.some((r) => r.turnKey === row.turnKey)) {
			return { appended: false, reason: "duplicate_turn_key" };
		}
	}
	appendLedgerLine(row, ledgerPath);
	return { appended: true };
}

export function recordBatchLedgerIfNeeded(
	job: GearJobRecord,
	options?: {
		ledgerPath?: string;
		jobsDir?: string;
		enabled?: boolean;
		nowMs?: number;
	},
): { recorded: boolean; row?: GearLedgerRow; reason?: string } {
	if (options?.enabled === false) return { recorded: false, reason: "ledger_disabled" };
	if (job.status !== "completed" || job.ledgerRecorded) {
		return { recorded: false, reason: job.ledgerRecorded ? "already_recorded" : "not_completed" };
	}
	const ledgerPath = options?.ledgerPath ?? resolveDefaultLedgerPath();
	const existing = readGearLedger(ledgerPath);
	if (existing.rows.some((r) => r.kind === "async_batch" && r.jobId === job.jobId)) {
		job.ledgerRecorded = true;
		if (options?.jobsDir) {
			try {
				writeGearJob(options.jobsDir, job);
			} catch {
				// Best-effort
			}
		}
		return { recorded: false, reason: "duplicate_job_id" };
	}

	let totalIn = 0;
	let totalOut = 0;
	let itemsCostUsd = 0;
	let hasItemsCost = false;
	for (const item of job.items ?? []) {
		if (item.ok && item.usage) {
			totalIn += item.usage.input ?? 0;
			totalOut += item.usage.output ?? 0;
			if (typeof item.usage.costUsd === "number") {
				itemsCostUsd += item.usage.costUsd;
				hasItemsCost = true;
			}
		}
	}

	const totalFromProvider = job.actualCostUsd !== undefined || hasItemsCost;
	const rawBilled =
		job.actualCostUsd !== undefined
			? job.actualCostUsd
			: hasItemsCost
				? itemsCostUsd
				: (job.estimatedColdCostUsd ?? 0);
	const mult = getBatchSurfaceDiscountMultiplier(job.surface, job.modelId);
	const billedUsd = Math.max(0, rawBilled);
	const stickerUsd = mult > 0 && mult < 1 ? billedUsd / mult : billedUsd;
	const rawDiff = stickerUsd - billedUsd;
	const netSavingsUsd = Math.abs(rawDiff) < 0.00005 ? 0 : rawDiff;

	const proj = resolveProjectIdentity(job.cwd);
	const ts = job.completedAt ?? options?.nowMs ?? Date.now();
	ensureLedgerEnabledMarker(ledgerPath, ts);

	const row: GearLedgerRow = {
		v: 1,
		ts,
		kind: "async_batch",
		projectId: proj.projectId,
		projectLabel: proj.projectLabel,
		...(job.originSessionId ? { sessionId: job.originSessionId } : {}),
		jobId: job.jobId,
		surface: job.surface as SurfaceId,
		provider: job.provider,
		modelId: job.modelId,
		gear: "async",
		attribution: "batch",
		verification: "engaged",
		totalFromProvider,
		inputTokens: totalIn,
		cachedTokens: 0,
		outputTokens: totalOut,
		stickerUsd,
		billedUsd,
		netSavingsUsd,
	};
	appendLedgerLine(row, ledgerPath);
	job.ledgerRecorded = true;
	if (options?.jobsDir) {
		try {
			writeGearJob(options.jobsDir, job);
		} catch {
			// Best-effort
		}
	}
	return { recorded: true, row };
}

export function buildBatchFallbackRows(jobsDir: string): GearLedgerRow[] {
	const jobs = listGearJobs(jobsDir, { includeAllCwds: true });
	const out: GearLedgerRow[] = [];
	for (const job of jobs) {
		if (job.status !== "completed" || !job.collectedAt) continue;
		let totalIn = 0;
		let totalOut = 0;
		let itemsCostUsd = 0;
		let hasItemsCost = false;
		for (const item of job.items ?? []) {
			if (item.ok && item.usage) {
				totalIn += item.usage.input ?? 0;
				totalOut += item.usage.output ?? 0;
				if (typeof item.usage.costUsd === "number") {
					itemsCostUsd += item.usage.costUsd;
					hasItemsCost = true;
				}
			}
		}
		const totalFromProvider = job.actualCostUsd !== undefined || hasItemsCost;
		const billedUsd = Math.max(
			0,
			job.actualCostUsd !== undefined
				? job.actualCostUsd
				: hasItemsCost
					? itemsCostUsd
					: (job.estimatedColdCostUsd ?? 0),
		);
		const mult = getBatchSurfaceDiscountMultiplier(job.surface, job.modelId);
		const stickerUsd = mult > 0 && mult < 1 ? billedUsd / mult : billedUsd;
		const rawDiff = stickerUsd - billedUsd;
		const netSavingsUsd = Math.abs(rawDiff) < 0.00005 ? 0 : rawDiff;
		const proj = resolveProjectIdentity(job.cwd);
		out.push({
			v: 1,
			ts: job.completedAt ?? job.collectedAt ?? job.submittedAt,
			kind: "async_batch",
			projectId: proj.projectId,
			projectLabel: proj.projectLabel,
			...(job.originSessionId ? { sessionId: job.originSessionId } : {}),
			jobId: job.jobId,
			surface: job.surface as SurfaceId,
			provider: job.provider,
			modelId: job.modelId,
			gear: "async",
			attribution: "batch",
			verification: "engaged",
			totalFromProvider,
			inputTokens: totalIn,
			cachedTokens: 0,
			outputTokens: totalOut,
			stickerUsd,
			billedUsd,
			netSavingsUsd,
		});
	}
	return out;
}

function listJsonlFilesRecursive(dir: string): string[] {
	if (!existsSync(dir)) return [];
	const out: string[] = [];
	const stack = [dir];
	while (stack.length > 0) {
		const cur = stack.pop()!;
		let entries;
		try {
			entries = readdirSync(cur, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const ent of entries) {
			const full = join(cur, ent.name);
			if (ent.isDirectory()) stack.push(full);
			else if (ent.isFile() && ent.name.endsWith(".jsonl")) out.push(full);
		}
	}
	return out;
}

export function scanSessionJsonlRows(options?: {
	sessionsDir?: string;
	jobsDir?: string;
}): { rows: GearLedgerRow[]; filesScanned: number } {
	const sessionsDir = options?.sessionsDir ?? resolveDefaultSessionsDir();
	const jobsDir = options?.jobsDir ?? resolveDefaultJobsDir();
	const files = listJsonlFilesRecursive(sessionsDir);
	const rows: GearLedgerRow[] = [];

	for (const file of files) {
		let text = "";
		try {
			text = readFileSync(file, "utf8");
		} catch {
			continue;
		}
		const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
		let sessionId: string | undefined;
		let sessionCwd = "";
		let currentGear: GearMode = "normal";
		let currentAttribution: LedgerAttribution = "human";

		for (const line of lines) {
			let entry: Record<string, unknown>;
			try {
				entry = JSON.parse(line) as Record<string, unknown>;
			} catch {
				continue;
			}
			if (entry.type === "session") {
				if (typeof entry.id === "string") sessionId = entry.id;
				if (typeof entry.cwd === "string") sessionCwd = entry.cwd;
				continue;
			}
			if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
				const data = entry.data as Partial<GearStateEntry> | undefined;
				if (data?.gear && VALID_GEARS.has(data.gear)) {
					currentGear = data.gear;
					currentAttribution = data.autoSlowActive ? "auto-slow" : data.modelGear ? "model" : "human";
				}
				continue;
			}
			if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") continue;
			const msg = entry.message as Record<string, unknown>;
			if (msg.role !== "assistant" || msg.stopReason === "aborted" || msg.stopReason === "error") continue;
			const usage = msg.usage as Parameters<typeof computeTurnCostMetrics>[1] | undefined;
			if (!usage) continue;
			const metrics = computeTurnCostMetrics(currentGear, usage);
			if (metrics.totalTokens <= 0) continue;

			const provider = typeof msg.provider === "string" ? msg.provider : "unknown";
			const modelId = typeof msg.model === "string" ? msg.model : "?";
			const api = typeof msg.api === "string" ? msg.api : undefined;
			const ts =
				typeof msg.timestamp === "number"
					? msg.timestamp
					: typeof entry.timestamp === "string"
						? Date.parse(entry.timestamp) || Date.now()
						: Date.now();
			const proj = resolveProjectIdentity(sessionCwd || process.cwd());
			const responseId = typeof msg.responseId === "string" ? msg.responseId : undefined;
			const sid = sessionId ?? basename(file, ".jsonl");
			const turnKey = `${sid}:${responseId ?? ts}:${modelId}`;
			const verification: "engaged" | "slipped" | "unverified" = metrics.slippedToStandard
				? "slipped"
				: metrics.totalFromProvider && currentGear !== "normal"
					? "engaged"
					: "unverified";

			rows.push({
				v: 1,
				ts,
				kind: "sync_turn",
				projectId: proj.projectId,
				projectLabel: proj.projectLabel,
				sessionId: sid,
				turnKey,
				surface: resolveSurfaceId(provider, api),
				provider,
				modelId,
				gear: currentGear,
				attribution: currentAttribution,
				verification,
				totalFromProvider: metrics.totalFromProvider,
				inputTokens: metrics.input,
				cachedTokens: metrics.cacheRead,
				outputTokens: metrics.output,
				stickerUsd: metrics.stickerCost,
				billedUsd: metrics.billedCost,
				netSavingsUsd: metrics.netSavingsUsd,
			});
		}
	}

	const batchRows = buildBatchFallbackRows(jobsDir);
	rows.push(...batchRows);
	rows.sort((a, b) => a.ts - b.ts);
	return { rows, filesScanned: files.length };
}

export function backfillLedgerFromSessions(options?: {
	ledgerPath?: string;
	sessionsDir?: string;
	jobsDir?: string;
	nowMs?: number;
}): { added: number; skippedDuplicates: number; filesScanned: number } {
	const ledgerPath = options?.ledgerPath ?? resolveDefaultLedgerPath();
	const scanned = scanSessionJsonlRows({
		sessionsDir: options?.sessionsDir,
		jobsDir: options?.jobsDir,
	});
	const existing = readGearLedger(ledgerPath);
	const knownTurns = new Set(existing.rows.map((r) => r.turnKey).filter(Boolean));
	const knownJobs = new Set(existing.rows.map((r) => r.jobId).filter(Boolean));

	let added = 0;
	let skippedDuplicates = 0;
	const toAppend: GearLedgerRow[] = [];
	for (const row of scanned.rows) {
		if (row.kind === "async_batch" && row.jobId && knownJobs.has(row.jobId)) {
			skippedDuplicates += 1;
			continue;
		}
		if (row.turnKey && knownTurns.has(row.turnKey)) {
			skippedDuplicates += 1;
			continue;
		}
		if (row.kind === "async_batch" && row.jobId) knownJobs.add(row.jobId);
		if (row.turnKey) knownTurns.add(row.turnKey);
		toAppend.push(row);
		added += 1;
	}

	if (toAppend.length > 0) {
		ensureLedgerEnabledMarker(ledgerPath, options?.nowMs ?? Date.now());
		for (const row of toAppend) {
			appendLedgerLine(row, ledgerPath);
		}
	}
	return { added, skippedDuplicates, filesScanned: scanned.filesScanned };
}

export function resetGearLedger(ledgerPath = resolveDefaultLedgerPath(), nowMs = Date.now()): void {
	mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 });
	const tmp = `${ledgerPath}.${randomBytes(4).toString("hex")}.tmp`;
	const metaRow: GearLedgerMetaRow = { v: 1, kind: "ledger_meta", event: "reset", ts: nowMs };
	writeFileSync(tmp, `${JSON.stringify(metaRow)}\n`, { encoding: "utf8", mode: 0o600 });
	renameSync(tmp, ledgerPath);
	try {
		chmodSync(ledgerPath, 0o600);
	} catch {
		// Best-effort
	}
}

export function pruneGearLedger(
	keepDays: number,
	ledgerPath = resolveDefaultLedgerPath(),
	nowMs = Date.now(),
): { removed: number; kept: number } {
	if (!existsSync(ledgerPath)) return { removed: 0, kept: 0 };
	const cutoff = nowMs - Math.max(0, keepDays) * 24 * 60 * 60 * 1000;
	const { rows, meta } = readGearLedger(ledgerPath);
	const keptRows = rows.filter((r) => r.ts >= cutoff);
	const removed = rows.length - keptRows.length;
	const lines = [
		...meta.map((m) => JSON.stringify(m)),
		...keptRows.map((r) => JSON.stringify(r)),
	];
	const tmp = `${ledgerPath}.${randomBytes(4).toString("hex")}.tmp`;
	writeFileSync(tmp, lines.length > 0 ? `${lines.join("\n")}\n` : "", { encoding: "utf8", mode: 0o600 });
	renameSync(tmp, ledgerPath);
	try {
		chmodSync(ledgerPath, 0o600);
	} catch {
		// Best-effort
	}
	return { removed, kept: keptRows.length };
}

export interface ProjectSavingsBucket {
	projectId: string;
	projectLabel: string;
	syncTurns: number;
	asyncBatches: number;
	economySavedUsd: number;
	batchSavedUsd: number;
	priorityOvercostUsd: number;
	netImpactUsd: number;
}

export interface ModelSavingsBucket {
	provider: string;
	modelId: string;
	syncTurns: number;
	asyncBatches: number;
	economySavedUsd: number;
	batchSavedUsd: number;
	priorityOvercostUsd: number;
	netImpactUsd: number;
}

export interface SavingsSummary {
	window: SavingsTimeWindow;
	projectFilter?: string;
	totalSyncTurns: number;
	totalAsyncBatches: number;
	totalBatchItems: number;
	economy: {
		turns: number;
		slippedTurns: number;
		totalSavedUsd: number;
		humanSavedUsd: number;
		modelSavedUsd: number;
		autoSlowSavedUsd: number;
	};
	asyncBatch: {
		jobs: number;
		totalSavedUsd: number;
	};
	priorityOvercost: {
		turns: number;
		totalOvercostUsd: number;
		humanOvercostUsd: number;
		modelOvercostUsd: number;
	};
	netImpactUsd: number;
	providerVerifiedPct: number;
	estimatedPct: number;
	byProject: ProjectSavingsBucket[];
	byModel: ModelSavingsBucket[];
	windows: {
		todayNetUsd: number;
		week7dNetUsd: number;
		month30dNetUsd: number;
		allTimeNetUsd: number;
	};
	trackingMeta: {
		enabledSinceTs?: number;
		hadDisabledGap: boolean;
		source: "ledger" | "jsonl_fallback";
	};
}

function getWindowStartMs(window: SavingsTimeWindow, nowMs: number): number {
	if (window === "all") return 0;
	if (window === "today") {
		const d = new Date(nowMs);
		d.setHours(0, 0, 0, 0);
		return d.getTime();
	}
	const days = window === "7d" ? 7 : 30;
	return nowMs - days * 24 * 60 * 60 * 1000;
}

function clampZero(n: number): number {
	return Math.abs(n) < 0.00005 ? 0 : n;
}

function summarizeNetForRows(rows: readonly GearLedgerRow[]): number {
	let sum = 0;
	for (const r of rows) {
		if (r.isOAuth) continue;
		sum += r.netSavingsUsd;
	}
	return clampZero(sum);
}

export function summarizeGearSavings(
	rows: readonly GearLedgerRow[],
	meta: readonly GearLedgerMetaRow[],
	options?: {
		window?: SavingsTimeWindow;
		projectFilter?: string;
		source?: "ledger" | "jsonl_fallback";
		nowMs?: number;
	},
): SavingsSummary {
	const nowMs = options?.nowMs ?? Date.now();
	const window = options?.window ?? "all";
	const projectFilter = options?.projectFilter?.trim();
	const windowStart = getWindowStartMs(window, nowMs);

	const projectScoped = projectFilter
		? rows.filter(
				(r) =>
					r.projectLabel.toLowerCase() === projectFilter.toLowerCase() ||
					r.projectId.toLowerCase() === projectFilter.toLowerCase(),
			)
		: [...rows];

	const filtered = projectScoped.filter((r) => r.ts >= windowStart);

	let totalSyncTurns = 0;
	let totalAsyncBatches = 0;
	let economyTurns = 0;
	let slippedTurns = 0;
	let economySavedTotal = 0;
	let economyHuman = 0;
	let economyModel = 0;
	let economyAutoSlow = 0;
	let batchJobs = 0;
	let batchSavedTotal = 0;
	let priorityTurns = 0;
	let priorityOvercostTotal = 0;
	let priorityHuman = 0;
	let priorityModel = 0;
	let verifiedStickerWeight = 0;
	let totalStickerWeight = 0;
	let verifiedRowCount = 0;

	const projectMap = new Map<string, ProjectSavingsBucket>();
	const modelMap = new Map<string, ModelSavingsBucket>();

	for (const row of filtered) {
		if (row.isOAuth) continue;
		const isBatch = row.kind === "async_batch";
		if (isBatch) {
			totalAsyncBatches += 1;
			batchJobs += 1;
		} else {
			totalSyncTurns += 1;
		}

		const weight = Math.max(row.stickerUsd, row.billedUsd, 0.0001);
		totalStickerWeight += weight;
		if (row.totalFromProvider) {
			verifiedStickerWeight += weight;
			verifiedRowCount += 1;
		}

		const net = row.netSavingsUsd;
		const pBucket = projectMap.get(row.projectId) ?? {
			projectId: row.projectId,
			projectLabel: row.projectLabel,
			syncTurns: 0,
			asyncBatches: 0,
			economySavedUsd: 0,
			batchSavedUsd: 0,
			priorityOvercostUsd: 0,
			netImpactUsd: 0,
		};
		if (isBatch) pBucket.asyncBatches += 1;
		else pBucket.syncTurns += 1;
		pBucket.netImpactUsd += net;

		const mKey = `${row.provider}/${row.modelId}`;
		const mBucket = modelMap.get(mKey) ?? {
			provider: row.provider,
			modelId: row.modelId,
			syncTurns: 0,
			asyncBatches: 0,
			economySavedUsd: 0,
			batchSavedUsd: 0,
			priorityOvercostUsd: 0,
			netImpactUsd: 0,
		};
		if (isBatch) mBucket.asyncBatches += 1;
		else mBucket.syncTurns += 1;
		mBucket.netImpactUsd += net;

		if (isBatch) {
			const saved = Math.max(0, net);
			batchSavedTotal += saved;
			pBucket.batchSavedUsd += saved;
			mBucket.batchSavedUsd += saved;
		} else if (row.gear === "slow") {
			economyTurns += 1;
			if (row.verification === "slipped") slippedTurns += 1;
			const saved = Math.max(0, net);
			economySavedTotal += saved;
			if (row.attribution === "model") economyModel += saved;
			else if (row.attribution === "auto-slow") economyAutoSlow += saved;
			else economyHuman += saved;
			pBucket.economySavedUsd += saved;
			mBucket.economySavedUsd += saved;
		} else if (row.gear === "fast" || row.gear === "ultrafast") {
			priorityTurns += 1;
			const overcost = Math.max(0, -net);
			priorityOvercostTotal += overcost;
			if (row.attribution === "model") priorityModel += overcost;
			else priorityHuman += overcost;
			pBucket.priorityOvercostUsd += overcost;
			mBucket.priorityOvercostUsd += overcost;
		}

		projectMap.set(row.projectId, pBucket);
		modelMap.set(mKey, mBucket);
	}

	const providerVerifiedPct =
		totalStickerWeight > 0
			? (verifiedStickerWeight / totalStickerWeight) * 100
			: filtered.length > 0
				? (verifiedRowCount / filtered.length) * 100
				: 100;

	const netImpactUsd = clampZero(economySavedTotal + batchSavedTotal - priorityOvercostTotal);
	const byProject = [...projectMap.values()].sort(
		(a, b) => Math.abs(b.netImpactUsd) - Math.abs(a.netImpactUsd),
	);
	const byModel = [...modelMap.values()].sort(
		(a, b) => Math.abs(b.netImpactUsd) - Math.abs(a.netImpactUsd),
	);

	const enabledMarkers = meta.filter((m) => m.event === "enabled");
	const latestEnabled = enabledMarkers[enabledMarkers.length - 1];
	const firstRowTs = rows.length > 0 ? Math.min(...rows.map((r) => r.ts)) : undefined;
	const enabledSinceTs = latestEnabled?.ts ?? firstRowTs;
	const hadDisabledGap = meta.some((m) => m.event === "disabled");

	return {
		window,
		...(projectFilter ? { projectFilter } : {}),
		totalSyncTurns,
		totalAsyncBatches,
		totalBatchItems: batchJobs,
		economy: {
			turns: economyTurns,
			slippedTurns,
			totalSavedUsd: clampZero(economySavedTotal),
			humanSavedUsd: clampZero(economyHuman),
			modelSavedUsd: clampZero(economyModel),
			autoSlowSavedUsd: clampZero(economyAutoSlow),
		},
		asyncBatch: {
			jobs: batchJobs,
			totalSavedUsd: clampZero(batchSavedTotal),
		},
		priorityOvercost: {
			turns: priorityTurns,
			totalOvercostUsd: clampZero(priorityOvercostTotal),
			humanOvercostUsd: clampZero(priorityHuman),
			modelOvercostUsd: clampZero(priorityModel),
		},
		netImpactUsd,
		providerVerifiedPct,
		estimatedPct: Math.max(0, 100 - providerVerifiedPct),
		byProject,
		byModel,
		windows: {
			todayNetUsd: summarizeNetForRows(projectScoped.filter((r) => r.ts >= getWindowStartMs("today", nowMs))),
			week7dNetUsd: summarizeNetForRows(projectScoped.filter((r) => r.ts >= getWindowStartMs("7d", nowMs))),
			month30dNetUsd: summarizeNetForRows(projectScoped.filter((r) => r.ts >= getWindowStartMs("30d", nowMs))),
			allTimeNetUsd: summarizeNetForRows(projectScoped),
		},
		trackingMeta: {
			...(enabledSinceTs !== undefined ? { enabledSinceTs } : {}),
			hadDisabledGap,
			source: options?.source ?? "ledger",
		},
	};
}

function fmtSignedUsd(n: number): string {
	const safe = clampZero(n);
	const sign = safe > 0 ? "+" : safe < 0 ? "-" : "";
	const abs = Math.abs(safe);
	return `${sign}$${abs.toFixed(2)}`;
}

function fmtUsd2(n: number): string {
	const safe = Math.abs(clampZero(n));
	return `$${safe.toFixed(2)}`;
}

export function formatGearSavingsReport(
	summary: SavingsSummary,
	options?: { byModel?: boolean; currentProjectLabel?: string },
): string {
	const scopeLabel = summary.projectFilter ? `project: ${summary.projectFilter}` : "all projects";
	const windowLabel = summary.window === "all" ? "all-time" : `last ${summary.window}`;
	const totalItems = summary.totalSyncTurns + summary.totalAsyncBatches;
	if (totalItems === 0) {
		const sinceNote = summary.trackingMeta.enabledSinceTs
			? ` Tracking active since ${new Date(summary.trackingMeta.enabledSinceTs).toISOString().slice(0, 10)}.`
			: "";
		return `pi-gear savings (${scopeLabel} · ${windowLabel}): no recorded economy, batch, or priority turns yet.${sinceNote}\nTip: run /gear savings --backfill to import prior session JSONLs.`;
	}

	const sincePart = summary.trackingMeta.enabledSinceTs
		? ` · active since ${new Date(summary.trackingMeta.enabledSinceTs).toISOString().slice(0, 10)}${summary.trackingMeta.hadDisabledGap ? " (with paused gap)" : ""}`
		: "";
	const srcNote = summary.trackingMeta.source === "jsonl_fallback" ? " · JSONL scan" : "";
	const lines: string[] = [
		`pi-gear savings (${scopeLabel} · ${windowLabel} · ${summary.totalSyncTurns.toLocaleString("en-US")} turns + ${summary.totalAsyncBatches} async batches${sincePart}${srcNote}):`,
		`  Economy saved (slow):       +${fmtUsd2(summary.economy.totalSavedUsd)}  (${summary.economy.turns} turns · $${summary.economy.humanSavedUsd.toFixed(2)} human · $${summary.economy.modelSavedUsd.toFixed(2)} model-initiated · $${summary.economy.autoSlowSavedUsd.toFixed(2)} auto-slow · ${summary.economy.slippedTurns} slipped)`,
		`  Async batch saved (/async): +${fmtUsd2(summary.asyncBatch.totalSavedUsd)}  (${summary.asyncBatch.jobs} jobs)`,
		`  Priority over-cost (fast):  -${fmtUsd2(summary.priorityOvercost.totalOvercostUsd)}  (${summary.priorityOvercost.turns} turns · -$${summary.priorityOvercost.humanOvercostUsd.toFixed(2)} human · -$${summary.priorityOvercost.modelOvercostUsd.toFixed(2)} model-initiated)`,
		`  ──────────────────────────────────────────────────────────────────────────────`,
		`  Net impact:                 ${fmtSignedUsd(summary.netImpactUsd)}  (${summary.providerVerifiedPct.toFixed(1)}% provider-verified · ${summary.estimatedPct.toFixed(1)}% estimated)`,
	];

	if (summary.byProject.length > 0 && !summary.projectFilter) {
		lines.push("", "  By project:");
		for (const p of summary.byProject.slice(0, 8)) {
			const hereTag = options?.currentProjectLabel && p.projectLabel === options.currentProjectLabel ? " (current)" : "";
			const savedSum = p.economySavedUsd + p.batchSavedUsd;
			lines.push(
				`    • ${p.projectLabel}${hereTag}: ${fmtSignedUsd(p.netImpactUsd)} net (+${fmtUsd2(savedSum)} saved · -${fmtUsd2(p.priorityOvercostUsd)} fast · ${p.syncTurns} turns + ${p.asyncBatches} batches)`,
			);
		}
	}

	if (options?.byModel && summary.byModel.length > 0) {
		lines.push("", "  By model:");
		for (const m of summary.byModel.slice(0, 8)) {
			const savedSum = m.economySavedUsd + m.batchSavedUsd;
			lines.push(
				`    • ${m.provider}/${m.modelId}: ${fmtSignedUsd(m.netImpactUsd)} net (+${fmtUsd2(savedSum)} saved · -${fmtUsd2(m.priorityOvercostUsd)} fast · ${m.syncTurns} turns + ${m.asyncBatches} batches)`,
			);
		}
	}

	lines.push(
		"",
		`  By window: today ${fmtSignedUsd(summary.windows.todayNetUsd)} · 7d ${fmtSignedUsd(summary.windows.week7dNetUsd)} · 30d ${fmtSignedUsd(summary.windows.month30dNetUsd)} · all-time ${fmtSignedUsd(summary.windows.allTimeNetUsd)}`,
	);
	return lines.join("\n");
}
