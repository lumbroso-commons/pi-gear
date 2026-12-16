import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import piGearExtension, {
	applySettingsPatch,
	buildSettingsPatchPreview,
	formatGearDoctorReport,
	parseGearCommandArgs,
	runGearDoctor,
	writeGearCache,
} from "../src/index.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-gear-doctor-test-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		rmSync(tempDirs.pop()!, { recursive: true, force: true });
	}
});

function makeMockPi() {
	const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> | void }>();
	const tools = new Map<string, { execute: (...args: any[]) => Promise<any> }>();
	const listeners = new Map<string, Array<(msg: unknown) => void>>();

	const pi = {
		registerFlag() {},
		registerCommand(name: string, opts: { handler: (args: string, ctx: unknown) => Promise<void> | void }) {
			commands.set(name, opts);
		},
		registerTool(def: { name: string; execute: (...args: any[]) => Promise<any> }) {
			tools.set(def.name, def);
		},
		on() {},
		appendEntry() {},
		getFlag() {
			return undefined;
		},
		events: {
			emit(channel: string, data: unknown) {
				for (const fn of listeners.get(channel) ?? []) fn(data);
			},
			on(channel: string, fn: (data: unknown) => void) {
				const arr = listeners.get(channel) ?? [];
				arr.push(fn);
				listeners.set(channel, arr);
				return () => {
					listeners.set(
						channel,
						(listeners.get(channel) ?? []).filter((f) => f !== fn),
					);
				};
			},
		},
	};
	return { pi, commands, tools };
}

describe("ADR-0013 /gear doctor & gear_doctor tool", () => {
	it("parses /gear doctor flags cleanly", () => {
		expect(parseGearCommandArgs("doctor")).toEqual({ action: "doctor" });
		expect(parseGearCommandArgs("doctor --fix --yes --json --live")).toEqual({
			action: "doctor",
			doctorFix: true,
			doctorYes: true,
			doctorJson: true,
			doctorLive: true,
		});
		expect(parseGearCommandArgs("doctor --bogus")).toEqual({ action: "invalid", raw: "doctor --bogus" });
	});

	it("previews minimal resilience patch and refuses to overwrite JSONC/commented settings.json", () => {
		const dir = makeTempDir();
		const settingsPath = join(dir, "settings.json");

		writeFileSync(
			settingsPath,
			JSON.stringify({ theme: "seat-pinion", httpIdleTimeoutMs: 300000, retry: { maxRetries: 3 } }, null, 2),
			"utf8",
		);
		const preview = buildSettingsPatchPreview(settingsPath);
		expect(preview.parseableJson).toBe(true);
		expect(preview.needsFix).toBe(true);
		expect(preview.changes.map((c) => c.key)).toEqual([
			"httpIdleTimeoutMs",
			"retry.enabled",
			"retry.maxRetries",
			"retry.baseDelayMs",
			"retry.maxAgentDelayMs",
		]);

		const applied = applySettingsPatch(settingsPath);
		expect(applied.ok).toBe(true);
		if (applied.ok) expect(applied.changed).toBe(true);
		const updated = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
		expect(updated.theme).toBe("seat-pinion");
		expect(updated.httpIdleTimeoutMs).toBe(900_000);
		expect(updated.retry).toEqual({
			enabled: true,
			maxRetries: 6,
			baseDelayMs: 3000,
			maxAgentDelayMs: 60_000,
		});
		expect(readFileSync(`${settingsPath}.bak`, "utf8")).toContain("300000");

		// JSONC comment guard
		const jsoncPath = join(dir, "settings-jsonc.json");
		writeFileSync(jsoncPath, `{\n  // user comment\n  "httpIdleTimeoutMs": 300000\n}\n`, "utf8");
		const jsoncApplied = applySettingsPatch(jsoncPath);
		expect(jsoncApplied.ok).toBe(false);
		expect(readFileSync(jsoncPath, "utf8")).toContain("// user comment");
	});

	it("runs all 6 deterministic checks including OAuth alternate-route hints, unknown config keys, and live pi.events siblings", async () => {
		const dir = makeTempDir();
		const settingsPath = join(dir, "settings.json");
		const configPath = join(dir, "gear.json");
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");

		writeFileSync(
			settingsPath,
			JSON.stringify({
				httpIdleTimeoutMs: 900_000,
				retry: { enabled: true, maxRetries: 6, baseDelayMs: 3000, maxAgentDelayMs: 60_000 },
				packages: ["npm:pi-token-speed"],
			}),
			"utf8",
		);
		writeFileSync(configPath, JSON.stringify({ savingsLedger: true, bogusConfigFlag: 1 }), "utf8");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", quantization: "bf16" },
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "bf16" },
						],
					},
				},
			},
			cachePath,
		);

		const { pi } = makeMockPi();
		// Simulate live peer service-tier controller + pi-bearings answering query probes
		pi.events.on("pi:service-tier:query", () => {
			pi.events.emit("pi:service-tier:state", {
				protocol: 1,
				source: "pi-faster",
				requestedTier: "priority",
				verification: "unverified",
				timestamp: Date.now(),
			});
		});
		pi.events.on("pi:bearings:query", () => {
			pi.events.emit("pi:bearings:turn", {
				protocol: 1,
				source: "pi-bearings",
				triggerSource: "human_interactive",
				humanIdleMs: 0,
			});
		});

		const report = await runGearDoctor({
			version: "0.9.0",
			currentModel: { provider: "openai-codex", id: "gpt-6.2-sol", isUsingOAuth: true },
			activeGear: "slow",
			strict: false,
			unlockPending: false,
			config: { savingsLedger: true },
			configPath,
			cwd: dir,
			settingsPath,
			cachePath,
			errorsPath,
			piEvents: pi.events,
		});

		expect(report.checks).toHaveLength(6);
		expect(report.checks[0]!.status).toBe("pass");
		expect(report.checks[1]!.details.join("\n")).toContain("Same model offers gear:slow via: azure-openai");
		expect(report.checks[3]!.status).toBe("warn");
		expect(report.checks[3]!.details.join("\n")).toContain("bogusConfigFlag");
		expect(report.checks[5]!.status).toBe("warn"); // active collision with pi-faster while activeGear === "slow"
		expect(report.checks[5]!.summary).toContain("pi-faster");
		const rendered = formatGearDoctorReport(report);
		expect(rendered).toContain("PI-GEAR DOCTOR v0.9.0");
	});

	it("exposes /gear doctor --fix confirmation flow and gear_doctor tool respecting disableModelDoctorFix", async () => {
		const dir = makeTempDir();
		const settingsPath = join(dir, "settings.json");
		const configPath = join(dir, "gear.json");
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const ledgerPath = join(dir, "gear-ledger.jsonl");

		writeFileSync(settingsPath, JSON.stringify({ httpIdleTimeoutMs: 300_000 }), "utf8");
		writeFileSync(configPath, JSON.stringify({ disableModelDoctorFix: true }), "utf8");

		const { pi, commands, tools } = makeMockPi();
		piGearExtension(pi as any, {
			cachePath,
			errorsPath,
			configPath,
			jobsDir: join(dir, "jobs"),
			reportsDir: join(dir, "reports"),
			reportedLogPath: join(dir, "reported.jsonl"),
			ledgerPath,
			settingsPath,
			sessionsDir: join(dir, "sessions"),
		});

		const doctorTool = tools.get("gear_doctor");
		expect(doctorTool).toBeDefined();

		const notices: string[] = [];
		const ctx = {
			cwd: dir,
			hasUI: true,
			model: { provider: "openrouter", id: "google/gemini-4-hydrogen" },
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-1" },
			ui: {
				notify(msg: string) {
					notices.push(msg);
				},
				setStatus() {},
				async confirm() {
					return true;
				},
			},
		};

		// Blocked by disableModelDoctorFix=true when fix=true
		const blockedRes = await doctorTool!.execute("tc1", { fix: true }, undefined, undefined, ctx);
		expect(blockedRes.details.code).toBe("model_doctor_fix_disabled");
		expect(JSON.parse(readFileSync(settingsPath, "utf8")).httpIdleTimeoutMs).toBe(300_000);

		// Allow tool fix & confirm human approval writes atomically
		writeFileSync(configPath, JSON.stringify({ disableModelDoctorFix: false }), "utf8");
		const fixedRes = await doctorTool!.execute("tc2", { fix: true }, undefined, undefined, ctx);
		expect(fixedRes.details.ok).toBe(true);
		expect(fixedRes.details.changed).toBe(true);
		expect(JSON.parse(readFileSync(settingsPath, "utf8")).httpIdleTimeoutMs).toBe(900_000);

		// Command /gear doctor --json returns valid 6-check report
		await commands.get("gear")!.handler("doctor --json", ctx);
		const parsedJson = JSON.parse(notices.at(-1)!) as { checks: unknown[] };
		expect(parsedJson.checks).toHaveLength(6);
	});
});
