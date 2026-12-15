import { CUSTOM_ENTRY_TYPE, VALID_GEARS, type GearMode, type GearStateEntry } from "./types.ts";

export interface ReceiptTurnItem {
	gear: GearMode;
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
	recentTurns: ReceiptTurnItem[];
}

function emptyReceiptBucket(): ReceiptBucket {
	return {
		turns: 0,
		verifiedTurns: 0,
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
	bucket.input += turn.input;
	bucket.output += turn.output;
	bucket.cacheRead += turn.cacheRead;
	bucket.cacheWrite += turn.cacheWrite;
	bucket.stickerCost += turn.stickerCost;
	bucket.billedCost += turn.billedCost;
}

export function summarizeBranchReceipts(
	branchEntries: ReadonlyArray<unknown>,
	recentLimit = 5,
): BranchReceiptSummary {
	const total = emptyReceiptBucket();
	const byGear: Partial<Record<GearMode, ReceiptBucket>> = {};
	const allTurns: ReceiptTurnItem[] = [];
	let currentGear: GearMode = "normal";

	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		if (entry.type === "custom" && entry.customType === CUSTOM_ENTRY_TYPE) {
			const data = entry.data as Partial<GearStateEntry> | undefined;
			if (data?.gear && VALID_GEARS.has(data.gear)) {
				currentGear = data.gear;
			}
			continue;
		}
		if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") continue;
		const msg = entry.message as Record<string, unknown>;
		if (msg.role !== "assistant") continue;
		const usage = msg.usage as Record<string, unknown> | undefined;
		if (!usage) continue;

		const input = typeof usage.input === "number" ? usage.input : 0;
		const output = typeof usage.output === "number" ? usage.output : 0;
		const cacheRead = typeof usage.cacheRead === "number" ? usage.cacheRead : 0;
		const cacheWrite = typeof usage.cacheWrite === "number" ? usage.cacheWrite : 0;
		const totalTokens =
			typeof usage.totalTokens === "number" && usage.totalTokens > 0
				? usage.totalTokens
				: input + output + cacheRead + cacheWrite;
		if (totalTokens <= 0) continue;

		const cost = (usage.cost as Record<string, unknown> | undefined) ?? {};
		const cIn = typeof cost.input === "number" ? cost.input : 0;
		const cOut = typeof cost.output === "number" ? cost.output : 0;
		const cCr = typeof cost.cacheRead === "number" ? cost.cacheRead : 0;
		const cCw = typeof cost.cacheWrite === "number" ? cost.cacheWrite : 0;
		const stickerCost = cIn + cOut + cCr + cCw;
		const billedCost = typeof cost.total === "number" ? cost.total : stickerCost;
		const totalFromProvider = cost.totalFromProvider === true;
		const denom = input + cacheRead;
		const cacheHitPct = denom > 0 ? (cacheRead / denom) * 100 : 0;
		const ratio = totalFromProvider && stickerCost > 0 ? billedCost / stickerCost : undefined;

		const turn: ReceiptTurnItem = {
			gear: currentGear,
			model: typeof msg.model === "string" ? msg.model : "?",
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
		};
		allTurns.push(turn);
		addTurnToBucket(total, turn);
		const gearBucket = byGear[currentGear] ?? emptyReceiptBucket();
		addTurnToBucket(gearBucket, turn);
		byGear[currentGear] = gearBucket;
	}

	const limit = Math.max(1, Math.min(25, recentLimit));
	return {
		total,
		byGear,
		recentTurns: allTurns.slice(-limit),
	};
}

function fmtTokCount(n: number): string {
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
	return String(n);
}

function fmtUsd(n: number): string {
	return `$${n.toFixed(n > 0 && n < 0.01 ? 5 : 4)}`;
}

function fmtBucketSummary(label: string, b: ReceiptBucket): string {
	const saved = b.stickerCost - b.billedCost;
	const ratio = b.stickerCost > 0 ? b.billedCost / b.stickerCost : 1;
	const verifiedNote =
		b.verifiedTurns === b.turns
			? "provider-verified"
			: b.verifiedTurns === 0
				? "estimate only"
				: `${b.verifiedTurns}/${b.turns} provider-verified`;
	const tokSummary = `${fmtTokCount(b.input)} in + ${fmtTokCount(b.cacheRead)} cached${b.cacheWrite > 0 ? ` + ${fmtTokCount(b.cacheWrite)} cw` : ""} + ${fmtTokCount(b.output)} out`;
	const diffLabel = saved >= 0 ? `saved ${fmtUsd(saved)}` : `surcharge +${fmtUsd(-saved)}`;
	return `  ${label} (${b.turns} turns · ${tokSummary}): sticker ${fmtUsd(b.stickerCost)} → billed ${fmtUsd(b.billedCost)} (${ratio.toFixed(3)}× · ${diffLabel} · ${verifiedNote})`;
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
		lines.push(
			`    • [${t.gear}] ${tokPart} | sticker ${fmtUsd(t.stickerCost)} → billed ${fmtUsd(t.billedCost)} (${ratioPart})`,
		);
	}
	return lines.join("\n");
}
