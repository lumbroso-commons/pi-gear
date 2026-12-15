import type { GearMode } from "./types.ts";

export interface ParsedAutoSlowWindow {
	startMinutes: number;
	endMinutes: number;
	raw: string;
}

/**
 * Parse local-time schedule window like "23:00-07:00" or "22:30 - 06:15".
 * Returns undefined on invalid syntax.
 */
export function parseAutoSlowWindow(raw: string | undefined): ParsedAutoSlowWindow | undefined {
	if (!raw || typeof raw !== "string") return undefined;
	const match = raw.trim().match(/^(\d{1,2}):(\d{2})\s*[-–to]+\s*(\d{1,2}):(\d{2})$/i);
	if (!match) return undefined;
	const sh = Number(match[1]);
	const sm = Number(match[2]);
	const eh = Number(match[3]);
	const em = Number(match[4]);
	if (sh > 23 || eh > 23 || sm > 59 || em > 59) return undefined;
	const startMinutes = sh * 60 + sm;
	const endMinutes = eh * 60 + em;
	if (startMinutes === endMinutes) return undefined;
	return { startMinutes, endMinutes, raw: raw.trim() };
}

export function isWithinAutoSlowWindow(windowStr: string | undefined, now: Date = new Date()): boolean {
	const parsed = parseAutoSlowWindow(windowStr);
	if (!parsed) return false;
	const mins = now.getHours() * 60 + now.getMinutes();
	if (parsed.startMinutes < parsed.endMinutes) {
		return mins >= parsed.startMinutes && mins < parsed.endMinutes;
	}
	// Wrap-around midnight, e.g. 23:00-07:00
	return mins >= parsed.startMinutes || mins < parsed.endMinutes;
}

export interface AutoSlowEvaluationInput {
	windowStr?: string;
	now?: Date;
	activeGear: GearMode;
	humanManualOverride: boolean;
	autoSlowActive: boolean;
	modelGear?: GearMode;
	slowSupported: boolean;
	hasEncryptedBranchPin: boolean;
}

export type AutoSlowEvaluationResult =
	| { action: "noop" }
	| { action: "engage_auto_slow"; window: string }
	| { action: "restore_normal"; window: string };

/**
 * Determine whether `autoSlowWindow` should engage `slow` or restore `normal`.
 * Respects explicit human overrides and refuses to trigger an un-unlocked mid-session
 * encrypted-reasoning cross-provider pin on OpenRouter.
 */
export function evaluateAutoSlowSchedule(input: AutoSlowEvaluationInput): AutoSlowEvaluationResult {
	const parsed = parseAutoSlowWindow(input.windowStr);
	if (!parsed) return { action: "noop" };

	// Never override an active manual human choice or model transitory shift
	if (input.humanManualOverride || input.modelGear !== undefined) {
		return { action: "noop" };
	}

	const inside = isWithinAutoSlowWindow(parsed.raw, input.now);
	if (inside) {
		if (!input.slowSupported || input.hasEncryptedBranchPin) {
			return { action: "noop" };
		}
		if (input.activeGear === "normal" && !input.autoSlowActive) {
			return { action: "engage_auto_slow", window: parsed.raw };
		}
		return { action: "noop" };
	}

	// Outside window: if auto-slow engaged earlier, restore cleanly back to normal
	if (input.autoSlowActive && input.activeGear === "slow") {
		return { action: "restore_normal", window: parsed.raw };
	}
	return { action: "noop" };
}
