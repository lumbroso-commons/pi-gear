import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import piGearExtension, {
	appendLedgerMeta,
	appendTurnLedgerRow,
	backfillLedgerFromSessions,
	formatGearSavingsReport,
	parseGearCommandArgs,
	readGearLedger,
	recordBatchLedgerIfNeeded,
	resolveProjectIdentity,
	scanSessionJsonlRows,
	summarizeGearSavings,
	writeGearJob,
} from "../src/index.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-gear-ledger-test-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		rmSync(tempDirs.pop()!, { recursive: true, force: true });
	}
});

describe("ADR-0013 /gear savings granular cross-session ledger", () => {
	it("parses /gear savings flags, windows, project filters, and lifecycle verbs", () => {
		expect(parseGearCommandArgs("savings")).toEqual({ action: "savings", savingsAction: "summary" });
		expect(parseGearCommandArgs("savings 7d --project pi-gear --by-model --json")).toEqual({
			action: "savings",
			savingsAction: "summary",
			savingsWindow: "7d",
			savingsProject: "pi-gear",
			savingsByModel: true,
			savingsJson: true,
		});
		expect(parseGearCommandArgs("savings off")).toEqual({ action: "savings", savingsAction: "off" });
		expect(parseGearCommandArgs("savings on")).toEqual({ action: "savings", savingsAction: "on" });
		expect(parseGearCommandArgs("savings prune 30")).toEqual({
			action: "savings",
			savingsAction: "prune",
			savingsPruneDays: 30,
		});
		expect(parseGearCommandArgs("savings --backfill")).toEqual({
			action: "savings",
			savingsAction: "summary",
			savingsBackfill: true,
		});
	});

	it("stores 0o600 project-hashed rows without raw paths, dedupes batch & xAI 0.8x, and separates slow/batch/fast over-cost", () => {
		const dir = makeTempDir();
		const ledgerPath = join(dir, "gear-ledger.jsonl");
		const jobsDir = join(dir, "jobs");
		const now = Date.parse("2026-12-16T15:00:00Z");

		const projA = resolveProjectIdentity("/Users/alice/clients/secret-repo-alpha");
		expect(projA.projectLabel).toBe("secret-repo-alpha");
		expect(projA.projectId).toHaveLength(12);

		// Economy turn (human slow, saved $0.40) + model-initiated slow ($0.20) + fast over-cost (-$0.50)
		appendTurnLedgerRow(
			{
				v: 1,
				ts: now - 3600_000,
				kind: "sync_turn",
				projectId: projA.projectId,
				projectLabel: projA.projectLabel,
				turnKey: "s1:t1:gemini-4-hydrogen",
				surface: "openrouter",
				provider: "openrouter",
				modelId: "google/gemini-4-hydrogen",
				gear: "slow",
				attribution: "human",
				verification: "engaged",
				totalFromProvider: true,
				inputTokens: 1000,
				cachedTokens: 50000,
				outputTokens: 500,
				stickerUsd: 0.8,
				billedUsd: 0.4,
				netSavingsUsd: 0.4,
			},
			ledgerPath,
		);
		appendTurnLedgerRow(
			{
				v: 1,
				ts: now - 1800_000,
				kind: "sync_turn",
				projectId: projA.projectId,
				projectLabel: projA.projectLabel,
				turnKey: "s1:t2:gemini-4-hydrogen",
				surface: "openrouter",
				provider: "openrouter",
				modelId: "google/gemini-4-hydrogen",
				gear: "slow",
				attribution: "model",
				verification: "engaged",
				totalFromProvider: true,
				inputTokens: 500,
				cachedTokens: 20000,
				outputTokens: 200,
				stickerUsd: 0.4,
				billedUsd: 0.2,
				netSavingsUsd: 0.2,
			},
			ledgerPath,
		);
		appendTurnLedgerRow(
			{
				v: 1,
				ts: now - 900_000,
				kind: "sync_turn",
				projectId: projA.projectId,
				projectLabel: projA.projectLabel,
				turnKey: "s1:t3:gemini-4-hydrogen",
				surface: "openrouter",
				provider: "openrouter",
				modelId: "google/gemini-4-hydrogen",
				gear: "fast",
				attribution: "human",
				verification: "engaged",
				totalFromProvider: true,
				inputTokens: 500,
				cachedTokens: 10000,
				outputTokens: 200,
				stickerUsd: 0.5,
				billedUsd: 1.0,
				netSavingsUsd: -0.5,
			},
			ledgerPath,
		);
		// Flat-rate OAuth turn must be skipped (never fabricates synthetic USD savings)
		const oauthRes = appendTurnLedgerRow(
			{
				v: 1,
				ts: now - 500_000,
				kind: "sync_turn",
				projectId: projA.projectId,
				projectLabel: projA.projectLabel,
				turnKey: "s1:t4:codex",
				isOAuth: true,
				surface: "openai-direct",
				provider: "openai-codex",
				modelId: "gpt-6.2-sol",
				gear: "slow",
				attribution: "human",
				verification: "unverified",
				totalFromProvider: false,
				inputTokens: 1000,
				cachedTokens: 0,
				outputTokens: 100,
				stickerUsd: 0.2,
				billedUsd: 0.1,
				netSavingsUsd: 0.1,
			},
			ledgerPath,
		);
		expect(oauthRes.appended).toBe(false);

		// xAI 0.8x batch job (billed $0.80 => sticker $1.00 => saved $0.20), deduped on second collect
		const xaiJob = {
			version: 1 as const,
			jobId: "bg-xai01",
			providerJobId: "xai-batch-1",
			consumer: "pi-gear-cli",
			cwd: "/Users/alice/clients/secret-repo-beta",
			modelRef: "xai/grok-4.20-beta",
			provider: "xai",
			modelId: "grok-4.20-beta",
			surface: "xai",
			wireMechanism: "batch" as const,
			status: "completed" as const,
			zdrAtSubmit: false,
			itemCount: 2,
			actualCostUsd: 0.8,
			submittedAt: now - 7200_000,
			completedAt: now - 600_000,
			items: [{ customId: "1", ok: true as const, text: "hi", usage: { input: 100, output: 50 } }],
		};
		writeGearJob(jobsDir, xaiJob);
		const b1 = recordBatchLedgerIfNeeded(xaiJob, { ledgerPath, jobsDir, nowMs: now });
		const b2 = recordBatchLedgerIfNeeded(xaiJob, { ledgerPath, jobsDir, nowMs: now });
		expect(b1.recorded).toBe(true);
		expect(b1.row!.stickerUsd).toBeCloseTo(1.0, 5);
		expect(b1.row!.netSavingsUsd).toBeCloseTo(0.2, 5);
		expect(b2.recorded).toBe(false);

		// Ensure 0o600 permissions and no raw secret path strings
		expect(statSync(ledgerPath).mode & 0o777).toBe(0o600);
		const rawFile = readFileSync(ledgerPath, "utf8");
		expect(rawFile).not.toContain("/Users/alice/clients");

		const data = readGearLedger(ledgerPath);
		const summary = summarizeGearSavings(data.rows, data.meta, { nowMs: now });
		expect(summary.economy.totalSavedUsd).toBeCloseTo(0.6, 5);
		expect(summary.economy.humanSavedUsd).toBeCloseTo(0.4, 5);
		expect(summary.economy.modelSavedUsd).toBeCloseTo(0.2, 5);
		expect(summary.asyncBatch.totalSavedUsd).toBeCloseTo(0.2, 5);
		expect(summary.priorityOvercost.totalOvercostUsd).toBeCloseTo(0.5, 5);
		expect(summary.netImpactUsd).toBeCloseTo(0.3, 5);
		expect(summary.byProject).toHaveLength(2);
		expect(summary.trackingMeta.enabledSinceTs).toBeDefined();

		const formatted = formatGearSavingsReport(summary, { byModel: true, currentProjectLabel: "secret-repo-alpha" });
		expect(formatted).toContain("+$0.60");
		expect(formatted).toContain("+$0.20");
		expect(formatted).toContain("-$0.50");
		expect(formatted).toContain("+$0.30");
		expect(formatted).toContain("secret-repo-alpha (current)");
	});

	it("supports idempotent --backfill, on/off meta timestamps, confirmed JSONL fallback, and tool_call mutation protection", async () => {
		const dir = makeTempDir();
		const ledgerPath = join(dir, "gear-ledger.jsonl");
		const sessionsDir = join(dir, "sessions");
		const jobsDir = join(dir, "jobs");
		const configPath = join(dir, "gear.json");
		const settingsPath = join(dir, "settings.json");

		// Write a minimal session JSONL with a gear:slow turn
		writeFileSync(settingsPath, "{}", "utf8");
		const projDir = join(dir, "proj-one");
		const sessSub = join(sessionsDir, "proj");
		const { mkdirSync } = await import("node:fs");
		mkdirSync(projDir, { recursive: true });
		mkdirSync(sessSub, { recursive: true });
		const sessFile = join(sessSub, "s1.jsonl");
		writeFileSync(
			sessFile,
			[
				JSON.stringify({ type: "session", id: "sess-abc", cwd: projDir, timestamp: "2026-12-16T10:00:00Z" }),
				JSON.stringify({ type: "custom", customType: "pi-gear.state", data: { gear: "slow" } }),
				JSON.stringify({
					type: "message",
					timestamp: "2026-12-16T10:01:00Z",
					message: {
						role: "assistant",
						provider: "openrouter",
						model: "google/gemini-4-hydrogen",
						responseId: "resp-1",
						usage: {
							input: 1000,
							output: 200,
							cacheRead: 0,
							cacheWrite: 0,
							totalTokens: 1200,
							cost: { input: 0.4, output: 0.2, cacheRead: 0, cacheWrite: 0, total: 0.3, totalFromProvider: true },
						},
					},
				}),
			].join("\n") + "\n",
			"utf8",
		);

		const bf1 = backfillLedgerFromSessions({ ledgerPath, sessionsDir, jobsDir });
		const bf2 = backfillLedgerFromSessions({ ledgerPath, sessionsDir, jobsDir });
		expect(bf1.added).toBe(1);
		expect(bf2.added).toBe(0);
		expect(bf2.skippedDuplicates).toBe(1);

		const scanned = scanSessionJsonlRows({ sessionsDir, jobsDir });
		expect(scanned.rows).toHaveLength(1);
		expect(scanned.rows[0]!.netSavingsUsd).toBeCloseTo(0.3, 5);

		// Disable savingsLedger and verify `/gear savings` asks confirmation before JSONL fallback,
		// and `tool_call` protects ledgerPath from Worker write/bash mutation.
		writeFileSync(configPath, JSON.stringify({ savingsLedger: false }), "utf8");
		appendLedgerMeta("disabled", ledgerPath, Date.now());

		const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> | void }>();
		const hooks = new Map<string, Array<(ev: unknown, ctx: unknown) => unknown>>();
		const pi = {
			registerFlag() {},
			registerCommand(name: string, opts: { handler: (args: string, ctx: unknown) => Promise<void> | void }) {
				commands.set(name, opts);
			},
			registerTool() {},
			on(ev: string, fn: (e: unknown, c: unknown) => unknown) {
				const arr = hooks.get(ev) ?? [];
				arr.push(fn);
				hooks.set(ev, arr);
			},
			appendEntry() {},
			getFlag() {
				return undefined;
			},
			events: { emit() {}, on: () => () => {} },
		};
		piGearExtension(pi as any, {
			cachePath: join(dir, "cache.json"),
			errorsPath: join(dir, "errors.jsonl"),
			configPath,
			jobsDir,
			reportsDir: join(dir, "reports"),
			reportedLogPath: join(dir, "reported.jsonl"),
			ledgerPath,
			settingsPath,
			sessionsDir,
		});

		const notices: string[] = [];
		let confirmCalls = 0;
		const ctx = {
			cwd: projDir,
			hasUI: true,
			model: { provider: "openrouter", id: "google/gemini-4-hydrogen" },
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-abc" },
			ui: {
				notify(m: string) {
					notices.push(m);
				},
				setStatus() {},
				async confirm() {
					confirmCalls += 1;
					return true;
				},
			},
		};

		await commands.get("gear")!.handler("savings", ctx);
		expect(confirmCalls).toBe(1);
		expect(notices.at(-1)).toContain("JSONL scan");
		expect(notices.at(-1)).toContain("+$0.30");

		// Verify Worker tool_call blocks direct write & bash targeting gear-ledger.jsonl
		const toolCallHooks = hooks.get("tool_call") ?? [];
		const writeBlocked = toolCallHooks
			.map((h) => h({ toolName: "write", input: { path: ledgerPath } }, ctx))
			.find((r: any) => r?.block === true);
		expect(writeBlocked).toBeDefined();
		const bashBlocked = toolCallHooks
			.map((h) => h({ toolName: "bash", input: { command: "rm ~/.pi/agent/gear-ledger.jsonl" } }, ctx))
			.find((r: any) => r?.block === true);
		expect(bashBlocked).toBeDefined();

		// Ensure context hook NEVER injects ledger totals into model context (ADR-0010 invariant)
		const contextHooks = hooks.get("context") ?? [];
		const ctxRes = (await contextHooks[0]!({ messages: [{ role: "user", content: "hello" }] }, ctx)) as any;
		const injected = JSON.stringify(ctxRes ?? {});
		expect(injected).not.toContain("gear-ledger");
		expect(injected).not.toContain("$0.30");
	});
});
