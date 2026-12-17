/**
 * pi-gear — Universal cost-vs-time gearbox & engine-order telegraph for Pi.
 *
 * Named by Mint 5 (Claude Fable 5, Lumbroso HQ ledger №145); built by Graphite 4 & Pinion 4;
 * v0.3.0 schema reviewed by Shipwright 5 (Claude Fable 5); ADR-0008 reviewed by Witness 5 & Plenum 5.
 *
 * Core Invariants (ADR-0001..ADR-0008):
 *   - No Model Switching: a session is an individual mind; pi-gear never swaps to another model
 *     or suggests switching models when a gear is unavailable.
 *   - Distribution Invariance (BAN FP4): 4-bit quantizations (`fp4`, `mxfp4`, `nvfp4`, `int4`)
 *     are banned on OpenRouter routing and endpoint selection.
 *   - Surface × Gear Policy Matrix + OAuth guard: keys on `(provider, api, baseUrl) × GearMode`.
 *   - Detached `/async` Batch Spool (`src/batch/*`): separates slow-timescale queued batch jobs
 *     from standing synchronous `/gear` turn states.
 *
 * MIT License © 2026 Jérémie Lumbroso.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	GEAR_SPEED_RANK,
	appendTailTelemetryToMessages,
	buildTailSituationalNote,
	checkAutonomousUpshiftExpiry,
	computeEffectiveBaseline,
	evaluateModelGearShift,
	resolveAutonomousConfig,
	shouldEmitAutoDownShiftReminder,
} from "./autonomous.ts";
import { createBatchService } from "./batch/service.ts";
import { resolveDefaultJobsDir } from "./batch/spool.ts";
import { ASYNC_TEACHING_BRIDGE } from "./batch/types.ts";
import {
	estimateCacheRebuildCostUsd,
	logGearIncident,
	readGearCache,
	recordRejectedGear,
} from "./cache.ts";
import {
	applySettingsPatch,
	formatGearDoctorReport,
	runGearDoctor,
} from "./doctor.ts";
import {
	appendLedgerMeta,
	appendTurnLedgerRow,
	backfillLedgerFromSessions,
	formatGearSavingsReport,
	isBashTargetingGearLedger,
	isGearLedgerProtectedPath,
	pruneGearLedger,
	readGearLedger,
	recordBatchLedgerIfNeeded,
	resetGearLedger,
	resolveProjectIdentity,
	scanSessionJsonlRows,
	summarizeGearSavings,
} from "./ledger.ts";
import {
	classifyOpenRouterSlipCause,
	describeOpenRouterTiers,
	findSwitchableProviderPreference,
	formatFriendlyOpenRouterError,
	getEndpointQuantizationStatus,
	getTargetEndpointMaxCompletionTokens,
	getTierEndpointTags,
	inferVendorZdrToggleLabel,
	isBannedQuantizationEndpoint,
	isUnsupportedServiceTierError,
	parseOpenRouterErrorMessage,
	resolveGearCapability,
} from "./openrouter.ts";
import {
	applyGearPayloadPatch,
	applyGearPayloadPatchDetailed,
	buildHeaderPatch,
	buildPayloadPatch,
	hasBranchEncryptedReasoning,
	hasOutboundEncryptedReasoning,
} from "./payload.ts";
import {
	DEFAULT_GEAR_REPORTS_DIR,
	DEFAULT_REPORT_REPO,
	buildGitHubIssueUrl,
	collectDiagnosticBundle,
	executeAutonomousTransportReport,
	extractSafeDiagnosticHeaders,
	findGearIncidentByCode,
	formatIncidentList,
	openIssueUrlInBrowser,
	readGearIncidents,
	submitReportViaGhCli,
	writeReportFile,
	type ReportExecFile,
} from "./report.ts";
import { formatGearReceipt, computeTurnCostMetrics, summarizeBranchReceipts } from "./receipts.ts";
import { evaluateAutoSlowSchedule } from "./schedule.ts";
import {
	assessStaticGearCapability,
	findSurfaceGearPolicy,
	formatUnsupportedGearMessage,
	resolveSurfaceId,
} from "./surfaces.ts";
import {
	buildSpilloverToastMessage,
	classifyServedTier,
	extractModelVersion,
	extractServedTier,
	extractStreamProvider,
	formatTelegraphBadge,
	isModelVersionDrift,
} from "./telegraph.ts";
import {
	ALLOWED_NON_FP4_QUANTIZATIONS,
	CUSTOM_ENTRY_TYPE,
	DEFAULT_CACHE_WARNING_MIN_USD,
	DEFAULT_GEAR_CACHE_PATH,
	DEFAULT_GEAR_CONFIG_PATH,
	DEFAULT_GEAR_ERRORS_PATH,
	DEFAULT_GEAR_REPORTED_PATH,
	VALID_GEARS,
	extractBranchGearState,
	gearToServiceTier,
	parseGearCommandArgs,
	parseGearMode,
	readGearConfig,
	resolveDefaultLedgerPath,
	resolveDefaultSessionsDir,
	resolveDefaultSettingsPath,
	type GearConfigFile,
	type GearMode,
	type GearStateEntry,
	type ModelRef,
	type PiGearCachePoolShiftEvent,
	type PiGearChangedEvent,
	type PiGearPrivacyObservationEvent,
	type PiGearUnlockEvent,
	type PiServiceTierAttribution,
	type PiServiceTierQueryEvent,
	type PiServiceTierSlipCause,
	type PiServiceTierStateEvent,
	type PiServiceTierTurnEvent,
	type PiServiceTierVerification,
	type SurfaceId,
	type SwitchableProviderPreference,
} from "./types.ts";

export * from "./types.ts";
export * from "./surfaces.ts";
export * from "./cache.ts";
export * from "./openrouter.ts";
export * from "./payload.ts";
export * from "./telegraph.ts";
export * from "./receipts.ts";
export * from "./ledger.ts";
export * from "./doctor.ts";
export * from "./autonomous.ts";
export * from "./report.ts";
export * from "./schedule.ts";
export * from "./batch/types.ts";
export {
	BATCH_SUPPORTED_SURFACES,
	MAX_ITEMS_PER_JOB,
	cancelProviderBatch,
	getBatchSurfaceDiscountMultiplier,
	pollProviderBatch,
	submitProviderBatch,
	supportsBatchSurface,
} from "./batch/adapters.ts";
export {
	estimateColdBatchCostUsd,
	findJobByIdempotencyKey,
	isBashTargetingGearJobs,
	isGearJobsProtectedPath,
	listGearJobs,
	readGearJob,
	resolveDefaultJobsDir,
	writeGearJob,
} from "./batch/spool.ts";
export { parseAsyncCommandArgs } from "./batch/service.ts";

export interface PiGearExtensionOptions {
	cachePath?: string;
	errorsPath?: string;
	configPath?: string;
	jobsDir?: string;
	reportsDir?: string;
	reportedLogPath?: string;
	ledgerPath?: string;
	settingsPath?: string;
	sessionsDir?: string;
	fetchImpl?: typeof fetch;
	execFileImpl?: ReportExecFile;
	nowFn?: () => number;
}

const FANCY_FOOTER_PROTOCOL = 1;
const FANCY_FOOTER_WIDGET_ID = "pi-gear.telegraph";
const FANCY_FOOTER_WIDGET_EVENT = "pi-fancy-footer:widget";
const FANCY_FOOTER_READY_EVENT = "pi-fancy-footer:ready";
const SERVICE_TIER_STATE_EVENT = "pi:service-tier:state";
const SERVICE_TIER_TURN_EVENT = "pi:service-tier:turn";
const SERVICE_TIER_QUERY_EVENT = "pi:service-tier:query";
const PEER_TIER_STALENESS_TTL_MS = 10 * 60 * 1000;
const BEARINGS_TURN_EVENT = "pi:bearings:turn";
const BEARINGS_QUERY_EVENT = "pi:bearings:query";

export function readPackageVersion(): string {
	try {
		const here = dirname(fileURLToPath(import.meta.url));
		const pkgPath = join(here, "..", "package.json");
		const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
		if (typeof parsed.version === "string" && parsed.version) return parsed.version;
	} catch {
		// Fall back if bundled without package.json adjacent
	}
	return "0.9.0";
}

export function formatGearHelpText(version = readPackageVersion()): string {
	return [
		`pi-gear v${version} — Universal inference gearbox & engine-order telegraph`,
		`Synchronous turn gears (standing orders):`,
		`  /slow [strict] [unlock]    Toggle -50% economy tier (flex / spot)`,
		`  /fast [strict] [unlock]    Toggle priority speed tier`,
		`  /gear <normal|ultrafast>   Shift to standard (1×) or ultrafast`,
		`  /gear strict | nostrict    Lock tier (disallow 1× fallback on supported surfaces)`,
		`  /gear unlock               Strip pre-unlock encrypted reasoning outbound to migrate endpoints`,
		`Detached queued jobs (-50% batch / overnight):`,
		`  /async "<prompt>"          Dispatch detached job (alias /batch)`,
		`  /async status [id]         Inspect queued jobs`,
		`  /async collect [id] [--out file]  Collect results`,
		`Diagnostics & billing:`,
		`  /gear status               Active telegraph, control mode, baseline, & endpoint catalog`,
		`  /gear receipt [N|all]      Audit token counts & sticker vs. provider-billed ratio (current branch)`,
		`  /gear savings [today|7d|30d|all] [--project name] [--by-model] [--backfill]  Cross-session net savings ledger`,
		`  /gear doctor [--fix] [--yes] [--json]  Run 6 day-one health & retry/settings checks`,
		`  /gear probe                Re-check endpoint catalog (alias: retry)`,
		`  /gear report [code|list] [--open|--gh|--file <path>]  File a sanitized transport-drift report`,
		`  /gear version | help       Show loaded pi-gear version or this help`,
	].join("\n");
}

export default function piGearExtension(pi: ExtensionAPI, extOptions?: PiGearExtensionOptions) {
	const cachePath = extOptions?.cachePath ?? DEFAULT_GEAR_CACHE_PATH;
	const errorsPath = extOptions?.errorsPath ?? DEFAULT_GEAR_ERRORS_PATH;
	const configPath = extOptions?.configPath ?? DEFAULT_GEAR_CONFIG_PATH;
	const jobsDir = extOptions?.jobsDir ?? resolveDefaultJobsDir();
	const reportsDir = extOptions?.reportsDir ?? DEFAULT_GEAR_REPORTS_DIR;
	const reportedLogPath = extOptions?.reportedLogPath ?? DEFAULT_GEAR_REPORTED_PATH;
	const ledgerPath = extOptions?.ledgerPath ?? resolveDefaultLedgerPath();
	const settingsPath = extOptions?.settingsPath ?? resolveDefaultSettingsPath();
	const sessionsDir = extOptions?.sessionsDir ?? resolveDefaultSessionsDir();
	const execFileImpl = extOptions?.execFileImpl;
	const nowFn = extOptions?.nowFn ?? (() => Date.now());
	let currentCwd: string | undefined;
	const readEffectiveConfig = () => readGearConfig(configPath, currentCwd);
	const batchService = createBatchService({
		pi,
		jobsDir,
		allowedNonFp4Quantizations: ALLOWED_NON_FP4_QUANTIZATIONS,
		readConfig: readEffectiveConfig,
		resolveSurface: resolveSurfaceId,
		resolveOpenRouterBatchGuard: (modelId) => {
			const eps = readGearCache(cachePath).models[modelId]?.endpoints;
			if (!eps || eps.length === 0) return {};
			const banned = eps.filter((ep) => isBannedQuantizationEndpoint(ep));
			const eligible = eps.filter((ep) => !isBannedQuantizationEndpoint(ep));
			if (banned.length > 0 && eligible.length === 0) {
				return { blockedByFp4Only: true };
			}
			const caps = eligible
				.map((ep) => ep.max_completion_tokens)
				.filter((n): n is number => typeof n === "number" && n > 0);
			const maxCompletionTokensCap = caps.length > 0 ? Math.min(...caps) : undefined;
			if (banned.length > 0) {
				const nonFp4OnlyProviders = eligible
					.map((ep) => ep.tag)
					.filter((t): t is string => Boolean(t));
				return {
					...(nonFp4OnlyProviders.length > 0 ? { nonFp4OnlyProviders } : {}),
					...(maxCompletionTokensCap !== undefined ? { maxCompletionTokensCap } : {}),
				};
			}
			return { ...(maxCompletionTokensCap !== undefined ? { maxCompletionTokensCap } : {}) };
		},
		logIncident: (rec) =>
			logGearIncident(
				{
					...rec,
					surface: rec.surface as SurfaceId | undefined,
				},
				errorsPath,
			),
		onBatchCollected: (job) => {
			const config = readEffectiveConfig();
			recordBatchLedgerIfNeeded(job, {
				ledgerPath,
				jobsDir,
				enabled: config.savingsLedger !== false,
				nowMs: nowFn(),
			});
		},
		fetchFn: extOptions?.fetchImpl,
	});
	let activeGear: GearMode = "normal";
	let strictMode = false;
	let autoRetryMode = false;
	let unlockPending = false;
	let unlockWatermark: number | undefined;
	let lastUnlockStrippedMessages: number | undefined;
	let lastOutboundMessageCount: number | undefined;
	let autoUnlockRearmCount = 0;
	let lastSwitchableStandardTag: string | undefined;
	// ADR-0009: separate human vs model state + timestamps + autoSlowWindow
	let humanGear: GearMode = "normal";
	let humanSetAt: number | undefined;
	let humanManualOverride = false;
	let modelGear: GearMode | undefined;
	let modelSetAt: number | undefined;
	let modelReason: string | undefined;
	let autoSlowActive = false;
	let autonomousUpShiftSpendUsd = 0;
	let modelDownShiftSavedUsd = 0;
	let turnsSinceHumanShift = 0;
	let turnsSinceLastModelShift = 999;
	let turnsSinceLastReminder = 999;
	let lastHumanInteractionAt = nowFn();
	let currentTriggerSource: "human_interactive" | "background_continuation" | "custom_trigger" = "human_interactive";
	let bearingsActive = false;
	let bearingsTriggerSource: string | undefined;
	let bearingsHumanIdleMs: number | null | undefined;
	let retryArmed = false;
	let lastServedTier: string | undefined;
	let activeAliasedDeployment: string | undefined;
	let lastOrderedSwitchable: SwitchableProviderPreference | undefined;
	let slipCause: "busy" | "zdr" | "pinned" = "busy";
	let shownSpilloverToast = false;
	let lastSafeResponseHeaders: Record<string, string> | undefined;
	const loggedSilentDriftKeys = new Set<string>();
	let shownDriftToast = false;
	let shownZdrPassiveNotice = false;
	let currentModel: ModelRef = {};
	let currentSessionId: string | undefined;
	let inAgentTurn = false;
	let inFlightPhysicalModel: ModelRef | undefined;
	let currentTurnServedTier: string | undefined;
	let currentTurnSlipCause: PiServiceTierSlipCause | undefined;
	let currentTurnObservedProvider: string | undefined;
	let turnHasOutboundEncryptedPin = false;
	let turnSeq = 0;
	const peerActiveTiersBySession = new Map<string, Map<string, PiServiceTierStateEvent>>();
	const shownConflictSessions = new Set<string>();

	function sessionScopeKey(): string {
		return currentSessionId ?? "main";
	}

	function getSessionPeers(): Map<string, PiServiceTierStateEvent> {
		const key = sessionScopeKey();
		let map = peerActiveTiersBySession.get(key);
		if (!map) {
			map = new Map<string, PiServiceTierStateEvent>();
			peerActiveTiersBySession.set(key, map);
		}
		return map;
	}

	function mapSlipCauseToWire(cause: "busy" | "zdr" | "pinned"): PiServiceTierSlipCause {
		return cause === "pinned" ? "bound" : cause;
	}

	function computeActiveAttribution(): PiServiceTierAttribution {
		return autoSlowActive ? "schedule" : modelGear ? "model" : "human";
	}

	function getEffectivePhysicalModel(): ModelRef {
		return inFlightPhysicalModel ?? currentModel;
	}

	pi.registerFlag("gear", {
		type: "string",
		description: "Initial inference gear: slow | normal | fast | ultrafast (use /async for detached batch jobs)",
	});
	pi.registerFlag("strict", {
		type: "boolean",
		description: "Strict economy/SLA lock: disallow standard-rate fallback where the surface supports a tier lock",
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

	function hasActivePeerController(): boolean {
		const peers = peerActiveTiersBySession.get(sessionScopeKey());
		if (!peers) return false;
		const now = nowFn();
		for (const [src, evt] of peers.entries()) {
			if (typeof evt.timestamp === "number" && now - evt.timestamp > PEER_TIER_STALENESS_TTL_MS) {
				peers.delete(src);
				continue;
			}
			if (evt.requestedTier !== "standard" && !evt.paused) return true;
		}
		return false;
	}

	function hasPayloadPeerTier(payloadObj: Record<string, unknown>): boolean {
		const st = payloadObj.service_tier;
		if (typeof st === "string" && st.trim()) {
			const lower = st.trim().toLowerCase();
			if (lower !== "default" && lower !== "standard" && lower !== "standard_only" && lower !== "auto") {
				return true;
			}
		}
		const sp = payloadObj.speed;
		if (typeof sp === "string" && sp.trim()) {
			const lower = sp.trim().toLowerCase();
			if (lower !== "standard" && lower !== "normal") return true;
		}
		return false;
	}

	function computeVerificationState(
		gear: GearMode,
		servedTier: string | undefined,
		surface?: SurfaceId,
	): PiServiceTierVerification {
		if (gear === "normal") return "idle";
		if (!servedTier) return "armed";
		const policy = findSurfaceGearPolicy(surface, gear);
		const outcome = classifyServedTier(gear, servedTier, policy);
		if (outcome === "engaged") return "engaged";
		if (outcome === "slipped") return "slipped";
		return "unverified";
	}

	function getExpectedMultiplier(gear: GearMode, config: GearConfigFile): number | undefined {
		if (gear === "normal") return 1;
		const assessment = assessStaticGearCapability(gear, currentModel.provider, currentModel.id, {
			api: currentModel.api,
			baseUrl: currentModel.baseUrl,
			config,
		});
		if (assessment.matchedRule?.priceMultiplier !== undefined) {
			return assessment.matchedRule.priceMultiplier;
		}
		if (gear === "slow" || gear === "async") return 0.5;
		if (gear === "fast") return 2;
		if (gear === "ultrafast") return 6;
		return undefined;
	}

	function publishFancyFooterWidget(badgeText: string | undefined): void {
		pi.events?.emit(FANCY_FOOTER_WIDGET_EVENT, {
			protocol: FANCY_FOOTER_PROTOCOL,
			type: "upsert",
			widget: {
				id: FANCY_FOOTER_WIDGET_ID,
				label: "Inference gear",
				description: "Shows the active pi-gear mode and served-tier telegraph.",
				content: { type: "text", text: badgeText ?? "" },
				icon: false,
				layout: {
					row: 1,
					position: 8,
					align: "right",
					fill: "none",
				},
			},
		});
	}

	function persistGearState(): void {
		pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
			gear: activeGear,
			strict: strictMode,
			autoRetry: autoRetryMode,
			unlockPending,
			...(unlockWatermark !== undefined ? { unlockWatermark } : {}),
			humanGear,
			...(humanSetAt !== undefined ? { humanSetAt } : {}),
			humanManualOverride,
			...(modelGear !== undefined ? { modelGear } : {}),
			...(modelSetAt !== undefined ? { modelSetAt } : {}),
			...(modelReason !== undefined ? { modelReason } : {}),
			autoSlowActive,
			...(autonomousUpShiftSpendUsd > 0 ? { autonomousUpShiftSpendUsd } : {}),
			...(modelDownShiftSavedUsd > 0 ? { modelDownShiftSavedUsd } : {}),
		});
	}

	function emitServiceTierState(overrideVerification?: PiServiceTierVerification): void {
		const config = readEffectiveConfig();
		const autoCfg = resolveAutonomousConfig(config);
		const baseline = computeEffectiveBaseline(autoCfg, humanGear);
		const effModel = getEffectivePhysicalModel();
		const surface = resolveSurfaceId(effModel.provider, effModel.api, effModel.baseUrl);
		const observed = overrideVerification
			? (currentTurnServedTier ?? lastServedTier)
			: lastServedTier;
		const requestedTier = gearToServiceTier(activeGear);
		// RFC-0001 Rev 6 `idle` precedence: whenever requestedTier === "standard", verification MUST be "idle".
		const verification: PiServiceTierVerification =
			requestedTier === "standard"
				? "idle"
				: (overrideVerification ?? computeVerificationState(activeGear, lastServedTier, surface));
		const payload: PiServiceTierStateEvent = {
			protocol: 1,
			source: "pi-gear",
			requestedTier,
			displayLabel: activeGear,
			baselineTier: gearToServiceTier(baseline),
			attribution: computeActiveAttribution(),
			strict: strictMode,
			paused: false,
			provider: effModel.provider,
			modelId: effModel.id,
			...(currentSessionId ? { sessionId: currentSessionId } : {}),
			verification,
			...(verification !== "idle" && observed ? { servedTier: observed } : {}),
			...(verification === "slipped" ? { slipCause: mapSlipCauseToWire(slipCause) } : {}),
			...(getExpectedMultiplier(activeGear, config) !== undefined
				? { expectedMultiplier: getExpectedMultiplier(activeGear, config) }
				: {}),
			timestamp: nowFn(),
		};
		pi.events?.emit(SERVICE_TIER_STATE_EVENT, payload);
	}

	function updateUi(ctx: ExtensionContext): void {
		const badge = formatTelegraphBadge(activeGear, lastServedTier, {
			strict: strictMode,
			retrying: isRetryingVisible(),
			aliasedDeployment: activeAliasedDeployment,
			slipCause,
			...(modelGear ? { autoReason: modelReason ?? "auto" } : {}),
			...(autoSlowActive ? { autoSlow: true } : {}),
		});
		publishFancyFooterWidget(badge);
		if (!ctx.hasUI) return;
		ctx.ui.setStatus("pi-gear", badge);
	}

	function syncModelContext(ctx: ExtensionContext): void {
		const maybeCwd = (ctx as { cwd?: string }).cwd;
		if (maybeCwd) currentCwd = maybeCwd;
		batchService.setContext(ctx);
		const m = ctx.model;
		const reg = (ctx as { modelRegistry?: { isUsingOAuth?: (model: unknown) => boolean } }).modelRegistry;
		const isOAuth = Boolean(
			m &&
				((typeof reg?.isUsingOAuth === "function" && reg.isUsingOAuth(m) === true) ||
					m.provider === "openai-codex"),
		);
		currentModel = m
			? {
					provider: m.provider,
					id: m.id,
					api: m.api,
					baseUrl: m.baseUrl,
					isUsingOAuth: isOAuth,
					cost: m.cost,
				}
			: {};
		const sid = (ctx.sessionManager as { getSessionId?: () => string } | undefined)?.getSessionId?.();
		if (sid) currentSessionId = sid;
	}

	// Register RFC-0001 pi.events + pi-fancy-footer + pi-agents listeners at load time (zero deps)
	const stopFancyFooterReady = pi.events?.on(FANCY_FOOTER_READY_EVENT, (msg) => {
		if (!msg || typeof msg !== "object" || (msg as Record<string, unknown>).protocol !== FANCY_FOOTER_PROTOCOL) return;
		const badge = formatTelegraphBadge(activeGear, lastServedTier, {
			strict: strictMode,
			retrying: isRetryingVisible(),
			aliasedDeployment: activeAliasedDeployment,
			slipCause,
			...(modelGear ? { autoReason: modelReason ?? "auto" } : {}),
			...(autoSlowActive ? { autoSlow: true } : {}),
		});
		publishFancyFooterWidget(badge);
	});

	const stopTierQuery = pi.events?.on(SERVICE_TIER_QUERY_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const q = msg as Partial<PiServiceTierQueryEvent>;
		if (q.protocol !== 1) return;
		if (Array.isArray(q.protocols) && !q.protocols.includes(1)) return;
		if (q.sessionId && currentSessionId && q.sessionId !== currentSessionId) return;
		const caller = q.source ?? q.requester;
		if (!caller) return;
		emitServiceTierState();
	});

	const stopPeerTierState = pi.events?.on(SERVICE_TIER_STATE_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const evt = msg as Partial<PiServiceTierStateEvent>;
		if (evt.protocol !== 1 || !evt.source || evt.source === "pi-gear" || !evt.requestedTier) return;
		if (evt.sessionId && currentSessionId && evt.sessionId !== currentSessionId) return;
		const targetKey = evt.sessionId ?? sessionScopeKey();
		let map = peerActiveTiersBySession.get(targetKey);
		if (!map) {
			map = new Map<string, PiServiceTierStateEvent>();
			peerActiveTiersBySession.set(targetKey, map);
		}
		map.set(evt.source, evt as PiServiceTierStateEvent);
	});

	const stopBearingsTurn = pi.events?.on(BEARINGS_TURN_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const evt = msg as {
			protocol?: number;
			source?: string;
			sessionId?: string;
			triggerSource?: string;
			humanIdleMs?: number | null;
		};
		if (evt.protocol !== 1 || evt.source !== "pi-bearings") return;
		if (evt.sessionId && currentSessionId && evt.sessionId !== currentSessionId) return;
		bearingsActive = true;
		if (typeof evt.triggerSource === "string") {
			bearingsTriggerSource = evt.triggerSource;
			currentTriggerSource =
				evt.triggerSource === "human_interactive" ? "human_interactive" : "background_continuation";
		}
		if (evt.humanIdleMs === null || typeof evt.humanIdleMs === "number") {
			bearingsHumanIdleMs = evt.humanIdleMs;
		}
	});

	pi.events?.on("pi-agents:hooks:discover", (request) => {
		if (!request || typeof request !== "object") return;
		const req = request as { protocol?: number; register?: (hooks: unknown) => void };
		if (req.protocol !== 1 || typeof req.register !== "function") return;
		req.register({
			namespace: "pi-gear",
			onAgentCreate(agentCtx: { parent: { branch: readonly unknown[] } }) {
				const config = readEffectiveConfig();
				const autoCfg = resolveAutonomousConfig(config);
				const parentState = extractBranchGearState(agentCtx.parent.branch);
				const parentHuman = parentState?.humanGear ?? parentState?.gear ?? humanGear;
				const parentActive = parentState?.gear ?? activeGear;
				let childGear: GearMode;
				if (autoCfg.subAgentGearInheritance === "inherit") {
					childGear = parentActive;
				} else if (autoCfg.subAgentGearInheritance === "autoTarget") {
					childGear = autoCfg.autoGearSpeedTarget;
				} else {
					// "baseline": prevents parent emergency upshifts from cascading to spawned workers
					childGear = computeEffectiveBaseline(autoCfg, parentHuman);
				}
				return {
					version: 1,
					gear: childGear,
					strict: parentState?.strict ?? strictMode,
					autoRetry: parentState?.autoRetry ?? autoRetryMode,
				};
			},
			onAgentRequest(
				agentCtx: { state: unknown; model?: ModelRef },
				payload: unknown,
			) {
				if (!agentCtx.state || typeof agentCtx.state !== "object") return undefined;
				const st = agentCtx.state as { version?: number; gear?: GearMode; strict?: boolean };
				if (st.version !== 1 || !st.gear || !VALID_GEARS.has(st.gear)) return undefined;
				if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
				const config = readEffectiveConfig();
				return applyGearPayloadPatch(
					payload as Record<string, unknown>,
					st.gear,
					agentCtx.model?.provider,
					agentCtx.model?.id,
					{
						strict: st.strict,
						api: agentCtx.model?.api,
						baseUrl: agentCtx.model?.baseUrl,
						config,
					},
				);
			},
		});
	});

	publishFancyFooterWidget(undefined);

	function isSlowSupportedForCurrentModel(config: GearConfigFile): boolean {
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		if (surface === "openrouter" && currentModel.id) {
			const cached = readGearCache(cachePath).models[currentModel.id]?.endpoints;
			if (cached && cached.length > 0) {
				return getTierEndpointTags("slow", cached).length > 0;
			}
			return false;
		}
		const check = assessStaticGearCapability("slow", currentModel.provider, currentModel.id, {
			api: currentModel.api,
			baseUrl: currentModel.baseUrl,
			config,
			isUsingOAuth: currentModel.isUsingOAuth,
			cachePath,
		});
		return check.support === "supported";
	}

	function evaluateAndApplyAutoSlowWindow(ctx: ExtensionContext): void {
		const config = readEffectiveConfig();
		if (!config.autoSlowWindow) return;
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		const branchEncrypted =
			surface === "openrouter" &&
			unlockWatermark === undefined &&
			!unlockPending &&
			hasBranchEncryptedReasoning(ctx.sessionManager.getBranch());
		const decision = evaluateAutoSlowSchedule({
			windowStr: config.autoSlowWindow,
			now: new Date(nowFn()),
			activeGear,
			humanManualOverride,
			autoSlowActive,
			modelGear,
			slowSupported: isSlowSupportedForCurrentModel(config),
			hasEncryptedBranchPin: branchEncrypted,
		});
		if (decision.action === "engage_auto_slow") {
			activeGear = "slow";
			autoSlowActive = true;
			lastServedTier = undefined;
			slipCause = "busy";
			persistGearState();
			updateUi(ctx);
			emitServiceTierState();
			if (ctx.hasUI) {
				ctx.ui.notify(`☾ autoSlowWindow (${decision.window}) active — shifted to ☾ gear:auto-slow (-50%).`, "info");
			}
		} else if (decision.action === "restore_normal") {
			activeGear = "normal";
			strictMode = false;
			autoSlowActive = false;
			lastServedTier = undefined;
			slipCause = "busy";
			persistGearState();
			updateUi(ctx);
			emitServiceTierState("idle");
			if (ctx.hasUI) {
				ctx.ui.notify(`● autoSlowWindow (${decision.window}) ended — restored gear:normal (1×).`, "info");
			}
		}
	}

	function restoreBranchGear(ctx: ExtensionContext): void {
		syncModelContext(ctx);
		const config = readEffectiveConfig();
		const autoCfg = resolveAutonomousConfig(config);
		const flagRaw = pi.getFlag("gear");
		const fromFlag = typeof flagRaw === "string" ? parseGearMode(flagRaw) : undefined;
		const envRaw = process.env.PI_GEAR;
		const fromEnv = typeof envRaw === "string" ? parseGearMode(envRaw) : undefined;
		const strictFlag = pi.getFlag("strict") === true;
		const autoRetryFlag = pi.getFlag("auto-retry") === true;

		const restored = extractBranchGearState(ctx.sessionManager.getBranch());
		const candidateGear = restored?.gear ?? fromFlag ?? fromEnv ?? autoCfg.gearSpeedBaseline;
		const sawAsyncAttempt = candidateGear === "async";

		activeGear = sawAsyncAttempt ? "normal" : candidateGear;
		strictMode = activeGear === "normal" ? false : (restored?.strict ?? strictFlag);
		autoRetryMode = restored?.autoRetry ?? autoRetryFlag;
		unlockPending = restored?.unlockPending ?? false;
		unlockWatermark = restored?.unlockWatermark;
		humanGear = restored?.humanGear ?? (restored?.modelGear ? autoCfg.gearSpeedBaseline : activeGear);
		humanSetAt = restored?.humanSetAt;
		humanManualOverride = restored?.humanManualOverride ?? Boolean(restored?.gear && !restored?.autoSlowActive && !restored?.modelGear);
		modelGear = restored?.modelGear;
		modelSetAt = restored?.modelSetAt;
		modelReason = restored?.modelReason;
		autoSlowActive = Boolean(restored?.autoSlowActive);
		autonomousUpShiftSpendUsd = restored?.autonomousUpShiftSpendUsd ?? 0;
		modelDownShiftSavedUsd = restored?.modelDownShiftSavedUsd ?? 0;
		turnsSinceHumanShift = 0;
		turnsSinceLastModelShift = 999;
		turnsSinceLastReminder = 999;
		retryArmed = false;
		lastServedTier = undefined;
		activeAliasedDeployment = undefined;
		lastOrderedSwitchable = undefined;
		inAgentTurn = false;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
		turnHasOutboundEncryptedPin = false;
		shownSpilloverToast = false;
		shownDriftToast = false;
		shownZdrPassiveNotice = false;
		shownConflictSessions.delete(sessionScopeKey());

		if (sawAsyncAttempt) {
			if (ctx.hasUI) ctx.ui.notify(ASYNC_TEACHING_BRIDGE, "info");
			else console.log(ASYNC_TEACHING_BRIDGE);
		}

		if (activeGear !== "normal") {
			const staticCheck = assessStaticGearCapability(activeGear, currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				isUsingOAuth: currentModel.isUsingOAuth,
				cachePath,
			});
			if (staticCheck.support === "unsupported") {
				const code = logGearIncident(
					{
						kind: "unsupported_gear",
						provider: currentModel.provider ?? "?",
						surface: staticCheck.surface,
						modelId: currentModel.id ?? "?",
						requestedGear: activeGear,
						strict: strictMode,
						detail: staticCheck.reason,
					},
					errorsPath,
				);
				if (staticCheck.reason.includes("fp4")) {
					pi.events?.emit("pi-gear:privacy-observation", {
						protocol: 1,
						kind: "fp4_filtered",
						modelId: currentModel.id ?? "?",
						incidentCode: code,
						timestamp: nowFn(),
					} satisfies PiGearPrivacyObservationEvent);
				}
				const refusedGear = activeGear;
				activeGear = "normal";
				strictMode = false;
				humanGear = "normal";
				modelGear = undefined;
				modelReason = undefined;
				autoSlowActive = false;
				if (restored?.gear && restored.gear !== "normal") {
					persistGearState();
				}
				const refusedMsg = formatUnsupportedGearMessage(
					currentModel.provider,
					currentModel.id,
					refusedGear,
					activeGear,
					staticCheck,
					code,
				);
				if (ctx.hasUI) ctx.ui.notify(refusedMsg, "warning");
				else console.log(refusedMsg);
			} else {
				activeAliasedDeployment = staticCheck.aliasedDeployment;
			}
		}
		evaluateAndApplyAutoSlowWindow(ctx);
		updateUi(ctx);
		emitServiceTierState();
	}

	async function shiftGear(
		next: GearMode,
		nextStrict: boolean,
		ctx: ExtensionContext,
		unlockRequested = false,
	): Promise<void> {
		if (next === "async") {
			if (ctx.hasUI) ctx.ui.notify(ASYNC_TEACHING_BRIDGE, "info");
			else console.log(ASYNC_TEACHING_BRIDGE);
			return;
		}
		syncModelContext(ctx);
		const config = readEffectiveConfig();
		const prevSurface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		const prevPolicy = findSurfaceGearPolicy(prevSurface, activeGear);

		let nextAlias: string | undefined;
		let nextPool: string | undefined;

		if (next !== "normal") {
			const assessment = await resolveGearCapability(next, currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				cachePath,
				isUsingOAuth: currentModel.isUsingOAuth,
			});
			if (assessment.support === "unsupported") {
				const code = logGearIncident(
					{
						kind: "unsupported_gear",
						provider: currentModel.provider ?? "?",
						surface: assessment.surface,
						modelId: currentModel.id ?? "?",
						requestedGear: next,
						strict: nextStrict,
						detail: assessment.reason,
					},
					errorsPath,
				);
				if (assessment.reason.includes("fp4")) {
					pi.events?.emit("pi-gear:privacy-observation", {
						protocol: 1,
						kind: "fp4_filtered",
						modelId: currentModel.id ?? "?",
						incidentCode: code,
						timestamp: Date.now(),
					} satisfies PiGearPrivacyObservationEvent);
				}
				const refusedMsg = formatUnsupportedGearMessage(
					currentModel.provider,
					currentModel.id,
					next,
					activeGear,
					assessment,
					code,
				);
				if (ctx.hasUI) ctx.ui.notify(refusedMsg, "warning");
				else console.log(refusedMsg);
				return;
			}
			nextAlias = assessment.aliasedDeployment;
			nextPool = assessment.cachePool;
		} else {
			nextPool = findSurfaceGearPolicy(prevSurface, "normal")?.cachePool;
		}

		// Layer 2 cache-pool shift telemetry + ADR-0004 cost warning
		if (next !== activeGear && prevPolicy?.cachePool !== nextPool) {
			const usage = ctx.hasUI ? ctx.getContextUsage?.() : undefined;
			const estCost = estimateCacheRebuildCostUsd(usage?.tokens, currentModel.cost);
			pi.events?.emit("pi-gear:cache-pool-shift", {
				protocol: 1,
				fromPool: prevPolicy?.cachePool ?? "default",
				toPool: nextPool ?? "default",
				contextTokens: usage?.tokens ?? 0,
				...(estCost !== undefined ? { estimatedRebuildUsd: estCost } : {}),
				timestamp: Date.now(),
			} satisfies PiGearCachePoolShiftEvent);
			if (!config.quietCacheNotice && ctx.hasUI) {
				const minUsd = config.cacheWarningMinUsd ?? DEFAULT_CACHE_WARNING_MIN_USD;
				if (estCost !== undefined && estCost >= minUsd) {
					ctx.ui.notify(
						`Note: Shifting ${activeGear} → ${next} crosses prompt-cache pools (${prevPolicy?.cachePool ?? "default"} → ${nextPool ?? "default"}). Next turn rebuilds ~${Math.round((usage?.tokens ?? 0) / 1000)}k tokens (~$${estCost.toFixed(2)}) before locking in the new tier rate.`,
						"info",
					);
				}
			}
		}

		activeGear = next;
		strictMode = next === "normal" ? false : nextStrict;
		activeAliasedDeployment = nextAlias;
		// Human shift updates human baseline state and clears transitory model override
		humanGear = next;
		humanSetAt = nowFn();
		humanManualOverride = true;
		lastHumanInteractionAt = humanSetAt;
		modelGear = undefined;
		modelSetAt = undefined;
		modelReason = undefined;
		autoSlowActive = false;
		turnsSinceHumanShift = 0;
		if (unlockRequested) {
			unlockPending = true;
			autoUnlockRearmCount = 0;
			pi.events?.emit("pi-gear:unlock", {
				protocol: 1,
				phase: "armed",
				timestamp: nowFn(),
			} satisfies PiGearUnlockEvent);
		}
		retryArmed = false;
		lastServedTier = undefined;
		slipCause = "busy";
		shownSpilloverToast = false;
		persistGearState();
		updateUi(ctx);
		emitServiceTierState();
		if (ctx.hasUI) {
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const label =
				next === "normal"
					? surface === "openrouter"
						? "● gear:normal (standard tier; fp4 banned on OpenRouter)"
						: "● gear:normal (standard tier)"
					: (formatTelegraphBadge(next, undefined, {
							strict: strictMode,
							aliasedDeployment: activeAliasedDeployment,
						}) ?? next);
			ctx.ui.notify(label, "info");
			if (unlockRequested) {
				ctx.ui.notify(
					"Unlock armed: pre-unlock outbound encrypted reasoning will be omitted on the next turn so this session can migrate across endpoints (your saved session log stays intact; expect a one-turn cache rebuild).",
					"info",
				);
			}
			// RFC-0001 §4.2: warn once per session if a peer controller also has a non-standard tier active
			const scopeKey = sessionScopeKey();
			if (activeGear !== "normal" && !shownConflictSessions.has(scopeKey)) {
				for (const peer of getSessionPeers().values()) {
					if (peer.requestedTier !== "standard" && !peer.paused) {
						shownConflictSessions.add(scopeKey);
						ctx.ui.notify(
							`⚠︎ Controller overlap: "${peer.source}" also has "${peer.requestedTier}" active alongside pi-gear gear:${activeGear}.`,
							"warning",
						);
						break;
					}
				}
			}
		}
	}

	function handleServedTierObservation(tier: string, ctx: ExtensionContext): void {
		if (activeGear === "normal") return;
		const changed = tier !== lastServedTier;
		lastServedTier = tier;
		if (inAgentTurn) {
			currentTurnServedTier = tier;
		}
		const effModel = getEffectivePhysicalModel();
		const surface = resolveSurfaceId(effModel.provider, effModel.api, effModel.baseUrl);
		const policy = findSurfaceGearPolicy(surface, activeGear);
		const outcome = classifyServedTier(activeGear, tier, policy);

		if (outcome === "slipped") {
			const cache = surface === "openrouter" ? readGearCache(cachePath) : undefined;
			const cachedEps = effModel.id && cache ? cache.models[effModel.id]?.endpoints : undefined;
			const zdrTags = effModel.id && cache?.zdr ? (cache.zdr.tagsByModel[effModel.id] ?? []) : undefined;
			const branchHasEncrypted =
				turnHasOutboundEncryptedPin ||
				(unlockWatermark === undefined && !unlockPending && hasBranchEncryptedReasoning(ctx.sessionManager.getBranch()));
			slipCause =
				surface === "openrouter"
					? classifyOpenRouterSlipCause(
							activeGear,
							cachedEps,
							zdrTags,
							branchHasEncrypted,
							currentTurnObservedProvider,
						)
					: "busy";
			if (inAgentTurn) {
				currentTurnSlipCause = mapSlipCauseToWire(slipCause);
			}

			// ADR-0011 Iteration 4 + Issue #1 (5VDLT6HH): if a turn AFTER unlockWatermark bound still
			// slips as pinned, log unlock_pin_persisted and — when residual encrypted blobs remain at
			// idx >= unlockWatermark (stale pre-v0.8.0 watermark or single-turn Vertex spillover) —
			// auto-re-arm unlockPending (max 2x/session) so the next turn advances watermark cleanly.
			if (slipCause === "pinned" && unlockWatermark !== undefined) {
				const shouldAutoRearm = turnHasOutboundEncryptedPin && autoUnlockRearmCount < 2;
				if (shouldAutoRearm) {
					autoUnlockRearmCount += 1;
					unlockPending = true;
					persistGearState();
				}
				const persistKey = `unlock-pin-persisted:${currentModel.id ?? "?"}:${unlockWatermark}`;
				if (!loggedSilentDriftKeys.has(persistKey)) {
					loggedSilentDriftKeys.add(persistKey);
					const persistCode = logGearIncident(
						{
							kind: "unlock_pin_persisted",
							provider: currentModel.provider ?? "openrouter",
							surface,
							modelId: currentModel.id ?? "?",
							requestedGear: activeGear,
							servedTier: tier,
							strict: strictMode,
							detail: `Post-unlock turn still slipped as pinned (unlockWatermark=${unlockWatermark}, outboundMessages=${lastOutboundMessageCount ?? "?"}, residualPin=${turnHasOutboundEncryptedPin}, strippedMessages=${lastUnlockStrippedMessages ?? 0}, observedProvider=${currentTurnObservedProvider ?? "unknown"}, servedTier=${tier}${shouldAutoRearm ? ", autoRearmedUnlock=true" : ""}).`,
							...(lastSafeResponseHeaders ? { safeResponseHeaders: lastSafeResponseHeaders } : {}),
						},
						errorsPath,
					);
					if (ctx.hasUI) {
						const rearmNote = shouldAutoRearm
							? " Auto-re-armed unlock for the next turn to advance watermark past residual encrypted blocks."
							: "";
						ctx.ui.notify(
							`⚠︎ Post-unlock turn still slipped as pinned on ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} (watermark=${unlockWatermark}, msgs=${lastOutboundMessageCount ?? "?"}, stripped=${lastUnlockStrippedMessages ?? 0}).${rearmNote} Incident ${persistCode} logged — run /gear report ${persistCode} --open to share diagnostics.`,
							"warning",
						);
					}
				}
			}

			// Shipwright 5 Missed Mode 2: strict ALWAYS overrides spillover
			if (strictMode && changed) {
				const code = logGearIncident(
					{
						kind: "strict_slip",
						provider: currentModel.provider ?? "?",
						surface,
						modelId: currentModel.id ?? "?",
						requestedGear: activeGear,
						servedTier: tier,
						strict: true,
						detail: `Strict gear:${activeGear} received served tier "${tier}"`,
					},
					errorsPath,
				);
				if (ctx.hasUI) {
					ctx.ui.notify(
						`⚠︎ Strict gear:${activeGear} slipped to ${tier} on ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"}. Incident ${code} logged — run /gear report ${code} to file diagnostics.`,
						"warning",
					);
				}
			} else if (!shownSpilloverToast && ctx.hasUI) {
				shownSpilloverToast = true;
				ctx.ui.notify(
					buildSpilloverToastMessage(
						currentModel.provider,
						currentModel.id,
						activeGear,
						tier,
						cachedEps,
						zdrTags,
						slipCause,
						currentTurnObservedProvider,
						surface,
					),
					"info",
				);
			}
		} else if (outcome === "engaged") {
			retryArmed = false;
			slipCause = "busy";
			autoUnlockRearmCount = 0;
			if (inAgentTurn) {
				currentTurnSlipCause = undefined;
			}
		}
		updateUi(ctx);
		// RFC-0001 Rev 3: emit updated pi:service-tier:state immediately during stream/response
		// so consumers settling in message_end / agent_end see engaged|slipped regardless of load order.
		if (outcome === "engaged" || outcome === "slipped") {
			emitServiceTierState(outcome);
		}
	}

	function checkModelVersionDrift(data: unknown, ctx: ExtensionContext): void {
		const observed = extractModelVersion(data);
		if (!observed || !currentModel.id || shownDriftToast) return;
		const expected = activeAliasedDeployment ?? currentModel.id;
		// Catch obvious family/model reroutes (e.g. argon -> carbon) without false alarms on date suffixes
		if (isModelVersionDrift(expected, observed)) {
			shownDriftToast = true;
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const code = logGearIncident(
				{
					kind: "model_drift",
					provider: currentModel.provider ?? "?",
					surface,
					modelId: currentModel.id,
					requestedGear: activeGear,
					strict: strictMode,
					detail: `Expected model matching ${expected}, observed modelVersion "${observed}"`,
				},
				errorsPath,
			);
			pi.events?.emit("pi-gear:privacy-observation", {
				protocol: 1,
				kind: "model_drift",
				modelId: currentModel.id,
				expectedProvider: expected,
				observedProvider: observed,
				incidentCode: code,
				timestamp: Date.now(),
			} satisfies PiGearPrivacyObservationEvent);
			if (ctx.hasUI) {
				ctx.ui.notify(
					`⚠︎ Upstream response reported modelVersion "${observed}" for ${currentModel.id} (incident ${code}).`,
					"warning",
				);
			}
		}
	}

	async function warmOpenRouterCatalogIfNeeded(): Promise<void> {
		const config = readEffectiveConfig();
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		if (
			surface === "openrouter" &&
			currentModel.id &&
			config.preferSwitchableFamily !== false &&
			!config.zdrRequired
		) {
			await resolveGearCapability("slow", currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				cachePath,
			});
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		restoreBranchGear(ctx);
		await warmOpenRouterCatalogIfNeeded();
		evaluateAndApplyAutoSlowWindow(ctx);
		await batchService.onSessionStart(ctx);
		pi.events?.emit(BEARINGS_QUERY_EVENT, {
			protocol: 1,
			requester: "pi-gear",
			...(currentSessionId ? { sessionId: currentSessionId } : {}),
		});
		// Re-emit after catalog warm / schedule eval in case startup readiness changed
		emitServiceTierState();
	});

	pi.on("before_agent_start", async (event, ctx) => {
		syncModelContext(ctx);
		const msgType = (event as { messageType?: string }).messageType;
		if (msgType === "user") {
			currentTriggerSource = "human_interactive";
			lastHumanInteractionAt = nowFn();
		} else if (msgType === "custom") {
			currentTriggerSource = "custom_trigger";
		} else {
			currentTriggerSource = "background_continuation";
		}
		// Check autoSlowWindow pre-turn (especially before Turn 1!)
		evaluateAndApplyAutoSlowWindow(ctx);
		// Check autonomous upshift TTL / budget expiry
		const config = readEffectiveConfig();
		const autoCfg = resolveAutonomousConfig(config);
		const baseline = computeEffectiveBaseline(autoCfg, humanGear);
		const expiry = checkAutonomousUpshiftExpiry({
			cfg: autoCfg,
			modelGear,
			modelSetAt,
			baseline,
			turnsSinceModelShift: turnsSinceLastModelShift,
			autonomousUpShiftSpendUsd,
			modelDownShiftSavedUsd,
			nowMs: nowFn(),
		});
		if (expiry.expired) {
			activeGear = baseline;
			strictMode = false;
			modelGear = undefined;
			modelSetAt = undefined;
			modelReason = undefined;
			lastServedTier = undefined;
			persistGearState();
			updateUi(ctx);
			emitServiceTierState();
			if (ctx.hasUI) {
				ctx.ui.notify(`⚙︎ Autonomous upshift reverted to baseline (${baseline}): ${expiry.reason}.`, "info");
			}
		}
	});

	pi.on("context", async (event, ctx) => {
		syncModelContext(ctx);
		const config = readEffectiveConfig();
		const autoCfg = resolveAutonomousConfig(config);
		if (!autoCfg.enabled || !Array.isArray(event.messages)) return undefined;

		const baseline = computeEffectiveBaseline(autoCfg, humanGear);
		const targetCheck = assessStaticGearCapability(
			autoCfg.autoGearSpeedTarget,
			currentModel.provider,
			currentModel.id,
			{
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				isUsingOAuth: currentModel.isUsingOAuth,
				cachePath,
			},
		);
		let targetSupported = targetCheck.support === "supported";
		const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
		if (surface === "openrouter" && currentModel.id) {
			const cached = readGearCache(cachePath).models[currentModel.id]?.endpoints;
			targetSupported = Boolean(cached && getTierEndpointTags(autoCfg.autoGearSpeedTarget, cached).length > 0);
		}
		const includeHint = shouldEmitAutoDownShiftReminder({
			cfg: autoCfg,
			activeGear,
			humanGear,
			humanSetAt,
			turnsSinceHumanShift,
			targetSupported,
			turnsSinceLastReminder,
			nowMs: nowFn(),
		});
		if (includeHint) {
			turnsSinceLastReminder = 0;
		}
		const effectiveIdleSec =
			bearingsActive && typeof bearingsHumanIdleMs === "number"
				? Math.max(0, bearingsHumanIdleMs / 1000)
				: Math.max(0, (nowFn() - lastHumanInteractionAt) / 1000);
		const verificationState = computeVerificationState(activeGear, lastServedTier, surface);
		const pinnedSlip =
			activeGear !== "normal" && verificationState === "slipped" && slipCause === "pinned"
				? { provider: currentTurnObservedProvider, allowAutonomousUnlock: autoCfg.allowAutonomousUnlock }
				: undefined;
		const branchEncryptedPin =
			!pinnedSlip &&
			activeGear === "normal" &&
			surface === "openrouter" &&
			unlockWatermark === undefined &&
			!unlockPending &&
			hasBranchEncryptedReasoning(ctx.sessionManager.getBranch())
				? { allowAutonomousUnlock: autoCfg.allowAutonomousUnlock }
				: undefined;

		const note = buildTailSituationalNote({
			activeGear,
			baseline,
			attribution: autoSlowActive ? "auto-slow" : modelGear ? "model" : "human",
			modelReason,
			triggerSource: currentTriggerSource,
			humanIdleSeconds: effectiveIdleSec,
			includeAutoDownShiftHint: includeHint,
			autoTarget: autoCfg.autoGearSpeedTarget,
			bearingsActive,
			pinnedSlip,
			branchEncryptedPin,
		});
		const filtered = event.messages.filter(
			(m) => !(m && typeof m === "object" && (m as { customType?: string }).customType === "pi-gear-situational-telemetry"),
		);
		if (!note) {
			return filtered.length === event.messages.length ? undefined : { messages: filtered as typeof event.messages };
		}
		const updated = appendTailTelemetryToMessages(filtered, note);
		if (!updated) return undefined;
		return { messages: updated as typeof event.messages };
	});

	pi.on("session_tree", async (_event, ctx) => {
		restoreBranchGear(ctx);
	});

	pi.on("session_compact", async () => {
		// Compaction replaces encrypted message history with a plain summary; persist cleared
		// watermark immediately so /reload or --resume never resurrects a stale pre-compaction index.
		const hadUnlockState = unlockPending || unlockWatermark !== undefined;
		unlockPending = false;
		unlockWatermark = undefined;
		autoUnlockRearmCount = 0;
		if (hadUnlockState) {
			persistGearState();
		}
	});

	pi.on("session_shutdown", async () => {
		batchService.shutdown();
		stopFancyFooterReady?.();
		stopTierQuery?.();
		stopPeerTierState?.();
		stopBearingsTurn?.();
		const scopeKey = sessionScopeKey();
		peerActiveTiersBySession.delete(scopeKey);
		shownConflictSessions.delete(scopeKey);
		inFlightPhysicalModel = undefined;
		pi.events?.emit(FANCY_FOOTER_WIDGET_EVENT, {
			protocol: FANCY_FOOTER_PROTOCOL,
			type: "remove",
			id: FANCY_FOOTER_WIDGET_ID,
		});
	});

	pi.on("turn_start", async () => {
		inAgentTurn = true;
		inFlightPhysicalModel = undefined;
		turnsSinceHumanShift += 1;
		turnsSinceLastModelShift += 1;
		turnsSinceLastReminder += 1;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
	});

	pi.on("message_start", async (event) => {
		if (event.message?.role === "assistant") {
			inAgentTurn = true;
			currentTurnServedTier = undefined;
			currentTurnSlipCause = undefined;
			currentTurnObservedProvider = undefined;
		}
	});

	pi.on("agent_end", async () => {
		inAgentTurn = false;
		inFlightPhysicalModel = undefined;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
	});

	pi.on("model_select", async (event, ctx) => {
		const reg = (ctx as { modelRegistry?: { isUsingOAuth?: (model: unknown) => boolean } }).modelRegistry;
		const isOAuth = Boolean(
			(typeof reg?.isUsingOAuth === "function" && reg.isUsingOAuth(event.model) === true) ||
				event.model.provider === "openai-codex",
		);
		currentModel = {
			provider: event.model.provider,
			id: event.model.id,
			api: event.model.api,
			baseUrl: event.model.baseUrl,
			isUsingOAuth: isOAuth,
			cost: event.model.cost,
		};
		lastServedTier = undefined;
		activeAliasedDeployment = undefined;
		lastOrderedSwitchable = undefined;
		inAgentTurn = false;
		inFlightPhysicalModel = undefined;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;
		currentTurnObservedProvider = undefined;
		turnHasOutboundEncryptedPin = false;
		retryArmed = false;
		slipCause = "busy";
		shownSpilloverToast = false;
		shownDriftToast = false;
		shownZdrPassiveNotice = false;
		shownConflictSessions.delete(sessionScopeKey());

		if (activeGear !== "normal") {
			const config = readGearConfig(configPath);
			const staticCheck = assessStaticGearCapability(activeGear, currentModel.provider, currentModel.id, {
				api: currentModel.api,
				baseUrl: currentModel.baseUrl,
				config,
				isUsingOAuth: currentModel.isUsingOAuth,
				cachePath,
			});
			if (staticCheck.support === "unsupported") {
				const code = logGearIncident(
					{
						kind: "unsupported_gear",
						provider: currentModel.provider ?? "?",
						surface: staticCheck.surface,
						modelId: currentModel.id ?? "?",
						requestedGear: activeGear,
						strict: strictMode,
						detail: staticCheck.reason,
					},
					errorsPath,
				);
				const refusedGear = activeGear;
				activeGear = "normal";
				strictMode = false;
				pi.appendEntry<GearStateEntry>(CUSTOM_ENTRY_TYPE, {
					gear: "normal",
					strict: false,
					autoRetry: autoRetryMode,
					unlockPending,
					...(unlockWatermark !== undefined ? { unlockWatermark } : {}),
				});
				const refusedMsg = formatUnsupportedGearMessage(
					currentModel.provider,
					currentModel.id,
					refusedGear,
					activeGear,
					staticCheck,
					code,
				);
				if (ctx.hasUI) ctx.ui.notify(refusedMsg, "warning");
				else console.log(refusedMsg);
			} else {
				activeAliasedDeployment = staticCheck.aliasedDeployment;
			}
		}
		await warmOpenRouterCatalogIfNeeded();
		updateUi(ctx);
		emitServiceTierState();
	});

	pi.on("before_provider_request", (event, ctx) => {
		syncModelContext(ctx);
		if (inAgentTurn) {
			currentTurnServedTier = undefined;
			currentTurnSlipCause = undefined;
			currentTurnObservedProvider = undefined;
		}
		turnHasOutboundEncryptedPin = false;
		if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
			return undefined;
		}
		const payloadObj = event.payload as Record<string, unknown>;
		const config = readEffectiveConfig();

		// RFC-0001 Rev 6 / Pi v1.10.0 pi-virtual proof: resolve routed physical model from payload.model
		// when ctx.model.api === "pi-virtual" so capability checks and stream matching use the physical model.
		let effModel: ModelRef = currentModel;
		if (currentModel.api === "pi-virtual" && typeof payloadObj.model === "string" && payloadObj.model.trim()) {
			const routedId = payloadObj.model.trim();
			const reg = (ctx as {
				modelRegistry?: {
					getAll?: () => Array<{ provider?: string; id?: string; api?: string; baseUrl?: string; cost?: ModelRef["cost"] }>;
					isUsingOAuth?: (model: unknown) => boolean;
				};
			}).modelRegistry;
			const matched = reg?.getAll?.().find((m) => m.id === routedId && m.api !== "pi-virtual");
			if (matched) {
				const isOAuth = Boolean(
					(typeof reg?.isUsingOAuth === "function" && reg.isUsingOAuth(matched) === true) ||
						matched.provider === "openai-codex",
				);
				effModel = {
					provider: matched.provider,
					id: matched.id,
					api: matched.api,
					baseUrl: matched.baseUrl,
					isUsingOAuth: isOAuth,
					cost: matched.cost ?? currentModel.cost,
				};
			} else {
				effModel = { ...currentModel, id: routedId, api: undefined };
			}
			if (inAgentTurn) {
				inFlightPhysicalModel = effModel;
			}
		} else if (inAgentTurn) {
			inFlightPhysicalModel = undefined;
		}

		const surface = resolveSurfaceId(effModel.provider, effModel.api, effModel.baseUrl);
		// RFC-0001 §4.1 Payload-as-truth peer-yield: treat both session-scoped state events AND
		// an already-injected non-default payload tier on this turn as immediate peer-controller evidence.
		const yieldNormalPin = activeGear === "normal" && (hasActivePeerController() || hasPayloadPeerTier(payloadObj));

		// RFC-0001 §4.2 / ADR-0006 two-controller conflict detection on payload.service_tier / payload.speed
		const conflictScopeKey = sessionScopeKey();
		if (activeGear !== "normal" && !shownConflictSessions.has(conflictScopeKey) && ctx.hasUI) {
			const preSet = payloadObj.service_tier ?? payloadObj.speed;
			if (typeof preSet === "string" && preSet) {
				const intendedPatch = buildPayloadPatch(activeGear, effModel.provider, effModel.id, {
					api: effModel.api,
					baseUrl: effModel.baseUrl,
					config,
				});
				const intended = String(intendedPatch?.service_tier ?? intendedPatch?.speed ?? "");
				if (intended && preSet.toLowerCase() !== intended.toLowerCase()) {
					shownConflictSessions.add(conflictScopeKey);
					ctx.ui.notify(
						`⚠︎ Another extension already set "${preSet}" on this request before pi-gear gear:${activeGear} (intended "${intended}"). Disable one tier controller to avoid conflicting shifts.`,
						"warning",
					);
				}
			}
		}

		let tierEndpointTags: string[] | undefined;
		let preferTierOrderTags: string[] | undefined;
		let switchablePref: SwitchableProviderPreference | undefined;
		let targetMaxCompletionTokens: number | null | undefined;
		lastOrderedSwitchable = undefined;

		if (surface === "openrouter" && effModel.id) {
			const cache = readGearCache(cachePath);
			const cachedEps = cache.models[effModel.id]?.endpoints;
			const zdrTags = cache.zdr?.tagsByModel[effModel.id];

			if (cachedEps) {
				// ADR-0011 Iteration 2 (Gleaner 5 silent-drift capture): log banned FP4 endpoints and
				// mixed-quantization unverified tiered endpoints once per session so drift is visible proactively.
				const hasDeclaredQuant = cachedEps.some((ep) => getEndpointQuantizationStatus(ep) === "verified");
				for (const ep of cachedEps) {
					const qStatus = getEndpointQuantizationStatus(ep);
					const tag = ep.tag ?? "?";
					const effId = effModel.id ?? currentModel.id ?? "?";
					if (qStatus === "banned-fp4") {
						const fp4Key = `fp4:${effId}:${tag}`;
						if (!loggedSilentDriftKeys.has(fp4Key)) {
							loggedSilentDriftKeys.add(fp4Key);
							const fp4Code = logGearIncident(
								{
									kind: "fp4_endpoint_detected",
									provider: effModel.provider ?? "openrouter",
									surface,
									modelId: effId,
									requestedGear: activeGear,
									strict: strictMode,
									detail: `Detected banned 4-bit endpoint ${tag} (quantization=${ep.quantization ?? "fp4"}, tier=${ep.service_tier ?? "standard"}); blocked by BAN FP4.`,
								},
								errorsPath,
							);
							pi.events?.emit("pi-gear:privacy-observation", {
								protocol: 1,
								kind: "fp4_filtered",
								modelId: effId,
								observedProvider: tag,
								incidentCode: fp4Code,
								timestamp: nowFn(),
							} satisfies PiGearPrivacyObservationEvent);
						}
					} else if (hasDeclaredQuant && Boolean(ep.service_tier) && qStatus === "unverified") {
						const unvKey = `unverified-q:${effId}:${tag}`;
						if (!loggedSilentDriftKeys.has(unvKey)) {
							loggedSilentDriftKeys.add(unvKey);
							logGearIncident(
								{
									kind: "unverified_quantization_tiered",
									provider: effModel.provider ?? "openrouter",
									surface,
									modelId: effId,
									requestedGear: activeGear,
									strict: strictMode,
									detail: `Open-weight tiered endpoint ${tag} (tier=${ep.service_tier}) reports unverified quantization while peer endpoints declare explicit precision.`,
								},
								errorsPath,
							);
						}
					}
				}

				if (strictMode && activeGear !== "normal") {
					const tags = getTierEndpointTags(activeGear, cachedEps);
					if (tags.length > 0) {
						tierEndpointTags = tags;
						targetMaxCompletionTokens = getTargetEndpointMaxCompletionTokens(cachedEps, tags);
					}
				} else if (activeGear !== "normal") {
					const tags = getTierEndpointTags(activeGear, cachedEps);
					if (tags.length > 0) {
						preferTierOrderTags = tags;
					}
				} else if (
					activeGear === "normal" &&
					!yieldNormalPin &&
					config.preferSwitchableFamily !== false &&
					!config.zdrRequired
				) {
					switchablePref = findSwitchableProviderPreference(cachedEps, zdrTags, config.zdrRequired);
					if (switchablePref) {
						lastOrderedSwitchable = switchablePref;
						lastSwitchableStandardTag = switchablePref.standardTag;
						targetMaxCompletionTokens = switchablePref.maxCompletionTokens;

						// ADR-0011 Iteration 4 (Pinion 4 coordination): guard against future Turn-1 Vertex
						// regressions where switchablePref lacks flex despite another non-ZDR flex endpoint existing.
						const anyNonFp4Flex = cachedEps.some(
							(ep) => !isBannedQuantizationEndpoint(ep) && ep.service_tier?.toLowerCase() === "flex",
						);
						const chosenPrefixHasFlex = cachedEps.some(
							(ep) =>
								!isBannedQuantizationEndpoint(ep) &&
								ep.service_tier?.toLowerCase() === "flex" &&
								ep.tag?.split("/")[0]?.toLowerCase() === switchablePref!.prefix,
						);
						if (anyNonFp4Flex && !chosenPrefixHasFlex) {
							const effId = effModel.id ?? currentModel.id ?? "?";
							const missKey = `switchable-miss:${effId}:${switchablePref.standardTag}`;
							if (!loggedSilentDriftKeys.has(missKey)) {
								loggedSilentDriftKeys.add(missKey);
								logGearIncident(
									{
										kind: "switchable_pref_missed",
										provider: effModel.provider ?? "openrouter",
										surface,
										modelId: effId,
										requestedGear: activeGear,
										strict: false,
										detail: `Turn-1 switchablePref selected "${switchablePref.standardTag}" (no flex) while flex-capable non-FP4 endpoints exist in cache.`,
									},
									errorsPath,
								);
							}
						}
					}
				}
			}
		}

		// Guard against stale/out-of-bounds watermark after compaction, /tree rewind, or context shrink:
		// an array index strictly greater than messages.length would strip 100% of current live turns!
		if (
			unlockWatermark !== undefined &&
			Array.isArray(payloadObj.messages) &&
			unlockWatermark > payloadObj.messages.length
		) {
			unlockWatermark = undefined;
			persistGearState();
		}

		// Resolve watermark on the first outbound turn after /gear unlock (Fathom fix: bind exact message
		// length at unlock time so mid-tool-loop Vertex messages before unlock are also stripped).
		let justBoundWatermark = false;
		if (unlockPending && Array.isArray(payloadObj.messages)) {
			unlockWatermark = payloadObj.messages.length;
			unlockPending = false;
			justBoundWatermark = true;
			persistGearState();
		}

		const stripWatermark =
			unlockWatermark ??
			(config.allowCrossEndpointMigrate && activeGear !== "normal" && Array.isArray(payloadObj.messages)
				? payloadObj.messages.length
				: undefined);

		const detailed = applyGearPayloadPatchDetailed(
			payloadObj,
			activeGear,
			effModel.provider,
			effModel.id,
			{
				strict: strictMode,
				api: effModel.api,
				baseUrl: effModel.baseUrl,
				config,
				isUsingOAuth: effModel.isUsingOAuth,
				cachePath,
				tierEndpointTags,
				preferTierOrderTags: justBoundWatermark || unlockWatermark !== undefined ? preferTierOrderTags : undefined,
				switchablePref,
				targetMaxCompletionTokens,
				stripReasoningBeforeIndex: stripWatermark,
				yieldNormalPin,
			},
		);

		if (justBoundWatermark || detailed.strippedMessages > 0) {
			lastUnlockStrippedMessages = detailed.strippedMessages;
		}

		if (justBoundWatermark && unlockWatermark !== undefined) {
			pi.events?.emit("pi-gear:unlock", {
				protocol: 1,
				phase: "bound",
				watermarkIndex: unlockWatermark,
				strippedMessages: detailed.strippedMessages,
				timestamp: Date.now(),
			} satisfies PiGearUnlockEvent);
		}

		const outboundMessages = detailed.payload?.messages ?? payloadObj.messages;
		lastOutboundMessageCount = Array.isArray(outboundMessages) ? outboundMessages.length : undefined;
		turnHasOutboundEncryptedPin = hasOutboundEncryptedReasoning(outboundMessages);

		return detailed.payload;
	});

	pi.on("before_provider_headers", (event, ctx) => {
		syncModelContext(ctx);
		const config = readEffectiveConfig();
		const effModel = getEffectivePhysicalModel();
		const hdrs = buildHeaderPatch(activeGear, effModel.provider, effModel.id, {
			api: effModel.api,
			baseUrl: effModel.baseUrl,
			config,
		});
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
		lastSafeResponseHeaders = extractSafeDiagnosticHeaders(event.headers);
		const geminiTier =
			event.headers["x-gemini-service-tier"] ?? event.headers["x-vertex-ai-llm-shared-request-type"];
		if (geminiTier && activeGear !== "normal") {
			handleServedTierObservation(geminiTier.toLowerCase(), ctx);
		}
	});

	pi.on("provider_stream_event", (event, ctx) => {
		// RFC-0001 Rev 6 Rule 2: compare against routed physical model (supports pi-virtual) and ignore sidecar calls
		const evModel = (event as { model?: string }).model;
		const expectedModelId = inFlightPhysicalModel?.id ?? currentModel.id;
		if (evModel && expectedModelId && evModel !== expectedModelId) return;

		checkModelVersionDrift(event.data, ctx);
		// ADR-0005 Carbon Catch C: passive chunk.provider observation
		const observedProvider = extractStreamProvider(event.data);
		if (observedProvider) {
			currentTurnObservedProvider = observedProvider;
		}
		if (
			activeGear === "normal" &&
			observedProvider &&
			lastOrderedSwitchable?.providerName &&
			observedProvider.toLowerCase() !== lastOrderedSwitchable.providerName.toLowerCase() &&
			!shownZdrPassiveNotice
		) {
			shownZdrPassiveNotice = true;
			pi.events?.emit("pi-gear:privacy-observation", {
				protocol: 1,
				kind: "zdr_passive_fallback",
				modelId: currentModel.id ?? "?",
				expectedProvider: lastOrderedSwitchable.providerName,
				observedProvider,
				timestamp: Date.now(),
			} satisfies PiGearPrivacyObservationEvent);
			if (ctx.hasUI) {
				const config = readEffectiveConfig();
				if (!config.quietNotices && !config.quietZdrNotice) {
					const vendorZdrToggle = inferVendorZdrToggleLabel(currentModel.id);
					ctx.ui.notify(
						`Note: Served by ${observedProvider} [ZDR] instead of switchable ${lastOrderedSwitchable.providerName} [non-ZDR] — usually your ${vendorZdrToggle} privacy setting, or a temporary fallback. This session stays on ${observedProvider} unless you unlock: /gear slow unlock. Silence this notice: quietZdrNotice: true in ~/.pi/agent/gear.json.`,
						"info",
					);
				}
			}
		}
		if (activeGear === "normal") return;
		const tier = extractServedTier(event.data);
		if (tier && (tier !== lastServedTier || (inAgentTurn && tier !== currentTurnServedTier))) {
			handleServedTierObservation(tier, ctx);
		}
	});

	pi.on("message_end", (event, ctx) => {
		if (event.message.role !== "assistant") return undefined;
		const assistantMsg = event.message as {
			stopReason?: string;
			errorMessage?: string;
			responseId?: string;
			timestamp?: number;
			usage?: {
				cost?: {
					input?: number;
					output?: number;
					cacheRead?: number;
					cacheWrite?: number;
					total?: number;
					totalFromProvider?: boolean;
				};
			};
		};

		const turnTier = inAgentTurn ? currentTurnServedTier : undefined;
		const turnSlipCause = inAgentTurn ? currentTurnSlipCause : undefined;
		const turnPhysicalModel = inAgentTurn ? inFlightPhysicalModel : undefined;
		const effModel = turnPhysicalModel ?? currentModel;
		inAgentTurn = false;
		inFlightPhysicalModel = undefined;
		currentTurnServedTier = undefined;
		currentTurnSlipCause = undefined;

		if (assistantMsg.stopReason === "error" && assistantMsg.errorMessage) {
			if (activeGear === "normal") return undefined;
			const surface = resolveSurfaceId(effModel.provider, effModel.api, effModel.baseUrl);
			if (isUnsupportedServiceTierError(assistantMsg.errorMessage)) {
				const failedGear = activeGear;
				recordRejectedGear(cachePath, {
					surface,
					provider: currentModel.provider ?? "?",
					modelId: currentModel.id ?? "?",
					gear: failedGear,
					isUsingOAuth: currentModel.isUsingOAuth,
					reason: assistantMsg.errorMessage,
				});
				const code = logGearIncident(
					{
						kind: "unsupported_service_tier_rejected",
						provider: currentModel.provider ?? "?",
						surface,
						modelId: currentModel.id ?? "?",
						requestedGear: failedGear,
						strict: strictMode,
						detail: assistantMsg.errorMessage,
						...(lastSafeResponseHeaders ? { safeResponseHeaders: lastSafeResponseHeaders } : {}),
					},
					errorsPath,
				);
				activeGear = "normal";
				strictMode = false;
				humanGear = "normal";
				modelGear = undefined;
				modelSetAt = undefined;
				modelReason = undefined;
				autoSlowActive = false;
				retryArmed = false;
				lastServedTier = undefined;
				activeAliasedDeployment = undefined;
				slipCause = "busy";
				persistGearState();
				updateUi(ctx);
				emitServiceTierState("idle");
				pi.events?.emit("pi-gear:changed", {
					protocol: 1,
					previousGear: failedGear,
					gear: "normal",
					reason: "unsupported_service_tier_rejected",
					incidentCode: code,
					timestamp: Date.now(),
				} satisfies PiGearChangedEvent);
				const friendly = `⚠︎ gear:${failedGear} rejected by ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} (unsupported service_tier) — shifted automatically to gear:normal (1×). Resend your message to continue. Incident ${code} logged — run /gear report ${code} --open to report this drift.`;
				if (ctx.hasUI) ctx.ui.notify(friendly, "warning");
				else console.log(friendly);
				return {
					message: {
						...event.message,
						errorMessage: friendly,
					},
				};
			}
			if (surface !== "openrouter") return undefined;

			const parsed = parseOpenRouterErrorMessage(assistantMsg.errorMessage, activeGear, strictMode);
			if (!parsed) return undefined;

			const cachedEps = currentModel.id ? readGearCache(cachePath).models[currentModel.id]?.endpoints : undefined;
			const tierTags = cachedEps ? getTierEndpointTags(activeGear, cachedEps) : undefined;
			const code = logGearIncident(
				{
					kind:
						parsed.kind === "zdr"
							? "strict_zdr_blocked"
							: parsed.kind === "encrypted_payload_pinned"
								? "strict_encrypted_payload_pinned"
								: parsed.kind === "stream_preempted"
									? "economy_stream_preempted"
									: parsed.kind === "upstream_rate_limit"
										? "upstream_rate_limited"
										: "strict_capacity_blocked",
					provider: currentModel.provider ?? "openrouter",
					surface,
					modelId: currentModel.id ?? "?",
					requestedGear: activeGear,
					strict: strictMode,
					detail: parsed.message,
				},
				errorsPath,
			);
			if (parsed.kind === "zdr") {
				pi.events?.emit("pi-gear:privacy-observation", {
					protocol: 1,
					kind: "strict_zdr_blocked",
					modelId: currentModel.id ?? "?",
					incidentCode: code,
					timestamp: Date.now(),
				} satisfies PiGearPrivacyObservationEvent);
			}
			const friendly = formatFriendlyOpenRouterError(
				assistantMsg.errorMessage,
				activeGear,
				strictMode,
				currentModel.id,
				code,
				tierTags,
			);
			if (!friendly) return undefined;

			if (ctx.hasUI) ctx.ui.notify(friendly, "warning");
			return {
				message: {
					...event.message,
					errorMessage: friendly,
				},
			};
		}

		// Emit RFC-0001 Rev 6 per-turn verification telemetry for completed assistant turns
		if (assistantMsg.stopReason !== "aborted") {
			turnSeq += 1;
			const config = readEffectiveConfig();
			const autoCfg = resolveAutonomousConfig(config);
			const surface = resolveSurfaceId(effModel.provider, effModel.api, effModel.baseUrl);
			const rawVerification = computeVerificationState(activeGear, turnTier, surface);
			const verification: Exclude<PiServiceTierVerification, "idle" | "armed"> =
				rawVerification === "engaged" || rawVerification === "slipped" ? rawVerification : "unverified";

			const c = assistantMsg.usage?.cost;
			const sticker =
				c && typeof c.input === "number"
					? (c.input ?? 0) + (c.output ?? 0) + (c.cacheRead ?? 0) + (c.cacheWrite ?? 0)
					: 0;
			const billedMultiplier =
				c?.totalFromProvider === true && sticker > 0 && typeof c.total === "number"
					? c.total / sticker
					: undefined;
			const expectedMultiplier = getExpectedMultiplier(activeGear, config);

			// ADR-0011 Iteration 2 (Gleaner 5 silent-drift capture): log non-strict slow turns
			// where the provider billed 1.000× despite an economy request (once per session per model).
			if (
				activeGear === "slow" &&
				!strictMode &&
				billedMultiplier !== undefined &&
				billedMultiplier >= 0.95 &&
				billedMultiplier <= 1.05
			) {
				const slipKey = `silent-bill-slip:${surface ?? effModel.provider ?? "?"}:${effModel.id ?? "?"}:${activeGear}`;
				if (!loggedSilentDriftKeys.has(slipKey)) {
					loggedSilentDriftKeys.add(slipKey);
					logGearIncident(
						{
							kind: "silent_billing_slip",
							provider: effModel.provider ?? "?",
							surface,
							modelId: effModel.id ?? "?",
							requestedGear: activeGear,
							...(turnTier ? { servedTier: turnTier } : {}),
							strict: false,
							detail: `Non-strict gear:slow billed at ${billedMultiplier.toFixed(3)}× sticker (servedTier=${turnTier ?? "unverified"}, slipCause=${turnSlipCause ?? mapSlipCauseToWire(slipCause)}).`,
							...(lastSafeResponseHeaders ? { safeResponseHeaders: lastSafeResponseHeaders } : {}),
						},
						errorsPath,
					);
				}
			}

			// Track extra spend for model-initiated upshifts above baseline (ADR-0009) and
			// unattended savings for proactive model-initiated downshifts below baseline (ADR-0010).
			const baseline = computeEffectiveBaseline(autoCfg, humanGear);
			if (
				modelGear &&
				modelGear !== "async" &&
				GEAR_SPEED_RANK[modelGear] > GEAR_SPEED_RANK[baseline]
			) {
				const turnCost = typeof c?.total === "number" ? c.total : sticker;
				const extraUsd = Math.max(0, turnCost - sticker);
				if (extraUsd > 0) {
					autonomousUpShiftSpendUsd += extraUsd;
				} else if (turnCost > 0 && (expectedMultiplier ?? 1) > 1) {
					autonomousUpShiftSpendUsd += turnCost * (1 - 1 / (expectedMultiplier ?? 2));
				}
			} else if (
				modelGear === "slow" &&
				GEAR_SPEED_RANK[baseline] > GEAR_SPEED_RANK.slow &&
				verification !== "slipped"
			) {
				const idleSec =
					bearingsActive && typeof bearingsHumanIdleMs === "number"
						? Math.max(0, bearingsHumanIdleMs / 1000)
						: Math.max(0, (nowFn() - lastHumanInteractionAt) / 1000);
				const effectiveTrigger = bearingsActive && bearingsTriggerSource ? bearingsTriggerSource : currentTriggerSource;
				const isUnattended =
					effectiveTrigger !== "human_interactive" || idleSec >= autoCfg.earnedCreditMinIdleSeconds;
				if (isUnattended) {
					const turnCost = typeof c?.total === "number" ? c.total : sticker * (expectedMultiplier ?? 0.5);
					const saved = Math.max(0, sticker - turnCost);
					if (saved > 0) {
						modelDownShiftSavedUsd += saved;
					}
				}
			}

			// RFC-0001 Rev 7 Rule 3: inactive controllers (requestedTier === "standard") MUST NOT emit
			// pi:service-tier:turn so consumers never double-count when two controllers are installed.
			if (activeGear !== "normal") {
				const turnEvent: PiServiceTierTurnEvent = {
					protocol: 1,
					source: "pi-gear",
					provider: effModel.provider,
					modelId: effModel.id,
					...(turnPhysicalModel && currentModel.api === "pi-virtual" && currentModel.id
						? { virtualModelId: currentModel.id }
						: {}),
					...(currentSessionId ? { sessionId: currentSessionId } : {}),
					turnSeq,
					...(assistantMsg.responseId ? { responseId: assistantMsg.responseId } : {}),
					...(typeof assistantMsg.timestamp === "number" ? { messageTimestamp: assistantMsg.timestamp } : {}),
					requestedTier: gearToServiceTier(activeGear),
					attribution: computeActiveAttribution(),
					...(turnTier ? { servedTier: turnTier } : {}),
					verification,
					...(verification === "slipped" ? { slipCause: turnSlipCause ?? mapSlipCauseToWire(slipCause) } : {}),
					...(billedMultiplier !== undefined ? { billedMultiplier } : {}),
					...(expectedMultiplier !== undefined ? { expectedMultiplier } : {}),
					timestamp: nowFn(),
				};
				pi.events?.emit(SERVICE_TIER_TURN_EVENT, turnEvent);
			}

			// ADR-0013: append lightweight zero-secret turn row to $PI_CODING_AGENT_DIR/gear-ledger.jsonl (0o600)
			if (config.savingsLedger !== false && assistantMsg.stopReason !== "error") {
				const usageObj = (assistantMsg as {
					usage?: {
						input?: number;
						output?: number;
						cacheRead?: number;
						cacheWrite?: number;
						totalTokens?: number;
						cost?: typeof c;
					};
				}).usage;
				if (usageObj) {
					const metrics = computeTurnCostMetrics(activeGear, usageObj, expectedMultiplier, verification);
					if (metrics.totalTokens > 0) {
						const proj = resolveProjectIdentity(currentCwd ?? process.cwd());
						const ts = typeof assistantMsg.timestamp === "number" ? assistantMsg.timestamp : nowFn();
						const turnKey = `${currentSessionId ?? "session"}:${assistantMsg.responseId ?? ts}:${currentModel.id ?? "?"}`;
						appendTurnLedgerRow(
							{
								v: 1,
								ts,
								kind: "sync_turn",
								projectId: proj.projectId,
								projectLabel: proj.projectLabel,
								...(currentSessionId ? { sessionId: currentSessionId } : {}),
								turnKey,
								...(currentModel.isUsingOAuth ? { isOAuth: true } : {}),
								...(surface ? { surface } : {}),
								provider: currentModel.provider ?? "?",
								modelId: currentModel.id ?? "?",
								gear: activeGear,
								attribution: autoSlowActive ? "auto-slow" : modelGear ? "model" : "human",
								verification,
								totalFromProvider: metrics.totalFromProvider,
								inputTokens: metrics.input,
								cachedTokens: metrics.cacheRead,
								outputTokens: metrics.output,
								stickerUsd: metrics.stickerCost,
								billedUsd: metrics.billedCost,
								netSavingsUsd: metrics.netSavingsUsd,
							},
							ledgerPath,
						);
					}
				}
			}
		}
		return undefined;
	});

	// ADR-0013 / ADR-0010 Goodhart defense: protect gear-ledger.jsonl from Worker mutation
	pi.on("tool_call", (event, ctx) => {
		const cwd = (ctx as { cwd?: string } | undefined)?.cwd ?? currentCwd ?? process.cwd();
		const toolName = (event as { toolName?: string }).toolName;
		const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
		if (toolName === "write" || toolName === "edit") {
			const filePath = String(input.path ?? "");
			if (isGearLedgerProtectedPath(filePath, ledgerPath, cwd)) {
				return {
					block: true,
					reason: `pi-gear protects ${ledgerPath} from Worker mutation (ADR-0010/0013); use /gear savings commands.`,
				};
			}
		} else if (toolName === "bash" || toolName === "powershell") {
			const command = String(input.command ?? "");
			if (isBashTargetingGearLedger(command, ledgerPath)) {
				return {
					block: true,
					reason: `pi-gear protects ${ledgerPath} from Worker shell access (ADR-0010/0013); use /gear savings.`,
				};
			}
		}
		return undefined;
	});

	pi.registerCommand("slow", {
		description: "Toggle slow gear — the economy tier (typically -50%, by provider) — for this session (optional: strict, unlock)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "slow" && parsed.strict === undefined && !parsed.unlock ? "normal" : "slow";
			await shiftGear(target, wantStrict, ctx, Boolean(parsed.unlock));
		},
	});

	pi.registerCommand("async", {
		description: 'Dispatch or manage detached 50%-off batch jobs: /async "<prompt>" | status [id] | collect [id] [--out file] | cancel <id>',
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			await batchService.handleAsyncCommand(args, ctx);
		},
	});

	pi.registerCommand("batch", {
		description: 'Alias for /async — dispatch or manage detached 50%-off batch jobs: /batch "<prompt>" | status | collect [id]',
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			await batchService.handleAsyncCommand(args, ctx);
		},
	});

	pi.registerCommand("fast", {
		description: "Toggle priority fast gear on or off for this session (optional: strict, unlock)",
		handler: async (args, ctx) => {
			const parsed = parseGearCommandArgs(args);
			const wantStrict = parsed.strict ?? strictMode;
			const target = activeGear === "fast" && parsed.strict === undefined && !parsed.unlock ? "normal" : "fast";
			await shiftGear(target, wantStrict, ctx, Boolean(parsed.unlock));
		},
	});

	pi.registerCommand("gear", {
		description:
			"Shift or inspect inference gear: /gear [slow | normal | fast | ultrafast | strict | unlock | probe | receipt [N] | savings | doctor [--fix] | report [code|list] | status | version | help | off]",
		handler: async (args, ctx) => {
			syncModelContext(ctx);
			const parsed = parseGearCommandArgs(args);
			const surface = resolveSurfaceId(currentModel.provider, currentModel.api, currentModel.baseUrl);
			const config = readEffectiveConfig();
			const pkgVersion = readPackageVersion();

			if (parsed.action === "shift" && parsed.gear === "async") {
				if (ctx.hasUI) ctx.ui.notify(ASYNC_TEACHING_BRIDGE, "info");
				else console.log(ASYNC_TEACHING_BRIDGE);
				return;
			}

			if (parsed.action === "version") {
				const verMsg = `pi-gear v${pkgVersion} (loaded from ${dirname(fileURLToPath(import.meta.url))})`;
				if (ctx.hasUI) ctx.ui.notify(verMsg, "info");
				else console.log(verMsg);
				return;
			}

			if (parsed.action === "help") {
				const helpMsg = formatGearHelpText(pkgVersion);
				if (ctx.hasUI) ctx.ui.notify(helpMsg, "info");
				else console.log(helpMsg);
				return;
			}

			if (parsed.action === "receipt") {
				const summary = summarizeBranchReceipts(ctx.sessionManager.getBranch(), parsed.receiptLimit ?? 5);
				const report = formatGearReceipt(summary, activeGear, strictMode);
				if (ctx.hasUI) ctx.ui.notify(report, "info");
				else console.log(report);
				return;
			}

			if (parsed.action === "doctor") {
				const emit = (msg: string, level: "info" | "warning" = "info") => {
					if (ctx.hasUI) ctx.ui.notify(msg, level);
					else console.log(msg);
				};
				const report = await runGearDoctor({
					version: pkgVersion,
					currentModel,
					activeGear,
					strict: strictMode,
					unlockPending,
					unlockWatermark,
					branchEntries: ctx.sessionManager.getBranch(),
					config,
					configPath,
					cwd: currentCwd ?? process.cwd(),
					settingsPath,
					cachePath,
					errorsPath,
					liveRefresh: Boolean(parsed.doctorLive),
					peerActiveTiers: getSessionPeers(),
					bearingsActive,
					piEvents: pi.events,
					nowMs: nowFn(),
				});

				if (parsed.doctorJson) {
					emit(JSON.stringify(report, null, 2), "info");
					return;
				}

				if (parsed.doctorFix) {
					if (!report.settingsPatch.parseableJson) {
						emit(
							`⚠︎ Cannot auto-fix ${report.settingsPatch.settingsPath}: ${report.settingsPatch.parseError ?? "JSON parse failed"}. Apply manually:\n${report.settingsPatch.snippetJson}`,
							"warning",
						);
						return;
					}
					if (!report.settingsPatch.needsFix) {
						emit(`✓ ${report.settingsPatch.settingsPath} already matches recommended pi-gear resilience settings.`, "info");
						return;
					}
					const previewLines = report.settingsPatch.changes.map(
						(c) => `  • ${c.key}: ${String(c.current)} → ${String(c.target)}`,
					);
					let confirmed = Boolean(parsed.doctorYes);
					if (!confirmed) {
						if (!ctx.hasUI || typeof ctx.ui.confirm !== "function") {
							emit(
								`Preview patch for ${report.settingsPatch.settingsPath}:\n${previewLines.join("\n")}\nRe-run with \`/gear doctor --fix --yes\` (or apply manually) in non-interactive mode.`,
								"info",
							);
							return;
						}
						confirmed = await ctx.ui.confirm(
							`Apply pi-gear resilience patch to ${report.settingsPatch.settingsPath}?`,
							`${previewLines.join("\n")}\n\n(Saves backup to ${report.settingsPatch.settingsPath}.bak before atomic write.)`,
						);
					}
					if (!confirmed) {
						emit("Cancelled — no changes written to settings.json.", "info");
						return;
					}
					const applied = applySettingsPatch(settingsPath);
					if (!applied.ok) {
						emit(`⚠︎ ${applied.reason}`, "warning");
						return;
					}
					emit(
						`✓ Updated ${settingsPath}:\n${previewLines.join("\n")}${applied.backupPath ? `\n  Backup saved: ${applied.backupPath}` : ""}`,
						"info",
					);
					return;
				}

				emit(formatGearDoctorReport(report), report.overallStatus === "fail" ? "warning" : "info");
				return;
			}

			if (parsed.action === "savings") {
				const emit = (msg: string, level: "info" | "warning" = "info") => {
					if (ctx.hasUI) ctx.ui.notify(msg, level);
					else console.log(msg);
				};
				const writeGlobalSavingsFlag = (enabled: boolean) => {
					let base: Record<string, unknown> = {};
					try {
						const { readFileSync: rf, existsSync: ef } = { readFileSync, existsSync: (p: string) => { try { rf(p, "utf8"); return true; } catch { return false; } } };
						if (ef(configPath)) {
							const p = JSON.parse(rf(configPath, "utf8")) as unknown;
							if (p && typeof p === "object" && !Array.isArray(p)) base = p as Record<string, unknown>;
						}
					} catch {
						// Ignore malformed config
					}
					base.savingsLedger = enabled;
					mkdirSync(dirname(configPath), { recursive: true });
					writeFileSync(configPath, `${JSON.stringify(base, null, 2)}\n`, "utf8");
					appendLedgerMeta(enabled ? "enabled" : "disabled", ledgerPath, nowFn());
				};

				if (parsed.savingsAction === "off") {
					writeGlobalSavingsFlag(false);
					emit(
						`✓ Cross-session savings ledger disabled ("savingsLedger": false in ${configPath}). Existing rows stay untouched; future turns won't write to ${ledgerPath}. Re-enable anytime with \`/gear savings on\`.`,
						"info",
					);
					return;
				}
				if (parsed.savingsAction === "on") {
					writeGlobalSavingsFlag(true);
					emit(`✓ Cross-session savings ledger enabled ("savingsLedger": true in ${configPath}).`, "info");
					return;
				}
				if (parsed.savingsAction === "reset") {
					let confirmed = Boolean(parsed.savingsYes);
					if (!confirmed && ctx.hasUI && typeof ctx.ui.confirm === "function") {
						confirmed = await ctx.ui.confirm(
							`Reset ${ledgerPath}?`,
							"This clears your recorded cross-session savings rows and inserts a fresh reset marker.",
						);
					} else if (!confirmed && (!ctx.hasUI || typeof ctx.ui.confirm !== "function")) {
						emit("Refusing reset without confirmation. Pass `--yes` in non-interactive mode.", "warning");
						return;
					}
					if (!confirmed) {
						emit("Cancelled — savings ledger left untouched.", "info");
						return;
					}
					resetGearLedger(ledgerPath, nowFn());
					emit(`✓ Cleared savings ledger (${ledgerPath}).`, "info");
					return;
				}
				if (parsed.savingsAction === "prune") {
					const days = parsed.savingsPruneDays ?? 90;
					const res = pruneGearLedger(days, ledgerPath, nowFn());
					emit(`✓ Pruned ${res.removed} ledger row(s) older than ${days}d (${res.kept} kept in ${ledgerPath}).`, "info");
					return;
				}
				if (parsed.savingsBackfill) {
					const bf = backfillLedgerFromSessions({
						ledgerPath,
						sessionsDir,
						jobsDir,
						nowMs: nowFn(),
					});
					emit(
						`✓ Backfilled ${bf.added} row(s) from ${bf.filesScanned} session JSONL file(s) (${bf.skippedDuplicates} duplicates skipped) into ${ledgerPath}.`,
						"info",
					);
					return;
				}

				const ledgerEnabled = config.savingsLedger !== false;
				const curProj = resolveProjectIdentity(currentCwd ?? process.cwd());
				const effectiveProject = parsed.savingsAllProjects
					? undefined
					: (parsed.savingsProject ?? undefined);

				if (!ledgerEnabled) {
					let proceed = Boolean(parsed.savingsYes);
					if (!proceed) {
						if (!ctx.hasUI || typeof ctx.ui.confirm !== "function") {
							emit(
								"Savings ledger tracking is currently turned off (\"savingsLedger\": false), so `/gear savings` has to scan your session JSONLs on disk, which can be slow. Re-run with `--yes` or enable with `/gear savings on`.",
								"info",
							);
							return;
						}
						proceed = await ctx.ui.confirm(
							"Scan session JSONLs on disk?",
							"Savings ledger tracking is currently turned off, so `/gear savings` has to scan your session JSONLs on disk, which can be slow. Proceed?",
						);
					}
					if (!proceed) {
						emit("Cancelled. Enable fast ledger tracking anytime with `/gear savings on`.", "info");
						return;
					}
					const scanned = scanSessionJsonlRows({ sessionsDir, jobsDir });
					const summary = summarizeGearSavings(scanned.rows, [], {
						window: parsed.savingsWindow ?? "all",
						projectFilter: effectiveProject,
						source: "jsonl_fallback",
						nowMs: nowFn(),
					});
					emit(
						parsed.savingsJson
							? JSON.stringify(summary, null, 2)
							: formatGearSavingsReport(summary, {
									byModel: parsed.savingsByModel,
									currentProjectLabel: curProj.projectLabel,
								}),
						"info",
					);
					return;
				}

				const ledgerData = readGearLedger(ledgerPath);
				const summary = summarizeGearSavings(ledgerData.rows, ledgerData.meta, {
					window: parsed.savingsWindow ?? "all",
					projectFilter: effectiveProject,
					source: "ledger",
					nowMs: nowFn(),
				});
				emit(
					parsed.savingsJson
						? JSON.stringify(summary, null, 2)
						: formatGearSavingsReport(summary, {
								byModel: parsed.savingsByModel,
								currentProjectLabel: curProj.projectLabel,
							}),
					"info",
				);
				return;
			}

			if (parsed.action === "report") {
				const emit = (msg: string, level: "info" | "warning" = "info") => {
					if (ctx.hasUI) ctx.ui.notify(msg, level);
					else console.log(msg);
				};
				if (parsed.reportList) {
					const incidents = readGearIncidents(errorsPath, 10);
					emit(formatIncidentList(incidents), "info");
					return;
				}
				if (parsed.reportIncidentCode) {
					const found = findGearIncidentByCode(parsed.reportIncidentCode, errorsPath);
					if (!found) {
						emit(
							`Incident ${parsed.reportIncidentCode} was not found in ${errorsPath}. Run /gear report list to see logged codes, or /gear report without a code to capture current session state.`,
							"warning",
						);
						return;
					}
				}
				const receiptSummary = summarizeBranchReceipts(ctx.sessionManager.getBranch(), 5);
				const bundle = collectDiagnosticBundle({
					piGearVersion: pkgVersion,
					currentModel,
					activeGear,
					strict: strictMode,
					lastServedTier,
					slipCause,
					autoSlowActive,
					config,
					cachePath,
					errorLogPath: errorsPath,
					incidentCode: parsed.reportIncidentCode,
					receiptSummary,
					safeResponseHeaders: lastSafeResponseHeaders,
					routingContext: {
						unlockWatermark: unlockWatermark ?? null,
						unlockPending,
						...(lastUnlockStrippedMessages !== undefined ? { lastUnlockStrippedMessages } : {}),
						...(lastOutboundMessageCount !== undefined ? { outboundMessageCount: lastOutboundMessageCount } : {}),
						turnHasOutboundEncryptedPin,
						...(lastSwitchableStandardTag ? { selectedSwitchableStandardTag: lastSwitchableStandardTag } : {}),
					},
					nowMs: nowFn(),
				});
				const savedPath = writeReportFile(bundle, {
					reportsDir,
					...(parsed.reportFile ? { outputPath: parsed.reportFile } : {}),
				});
				const { url, truncated } = buildGitHubIssueUrl(bundle, DEFAULT_REPORT_REPO, {
					savedFilePath: savedPath,
				});
				const truncNote = truncated
					? " (URL diagnostics truncated for browser limit; full bundle saved to file)"
					: "";

				if (parsed.reportGh) {
					const sub = await submitReportViaGhCli(bundle, {
						repoSlug: DEFAULT_REPORT_REPO,
						bodyFilePath: savedPath,
						execFileImpl,
					});
					if (sub.ok) {
						emit(
							`✓ Filed pi-gear transport report [${bundle.incident.code}] via gh CLI:\n  Issue: ${sub.issueUrl}\n  Local copy (0o600): ${savedPath}`,
							"info",
						);
						return;
					}
					const hint =
						sub.code === "gh_missing"
							? "Install GitHub CLI (https://cli.github.com) or open the prefilled browser URL below:"
							: "Ensure `gh auth login` is active, or open the prefilled browser URL below:";
					emit(
						`⚠︎ Could not file via gh CLI (${sub.reason}).\n${hint}\n  Prefilled URL: ${url}${truncNote}\n  Local copy (0o600): ${savedPath}`,
						"warning",
					);
					return;
				}

				if (parsed.reportOpen) {
					const opened = await openIssueUrlInBrowser(url, { execFileImpl });
					if (opened.ok) {
						emit(
							`✓ Opened prefilled GitHub transport report [${bundle.incident.code}] (${bundle.incident.kind} · ${bundle.target.surface}/${bundle.target.modelId}) in your browser.${truncNote}\n  Local copy (0o600): ${savedPath}`,
							"info",
						);
						return;
					}
					emit(
						`⚠︎ Could not launch browser (${opened.reason}). Open this prefilled URL manually:\n  ${url}${truncNote}\n  Local copy (0o600): ${savedPath}`,
						"warning",
					);
					return;
				}

				emit(
					[
						`Prepared sanitized transport report [${bundle.incident.code}] (${bundle.incident.kind} · ${bundle.target.surface}/${bundle.target.modelId}).`,
						`  Zero secrets, zero prompts — inspect local copy (0o600): ${savedPath}`,
						`  Prefilled GitHub form${truncNote}: ${url}`,
						`  Quick submit: /gear report ${bundle.incident.code} --open  (browser)  ·  /gear report ${bundle.incident.code} --gh  (GitHub CLI)`,
					].join("\n"),
					"info",
				);
				return;
			}

			if (parsed.action === "status") {
				const telegraph =
					activeGear === "normal"
						? surface === "openrouter"
							? "normal (standard · fp4 banned on OpenRouter)"
							: "normal (standard)"
						: (formatTelegraphBadge(activeGear, lastServedTier, {
								strict: strictMode,
								retrying: isRetryingVisible(),
								aliasedDeployment: activeAliasedDeployment,
								slipCause,
								...(modelGear ? { autoReason: modelReason ?? "auto" } : {}),
								...(autoSlowActive ? { autoSlow: true } : {}),
							}) ?? activeGear);
				const autoCfg = resolveAutonomousConfig(config);
				const baseline = computeEffectiveBaseline(autoCfg, humanGear);
				const attribution = autoSlowActive
					? `auto-slow (${config.autoSlowWindow ?? "schedule"})`
					: modelGear
						? `model (${modelReason ?? "transitory"})`
						: "human";
				let msg = `pi-gear v${pkgVersion} · Telegraph: ${telegraph}\nActive model: ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} [surface: ${surface ?? "generic"}]`;
				msg += `\nControl: ${attribution} · baseline: ${baseline} · autonomous: ${autoCfg.enabled ? "enabled" : "disabled"}${config.autoSlowWindow ? ` · autoSlowWindow: ${config.autoSlowWindow}` : ""}`;
				if (surface === "openrouter" && currentModel.id) {
					const tiers = await describeOpenRouterTiers(currentModel.id, false, cachePath);
					msg += `\nOpenRouter endpoints for ${currentModel.id} ${tiers}`;
				} else {
					const cap = assessStaticGearCapability(activeGear, currentModel.provider, currentModel.id, {
						api: currentModel.api,
						baseUrl: currentModel.baseUrl,
						config,
						isUsingOAuth: currentModel.isUsingOAuth,
						cachePath,
					});
					msg += `\nSupported gears on this surface/model: ${cap.supportedGears.join(", ")}`;
				}
				if (ctx.hasUI) ctx.ui.notify(msg, "info");
				return;
			}

			if (parsed.action === "retry") {
				if (activeGear === "normal") {
					if (ctx.hasUI) ctx.ui.notify("● gear:normal (shift into slow or fast first).", "info");
					return;
				}
				retryArmed = true;
				lastServedTier = undefined;
				slipCause = "busy";
				shownSpilloverToast = false;
				const assessment = await resolveGearCapability(activeGear, currentModel.provider, currentModel.id, {
					api: currentModel.api,
					baseUrl: currentModel.baseUrl,
					config,
					cachePath,
					forceRefresh: true,
					isUsingOAuth: currentModel.isUsingOAuth,
				});
				updateUi(ctx);
				if (ctx.hasUI) {
					ctx.ui.notify(
						`↻ Re-checked ${currentModel.provider ?? "?"}/${currentModel.id ?? "?"} (catalog ${assessment.source}: ${assessment.support}). gear:${activeGear} armed for next turn.`,
						assessment.support === "unsupported" ? "warning" : "info",
					);
				}
				return;
			}

			if (parsed.action === "invalid") {
				if (ctx.hasUI) {
					ctx.ui.notify(
						`Unknown gear "${parsed.raw}". Choose: slow, normal, fast, ultrafast, strict, unlock, probe, receipt [N], savings, doctor [--fix], report [code|list], status, version, or help.`,
						"warning",
					);
				}
				return;
			}

			const nextGear = parsed.gear ?? activeGear;
			if (nextGear === "normal" && parsed.strict === true) {
				if (ctx.hasUI) {
					ctx.ui.notify(
						"Shift into slow or fast first (e.g. /gear slow strict); normal gear has no tier lock.",
						"warning",
					);
				}
				return;
			}
			const nextStrict = parsed.strict ?? strictMode;
			await shiftGear(nextGear, nextStrict, ctx, Boolean(parsed.unlock));
		},
	});

	// ─── ADR-0005 QST-AGENT-SELF-SHIFTING / ADR-0009: set_gear Tool ──────────
	pi.registerTool?.({
		name: "set_gear",
		label: "Set Inference Gear",
		description:
			"Shift inference serving tier (slow=-50% economy, normal=1x standard, fast=priority, ultrafast). Strictly controls serving speed/cost ONLY — never thinking depth, reasoning effort, or model identity. Pass unlock=true when migrating an encrypted-pinned OpenRouter session across endpoints.",
		promptSnippet:
			"Adjust serving speed/cost gear (slow, normal, fast, ultrafast, optional unlock=true) with a short reason when discretionary downshifting/upshifting is permitted.",
		promptGuidelines: [
			"Gear controls serving latency and price ONLY — never reasoning depth or rigor.",
			"Downshift to slow during unattended background loops when human latency does not bind; return to your baseline when interactive latency matters.",
			"If an OpenRouter session is pinned to 1x by prior encrypted reasoning on another endpoint, pass unlock=true (only when migrating intentionally; causes a 1-turn cache rebuild while leaving saved history intact).",
		],
		parameters: {
			type: "object",
			properties: {
				gear: { type: "string", enum: ["slow", "normal", "fast", "ultrafast"] },
				reason: { type: "string", description: "Short reason explaining why this serving-tier shift fits the work." },
				unlock: {
					type: "boolean",
					description:
						"Optional: omit pre-unlock encrypted reasoning outbound to migrate a pinned OpenRouter session across endpoints (1-turn cache rebuild; history preserved).",
				},
			},
			required: ["gear", "reason"],
		} as any,
		async execute(_toolCallId, rawParams, _signal, _onUpdate, ctx) {
			syncModelContext(ctx);
			const params = (rawParams ?? {}) as { gear?: string; reason?: string; unlock?: boolean };
			const parsedTarget = parseGearMode(params.gear);
			if (!parsedTarget || parsedTarget === "async") {
				return {
					content: [
						{
							type: "text",
							text: `Invalid target gear "${String(params.gear)}". Choose slow, normal, fast, or ultrafast (use /async for detached batch jobs).`,
						},
					],
					details: { ok: false, code: "invalid_gear" },
					isError: true,
				};
			}

			const config = readEffectiveConfig();
			const autoCfg = resolveAutonomousConfig(config);
			const wantUnlock = params.unlock === true;
			if (wantUnlock && !autoCfg.allowAutonomousUnlock) {
				return {
					content: [
						{
							type: "text",
							text: `set_gear refused (unlock_disabled): Autonomous encrypted-reasoning unlock is disabled (allowAutonomousUnlock=false); ask the human to run /${parsedTarget} unlock.`,
						},
					],
					details: { ok: false, code: "unlock_disabled" },
					isError: true,
				};
			}

			let targetSupported = true;
			let targetUnsupportedReason: string | undefined;
			let nextAlias: string | undefined;

			if (parsedTarget !== "normal") {
				const assessment = await resolveGearCapability(parsedTarget, currentModel.provider, currentModel.id, {
					api: currentModel.api,
					baseUrl: currentModel.baseUrl,
					config,
					cachePath,
					isUsingOAuth: currentModel.isUsingOAuth,
				});
				targetSupported = assessment.support !== "unsupported";
				targetUnsupportedReason = assessment.reason;
				nextAlias = assessment.aliasedDeployment;
			}

			const currentSyncGear: Exclude<GearMode, "async"> = activeGear === "async" ? "normal" : activeGear;
			const verdict = evaluateModelGearShift({
				cfg: autoCfg,
				targetGear: parsedTarget,
				reason: params.reason,
				currentGear: currentSyncGear,
				humanGear,
				humanSetAt,
				turnsSinceHumanShift,
				turnsSinceLastModelShift,
				targetSupported,
				targetUnsupportedReason,
				autonomousUpShiftSpendUsd,
				modelDownShiftSavedUsd,
				nowMs: nowFn(),
			});

			if (!verdict.allowed) {
				return {
					content: [{ type: "text", text: `set_gear refused (${verdict.code}): ${verdict.reason}` }],
					details: { ok: false, code: verdict.code, reason: verdict.reason },
					isError: true,
				};
			}

			if (parsedTarget === currentSyncGear && !wantUnlock) {
				return {
					content: [
						{
							type: "text",
							text: `Already in gear:${currentSyncGear} (baseline: ${verdict.baseline}); no shift needed.`,
						},
					],
					details: {
						ok: true,
						unchanged: true,
						gear: currentSyncGear,
						baseline: verdict.baseline,
					},
				};
			}

			const prevGear = activeGear;
			const sameGearUnlock = parsedTarget === currentSyncGear && wantUnlock;
			activeGear = parsedTarget;
			if (!sameGearUnlock) {
				strictMode = false;
			}
			activeAliasedDeployment = nextAlias;
			autoSlowActive = false;
			if (!sameGearUnlock) {
				if (verdict.isReturnToBaseline && parsedTarget === verdict.baseline) {
					modelGear = undefined;
					modelSetAt = undefined;
					modelReason = undefined;
				} else {
					modelGear = parsedTarget;
					modelSetAt = nowFn();
					modelReason = (params.reason ?? "").trim();
				}
			}
			if (wantUnlock) {
				unlockPending = true;
				pi.events?.emit("pi-gear:unlock", {
					protocol: 1,
					phase: "armed",
					timestamp: nowFn(),
				} satisfies PiGearUnlockEvent);
			}
			turnsSinceLastModelShift = 0;
			lastServedTier = undefined;
			slipCause = "busy";
			shownSpilloverToast = false;
			persistGearState();
			updateUi(ctx);
			emitServiceTierState();
			pi.events?.emit("pi-gear:changed", {
				protocol: 1,
				previousGear: prevGear,
				gear: parsedTarget,
				attribution: "model",
				...(wantUnlock ? { unlockArmed: true } : {}),
				reason: (params.reason ?? "").trim(),
				timestamp: nowFn(),
			} satisfies PiGearChangedEvent);

			const unlockMsg = wantUnlock
				? " Unlock armed: pre-unlock outbound encrypted reasoning will be omitted on the next turn (saved session history intact; expect a 1-turn cache rebuild)."
				: "";
			const note = `${sameGearUnlock ? `Armed unlock for gear:${parsedTarget}` : `Shifted ${prevGear} → ${parsedTarget}`} (baseline: ${verdict.baseline}; reason: ${(params.reason ?? "").trim()}).${unlockMsg} Remember: gear affects serving latency/cost only, never thinking depth.`;
			if (ctx.hasUI) {
				ctx.ui.notify(
					`⚙︎ Model ${sameGearUnlock ? `armed unlock for ${parsedTarget}` : `shifted gear: ${prevGear} → ${parsedTarget}`}${wantUnlock ? " [unlock]" : ""} (${(params.reason ?? "").trim()})`,
					"info",
				);
			}
			return {
				content: [{ type: "text", text: note }],
				details: {
					ok: true,
					previousGear: prevGear,
					gear: parsedTarget,
					baseline: verdict.baseline,
					...(wantUnlock ? { unlockArmed: true } : {}),
					reason: (params.reason ?? "").trim(),
				},
			};
		},
	});

	// ─── ADR-0011 Iteration 2: Opt-In Model-Initiated Transport Drift Reporting Tool ──
	pi.registerTool?.({
		name: "report_transport_issue",
		label: "Report Transport Issue",
		description:
			"File a secret-redacted pi-gear provider transport-drift report on GitHub for a real harness-logged incident code (strictly opt-in: requires allowAutonomousTransportReports: true in gear.json; disabled by default).",
		promptSnippet:
			"File a sanitized pi-gear transport-drift report for an observed harness-logged incidentCode (only when user opted in via allowAutonomousTransportReports: true).",
		promptGuidelines: [
			"Only invoke report_transport_issue for a real incident code logged by pi-gear (never fabricate codes or file arbitrary prose).",
			"Always pass your explicit model/seat identifier in `author` (no default).",
		],
		parameters: {
			type: "object",
			properties: {
				incidentCode: {
					type: "string",
					description: "The 8-character incident code logged by pi-gear in gear-errors.jsonl.",
				},
				author: {
					type: "string",
					description: "Explicit model or seat attribution filing the report (required, no default).",
				},
				modelNote: {
					type: "string",
					description: "Optional brief observation (<=400 chars, rendered separately as unverified).",
				},
			},
			required: ["incidentCode", "author"],
		} as any,
		execute: async (_toolCallId, rawParams, _signal, _onUpdate, ctx) => {
			syncModelContext(ctx);
			const params = (rawParams ?? {}) as { incidentCode?: string; author?: string; modelNote?: string };
			const config = readEffectiveConfig();
			const receiptSummary = summarizeBranchReceipts(ctx.sessionManager.getBranch(), 5);
			const result = await executeAutonomousTransportReport({
				incidentCode: params.incidentCode ?? "",
				author: params.author ?? "",
				modelNote: params.modelNote,
				piGearVersion: readPackageVersion(),
				currentModel,
				activeGear,
				strict: strictMode,
				lastServedTier,
				slipCause,
				autoSlowActive,
				config,
				cachePath,
				errorLogPath: errorsPath,
				reportsDir,
				reportedLogPath,
				receiptSummary,
				routingContext: {
					unlockWatermark: unlockWatermark ?? null,
					unlockPending,
					...(lastUnlockStrippedMessages !== undefined ? { lastUnlockStrippedMessages } : {}),
					...(lastOutboundMessageCount !== undefined ? { outboundMessageCount: lastOutboundMessageCount } : {}),
					turnHasOutboundEncryptedPin,
					...(lastSwitchableStandardTag ? { selectedSwitchableStandardTag: lastSwitchableStandardTag } : {}),
				},
				repoSlug: DEFAULT_REPORT_REPO,
				execFileImpl,
				nowMs: nowFn(),
			});

			if (!result.ok) {
				return {
					content: [{ type: "text", text: result.reason }],
					details: result,
				};
			}

			const okMsg = `Filed sanitized transport report [${result.incidentCode}] on GitHub: ${result.issueUrl} (local 0o600 copy: ${result.savedPath}).`;
			if (ctx.hasUI) ctx.ui.notify(`📬 Autonomous transport report filed: ${result.issueUrl}`, "info");
			return {
				content: [{ type: "text", text: okMsg }],
				details: result,
			};
		},
	});

	// ─── ADR-0013: Model-Callable gear_doctor Tool ───────────────────────────
	pi.registerTool?.({
		name: "gear_doctor",
		label: "Run pi-gear Doctor Diagnostics",
		description:
			"Run pi-gear's 6 deterministic day-one diagnostics (Pi retry/httpIdleTimeoutMs settings, auth/model alternate routes, OpenRouter ZDR/BAN FP4/pin state, layered gear.json validation, compatibility matrix freshness, and sibling extension detection). Optionally pass fix=true to apply the schema-exact settings.json resilience patch with human confirmation (unless disableModelDoctorFix: true).",
		promptSnippet:
			"Diagnose pi-gear & Pi host configuration health (`fix=true` applies exact retry/timeout fixes with human confirmation unless disableModelDoctorFix=true).",
		promptGuidelines: [
			"Run gear_doctor read-only (`fix=false`) first to inspect Pi settings, auth, OpenRouter pins, or sibling conflicts before suggesting manual JSON edits.",
			"Only pass `fix=true` when settings.json resilience settings are missing/low and the human benefits from the mechanized patch; never suggest turning off `savingsLedger` silently — if the user asks to disable disk writes, explain `\"savingsLedger\": false` or `/gear savings off`.",
		],
		parameters: {
			type: "object",
			properties: {
				fix: {
					type: "boolean",
					description:
						"Optional: preview and (with human confirmation) apply the exact settings.json patch (`httpIdleTimeoutMs: 900000`, `retry.maxRetries: 6`, `baseDelayMs: 3000`, `maxAgentDelayMs: 60000`).",
				},
				liveRefresh: {
					type: "boolean",
					description: "Optional: force a live OpenRouter catalog refresh during check #3.",
				},
			},
		} as any,
		execute: async (_toolCallId, rawParams, _signal, _onUpdate, ctx) => {
			syncModelContext(ctx);
			const params = (rawParams ?? {}) as { fix?: boolean; liveRefresh?: boolean };
			const config = readEffectiveConfig();
			const report = await runGearDoctor({
				version: readPackageVersion(),
				currentModel,
				activeGear,
				strict: strictMode,
				unlockPending,
				unlockWatermark,
				branchEntries: ctx.sessionManager.getBranch(),
				config,
				configPath,
				cwd: currentCwd ?? process.cwd(),
				settingsPath,
				cachePath,
				errorsPath,
				liveRefresh: Boolean(params.liveRefresh),
				peerActiveTiers: getSessionPeers(),
				bearingsActive,
				piEvents: pi.events,
				nowMs: nowFn(),
			});
			const rendered = formatGearDoctorReport(report);

			if (!params.fix) {
				return {
					content: [{ type: "text", text: rendered }],
					details: { ok: true, report },
				};
			}

			if (config.disableModelDoctorFix) {
				return {
					content: [
						{
							type: "text",
							text: `${rendered}\n\ngear_doctor refused fix=true (disableModelDoctorFix=true). Ask the human to run \`/gear doctor --fix\`.`,
						},
					],
					details: { ok: false, code: "model_doctor_fix_disabled", report },
				};
			}

			if (!report.settingsPatch.parseableJson) {
				return {
					content: [
						{
							type: "text",
							text: `${rendered}\n\nCannot auto-fix ${report.settingsPatch.settingsPath}: ${report.settingsPatch.parseError ?? "JSON parse error"}. Apply manually:\n${report.settingsPatch.snippetJson}`,
						},
					],
					details: { ok: false, code: "settings_unparseable", report },
				};
			}

			if (!report.settingsPatch.needsFix) {
				return {
					content: [
						{
							type: "text",
							text: `${rendered}\n\n✓ ${report.settingsPatch.settingsPath} already matches recommended pi-gear resilience settings; no write needed.`,
						},
					],
					details: { ok: true, changed: false, report },
				};
			}

			const previewLines = report.settingsPatch.changes.map(
				(c) => `  • ${c.key}: ${String(c.current)} → ${String(c.target)}`,
			);
			if (!ctx.hasUI || typeof ctx.ui.confirm !== "function") {
				return {
					content: [
						{
							type: "text",
							text: `${rendered}\n\nFix requires interactive confirmation. Ask the human to run \`/gear doctor --fix\` or apply:\n${report.settingsPatch.snippetJson}`,
						},
					],
					details: { ok: false, code: "confirmation_required", report },
				};
			}
			const confirmed = await ctx.ui.confirm(
				`Apply pi-gear resilience patch to ${report.settingsPatch.settingsPath}?`,
				`${previewLines.join("\n")}\n\n(Requested by gear_doctor; saves backup to ${report.settingsPatch.settingsPath}.bak.)`,
			);
			if (!confirmed) {
				return {
					content: [
						{
							type: "text",
							text: `${rendered}\n\nHuman declined the settings.json fix; no files were modified.`,
						},
					],
					details: { ok: false, code: "user_declined", report },
				};
			}

			const applied = applySettingsPatch(settingsPath);
			if (!applied.ok) {
				return {
					content: [{ type: "text", text: `${rendered}\n\nFix failed: ${applied.reason}` }],
					details: { ok: false, code: "apply_failed", reason: applied.reason, report },
				};
			}
			if (ctx.hasUI) {
				ctx.ui.notify(`⚙︎ gear_doctor updated ${settingsPath} (resilience settings applied).`, "info");
			}
			return {
				content: [
					{
						type: "text",
						text: `${rendered}\n\n✓ Updated ${settingsPath}:\n${previewLines.join("\n")}${applied.backupPath ? `\n  Backup saved: ${applied.backupPath}` : ""}`,
					},
				],
				details: { ok: true, changed: true, applied, report },
			};
		},
	});
}
