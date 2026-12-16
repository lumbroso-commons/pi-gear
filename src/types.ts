import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type GearMode = "async" | "slow" | "normal" | "fast" | "ultrafast";
export type CapabilitySupport = "supported" | "unsupported" | "unknown";

// ─── RFC-0001 Rev 6: Zero-Dependency Dual-Channel pi.events Protocol (protocol: 1) ─

export type PiServiceTier = "async" | "flex" | "standard" | "priority" | "ultrafast";
export type PiServiceTierVerification = "idle" | "armed" | "engaged" | "slipped" | "unverified";
export type PiServiceTierSlipCause = "busy" | "zdr" | "bound" | "quota" | "unsupported" | "unknown";
export type PiServiceTierAttribution = "human" | "model" | "schedule";

export interface PiServiceTierStateEvent {
	protocol: 1;
	source: string;
	requestedTier: PiServiceTier;
	displayLabel?: string;
	/** ADR-0009 / pi-bearings synergy: effective baseline service tier & who set current gear. */
	baselineTier?: PiServiceTier;
	attribution?: PiServiceTierAttribution;
	strict?: boolean;
	paused?: boolean;
	provider?: string;
	modelId?: string;
	sessionId?: string;
	verification: PiServiceTierVerification;
	servedTier?: string;
	slipCause?: PiServiceTierSlipCause;
	expectedMultiplier?: number;
	timestamp: number;
}

export interface PiServiceTierTurnEvent {
	protocol: 1;
	source: string;
	provider?: string;
	modelId?: string;
	virtualModelId?: string;
	sessionId?: string;
	turnSeq?: number;
	responseId?: string;
	messageTimestamp?: number;
	requestedTier: PiServiceTier;
	attribution?: PiServiceTierAttribution;
	servedTier?: string;
	verification: Exclude<PiServiceTierVerification, "idle" | "armed">;
	slipCause?: PiServiceTierSlipCause;
	billedMultiplier?: number;
	expectedMultiplier?: number;
	timestamp: number;
}

export interface PiServiceTierQueryEvent {
	protocol: 1;
	source?: string;
	protocols?: number[];
	sessionId?: string;
	/** Deprecated alias for `source`; accepted for backward compatibility. */
	requester?: string;
}

export interface PiGearChangedEvent {
	protocol: 1;
	previousGear: string;
	gear: string;
	attribution?: "human" | "model";
	unlockArmed?: boolean;
	reason?: string;
	incidentCode?: string;
	timestamp: number;
}

export interface PiGearCachePoolShiftEvent {
	protocol: 1;
	fromPool: string;
	toPool: string;
	contextTokens: number;
	estimatedRebuildUsd?: number;
	timestamp: number;
}

export interface PiGearPrivacyObservationEvent {
	protocol: 1;
	kind: "zdr_passive_fallback" | "strict_zdr_blocked" | "fp4_filtered" | "model_drift";
	modelId: string;
	expectedProvider?: string;
	observedProvider?: string;
	incidentCode?: string;
	timestamp: number;
}

export interface PiGearUnlockEvent {
	protocol: 1;
	phase: "armed" | "bound";
	watermarkIndex?: number;
	strippedMessages?: number;
	timestamp: number;
}

export function gearToServiceTier(gear: GearMode): PiServiceTier {
	switch (gear) {
		case "async":
			return "async";
		case "slow":
			return "flex";
		case "normal":
			return "standard";
		case "fast":
			return "priority";
		case "ultrafast":
			return "ultrafast";
	}
}

export type PiModelApi =
	| "openai-completions"
	| "openai-responses"
	| "azure-openai-responses"
	| "anthropic-messages"
	| "bedrock-converse-stream"
	| "google-generative-ai"
	| "google-vertex"
	| string;

export type SurfaceId =
	| "openai-direct"
	| "azure-openai"
	| "anthropic-direct"
	| "aws-bedrock"
	| "claude-platform-aws"
	| "google-dev"
	| "google-vertex"
	| "openrouter"
	| "deepseek-direct"
	| "xai"
	| "groq"
	| "cerebras"
	| "fireworks"
	| "mistral"
	| "together"
	| "cohere"
	| "moonshotai"
	| "zai";

export type AccountPredicate = "zdr_required" | "anthropic_priority_committed" | "subscription_oauth";

export type WireBinding =
	| { kind: "body"; field: "service_tier" | "speed"; value: string; extras?: Record<string, unknown> }
	| { kind: "google-genai-config"; serviceTier: "flex" | "priority" | "standard" }
	| { kind: "headers"; headers: Record<string, string> }
	| { kind: "bedrock-converse"; serviceTierType: "flex" | "priority" | "default" }
	| {
			kind: "openrouter";
			serviceTier: "flex" | "priority" | "ultrafast" | "default";
			strictAllowFallbacks?: false;
			quantizations?: string[];
	  }
	| { kind: "deployment-alias"; targetDeploymentSuffix: string; attestedSameCheckpoint: true }
	| { kind: "async-job"; mode: "batch" | "deferred"; endpoint: string; completionWindow?: string }
	| { kind: "time-window"; utcPeakSchedule: string };

export interface ServedTierSpec {
	sources: Array<
		| "json.service_tier"
		| "json.serviceTier.type"
		| "json.usage.service_tier"
		| "json.usage.speed"
		| "header.x-gemini-service-tier"
		| "chunk.usageMetadata.serviceTier"
		| "chunk.usageMetadata.trafficType"
		| "none"
	>;
	engagedValues: string[];
	slippedValues?: string[];
	modelCheckField: "json.model" | "chunk.modelVersion" | "provider-echoes-nothing";
}

export interface ModelEligibilityRule {
	id: string;
	match: { type: "prefix" | "regex" | "all"; pattern?: string };
	accountPredicate?: AccountPredicate;
	status: CapabilitySupport;
	priceMultiplier?: number;
	extraHeaders?: Record<string, string>;
	wireOverride?: WireBinding;
	reason: string;
	lastVerified: string;
	validUntil?: string;
	afterValidUntil?: { status: "supported" | "unknown"; priceMultiplier?: number };
}

export interface SurfaceGearPolicy {
	surface: SurfaceId;
	gear: GearMode;
	defaultWire?: WireBinding;
	verify: ServedTierSpec;
	fallbackBehavior: "spillover" | "documented-downgrade" | "hard-error" | "none";
	cachePool?: string;
	zdrCompatible: boolean;
	strictSupported: boolean;
	probe?: { method: "canary" | "docs-only"; maxCostUsd?: number };
	rules: ModelEligibilityRule[];
	sourceDocUrl: string;
}

export interface GearConfigFile {
	zdrRequired?: boolean;
	/** Default true: sends provider.data_collection="deny" on OpenRouter to block training & human-review endpoints. */
	blockHumanReview?: boolean;
	allowDataCollection?: boolean;
	/** Opt-in persistent permission for cross-endpoint encrypted reasoning migration (/gear unlock). */
	allowCrossEndpointMigrate?: boolean;
	/** Default true (ADR-0005 Option B): softly prefer a switchable provider family on OpenRouter normal when zdrRequired is false. */
	preferSwitchableFamily?: boolean;
	quietNotices?: boolean;
	quietZdrNotice?: boolean;
	anthropicPriorityCommitted?: boolean;
	cacheWarningMinUsd?: number;
	quietCacheNotice?: boolean;
	/** Opt-in local-time overnight schedule window, e.g. "23:00-07:00" (ADR-0001). */
	autoSlowWindow?: string;

	// ─── ADR-0005 QST-AGENT-SELF-SHIFTING / ADR-0009 Autonomous Gear Controls ─
	/** Master gate (alias `enableGearShiftTool`), defaults to true. */
	allowAutonomousGearShifting?: boolean;
	enableGearShiftTool?: boolean;
	/** Static fallback baseline when gearSpeedBaselineDynamic is false (default "normal"). */
	gearSpeedBaseline?: GearMode;
	/** Default true: baseline dynamically tracks whatever gear the human last set in this session. */
	gearSpeedBaselineDynamic?: boolean;
	/** Default true: allows model to downshift below baseline (e.g. slow). */
	allowDiscretionaryGearDownShift?: boolean;
	/** Default false: allows model to upshift above baseline (fast / ultrafast). */
	allowDiscretionaryGearUpShift?: boolean;
	/** Highest gear a model may target autonomously (default "ultrafast"). */
	gearMaxAutonomousSpeed?: Exclude<GearMode, "async">;
	/** Default true: reminds model when eligible to downshift toward autoGearSpeedTarget. */
	autoDownShift?: boolean;
	/** Target gear for autoDownShift reminders (default "slow"). */
	autoGearSpeedTarget?: Exclude<GearMode, "async">;
	/** How recent human shifts lock out autonomous shifts/reminders: "none" | "graceWindow" (default) | "hard". */
	humanOverrideLockMode?: "none" | "graceWindow" | "hard";
	/** Grace window minutes after a human gear shift (default 10). */
	humanOverrideGraceMinutes?: number;
	/** Grace window turns after a human gear shift (default 2). */
	humanOverrideGraceTurns?: number;
	/** Minimum turns between autonomous model shifts (default 3). */
	gearShiftCooldownTurns?: number;
	/** Require a structured reason string on every model shift (default true). */
	shiftRequiresReason?: boolean;
	/** Auto-revert model-initiated upshifts after N turns (default 10; 0 disables turn TTL). */
	autonomousUpShiftTTLTurns?: number;
	/** Auto-revert model-initiated upshifts after N minutes (default 5; 0 disables time TTL). */
	autonomousUpShiftTTLMinutes?: number;
	/** Optional hard USD circuit breaker on model-initiated upshift spend per session. */
	autonomousUpShiftBudgetUsd?: number;
	/**
	 * How model-initiated upshift budgets are funded (ADR-0010 QST-EARNED-UPSHIFT-BUDGET):
	 * - "fixed" (default): uses explicit `autonomousUpShiftBudgetUsd` only.
	 * - "earned": requires proactive unattended `modelDownShiftSavedUsd` first (0 if human always sets slow).
	 * - "hybrid": `autonomousUpShiftBudgetUsd` base + earned credit from `modelDownShiftSavedUsd`.
	 */
	autonomousUpShiftBudgetMode?: "fixed" | "earned" | "hybrid";
	/** Fraction of unattended model-initiated slow savings unlocked as fast budget in earned/hybrid modes (default 0.5). */
	earnedCreditRatio?: number;
	/** Optional hard ceiling on total upshift budget in earned/hybrid modes. */
	autonomousUpShiftBudgetMaxUsd?: number;
	/** Minimum human idle seconds for interactive-triggered turns to count as unattended for earned credit (default 120). */
	earnedCreditMinIdleSeconds?: number;
	/** Default true: allow models to pass `unlock: true` to `set_gear` when migrating an encrypted-pinned OpenRouter session across endpoints. */
	allowAutonomousUnlock?: boolean;
	/** Sub-agent inheritance policy via pi-agents:hooks:discover (default "baseline"). */
	subAgentGearInheritance?: "baseline" | "inherit" | "autoTarget";

	// ─── ADR-0011 Opt-In Autonomous Transport Drift Reporting ────────────────
	/** Default false: when explicitly set to true, allows models to file sanitized GitHub transport reports via `report_transport_issue`. */
	allowAutonomousTransportReports?: boolean;
	/** Rolling 24-hour cap on autonomous model-initiated reports (default 3). */
	autonomousReportMaxPer24h?: number;

	// ─── ADR-0013 /gear doctor & Granular /gear savings Ledger ───────────────
	/** Default true: record lightweight zero-secret turn/batch savings rows to `$PI_CODING_AGENT_DIR/gear-ledger.jsonl` (0o600). Set false to disable disk writes. */
	savingsLedger?: boolean;
	/** Default false: set true to prevent models from applying fixes via the `gear_doctor` tool (read-only diagnostics remain available). */
	disableModelDoctorFix?: boolean;
}

export interface GearStateEntry {
	gear: GearMode;
	strict?: boolean;
	autoRetry?: boolean;
	unlockPending?: boolean;
	unlockWatermark?: number;
	/** ADR-0009: separate human vs model gear attribution & timestamps */
	humanGear?: GearMode;
	humanSetAt?: number;
	humanManualOverride?: boolean;
	modelGear?: GearMode;
	modelSetAt?: number;
	modelReason?: string;
	autoSlowActive?: boolean;
	autonomousUpShiftSpendUsd?: number;
	/** ADR-0010: cumulative unattended savings earned by proactive model downshifts below baseline. */
	modelDownShiftSavedUsd?: number;
}

export interface OpenRouterEndpoint {
	tag?: string;
	provider_name?: string;
	service_tier?: string | null;
	quantization?: string | null;
	max_completion_tokens?: number | null;
	pricing?: {
		prompt?: string;
		completion?: string;
	};
}

export interface SwitchableProviderPreference {
	prefix: string;
	providerName?: string;
	standardTag: string;
	maxCompletionTokens?: number | null;
}

export interface CapabilityAssessment {
	support: CapabilitySupport;
	source: "static" | "cache" | "live" | "unknown";
	reason: string;
	supportedGears: GearMode[];
	surface?: SurfaceId;
	matchedRule?: ModelEligibilityRule;
	effectiveWire?: WireBinding;
	extraHeaders?: Record<string, string>;
	aliasedDeployment?: string;
	cachePool?: string;
}

export interface GearCacheFile {
	version: 1;
	models: Record<
		string,
		{
			fetchedAt: number;
			validUntil?: string;
			endpoints: OpenRouterEndpoint[];
		}
	>;
	zdr?: {
		fetchedAt: number;
		tagsByModel: Record<string, string[]>;
	};
	rejectedGears?: Record<
		string,
		{
			gear: GearMode;
			surface?: SurfaceId;
			modelId: string;
			reason: string;
			rejectedAt: number;
		}
	>;
}

export const GEAR_INCIDENT_KINDS = [
	"unsupported_gear",
	"unsupported_service_tier_rejected",
	"upstream_rate_limited",
	"strict_slip",
	"strict_zdr_blocked",
	"strict_encrypted_payload_pinned",
	"strict_capacity_blocked",
	"economy_stream_preempted",
	"model_drift",
	"silent_billing_slip",
	"fp4_endpoint_detected",
	"unverified_quantization_tiered",
	"unlock_pin_persisted",
	"switchable_pref_missed",
] as const;

export type GearIncidentKind = (typeof GEAR_INCIDENT_KINDS)[number];

export interface GearIncidentRecord {
	ts: string;
	code: string;
	kind: GearIncidentKind;
	provider: string;
	surface?: SurfaceId;
	modelId: string;
	requestedGear: GearMode;
	servedTier?: string;
	strict: boolean;
	detail: string;
	safeResponseHeaders?: Record<string, string>;
}

export interface ModelRef {
	provider?: string;
	id?: string;
	api?: PiModelApi;
	baseUrl?: string;
	isUsingOAuth?: boolean;
	cost?: {
		input?: number;
		output?: number;
		cacheRead?: number;
		cacheWrite?: number;
	};
}

export const CUSTOM_ENTRY_TYPE = "pi-gear.state";
export const VALID_GEARS = new Set<GearMode>(["async", "slow", "normal", "fast", "ultrafast"]);
export const DEFAULT_TIER_MAX_OUTPUT_TOKENS = 65536;
export const OPENROUTER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_CACHE_WARNING_MIN_USD = 0.5;
export const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const BANNED_QUANTIZATIONS = new Set(["fp4", "mxfp4", "nvfp4", "int4"]);
export const ALLOWED_NON_FP4_QUANTIZATIONS = ["int8", "fp6", "fp8", "mxfp8", "fp16", "bf16", "fp32", "unknown"];

export const DEFAULT_GEAR_CACHE_PATH = join(homedir(), ".pi", "agent", "gear-cache.json");
export const DEFAULT_GEAR_ERRORS_PATH = join(homedir(), ".pi", "agent", "gear-errors.jsonl");
export const DEFAULT_GEAR_REPORTED_PATH = join(homedir(), ".pi", "agent", "gear-reported.jsonl");
export const DEFAULT_GEAR_CONFIG_PATH = join(homedir(), ".pi", "agent", "gear.json");

export function resolveDefaultAgentDir(): string {
	const envDir = process.env.PI_CODING_AGENT_DIR?.trim();
	return envDir || join(homedir(), ".pi", "agent");
}

export function resolveDefaultLedgerPath(): string {
	return join(resolveDefaultAgentDir(), "gear-ledger.jsonl");
}

export function resolveDefaultSettingsPath(): string {
	return join(resolveDefaultAgentDir(), "settings.json");
}

export function resolveDefaultSessionsDir(): string {
	return join(resolveDefaultAgentDir(), "sessions");
}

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

export function normalizeModelId(modelId: string | undefined): string {
	return (modelId ?? "").trim().toLowerCase();
}

export function parseGearMode(raw: string | undefined): GearMode | undefined {
	if (!raw) return undefined;
	return GEAR_ALIASES[raw.trim().toLowerCase()];
}

export interface ParsedGearCommand {
	action: "status" | "retry" | "receipt" | "report" | "doctor" | "savings" | "version" | "help" | "shift" | "invalid";
	gear?: GearMode;
	strict?: boolean;
	unlock?: boolean;
	receiptLimit?: number;
	reportList?: boolean;
	reportIncidentCode?: string;
	reportOpen?: boolean;
	reportGh?: boolean;
	reportFile?: string;
	doctorFix?: boolean;
	doctorYes?: boolean;
	doctorJson?: boolean;
	doctorLive?: boolean;
	savingsAction?: "summary" | "off" | "on" | "reset" | "prune";
	savingsWindow?: "today" | "7d" | "30d" | "all";
	savingsProject?: string;
	savingsAllProjects?: boolean;
	savingsByModel?: boolean;
	savingsJson?: boolean;
	savingsBackfill?: boolean;
	savingsYes?: boolean;
	savingsPruneDays?: number;
	raw?: string;
}

export function parseGearCommandArgs(args: string | undefined): ParsedGearCommand {
	const trimmed = (args ?? "").trim();
	if (!trimmed) return { action: "status" };
	const tokens = trimmed.split(/\s+/).filter(Boolean);

	if (tokens[0]!.toLowerCase() === "report") {
		let reportList = false;
		let reportIncidentCode: string | undefined;
		let reportOpen = false;
		let reportGh = false;
		let reportFile: string | undefined;
		for (let i = 1; i < tokens.length; i++) {
			const tok = tokens[i]!;
			const lower = tok.toLowerCase();
			if (lower === "list" || lower === "--list" || lower === "ls") {
				reportList = true;
			} else if (lower === "--open" || lower === "open") {
				reportOpen = true;
			} else if (lower === "--gh" || lower === "gh" || lower === "--submit") {
				reportGh = true;
			} else if (lower === "--file" || lower === "--out") {
				const nextTok = tokens[i + 1];
				if (!nextTok || nextTok.startsWith("--")) {
					return { action: "invalid", raw: trimmed };
				}
				reportFile = nextTok;
				i++;
			} else if (!reportIncidentCode && /^[A-Za-z0-9]{6,16}$/.test(tok)) {
				reportIncidentCode = tok.toUpperCase();
			} else {
				return { action: "invalid", raw: trimmed };
			}
		}
		return {
			action: "report",
			...(reportList ? { reportList } : {}),
			...(reportIncidentCode ? { reportIncidentCode } : {}),
			...(reportOpen ? { reportOpen } : {}),
			...(reportGh ? { reportGh } : {}),
			...(reportFile ? { reportFile } : {}),
		};
	}

	if (tokens[0]!.toLowerCase() === "doctor") {
		let doctorFix = false;
		let doctorYes = false;
		let doctorJson = false;
		let doctorLive = false;
		for (let i = 1; i < tokens.length; i++) {
			const lower = tokens[i]!.toLowerCase();
			if (lower === "--fix" || lower === "fix") doctorFix = true;
			else if (lower === "--yes" || lower === "-y" || lower === "yes") doctorYes = true;
			else if (lower === "--json") doctorJson = true;
			else if (lower === "--live") doctorLive = true;
			else return { action: "invalid", raw: trimmed };
		}
		return {
			action: "doctor",
			...(doctorFix ? { doctorFix } : {}),
			...(doctorYes ? { doctorYes } : {}),
			...(doctorJson ? { doctorJson } : {}),
			...(doctorLive ? { doctorLive } : {}),
		};
	}

	if (tokens[0]!.toLowerCase() === "savings" || tokens[0]!.toLowerCase() === "saving") {
		let savingsAction: "summary" | "off" | "on" | "reset" | "prune" = "summary";
		let savingsWindow: "today" | "7d" | "30d" | "all" | undefined;
		let savingsProject: string | undefined;
		let savingsAllProjects = false;
		let savingsByModel = false;
		let savingsJson = false;
		let savingsBackfill = false;
		let savingsYes = false;
		let savingsPruneDays: number | undefined;

		for (let i = 1; i < tokens.length; i++) {
			const tok = tokens[i]!;
			const lower = tok.toLowerCase();
			if (lower === "off" || lower === "disable") {
				savingsAction = "off";
			} else if (lower === "on" || lower === "enable") {
				savingsAction = "on";
			} else if (lower === "reset" || lower === "clear") {
				savingsAction = "reset";
			} else if (lower === "prune") {
				savingsAction = "prune";
				const nextTok = tokens[i + 1];
				if (nextTok && /^\d+$/.test(nextTok)) {
					savingsPruneDays = Number(nextTok);
					i++;
				}
			} else if (lower === "today" || lower === "1d" || lower === "day") {
				savingsWindow = "today";
			} else if (lower === "7d" || lower === "week") {
				savingsWindow = "7d";
			} else if (lower === "30d" || lower === "month") {
				savingsWindow = "30d";
			} else if (lower === "all" || lower === "all-time") {
				savingsWindow = "all";
			} else if (lower === "--all-projects" || lower === "all-projects") {
				savingsAllProjects = true;
			} else if (lower === "--by-model" || lower === "by-model") {
				savingsByModel = true;
			} else if (lower === "--json") {
				savingsJson = true;
			} else if (lower === "--backfill" || lower === "backfill") {
				savingsBackfill = true;
			} else if (lower === "--yes" || lower === "-y" || lower === "yes") {
				savingsYes = true;
			} else if (lower === "--project" || lower === "-p") {
				const nextTok = tokens[i + 1];
				if (!nextTok || nextTok.startsWith("--")) {
					return { action: "invalid", raw: trimmed };
				}
				savingsProject = nextTok;
				i++;
			} else if (lower.startsWith("--project=")) {
				const val = tok.slice("--project=".length).trim();
				if (!val) return { action: "invalid", raw: trimmed };
				savingsProject = val;
			} else if (lower === "--days") {
				const nextTok = tokens[i + 1];
				if (!nextTok || !/^\d+$/.test(nextTok)) {
					return { action: "invalid", raw: trimmed };
				}
				savingsPruneDays = Number(nextTok);
				i++;
			} else {
				return { action: "invalid", raw: trimmed };
			}
		}

		return {
			action: "savings",
			savingsAction,
			...(savingsWindow ? { savingsWindow } : {}),
			...(savingsProject ? { savingsProject } : {}),
			...(savingsAllProjects ? { savingsAllProjects } : {}),
			...(savingsByModel ? { savingsByModel } : {}),
			...(savingsJson ? { savingsJson } : {}),
			...(savingsBackfill ? { savingsBackfill } : {}),
			...(savingsYes ? { savingsYes } : {}),
			...(savingsPruneDays !== undefined ? { savingsPruneDays } : {}),
		};
	}

	let strict: boolean | undefined;
	let unlock: boolean | undefined;
	const remaining: string[] = [];
	for (const tok of tokens) {
		const lower = tok.toLowerCase();
		if (lower === "strict" || lower === "--strict") {
			strict = true;
		} else if (lower === "nostrict" || lower === "--no-strict" || lower === "no-strict") {
			strict = false;
		} else if (lower === "unlock" || lower === "--unlock") {
			unlock = true;
		} else {
			remaining.push(tok);
		}
	}

	if (remaining.length === 0) {
		return { action: "shift", strict, unlock };
	}
	if (remaining[0]!.toLowerCase() === "receipt" || remaining[0]!.toLowerCase() === "receipts") {
		if (remaining.length === 1) return { action: "receipt", receiptLimit: 5 };
		if (remaining.length === 2 && remaining[1]!.toLowerCase() === "all") {
			return { action: "receipt", receiptLimit: 10000 };
		}
		if (remaining.length === 2 && /^\d+$/.test(remaining[1]!)) {
			const n = Math.max(1, Math.min(10000, Number(remaining[1])));
			return { action: "receipt", receiptLimit: n };
		}
		return { action: "invalid", raw: trimmed };
	}
	if (remaining.length === 1) {
		const lower = remaining[0]!.toLowerCase();
		if (lower === "status") return { action: "status" };
		if (lower === "version" || lower === "about" || lower === "--version" || lower === "-v") {
			return { action: "version" };
		}
		if (lower === "help" || lower === "--help" || lower === "-h" || lower === "?") {
			return { action: "help" };
		}
		if (lower === "retry" || lower === "probe") return { action: "retry" };
		const gear = parseGearMode(remaining[0]);
		if (gear) return { action: "shift", gear, strict, unlock };
	}
	return { action: "invalid", raw: trimmed };
}

export function readGearConfig(configPath = DEFAULT_GEAR_CONFIG_PATH, projectDir?: string): GearConfigFile {
	let base: GearConfigFile = {};
	try {
		if (existsSync(configPath)) {
			const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<GearConfigFile>;
			if (parsed && typeof parsed === "object") base = parsed;
		}
	} catch {
		// Ignore malformed global config
	}
	if (projectDir) {
		const projectConfigPath = join(projectDir, ".pi", "gear.json");
		try {
			if (existsSync(projectConfigPath)) {
				const projParsed = JSON.parse(readFileSync(projectConfigPath, "utf8")) as Partial<GearConfigFile>;
				if (projParsed && typeof projParsed === "object") {
					base = { ...base, ...projParsed };
				}
			}
		} catch {
			// Ignore malformed project config
		}
	}
	return base;
}

export function extractBranchGearState(branchEntries: ReadonlyArray<unknown>): GearStateEntry | undefined {
	let restored: GearStateEntry | undefined;
	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		if (entry.type === "compaction" || entry.type === "branch_summary") {
			// Compaction / branch summary replaces encrypted message history and resets message array indices
			if (restored) {
				restored.unlockPending = false;
				restored.unlockWatermark = undefined;
			}
			continue;
		}
		if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
			const data = entry.data as Partial<GearStateEntry> | undefined;
			if (data?.gear && VALID_GEARS.has(data.gear)) {
				restored = {
					gear: data.gear,
					strict: data.strict,
					autoRetry: data.autoRetry,
					unlockPending: data.unlockPending,
					unlockWatermark: data.unlockWatermark,
					...(data.humanGear ? { humanGear: data.humanGear } : {}),
					...(data.humanSetAt !== undefined ? { humanSetAt: data.humanSetAt } : {}),
					...(data.humanManualOverride !== undefined ? { humanManualOverride: data.humanManualOverride } : {}),
					...(data.modelGear ? { modelGear: data.modelGear } : {}),
					...(data.modelSetAt !== undefined ? { modelSetAt: data.modelSetAt } : {}),
					...(data.modelReason !== undefined ? { modelReason: data.modelReason } : {}),
					...(data.autoSlowActive !== undefined ? { autoSlowActive: data.autoSlowActive } : {}),
					...(data.autonomousUpShiftSpendUsd !== undefined
						? { autonomousUpShiftSpendUsd: data.autonomousUpShiftSpendUsd }
						: {}),
					...(data.modelDownShiftSavedUsd !== undefined
						? { modelDownShiftSavedUsd: data.modelDownShiftSavedUsd }
						: {}),
				};
			}
		}
	}
	return restored;
}
