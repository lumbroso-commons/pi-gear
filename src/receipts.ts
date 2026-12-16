import { CUSTOM_ENTRY_TYPE, VALID_GEARS, type GearMode, type GearStateEntry } from "./types.ts";

export type ReceiptAttribution = "human" | "model" | "auto-slow";

export interface ReceiptTurnItem {
	gear: GearMode;
	attribution: ReceiptAttribution;
	slippedToStandard: boolean;
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	cacheHitPct: number;
	stickerCost: number;
	billedCost: number;
	totalFromProvider: boolean;
	ratio?: number;
}

export interface ReceiptBucket {
	turns: number;
	verifiedTurns: number;
	slippedTurns: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	stickerCost: number;
	billedCost: number;
}

export interface BranchReceiptSummary {
	total: ReceiptBucket;
	byGear: Partial<Record<GearMode, ReceiptBucket>>;
	byAttribution: Record<ReceiptAttribution, ReceiptBucket>;
	recentTurns: ReceiptTurnItem[];
}

function emptyReceiptBucket(): ReceiptBucket {
	return {
		turns: 0,
		verifiedTurns: 0,
		slippedTurns: 0,
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		stickerCost: 0,
		billedCost: 0,
	};
}

function addTurnToBucket(bucket: ReceiptBucket, turn: ReceiptTurnItem): void {
	bucket.turns += 1;
	if (turn.totalFromProvider) bucket.verifiedTurns += 1;
	if (turn.slippedToStandard) bucket.slippedTurns += 1;
	bucket.input += turn.input;
	bucket.output += turn.output;
	bucket.cacheRead += turn.cacheRead;
	bucket.cacheWrite += turn.cacheWrite;
	bucket.stickerCost += turn.stickerCost;
	bucket.billedCost += turn.billedCost;
}

function isSlippedTurn(gear: GearMode, totalFromProvider: boolean, ratio: number | undefined): boolean {
	if (!totalFromProvider || ratio === undefined) return false;
	if (gear === "slow" || gear === "async") {
		return ratio >= 0.95 && ratio <= 1.05;
	}
	if (gear === "fast" || gear === "ultrafast") {
		return ratio >= 0.95 && ratio <= 1.05;
	}
	return false;
}

export function computeTurnCostMetrics(
	gear: GearMode,
	usage: {
		input?: number;
		output?: number;
		cacheRead?: number;
		cacheWrite?: number;
		totalTokens?: number;
		cost?: {
			input?: number;
			output?: number;
			cacheRead?: number;
			cacheWrite?: number;
			total?: number;
			totalFromProvider?: boolean;
		};
	},
	expectedMultiplier?: number,
	verification?: "engaged" | "slipped" | "unverified",
): {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	cacheHitPct: number;
	stickerCost: number;
	billedCost: number;
	totalFromProvider: boolean;
	ratio?: number;
	slippedToStandard: boolean;
	netSavingsUsd: number;
} {
	const input = typeof usage.input === "number" ? usage.input : 0;
	const output = typeof usage.output === "number" ? usage.output : 0;
	const cacheRead = typeof usage.cacheRead === "number" ? usage.cacheRead : 0;
	const cacheWrite = typeof usage.cacheWrite === "number" ? usage.cacheWrite : 0;
	const totalTokens =
		typeof usage.totalTokens === "number" && usage.totalTokens > 0
			? usage.totalTokens
			: input + output + cacheRead + cacheWrite;
	const cost = usage.cost ?? {};
	const cIn = typeof cost.input === "number" ? cost.input : 0;
	const cOut = typeof cost.output === "number" ? cost.output : 0;
	const cCr = typeof cost.cacheRead === "number" ? cost.cacheRead : 0;
	const cCw = typeof cost.cacheWrite === "number" ? cost.cacheWrite : 0;
	const stickerCost = cIn + cOut + cCr + cCw;
	const totalFromProvider = cost.totalFromProvider === true;
	let billedCost: number;
	if (totalFromProvider && typeof cost.total === "number") {
		billedCost = cost.total;
	} else if (typeof cost.total === "number" && cost.total !== stickerCost) {
		billedCost = cost.total;
	} else if (verification === "slipped" || gear === "normal") {
		billedCost = stickerCost;
	} else if (expectedMultiplier !== undefined && expectedMultiplier !== 1) {
		billedCost = stickerCost * expectedMultiplier;
	} else {
		billedCost = typeof cost.total === "number" ? cost.total : stickerCost;
	}
	const denom = input + cacheRead;
	const cacheHitPct = denom > 0 ? (cacheRead / denom) * 100 : 0;
	const ratio = totalFromProvider && stickerCost > 0 ? billedCost / stickerCost : undefined;
	const slippedToStandard = verification === "slipped" || isSlippedTurn(gear, totalFromProvider, ratio);
	const rawDiff = stickerCost - billedCost;
	const netSavingsUsd = Math.abs(rawDiff) < 0.00005 ? 0 : rawDiff;
	return {
		input,
		output,
		cacheRead,
		cacheWrite,
		totalTokens,
		cacheHitPct,
		stickerCost,
		billedCost,
		totalFromProvider,
		ratio,
		slippedToStandard,
		netSavingsUsd,
	};
}

export function summarizeBranchReceipts(
	branchEntries: ReadonlyArray<unknown>,
	recentLimit = 5,
): BranchReceiptSummary {
	const total = emptyReceiptBucket();
	const byGear: Partial<Record<GearMode, ReceiptBucket>> = {};
	const byAttribution: Record<ReceiptAttribution, ReceiptBucket> = {
		human: emptyReceiptBucket(),
		model: emptyReceiptBucket(),
		"auto-slow": emptyReceiptBucket(),
	};
	const allTurns: ReceiptTurnItem[] = [];
	let currentGear: GearMode = "normal";
	let currentAttribution: ReceiptAttribution = "human";

	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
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
		if (msg.role !== "assistant") continue;
		const usage = msg.usage as Record<string, unknown> | undefined;
		if (!usage) continue;

		const metrics = computeTurnCostMetrics(currentGear, usage as Parameters<typeof computeTurnCostMetrics>[1]);
		if (metrics.totalTokens <= 0) continue;

		const turn: ReceiptTurnItem = {
			gear: currentGear,
			attribution: currentAttribution,
			slippedToStandard: metrics.slippedToStandard,
			model: typeof msg.model === "string" ? msg.model : "?",
			input: metrics.input,
			output: metrics.output,
			cacheRead: metrics.cacheRead,
			cacheWrite: metrics.cacheWrite,
			totalTokens: metrics.totalTokens,
			cacheHitPct: metrics.cacheHitPct,
			stickerCost: metrics.stickerCost,
			billedCost: metrics.billedCost,
			totalFromProvider: metrics.totalFromProvider,
			ratio: metrics.ratio,
		};
		allTurns.push(turn);
		addTurnToBucket(total, turn);
		const gearBucket = byGear[currentGear] ?? emptyReceiptBucket();
		addTurnToBucket(gearBucket, turn);
		byGear[currentGear] = gearBucket;
		addTurnToBucket(byAttribution[currentAttribution], turn);
	}

	const limit = Math.max(1, Math.min(10000, recentLimit));
	return {
		total,
		byGear,
		byAttribution,
		recentTurns: allTurns.slice(-limit),
	};
}

function fmtTokCount(n: number): string {
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
	return String(n);
}

function fmtUsd(n: number): string {
	const safe = Math.abs(n) < 0.000005 ? 0 : n;
	return `$${safe.toFixed(safe > 0 && safe < 0.01 ? 5 : 4)}`;
}

function fmtBucketSummary(label: string, b: ReceiptBucket): string {
	const rawSaved = b.stickerCost - b.billedCost;
	const saved = Math.abs(rawSaved) < 0.00005 ? 0 : rawSaved;
	const ratio = b.stickerCost > 0 ? b.billedCost / b.stickerCost : 1;
	const verifiedNote =
		b.verifiedTurns === b.turns
			? "provider-verified"
			: b.verifiedTurns === 0
				? "estimate only"
				: `${b.verifiedTurns}/${b.turns} provider-verified`;
	const slipNote = b.slippedTurns > 0 ? ` · ${b.slippedTurns}/${b.turns} slipped→1×` : "";
	const tokSummary = `${fmtTokCount(b.input)} in + ${fmtTokCount(b.cacheRead)} cached${b.cacheWrite > 0 ? ` + ${fmtTokCount(b.cacheWrite)} cw` : ""} + ${fmtTokCount(b.output)} out`;
	const diffLabel = saved >= 0 ? `saved ${fmtUsd(saved)}` : `surcharge +${fmtUsd(-saved)}`;
	return `  ${label} (${b.turns} turns · ${tokSummary}): sticker ${fmtUsd(b.stickerCost)} → billed ${fmtUsd(b.billedCost)} (${ratio.toFixed(3)}× · ${diffLabel}${slipNote} · ${verifiedNote})`;
}

export function formatGearReceipt(
	summary: BranchReceiptSummary,
	activeGear: GearMode,
	strict: boolean,
): string {
	if (summary.total.turns === 0) {
		return "Receipt: no completed token-billed turns on this branch yet.";
	}
	const activeLabel = activeGear === "normal" ? "gear:normal" : `gear:${activeGear}${strict ? " [strict]" : ""}`;
	const lines: string[] = [
		`Receipt (current branch · ${summary.total.turns} turns · active: ${activeLabel}):`,
		fmtBucketSummary("Session total", summary.total),
	];
	const activeBucket = summary.byGear[activeGear];
	if (activeBucket && activeBucket.turns > 0 && activeBucket.turns !== summary.total.turns) {
		lines.push(fmtBucketSummary(`In gear:${activeGear}`, activeBucket));
	}
	const modelBucket = summary.byAttribution.model;
	if (modelBucket.turns > 0) {
		const mSavedRaw = modelBucket.stickerCost - modelBucket.billedCost;
		const mSaved = Math.abs(mSavedRaw) < 0.00005 ? 0 : mSavedRaw;
		const hSavedRaw = summary.byAttribution.human.stickerCost - summary.byAttribution.human.billedCost;
		const hSaved = Math.abs(hSavedRaw) < 0.00005 ? 0 : hSavedRaw;
		const autoSavedRaw = summary.byAttribution["auto-slow"].stickerCost - summary.byAttribution["auto-slow"].billedCost;
		const autoSaved = Math.abs(autoSavedRaw) < 0.00005 ? 0 : autoSavedRaw;
		const autoPart =
			summary.byAttribution["auto-slow"].turns > 0
				? ` · auto-slow ${autoSaved >= 0 ? "saved" : "cost"} ${fmtUsd(Math.abs(autoSaved))} (${summary.byAttribution["auto-slow"].turns} turns)`
				: "";
		lines.push(
			`  By initiative: human ${hSaved >= 0 ? "saved" : "surcharge"} ${fmtUsd(Math.abs(hSaved))} (${summary.byAttribution.human.turns} turns) · model-initiated ${mSaved >= 0 ? "saved" : "surcharge"} ${fmtUsd(Math.abs(mSaved))} (${modelBucket.turns} turns)${autoPart}`,
		);
	}
	lines.push(`  Last ${summary.recentTurns.length} turn(s):`);
	for (const t of summary.recentTurns) {
		const cwPart = t.cacheWrite > 0 ? ` + ${fmtTokCount(t.cacheWrite)} cw` : "";
		const tokPart = `${fmtTokCount(t.input)} in + ${fmtTokCount(t.cacheRead)} cached (${t.cacheHitPct.toFixed(1)}%)${cwPart} + ${fmtTokCount(t.output)} out`;
		const ratioPart =
			t.ratio !== undefined
				? `${t.ratio.toFixed(3)}×, verified`
				: t.totalFromProvider
					? "verified"
					: "estimate";
		const gearTag = t.slippedToStandard ? `${t.gear} · slipped→1×` : t.gear;
		const attrTag = t.attribution === "model" ? " · auto" : t.attribution === "auto-slow" ? " · schedule" : "";
		lines.push(
			`    • [${gearTag}${attrTag}] ${tokPart} | sticker ${fmtUsd(t.stickerCost)} → billed ${fmtUsd(t.billedCost)} (${ratioPart})`,
		);
	}
	return lines.join("\n");
}
