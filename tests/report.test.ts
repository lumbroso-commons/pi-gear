import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import piGearExtension, {
	MAX_GITHUB_URL_LENGTH,
	REPORT_SCHEMA_VERSION,
	TRANSPORT_ISSUE_TEMPLATE,
	buildGitHubIssueUrl,
	collectDiagnosticBundle,
	extractSafeBaseUrlHost,
	findGearIncidentByCode,
	formatIncidentList,
	formatReportMarkdown,
	formatReportTitle,
	logGearIncident,
	openIssueUrlInBrowser,
	parseGearCommandArgs,
	parseReportBundleFromMarkdown,
	readGearIncidents,
	sanitizeReportText,
	submitReportViaGhCli,
	writeGearCache,
	writeReportFile,
	type ReportExecFile,
} from "../src/index.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-gear-report-test-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("Transport issue reporting pipeline (ADR-0011)", () => {
	it("parses all /gear report subcommands and flags cleanly", () => {
		expect(parseGearCommandArgs("report")).toEqual({ action: "report" });
		expect(parseGearCommandArgs("report list")).toEqual({ action: "report", reportList: true });
		expect(parseGearCommandArgs("report k7m2p9qx")).toEqual({
			action: "report",
			reportIncidentCode: "K7M2P9QX",
		});
		expect(parseGearCommandArgs("report K7M2P9QX --open")).toEqual({
			action: "report",
			reportIncidentCode: "K7M2P9QX",
			reportOpen: true,
		});
		expect(parseGearCommandArgs("report --gh K7M2P9QX")).toEqual({
			action: "report",
			reportIncidentCode: "K7M2P9QX",
			reportGh: true,
		});
		expect(parseGearCommandArgs("report --file /tmp/custom.md")).toEqual({
			action: "report",
			reportFile: "/tmp/custom.md",
		});
		expect(parseGearCommandArgs("report --file")).toEqual({ action: "invalid", raw: "report --file" });
		expect(parseGearCommandArgs("report --bogus-flag")).toEqual({
			action: "invalid",
			raw: "report --bogus-flag",
		});
	});

	it("redacts API keys, auth headers, JWTs, query secrets, and local home paths before anything leaves disk", () => {
		const toxic = [
			"Authorization: Bearer sk-or-v1-1234567890abcdef1234567890abcdef",
			"x-api-key: sk-ant-api03-secretsecretsecretsecret",
			"x-goog-api-key: AIzaSyD1234567890abcdefghijkLMNOPQRS",
			"OpenAI key sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234",
			"Groq gsk_abcdef1234567890ABCDEF and Fireworks fw_1234567890abcdef1234",
			"GitHub token ghp_1234567890abcdefghijklmnopqrstuvwxyz",
			"JWT eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
			"URL https://proxy.corp.example/v1/responses?api_key=supersecret&model=gpt-6",
			"Paths: /Users/alice/.pi/agent/gear.json /home/bob/work C:\\Users\\carol\\proj",
		].join("\n");

		const clean = sanitizeReportText(toxic);
		expect(clean).not.toContain("sk-or-v1-");
		expect(clean).not.toContain("sk-ant-api03-");
		expect(clean).not.toContain("AIzaSyD1234");
		expect(clean).not.toContain("sk-proj-");
		expect(clean).not.toContain("gsk_abcdef");
		expect(clean).not.toContain("fw_123456");
		expect(clean).not.toContain("ghp_123456");
		expect(clean).not.toContain("eyJhbGciOiJIUzI1NiIs");
		expect(clean).not.toContain("supersecret");
		expect(clean).not.toContain("/Users/alice");
		expect(clean).not.toContain("/home/bob");
		expect(clean).not.toContain("C:\\Users\\carol");
		expect(clean).toContain("~/.pi/agent/gear.json");
		expect(clean).toContain("~/work");
		expect(clean).toContain("~\\proj");

		expect(extractSafeBaseUrlHost("https://gateway.example.org/secret/path?api_key=12345")).toBe(
			"gateway.example.org",
		);
		expect(extractSafeBaseUrlHost("not a url")).toBeUndefined();
	});

	it("reads gear-errors.jsonl newest-first, tolerates malformed lines, and resolves codes case-insensitively", () => {
		const dir = makeTempDir();
		const errorsPath = join(dir, "gear-errors.jsonl");

		const code1 = logGearIncident(
			{
				code: "AAAA2222",
				kind: "unsupported_gear",
				provider: "openai",
				surface: "openai-direct",
				modelId: "gpt-6.3-astra",
				requestedGear: "slow",
				strict: false,
				detail: "OpenAI Direct excluded gpt-6.3-astra from flex",
			},
			errorsPath,
		);
		writeFileSync(errorsPath, "not-valid-json-line\n", { flag: "a" });
		const code2 = logGearIncident(
			{
				code: "BBBB3333",
				kind: "unsupported_service_tier_rejected",
				provider: "mistral",
				surface: "mistral",
				modelId: "mistral-large-latest",
				requestedGear: "fast",
				servedTier: "standard",
				strict: false,
				detail: "400 Invalid service_tier value",
			},
			errorsPath,
		);

		const list = readGearIncidents(errorsPath, 10);
		expect(list.map((r) => r.code)).toEqual([code2, code1]);
		expect(findGearIncidentByCode("aaaa2222", errorsPath)?.modelId).toBe("gpt-6.3-astra");
		expect(formatIncidentList(list)).toContain("BBBB3333");
		expect(formatIncidentList(list)).toContain("mistral/mistral-large-latest");
		expect(formatIncidentList([])).toContain("No logged incidents");
	});

	it("locks 1:1 query-parameter parity with .github/ISSUE_TEMPLATE/transport-issue.yml and round-trips pi-gear-report/v1", () => {
		const dir = makeTempDir();
		const errorsPath = join(dir, "gear-errors.jsonl");
		const cachePath = join(dir, "gear-cache.json");

		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-carbon": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "parasail/fast", service_tier: "priority", quantization: "fp4", max_completion_tokens: 65536 },
						],
					},
				},
				zdr: {
					fetchedAt: Date.now(),
					tagsByModel: { "google/gemini-4-carbon": ["google-vertex/global"] },
				},
			},
			cachePath,
		);

		logGearIncident(
			{
				code: "K7M2P9QX",
				kind: "strict_zdr_blocked",
				provider: "openrouter",
				surface: "openrouter",
				modelId: "google/gemini-4-carbon",
				requestedGear: "slow",
				strict: true,
				detail: "404 ZDR violation with Authorization: Bearer sk-or-v1-shouldneverleak999999",
			},
			errorsPath,
		);

		const bundle = collectDiagnosticBundle({
			piGearVersion: "0.7.2",
			piAiVersion: "1.8.0",
			currentModel: {
				provider: "openrouter",
				id: "google/gemini-4-carbon",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1?api_key=leaked",
				isUsingOAuth: false,
			},
			activeGear: "slow",
			strict: true,
			lastServedTier: "default",
			slipCause: "zdr",
			config: { zdrRequired: true, blockHumanReview: true, autoSlowWindow: "23:00-07:00" },
			cachePath,
			errorLogPath: errorsPath,
			incidentCode: "K7M2P9QX",
			nowMs: Date.parse("2026-12-15T18:30:00Z"),
		});

		const md = formatReportMarkdown(bundle);
		expect(md).not.toContain("sk-or-v1-shouldneverleak999999");
		expect(md).not.toContain("leaked");
		expect(md).toContain("parasail/fast");
		expect(md).toContain("fp4 (BANNED)");

		// Machine-readable round-trip
		const reparsed = parseReportBundleFromMarkdown(md);
		expect(reparsed?.schema).toBe(REPORT_SCHEMA_VERSION);
		expect(reparsed?.incident.code).toBe("K7M2P9QX");
		expect(reparsed?.target.surface).toBe("openrouter");
		expect(reparsed?.target.baseUrlHost).toBe("openrouter.ai");

		// Verify every prefilled GitHub URL query parameter matches an actual field ID in transport-issue.yml
		const templateYaml = readFileSync(
			join(process.cwd(), ".github", "ISSUE_TEMPLATE", TRANSPORT_ISSUE_TEMPLATE),
			"utf8",
		);
		const templateIds = new Set([...templateYaml.matchAll(/^\s+id:\s+([a-z0-9_]+)\s*$/gm)].map((m) => m[1]!));
		const standardGitHubParams = new Set(["template", "title", "labels"]);

		const { url, truncated } = buildGitHubIssueUrl(bundle);
		expect(truncated).toBe(false);
		expect(url.length).toBeLessThanOrEqual(MAX_GITHUB_URL_LENGTH);
		const parsedUrl = new URL(url);
		expect(parsedUrl.searchParams.get("template")).toBe(TRANSPORT_ISSUE_TEMPLATE);
		expect(parsedUrl.searchParams.get("title")).toBe(formatReportTitle(bundle));
		for (const key of parsedUrl.searchParams.keys()) {
			expect(
				standardGitHubParams.has(key) || templateIds.has(key),
				`URL query param "${key}" must exist in .github/ISSUE_TEMPLATE/${TRANSPORT_ISSUE_TEMPLATE}`,
			).toBe(true);
		}
		expect(parsedUrl.searchParams.get("incident_kind")).toBe("strict_zdr_blocked");
		expect(parsedUrl.searchParams.get("incident_code")).toBe("K7M2P9QX");
	});

	it("truncates oversized diagnostics cleanly to keep prefilled GitHub URLs <= MAX_GITHUB_URL_LENGTH", () => {
		const dir = makeTempDir();
		const bundle = collectDiagnosticBundle({
			piGearVersion: "0.7.2",
			currentModel: { provider: "openai", id: "gpt-6.3-astra", api: "openai-responses" },
			activeGear: "slow",
			strict: false,
			cachePath: join(dir, "gear-cache.json"),
			errorLogPath: join(dir, "gear-errors.jsonl"),
			nowMs: Date.parse("2026-12-15T18:30:00Z"),
		});
		// Simulate huge upstream JSON dump
		bundle.incident.detail = "E".repeat(12_000);
		const { url, truncated } = buildGitHubIssueUrl(bundle, undefined, {
			savedFilePath: "/Users/alice/.pi/agent/gear-reports/report.md",
		});
		expect(truncated).toBe(true);
		expect(url.length).toBeLessThanOrEqual(MAX_GITHUB_URL_LENGTH);
		expect(url).not.toContain("/Users/alice");
		expect(new URL(url).searchParams.get("diagnostics")).toContain("Truncated for URL length");
	});

	it("tests --open and --gh submission locally via injected execFileImpl (success, missing gh, auth error)", async () => {
		const dir = makeTempDir();
		const bundle = collectDiagnosticBundle({
			piGearVersion: "0.7.2",
			currentModel: { provider: "mistral", id: "mistral-large-latest", api: "mistral-conversations" },
			activeGear: "fast",
			strict: false,
			cachePath: join(dir, "gear-cache.json"),
			errorLogPath: join(dir, "gear-errors.jsonl"),
			nowMs: Date.parse("2026-12-15T18:30:00Z"),
		});
		const savedPath = writeReportFile(bundle, { reportsDir: dir });
		expect(statSync(savedPath).mode & 0o777).toBe(0o600);

		// 1. Browser launcher on darwin & linux
		const calls: Array<{ file: string; args: string[] }> = [];
		const mockOpenExec: ReportExecFile = async (file, args) => {
			calls.push({ file, args });
			return { stdout: "", stderr: "" };
		};
		expect(
			await openIssueUrlInBrowser("https://github.com/lumbroso-commons/pi-gear/issues/new", {
				platform: "darwin",
				execFileImpl: mockOpenExec,
			}),
		).toEqual({ ok: true });
		expect(calls[0]?.file).toBe("open");

		expect(
			await openIssueUrlInBrowser("https://github.com/lumbroso-commons/pi-gear/issues/new", {
				platform: "linux",
				execFileImpl: mockOpenExec,
			}),
		).toEqual({ ok: true });
		expect(calls[1]?.file).toBe("xdg-open");

		// 2. gh CLI success
		let ghArgs: string[] = [];
		const ghOk = await submitReportViaGhCli(bundle, {
			bodyFilePath: savedPath,
			execFileImpl: async (file, args) => {
				expect(file).toBe("gh");
				ghArgs = args;
				return { stdout: "https://github.com/lumbroso-commons/pi-gear/issues/42\n", stderr: "" };
			},
		});
		expect(ghOk).toEqual({ ok: true, issueUrl: "https://github.com/lumbroso-commons/pi-gear/issues/42" });
		expect(ghArgs).toContain("--body-file");
		expect(ghArgs).toContain(savedPath);

		// 3. gh CLI missing (ENOENT)
		const ghMissing = await submitReportViaGhCli(bundle, {
			bodyFilePath: savedPath,
			execFileImpl: async () => {
				const err = Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" });
				throw err;
			},
		});
		expect(ghMissing.ok).toBe(false);
		if (!ghMissing.ok) expect(ghMissing.code).toBe("gh_missing");

		// 4. gh CLI auth failure (sanitizes any leaked token in stderr)
		const ghAuthFail = await submitReportViaGhCli(bundle, {
			bodyFilePath: savedPath,
			execFileImpl: async () => {
				const err = Object.assign(new Error("exit 1"), {
					stderr: "To authenticate run gh auth login (token ghp_1234567890abcdefghijklmnop failed)",
				});
				throw err;
			},
		});
		expect(ghAuthFail.ok).toBe(false);
		if (!ghAuthFail.ok) {
			expect(ghAuthFail.code).toBe("gh_error");
			expect(ghAuthFail.reason).not.toContain("ghp_1234567890");
		}
	});

	it("runs the full in-process surveillance loop: live transport failure -> gear-errors.jsonl -> /gear report [list | CODE | --open | --gh]", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const configPath = join(dir, "gear.json");
		const reportsDir = join(dir, "gear-reports");

		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		const execCalls: Array<{ file: string; args: string[] }> = [];

		const mockPi: any = {
			registerFlag: () => {},
			getFlag: () => undefined,
			registerCommand: (name: string, def: any) => commands.set(name, def.handler),
			registerTool: () => {},
			on: (ev: string, fn: any) => {
				const arr = handlers.get(ev) ?? [];
				arr.push(fn);
				handlers.set(ev, arr);
			},
			appendEntry: () => {},
			events: { emit: () => {}, on: () => {} },
		};

		piGearExtension(mockPi, {
			cachePath,
			errorsPath,
			configPath,
			reportsDir,
			nowFn: () => Date.parse("2026-12-15T18:45:00Z"),
			execFileImpl: async (file, args) => {
				execCalls.push({ file, args });
				if (file === "gh") {
					return { stdout: "https://github.com/lumbroso-commons/pi-gear/issues/99\n", stderr: "" };
				}
				return { stdout: "", stderr: "" };
			},
		});

		const ctx: any = {
			hasUI: true,
			model: { provider: "openai", id: "gpt-6.1-sol", api: "openai-responses" },
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-test" },
			modelRegistry: { isUsingOAuth: () => false },
			ui: {
				notify: (msg: string, level = "info") => notifications.push({ msg, level }),
				setStatus: () => {},
			},
		};

		const gearCmd = commands.get("gear")!;
		// 1. Arm slow gear on gpt-6.1-sol, then simulate provider suddenly rejecting service_tier=flex
		await gearCmd("slow", ctx);
		for (const fn of handlers.get("message_end") ?? []) {
			await fn(
				{
					message: {
						role: "assistant",
						stopReason: "error",
						errorMessage:
							"400 unsupported service_tier 'flex' for gpt-6.1-sol (Authorization: Bearer sk-proj-SECRET1234567890ABCDEF)",
					},
				},
				ctx,
			);
		}

		// Verify incident was logged AND error toast mentions /gear report <CODE>
		const incidents = readGearIncidents(errorsPath, 5);
		expect(incidents.length).toBe(1);
		const incCode = incidents[0]!.code;
		expect(incidents[0]!.kind).toBe("unsupported_service_tier_rejected");
		expect(notifications.some((n) => n.msg.includes(`/gear report ${incCode}`))).toBe(true);

		// 2. /gear report list shows the incident
		notifications.length = 0;
		await gearCmd("report list", ctx);
		expect(notifications[0]?.msg).toContain(incCode);
		expect(notifications[0]?.msg).toContain("unsupported_service_tier_rejected");

		// 3. /gear report <CODE> (safe local preview + prefilled URL + 0o600 file, zero secrets)
		notifications.length = 0;
		await gearCmd(`report ${incCode}`, ctx);
		expect(notifications[0]?.msg).toContain(`Prepared sanitized transport report [${incCode}]`);
		expect(notifications[0]?.msg).toContain("https://github.com/lumbroso-commons/pi-gear/issues/new?");
		expect(notifications[0]?.msg).not.toContain("sk-proj-SECRET1234567890ABCDEF");

		// 4. /gear report <CODE> --open invokes browser opener with prefilled URL
		notifications.length = 0;
		await gearCmd(`report ${incCode} --open`, ctx);
		expect(notifications[0]?.msg).toContain("Opened prefilled GitHub transport report");
		expect(execCalls.length).toBe(1);
		expect(execCalls[0]!.args.join(" ")).toContain("template=transport-issue.yml");

		// 5. /gear report <CODE> --gh invokes gh issue create and returns live URL
		notifications.length = 0;
		await gearCmd(`report ${incCode} --gh`, ctx);
		expect(notifications[0]?.msg).toContain("https://github.com/lumbroso-commons/pi-gear/issues/99");
		expect(execCalls.some((c) => c.file === "gh" && c.args.includes("create"))).toBe(true);

		// 6. Unknown code warns cleanly without writing a bogus report
		notifications.length = 0;
		await gearCmd("report ZZZZ9999", ctx);
		expect(notifications[0]?.level).toBe("warning");
		expect(notifications[0]?.msg).toContain("was not found");
	});
});
