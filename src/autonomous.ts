import type { GearConfigFile, GearMode } from "./types.ts";

export const GEAR_SPEED_RANK: Record<Exclude<GearMode, "async">, number> = {
	slow: 0,
	normal: 1,
	fast: 2,
	ultrafast: 3,
};

export interface ResolvedAutonomousConfig {
	enabled: boolean;
	gearSpeedBaseline: Exclude<GearMode, "async">;
	gearSpeedBaselineDynamic: boolean;
	allowDiscretionaryGearDownShift: boolean;
	allowDiscretionaryGearUpShift: boolean;
	gearMaxAutonomousSpeed: Exclude<GearMode, "async">;
	autoDownShift: boolean;
	autoGearSpeedTarget: Exclude<GearMode, "async">;
	humanOverrideLockMode: "none" | "graceWindow" | "hard";
	humanOverrideGraceMinutes: number;
	humanOverrideGraceTurns: number;
	gearShiftCooldownTurns: number;
	shiftRequiresReason: boolean;
	autonomousUpShiftTTLTurns: number;
	autonomousUpShiftTTLMinutes: number;
	autonomousUpShiftBudgetUsd?: number;
	autonomousUpShiftBudgetMode: "fixed" | "earned" | "hybrid";
	earnedCreditRatio: number;
	autonomousUpShiftBudgetMaxUsd?: number;
	earnedCreditMinIdleSeconds: number;
	allowAutonomousUnlock: boolean;
	subAgentGearInheritance: "baseline" | "inherit" | "autoTarget";
}

export function resolveAutonomousConfig(config: GearConfigFile): ResolvedAutonomousConfig {
	const enabled =
		config.allowAutonomousGearShifting !== undefined
			? Boolean(config.allowAutonomousGearShifting)
			: config.enableGearShiftTool !== undefined
				? Boolean(config.enableGearShiftTool)
				: true;
	const baselineRaw = config.gearSpeedBaseline as GearMode | undefined;
	const gearSpeedBaseline: Exclude<GearMode, "async"> =
		baselineRaw && baselineRaw !== "async" ? baselineRaw : "normal";
	const maxRaw = config.gearMaxAutonomousSpeed as GearMode | undefined;
	const gearMaxAutonomousSpeed: Exclude<GearMode, "async"> =
		maxRaw && maxRaw !== "async" ? maxRaw : "ultrafast";
	const targetRaw = config.autoGearSpeedTarget as GearMode | undefined;
	const autoGearSpeedTarget: Exclude<GearMode, "async"> =
		targetRaw && targetRaw !== "async" ? targetRaw : "slow";

	const rawMode = config.autonomousUpShiftBudgetMode;
	const autonomousUpShiftBudgetMode: "fixed" | "earned" | "hybrid" =
		rawMode === "earned" || rawMode === "hybrid" || rawMode === "fixed" ? rawMode : "fixed";
	const rawRatio = typeof config.earnedCreditRatio === "number" && Number.isFinite(config.earnedCreditRatio)
		? Math.max(0, Math.min(1, config.earnedCreditRatio))
		: 0.5;

	return {
		enabled,
		gearSpeedBaseline,
		gearSpeedBaselineDynamic: config.gearSpeedBaselineDynamic !== false,
		allowDiscretionaryGearDownShift: config.allowDiscretionaryGearDownShift !== false,
		allowDiscretionaryGearUpShift: Boolean(config.allowDiscretionaryGearUpShift),
		gearMaxAutonomousSpeed,
		autoDownShift: config.autoDownShift !== false,
		autoGearSpeedTarget,
		humanOverrideLockMode: config.humanOverrideLockMode ?? "graceWindow",
		humanOverrideGraceMinutes: config.humanOverrideGraceMinutes ?? 10,
		humanOverrideGraceTurns: config.humanOverrideGraceTurns ?? 2,
		gearShiftCooldownTurns: config.gearShiftCooldownTurns ?? 3,
		shiftRequiresReason: config.shiftRequiresReason !== false,
		autonomousUpShiftTTLTurns: config.autonomousUpShiftTTLTurns ?? 10,
		autonomousUpShiftTTLMinutes: config.autonomousUpShiftTTLMinutes ?? 5,
		autonomousUpShiftBudgetUsd: config.autonomousUpShiftBudgetUsd,
		autonomousUpShiftBudgetMode,
		earnedCreditRatio: rawRatio,
		autonomousUpShiftBudgetMaxUsd: config.autonomousUpShiftBudgetMaxUsd,
		earnedCreditMinIdleSeconds:
			typeof config.earnedCreditMinIdleSeconds === "number" && Number.isFinite(config.earnedCreditMinIdleSeconds)
				? Math.max(0, config.earnedCreditMinIdleSeconds)
				: 120,
		allowAutonomousUnlock: config.allowAutonomousUnlock !== false,
		subAgentGearInheritance: config.subAgentGearInheritance ?? "baseline",
	};
}

export function computeEffectiveUpshiftBudgetUsd(
	cfg: ResolvedAutonomousConfig,
	modelDownShiftSavedUsd: number,
): number | undefined {
	const earned = Math.max(0, modelDownShiftSavedUsd) * cfg.earnedCreditRatio;
	const capCeiling = (val: number) =>
		typeof cfg.autonomousUpShiftBudgetMaxUsd === "number" && cfg.autonomousUpShiftBudgetMaxUsd >= 0
			? Math.min(cfg.autonomousUpShiftBudgetMaxUsd, val)
			: val;

	if (cfg.autonomousUpShiftBudgetMode === "earned") {
		return capCeiling(earned);
	}
	if (cfg.autonomousUpShiftBudgetMode === "hybrid") {
		return capCeiling((cfg.autonomousUpShiftBudgetUsd ?? 0) + earned);
	}
	return cfg.autonomousUpShiftBudgetUsd;
}

export function computeEffectiveBaseline(
	cfg: ResolvedAutonomousConfig,
	humanGear: GearMode | undefined,
): Exclude<GearMode, "async"> {
	if (cfg.gearSpeedBaselineDynamic && humanGear && humanGear !== "async") {
		return humanGear;
	}
	return cfg.gearSpeedBaseline;
}

export function isWithinHumanOverrideLock(input: {
	cfg: ResolvedAutonomousConfig;
	humanSetAt?: number;
	turnsSinceHumanShift: number;
	nowMs?: number;
}): { locked: boolean; reason?: string } {
	if (input.humanSetAt === undefined) return { locked: false };
	if (input.cfg.humanOverrideLockMode === "none") return { locked: false };
	if (input.cfg.humanOverrideLockMode === "hard") {
		return { locked: true, reason: "humanOverrideLockMode=hard (human-pinned until human unlocks or changes gear)" };
	}
	// graceWindow
	const now = input.nowMs ?? Date.now();
	const elapsedMs = now - input.humanSetAt;
	const graceMs = Math.max(0, input.cfg.humanOverrideGraceMinutes) * 60 * 1000;
	const withinTime = graceMs > 0 && elapsedMs < graceMs;
	const withinTurns = input.cfg.humanOverrideGraceTurns > 0 && input.turnsSinceHumanShift < input.cfg.humanOverrideGraceTurns;
	if (withinTime || withinTurns) {
		return {
			locked: true,
			reason: `humanOverrideLockMode=graceWindow (${Math.max(0, Math.ceil((graceMs - elapsedMs) / 60000))}m / ${Math.max(0, input.cfg.humanOverrideGraceTurns - input.turnsSinceHumanShift)} turns remaining)`,
		};
	}
	return { locked: false };
}

export interface EvaluateModelGearShiftInput {
	cfg: ResolvedAutonomousConfig;
	targetGear: Exclude<GearMode, "async">;
	reason?: string;
	currentGear: Exclude<GearMode, "async">;
	humanGear?: GearMode;
	humanSetAt?: number;
	turnsSinceHumanShift: number;
	turnsSinceLastModelShift: number;
	targetSupported: boolean;
	targetUnsupportedReason?: string;
	autonomousUpShiftSpendUsd: number;
	modelDownShiftSavedUsd?: number;
	nowMs?: number;
}

export type EvaluateModelGearShiftResult =
	| { allowed: true; baseline: Exclude<GearMode, "async">; isReturnToBaseline: boolean; isUpShiftAboveBaseline: boolean }
	| { allowed: false; code: string; reason: string };

export function evaluateModelGearShift(input: EvaluateModelGearShiftInput): EvaluateModelGearShiftResult {
	const { cfg, targetGear } = input;
	if (!cfg.enabled) {
		return {
			allowed: false,
			code: "autonomous_disabled",
			reason: "Autonomous gear shifting is disabled (allowAutonomousGearShifting=false).",
		};
	}

	if (cfg.shiftRequiresReason && (!input.reason || input.reason.trim().length < 3)) {
		return {
			allowed: false,
			code: "reason_required",
			reason: "A short non-empty `reason` explaining why the shift helps is required (shiftRequiresReason=true).",
		};
	}

	if (!input.targetSupported) {
		return {
			allowed: false,
			code: "unsupported_target",
			reason: input.targetUnsupportedReason ?? `Target gear "${targetGear}" is unsupported on this model/auth.`,
		};
	}

	const baseline = computeEffectiveBaseline(cfg, input.humanGear);
	if (targetGear === input.currentGear) {
		return {
			allowed: true,
			baseline,
			isReturnToBaseline: false,
			isUpShiftAboveBaseline: false,
		};
	}
	const baselineRank = GEAR_SPEED_RANK[baseline];
	const targetRank = GEAR_SPEED_RANK[targetGear];
	const currentRank = GEAR_SPEED_RANK[input.currentGear];

	const isReturnToBaseline = targetGear === baseline && currentRank !== baselineRank;
	const isDownShift = targetRank < baselineRank;
	const isUpShiftAboveBaseline = targetRank > baselineRank;

	// Lock check (returning to baseline from a model downshift is permitted unless hard-locked by human?
	// No: if human set hard lock, human set baseline already; if model had downshifted earlier, returning to baseline restores human's own baseline!)
	const lock = isWithinHumanOverrideLock({
		cfg,
		humanSetAt: input.humanSetAt,
		turnsSinceHumanShift: input.turnsSinceHumanShift,
		nowMs: input.nowMs,
	});
	if (lock.locked && !isReturnToBaseline) {
		return {
			allowed: false,
			code: "human_override_locked",
			reason: `Cannot shift right now: ${lock.reason}.`,
		};
	}

	// Cooldown between consecutive model shifts (returning to baseline is exempted so TTL/baseline recovery works cleanly)
	if (
		!isReturnToBaseline &&
		cfg.gearShiftCooldownTurns > 0 &&
		input.turnsSinceLastModelShift < cfg.gearShiftCooldownTurns
	) {
		const waitTurns = cfg.gearShiftCooldownTurns - input.turnsSinceLastModelShift;
		return {
			allowed: false,
			code: "cooldown_active",
			reason: `Gear shift cooldown active (${waitTurns} turn(s) remaining before next autonomous shift).`,
		};
	}

	if (GEAR_SPEED_RANK[targetGear] > GEAR_SPEED_RANK[cfg.gearMaxAutonomousSpeed]) {
		return {
			allowed: false,
			code: "exceeds_max_speed",
			reason: `Requested gear "${targetGear}" exceeds gearMaxAutonomousSpeed ("${cfg.gearMaxAutonomousSpeed}").`,
		};
	}

	if (isDownShift && !cfg.allowDiscretionaryGearDownShift) {
		return {
			allowed: false,
			code: "downshift_disabled",
			reason: "Discretionary downshifting is disabled (allowDiscretionaryGearDownShift=false).",
		};
	}

	if (isUpShiftAboveBaseline) {
		if (!cfg.allowDiscretionaryGearUpShift) {
			return {
				allowed: false,
				code: "upshift_disabled",
				reason: `Discretionary upshifting above baseline (${baseline}) is disabled (allowDiscretionaryGearUpShift=false). Returning to ${baseline} from a downshift is allowed.`,
			};
		}
		const effectiveBudget = computeEffectiveUpshiftBudgetUsd(cfg, input.modelDownShiftSavedUsd ?? 0);
		if (typeof effectiveBudget === "number" && effectiveBudget >= 0 && input.autonomousUpShiftSpendUsd >= effectiveBudget) {
			const detail =
				cfg.autonomousUpShiftBudgetMode === "earned" && effectiveBudget <= 0
					? "No earned upshift budget yet — proactive unattended slow savings earn upshift credit first."
					: `Session autonomous upshift budget ($${effectiveBudget.toFixed(4)} [${cfg.autonomousUpShiftBudgetMode}]) exhausted ($${input.autonomousUpShiftSpendUsd.toFixed(4)} spent).`;
			return {
				allowed: false,
				code: "upshift_budget_exhausted",
				reason: detail,
			};
		}
	}

	return {
		allowed: true,
		baseline,
		isReturnToBaseline,
		isUpShiftAboveBaseline,
	};
}

export function checkAutonomousUpshiftExpiry(input: {
	cfg: ResolvedAutonomousConfig;
	modelGear?: GearMode;
	modelSetAt?: number;
	baseline: Exclude<GearMode, "async">;
	turnsSinceModelShift: number;
	autonomousUpShiftSpendUsd: number;
	modelDownShiftSavedUsd?: number;
	nowMs?: number;
}): { expired: boolean; reason?: string } {
	if (!input.modelGear || input.modelGear === "async") return { expired: false };
	if (GEAR_SPEED_RANK[input.modelGear] <= GEAR_SPEED_RANK[input.baseline]) return { expired: false };

	const effectiveBudget = computeEffectiveUpshiftBudgetUsd(input.cfg, input.modelDownShiftSavedUsd ?? 0);
	if (
		typeof effectiveBudget === "number" &&
		effectiveBudget >= 0 &&
		input.autonomousUpShiftSpendUsd >= effectiveBudget
	) {
		return {
			expired: true,
			reason: `upshift budget ($${effectiveBudget.toFixed(4)} [${input.cfg.autonomousUpShiftBudgetMode}]) reached`,
		};
	}
	if (input.cfg.autonomousUpShiftTTLTurns > 0 && input.turnsSinceModelShift >= input.cfg.autonomousUpShiftTTLTurns) {
		return {
			expired: true,
			reason: `upshift TTL (${input.cfg.autonomousUpShiftTTLTurns} turns) elapsed`,
		};
	}
	const now = input.nowMs ?? Date.now();
	if (
		input.cfg.autonomousUpShiftTTLMinutes > 0 &&
		input.modelSetAt !== undefined &&
		now - input.modelSetAt >= input.cfg.autonomousUpShiftTTLMinutes * 60 * 1000
	) {
		return {
			expired: true,
			reason: `upshift TTL (${input.cfg.autonomousUpShiftTTLMinutes}m) elapsed`,
		};
	}
	return { expired: false };
}

export function shouldEmitAutoDownShiftReminder(input: {
	cfg: ResolvedAutonomousConfig;
	activeGear: GearMode;
	humanGear?: GearMode;
	humanSetAt?: number;
	turnsSinceHumanShift: number;
	targetSupported: boolean;
	turnsSinceLastReminder: number;
	nowMs?: number;
}): boolean {
	if (!input.cfg.enabled || !input.cfg.autoDownShift || !input.cfg.allowDiscretionaryGearDownShift) {
		return false;
	}
	if (!input.targetSupported) return false;
	if (input.activeGear === "async") return false;
	if (GEAR_SPEED_RANK[input.activeGear] <= GEAR_SPEED_RANK[input.cfg.autoGearSpeedTarget]) {
		return false;
	}
	const lock = isWithinHumanOverrideLock({
		cfg: input.cfg,
		humanSetAt: input.humanSetAt,
		turnsSinceHumanShift: input.turnsSinceHumanShift,
		nowMs: input.nowMs,
	});
	if (lock.locked) return false;
	// Throttle reminders so we don't spam every sub-step
	if (input.turnsSinceLastReminder < 4) return false;
	return true;
}

export function buildTailSituationalNote(input: {
	activeGear: GearMode;
	baseline: Exclude<GearMode, "async">;
	attribution: "human" | "model" | "auto-slow";
	modelReason?: string;
	triggerSource: "human_interactive" | "background_continuation" | "custom_trigger";
	humanIdleSeconds: number;
	includeAutoDownShiftHint: boolean;
	autoTarget: Exclude<GearMode, "async">;
	bearingsActive?: boolean;
	pinnedSlip?: { provider?: string; allowAutonomousUnlock: boolean };
	branchEncryptedPin?: { allowAutonomousUnlock: boolean };
}): string {
	const baselineGap =
		input.activeGear === input.baseline
			? "at_baseline"
			: input.activeGear === "async"
				? "async"
				: GEAR_SPEED_RANK[input.activeGear] < GEAR_SPEED_RANK[input.baseline]
					? `below_baseline (${input.activeGear} < ${input.baseline})`
					: `above_baseline (${input.activeGear} > ${input.baseline})`;

	const extras: string[] = [];
	if (input.pinnedSlip) {
		const prov = input.pinnedSlip.provider ?? "the initial endpoint";
		extras.push(
			input.pinnedSlip.allowAutonomousUnlock
				? `encrypted_pin: session slipped to 1× because earlier encrypted reasoning is bound to ${prov}; call set_gear(gear="${input.activeGear}", unlock=true, reason="...") to strip pre-unlock blobs outbound (history stays intact; 1-turn cache rebuild)`
				: `encrypted_pin: session slipped to 1× (bound to ${prov}); autonomous unlock is disabled (human can run /${input.activeGear} unlock)`,
		);
	} else if (input.branchEncryptedPin) {
		extras.push(
			input.branchEncryptedPin.allowAutonomousUnlock
				? `encrypted_pin: branch has provider-bound encrypted reasoning; shifting across OpenRouter endpoints requires unlock=true on set_gear`
				: `encrypted_pin: branch has provider-bound encrypted reasoning (autonomous unlock disabled)`,
		);
	}
	if (input.includeAutoDownShiftHint) {
		extras.push(
			`hint: running unattended or above cost target; if latency does not bind, you may call set_gear(gear="${input.autoTarget}",${input.branchEncryptedPin?.allowAutonomousUnlock ? " unlock=true," : ""} reason="...") to save ~50% (you can return to "${input.baseline}" anytime).`,
		);
	}

	// When pi-bearings is active, yield pi-gear's duplicate baseline/trigger/idle telemetry
	// and emit only actionable hints or encrypted-pin diagnostics when present.
	if (input.bearingsActive) {
		if (extras.length === 0) return "";
		return `[pi-gear advisory — serving latency/cost only] · ${extras.join(" · ")}`;
	}

	const parts = [
		`[pi-gear situational telemetry — serving latency/cost only, never thinking depth]`,
		`active_gear=${input.activeGear} (${input.attribution}${input.modelReason ? `: ${input.modelReason}` : ""})`,
		`baseline=${input.baseline}`,
		`baseline_gap=${baselineGap}`,
		`trigger_source=${input.triggerSource}`,
		`human_idle_seconds=${Math.max(0, Math.round(input.humanIdleSeconds))}`,
		...extras,
	];
	return parts.join(" · ");
}

/**
 * Append situational telemetry to the content of the final `user` or `toolResult` message
 * in-memory (shallow-cloning only that message) instead of inserting a trailing `role: "custom"`
 * message, which `convertToLlm()` would turn into an extra `role: "user"` turn after a `toolResult`.
 */
export function appendTailTelemetryToMessages(messages: unknown[], note: string): unknown[] | undefined {
	if (!Array.isArray(messages) || messages.length === 0) return undefined;
	const lastIdx = messages.length - 1;
	const lastRaw = messages[lastIdx];
	if (!lastRaw || typeof lastRaw !== "object" || Array.isArray(lastRaw)) return undefined;
	const last = lastRaw as Record<string, unknown>;
	if (last.role !== "user" && last.role !== "toolResult") return undefined;

	const cloned = [...messages];
	const nextMsg: Record<string, unknown> = { ...last };
	if (typeof last.content === "string") {
		nextMsg.content = `${last.content}\n\n${note}`;
	} else if (Array.isArray(last.content)) {
		nextMsg.content = [...last.content, { type: "text", text: `\n\n${note}` }];
	} else {
		nextMsg.content = [{ type: "text", text: note }];
	}
	cloned[lastIdx] = nextMsg;
	return cloned;
}
