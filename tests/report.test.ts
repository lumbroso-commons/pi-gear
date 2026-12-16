import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import piGearExtension, {
	GEAR_INCIDENT_KINDS,
	MAX_GITHUB_URL_LENGTH,
	MAX_MODEL_NOTE_CHARS,
	REPORT_SCHEMA_VERSION,
	TRANSPORT_ISSUE_TEMPLATE,
	buildGitHubIssueUrl,
	collectDiagnosticBundle,
	computeIncidentSignature,
	executeAutonomousTransportReport,
	extractHttpStatusFromDetail,
	extractSafeBaseUrlHost,
	extractSafeDiagnosticHeaders,
	findGearIncidentByCode,
	formatIncidentList,
	formatReportMarkdown,
	formatReportTitle,
	logGearIncident,
	openIssueUrlInBrowser,
	parseGearCommandArgs,
	parseReportBundleFromMarkdown,
	readGearIncidents,
	readInstalledPiAiVersion,
	readReportedLedger,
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

describe("ADR-0011 Iteration 2 (Gleaner 5 catches & opt-in model-initiated reporting)", () => {
	it("locks 3-way parity across GEAR_INCIDENT_KINDS (src/types.ts), transport-issue.yml dropdown, and REPORTING-TRANSPORT-ISSUE.md", () => {
		const expectedAll = [...GEAR_INCIDENT_KINDS, "manual_observation"];

		// 1. YAML dropdown options in .github/ISSUE_TEMPLATE/transport-issue.yml
		const yaml = readFileSync(
			join(process.cwd(), ".github", "ISSUE_TEMPLATE", TRANSPORT_ISSUE_TEMPLATE),
			"utf8",
		);
		const blockMatch = yaml.match(/id:\s+incident_kind[\s\S]*?options:\n((?:\s+-\s+[a-z0-9_]+\n)+)/);
		expect(blockMatch, "incident_kind options block must exist in transport-issue.yml").toBeTruthy();
		const yamlOptions = [...blockMatch![1]!.matchAll(/^\s+-\s+([a-z0-9_]+)\s*$/gm)].map((m) => m[1]!);
		expect(new Set(yamlOptions)).toEqual(new Set(expectedAll));
		expect(yamlOptions.length).toBe(expectedAll.length);

		// 2. REPORTING-TRANSPORT-ISSUE.md surveillance table
		const doc = readFileSync(join(process.cwd(), "REPORTING-TRANSPORT-ISSUE.md"), "utf8");
		const tableKinds = [...doc.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|/gm)].map((m) => m[1]!);
		expect(new Set(tableKinds)).toEqual(new Set(expectedAll));
		expect(doc).not.toContain("unknown_surface");
	});

	it("derives ruleAgeDays, openRouterCatalogAgeHours, httpStatus, allowlisted tier headers, pi-ai version, and manual_observation cleanly", () => {
		const dir = makeTempDir();
		const errorsPath = join(dir, "gear-errors.jsonl");
		const cachePath = join(dir, "gear-cache.json");
		const nowMs = Date.parse("2026-12-25T18:00:00Z");

		// Installed pi-ai version must resolve cleanly in this repo (not mask packaging regressions as "unknown")
		expect(readInstalledPiAiVersion()).toMatch(/^\d+\.\d+\.\d+/);

		// Strict response header allowlist: keep tier headers, strip correlatable IDs & secrets
		const safeHdrs = extractSafeDiagnosticHeaders({
			"X-Gemini-Service-Tier": "standard",
			"retry-after": "30",
			"x-request-id": "req_correlatable_account_12345",
			"cf-ray": "8f2a9b1c-EWR",
			"x-ratelimit-remaining-tokens": "999123",
			"set-cookie": "session=secret",
		});
		expect(safeHdrs).toEqual({
			"x-gemini-service-tier": "standard",
			"retry-after": "30",
		});

		expect(extractHttpStatusFromDetail("400 Invalid service_tier value")).toBe(400);
		expect(extractHttpStatusFromDetail("Upstream HTTP 503 overloaded")).toBe(503);
		expect(extractHttpStatusFromDetail("no status code here")).toBeUndefined();

		// Explicit manual_observation assertion when gear-errors.jsonl is empty
		const manualBundle = collectDiagnosticBundle({
			piGearVersion: "0.7.2",
			currentModel: { provider: "openai", id: "gpt-6.3-astra", api: "openai-responses" },
			activeGear: "slow",
			strict: false,
			cachePath,
			errorLogPath: errorsPath,
			safeResponseHeaders: safeHdrs,
			nowMs,
		});
		expect(manualBundle.incident.kind).toBe("manual_observation");
		expect(manualBundle.policyVerdict.matchedRuleId).toBe("oai-flex-deny-62");
		expect(manualBundle.policyVerdict.ruleAgeDays).toBe(10); // 2026-12-25 - 2026-12-15
		expect(manualBundle.incident.safeResponseHeaders).toEqual({
			"x-gemini-service-tier": "standard",
			"retry-after": "30",
		});

		// OpenRouter catalog age hours
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-carbon": {
						fetchedAt: nowMs - 3.5 * 60 * 60 * 1000,
						endpoints: [{ tag: "google-ai-studio/flex", service_tier: "flex", quantization: "unknown" }],
					},
				},
			},
			cachePath,
		);
		logGearIncident(
			{
				code: "HTTP4220",
				kind: "unsupported_service_tier_rejected",
				provider: "openrouter",
				surface: "openrouter",
				modelId: "google/gemini-4-carbon",
				requestedGear: "slow",
				strict: false,
				detail: "HTTP 422 service_tier rejected",
				safeResponseHeaders: safeHdrs,
			},
			errorsPath,
		);
		const orBundle = collectDiagnosticBundle({
			piGearVersion: "0.7.2",
			currentModel: { provider: "openrouter", id: "google/gemini-4-carbon", api: "openai-completions" },
			activeGear: "slow",
			strict: false,
			cachePath,
			errorLogPath: errorsPath,
			incidentCode: "HTTP4220",
			nowMs,
		});
		expect(orBundle.openRouterCatalogAgeHours).toBe(3.5);
		expect(orBundle.incident.httpStatus).toBe(422);
		expect(formatReportMarkdown(orBundle)).toContain("cache age: 3.5h");
		expect(formatReportMarkdown(orBundle)).toContain("HTTP 422");
	});

	it("enforces MAX_GITHUB_URL_LENGTH floor even when fixed URL overhead leaves zero room for diagnostics", () => {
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
		// Tighten maxLength so even the 200-char floor + suffix would overflow
		const tightened = buildGitHubIssueUrl(bundle, undefined, { maxLength: 600 });
		expect(tightened.truncated).toBe(true);
		expect(tightened.url.length <= 600 || tightened.urlExceededLimit === true).toBe(true);
		// Standard limit is strictly respected with zero violation
		const standard = buildGitHubIssueUrl(bundle);
		expect(standard.url.length).toBeLessThanOrEqual(MAX_GITHUB_URL_LENGTH);
		expect(standard.urlExceededLimit).toBeUndefined();
	});

	it("enforces all guardrails on opt-in autonomous report_transport_issue tool (default OFF, anti-injection, attribution, dedup, 24h cap, honest failure)", async () => {
		const dir = makeTempDir();
		const errorsPath = join(dir, "gear-errors.jsonl");
		const cachePath = join(dir, "gear-cache.json");
		const reportsDir = join(dir, "gear-reports");
		const reportedLogPath = join(dir, "gear-reported.jsonl");
		const nowMs = Date.parse("2026-12-15T19:00:00Z");

		const code1 = logGearIncident(
			{
				code: "DRFT1111",
				kind: "unsupported_service_tier_rejected",
				provider: "openai",
				surface: "openai-direct",
				modelId: "gpt-6.1-sol",
				requestedGear: "slow",
				strict: false,
				detail: "400 unsupported service_tier 'flex'",
			},
			errorsPath,
		);
		const code2 = logGearIncident(
			{
				code: "DRFT2222",
				kind: "unsupported_service_tier_rejected",
				provider: "openai",
				surface: "openai-direct",
				modelId: "gpt-6.1-sol",
				requestedGear: "slow",
				strict: false,
				detail: "400 unsupported service_tier 'flex' (second occurrence)",
			},
			errorsPath,
		);
		const code3 = logGearIncident(
			{
				code: "DRFT3333",
				kind: "model_drift",
				provider: "mistral",
				surface: "mistral",
				modelId: "mistral-large-latest",
				requestedGear: "fast",
				strict: false,
				detail: "Observed model drift",
			},
			errorsPath,
		);

		const baseInput = {
			piGearVersion: "0.7.2",
			currentModel: { provider: "openai", id: "gpt-6.1-sol", api: "openai-responses" },
			activeGear: "slow" as const,
			strict: false,
			cachePath,
			errorLogPath: errorsPath,
			reportsDir,
			reportedLogPath,
			nowMs,
		};

		// 1. Default OFF refuses cleanly with zero exec calls
		let execCalls = 0;
		const offRes = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: code1,
			author: "google/gemini-4-neon",
			config: {},
			execFileImpl: async () => {
				execCalls++;
				return { stdout: "", stderr: "" };
			},
		});
		expect(offRes.ok).toBe(false);
		if (!offRes.ok) expect(offRes.code).toBe("disabled_by_default");
		expect(execCalls).toBe(0);

		// 2. Missing author refused (no silent default)
		const noAuthor = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: code1,
			author: "   ",
			config: { allowAutonomousTransportReports: true },
		});
		expect(noAuthor.ok).toBe(false);
		if (!noAuthor.ok) expect(noAuthor.code).toBe("missing_author");

		// 3. Fabricated/non-existent incidentCode refused (prompt-injection guardrail)
		const fakeCode = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: "FAKE9999",
			author: "google/gemini-4-neon",
			config: { allowAutonomousTransportReports: true },
		});
		expect(fakeCode.ok).toBe(false);
		if (!fakeCode.ok) expect(fakeCode.code).toBe("unknown_incident_code");

		// 4. Honest failure: writes 0o600 local report BEFORE gh call, returns failure on gh_error, does NOT write dedup ledger
		const failedGh = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: code1,
			author: "google/gemini-4-neon",
			modelNote: "Observed twice; leaked key sk-proj-SECRET1234567890ABCDEF " + "x".repeat(500),
			config: { allowAutonomousTransportReports: true },
			execFileImpl: async (_file, args) => {
				if (args[1] === "list") return { stdout: "[]", stderr: "" };
				throw Object.assign(new Error("not logged in"), { stderr: "gh auth required" });
			},
		});
		expect(failedGh.ok).toBe(false);
		if (!failedGh.ok) {
			expect(failedGh.code).toBe("gh_error");
			expect(failedGh.savedPath).toBeTruthy();
			const savedText = readFileSync(failedGh.savedPath!, "utf8");
			expect(savedText).toContain("Model-Authored Note (Unverified");
			expect(savedText).not.toContain("sk-proj-SECRET1234567890ABCDEF");
			const parsed = parseReportBundleFromMarkdown(savedText);
			expect(parsed?.modelAttribution?.author).toBe("google/gemini-4-neon");
			expect((parsed?.modelAttribution?.note?.length ?? 0) <= MAX_MODEL_NOTE_CHARS).toBe(true);
		}
		expect(readReportedLedger(reportedLogPath).length).toBe(0);

		// 5. Successful autonomous filing records offline-first dedup signature (matchedRuleId-based)
		const okRes = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: code1,
			author: "google/gemini-4-neon",
			modelNote: "Hit on unattended overnight loop",
			config: { allowAutonomousTransportReports: true, autonomousReportMaxPer24h: 1 },
			execFileImpl: async (_file, args) => {
				if (args[1] === "list") return { stdout: "[]", stderr: "" };
				return { stdout: "https://github.com/lumbroso-commons/pi-gear/issues/101\n", stderr: "" };
			},
		});
		expect(okRes.ok).toBe(true);
		if (okRes.ok) {
			expect(okRes.issueUrl).toBe("https://github.com/lumbroso-commons/pi-gear/issues/101");
			expect(okRes.signature).toContain("oai-flex-eligible");
			expect(okRes.signature).toBe(
				computeIncidentSignature(
					collectDiagnosticBundle({ ...baseInput, incidentCode: code1 }),
				),
			);
		}

		// 6. Second distinct incidentCode with SAME signature is blocked offline-first (0 network calls!)
		let dupExecCalls = 0;
		const dupRes = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: code2,
			author: "google/gemini-4-neon",
			config: { allowAutonomousTransportReports: true, autonomousReportMaxPer24h: 5 },
			execFileImpl: async () => {
				dupExecCalls++;
				return { stdout: "", stderr: "" };
			},
		});
		expect(dupRes.ok).toBe(false);
		if (!dupRes.ok) expect(dupRes.code).toBe("deduplicated_local");
		expect(dupExecCalls).toBe(0);

		// 7. Distinct signature still blocked by rolling 24h rate cap (autonomousReportMaxPer24h: 1)
		const cappedRes = await executeAutonomousTransportReport({
			...baseInput,
			incidentCode: code3,
			author: "google/gemini-4-neon",
			config: { allowAutonomousTransportReports: true, autonomousReportMaxPer24h: 1 },
			execFileImpl: async () => {
				dupExecCalls++;
				return { stdout: "", stderr: "" };
			},
		});
		expect(cappedRes.ok).toBe(false);
		if (!cappedRes.ok) expect(cappedRes.code).toBe("rate_limited_24h");
		expect(dupExecCalls).toBe(0);
	});

	it("captures silent drift proactively (fp4_endpoint_detected, unverified_quantization_tiered, silent_billing_slip) and exposes report_transport_issue tool", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const configPath = join(dir, "gear.json");
		const reportsDir = join(dir, "gear-reports");
		const reportedLogPath = join(dir, "gear-reported.jsonl");

		writeFileSync(configPath, JSON.stringify({ allowAutonomousTransportReports: true }), "utf8");
		writeGearCache(
			{
				version: 1,
				models: {
					"deepseek/deepseek-v4.1-flash": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "deepinfra/fp8/flex", service_tier: "flex", quantization: "fp8" },
							{ tag: "relace/prime", service_tier: "priority", quantization: "fp4" },
							{ tag: "fireworks/spot", service_tier: "flex", quantization: "unknown" },
						],
					},
				},
			},
			cachePath,
		);

		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const tools = new Map<string, any>();
		const notifications: Array<{ msg: string; level: string }> = [];

		const mockPi: any = {
			registerFlag: () => {},
			getFlag: () => undefined,
			registerCommand: (name: string, def: any) => commands.set(name, def.handler),
			registerTool: (def: any) => tools.set(def.name, def),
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
			reportedLogPath,
			execFileImpl: async (_file, args) => {
				if (args[1] === "list") return { stdout: "[]", stderr: "" };
				return { stdout: "https://github.com/lumbroso-commons/pi-gear/issues/202\n", stderr: "" };
			},
		});

		const ctx: any = {
			hasUI: true,
			model: { provider: "openrouter", id: "deepseek/deepseek-v4.1-flash", api: "openai-completions" },
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-drift" },
			modelRegistry: { isUsingOAuth: () => false },
			ui: {
				notify: (msg: string, level = "info") => notifications.push({ msg, level }),
				setStatus: () => {},
			},
		};

		// Trigger slow gear + before_provider_request twice (should dedup silent drift per session)
		await commands.get("gear")!("slow", ctx);
		for (let i = 0; i < 2; i++) {
			for (const fn of handlers.get("before_provider_request") ?? []) {
				await fn({ payload: { model: "deepseek/deepseek-v4.1-flash", messages: [] } }, ctx);
			}
		}

		// Trigger non-strict 1.000x billing slip on message_end
		for (const fn of handlers.get("message_end") ?? []) {
			await fn(
				{
					message: {
						role: "assistant",
						stopReason: "stop",
						usage: {
							cost: { input: 0.5, output: 0.5, cacheRead: 0, cacheWrite: 0, total: 1.0, totalFromProvider: true },
						},
					},
				},
				ctx,
			);
		}

		const logged = readGearIncidents(errorsPath, 10);
		const kinds = logged.map((r) => r.kind);
		expect(kinds).toContain("fp4_endpoint_detected");
		expect(kinds).toContain("unverified_quantization_tiered");
		expect(kinds).toContain("silent_billing_slip");
		// Deduped per session: exactly 1 of each
		expect(kinds.filter((k) => k === "fp4_endpoint_detected").length).toBe(1);
		expect(kinds.filter((k) => k === "unverified_quantization_tiered").length).toBe(1);
		expect(kinds.filter((k) => k === "silent_billing_slip").length).toBe(1);

		// Model invokes registered report_transport_issue tool on the logged silent_billing_slip code
		const slipRec = logged.find((r) => r.kind === "silent_billing_slip")!;
		const reportTool = tools.get("report_transport_issue");
		expect(reportTool).toBeDefined();
		const res = await reportTool.execute(
			"call-1",
			{ incidentCode: slipRec.code, author: "openrouter/google/gemini-4-neon", modelNote: "Billed 1.0x on flex" },
			undefined,
			undefined,
			ctx,
		);
		expect(res.details.ok).toBe(true);
		expect(res.details.issueUrl).toBe("https://github.com/lumbroso-commons/pi-gear/issues/202");
		expect(notifications.some((n) => n.msg.includes("Autonomous transport report filed"))).toBe(true);
	});

	it("logs unlock_pin_persisted with /gear report nudge on post-unlock re-pin and embeds non-secret routingContext in pi-gear-report/v1 (ADR-0011 It-4)", async () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const configPath = join(dir, "gear.json");
		const reportsDir = join(dir, "gear-reports");

		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-vertex/global", provider_name: "Google Vertex", service_tier: null, quantization: "unknown" },
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", service_tier: null, quantization: "unknown" },
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown" },
						],
					},
				},
				zdr: {
					fetchedAt: Date.now(),
					tagsByModel: { "google/gemini-4-hydrogen": ["google-vertex/global"] },
				},
			},
			cachePath,
		);

		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
		const notifications: Array<{ msg: string; level: string }> = [];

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

		piGearExtension(mockPi, { cachePath, errorsPath, configPath, reportsDir });

		const ctx: any = {
			hasUI: true,
			model: { provider: "openrouter", id: "google/gemini-4-hydrogen", api: "openai-completions" },
			sessionManager: { getBranch: () => [], getSessionId: () => "sess-unlock-persist" },
			modelRegistry: { isUsingOAuth: () => false },
			ui: {
				notify: (msg: string, level = "info") => notifications.push({ msg, level }),
				setStatus: () => {},
			},
		};

		// Turn 1 normal records selectedSwitchableStandardTag = "google-ai-studio"
		for (const fn of handlers.get("before_provider_request") ?? []) {
			await fn({ payload: { model: "google/gemini-4-hydrogen", messages: [{ role: "user", content: "hi" }] } }, ctx);
		}

		// User runs /gear slow unlock; Turn 2 binds unlockWatermark = 2 and strips pre-unlock encrypted blob at idx 0
		await commands.get("gear")!("slow unlock", ctx);
		for (const fn of handlers.get("before_provider_request") ?? []) {
			await fn(
				{
					payload: {
						model: "google/gemini-4-hydrogen",
						messages: [
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "blob-pre" }] },
							{ role: "user", content: "continue" },
						],
					},
				},
				ctx,
			);
		}
		// Turn 3 after unlock still carries a post-watermark encrypted blob (>= watermark 2) that re-pins onto Vertex
		for (const fn of handlers.get("before_provider_request") ?? []) {
			await fn(
				{
					payload: {
						model: "google/gemini-4-hydrogen",
						messages: [
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "blob-pre" }] },
							{ role: "user", content: "continue" },
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "blob-post" }] },
							{ role: "user", content: "next" },
						],
					},
				},
				ctx,
			);
		}

		// Upstream stream still serves Google Vertex at default tier -> slipCause="pinned" despite unlockWatermark bound!
		notifications.length = 0;
		for (const fn of handlers.get("provider_stream_event") ?? []) {
			await fn({ data: { provider: "Google Vertex", service_tier: "default" } }, ctx);
		}

		const logged = readGearIncidents(errorsPath, 10);
		const persistInc = logged.find((r) => r.kind === "unlock_pin_persisted");
		expect(persistInc).toBeDefined();
		expect(notifications.some((n) => n.msg.includes(`/gear report ${persistInc!.code}`))).toBe(true);

		// /gear report <CODE> embeds non-secret routingContext in pi-gear-report/v1
		notifications.length = 0;
		const outFile = join(dir, "unlock-report.md");
		await commands.get("gear")!(`report ${persistInc!.code} --file ${outFile}`, ctx);
		const md = readFileSync(outFile, "utf8");
		expect(md).toContain("Routing & Unlock Context");
		expect(md).toContain("google-ai-studio");
		expect(md).not.toContain("blob-pre");
		expect(md).not.toContain("blob-post");
		const parsed = parseReportBundleFromMarkdown(md);
		expect(parsed?.routingContext).toEqual({
			unlockWatermark: 2,
			unlockPending: true, // Auto-re-armed (Issue #1 fix) to advance watermark past residual post-watermark encrypted blob
			lastUnlockStrippedMessages: 1,
			outboundMessageCount: 4,
			turnHasOutboundEncryptedPin: true,
			selectedSwitchableStandardTag: "google-ai-studio",
		});
	});
});

describe("Regression tests (GitHub Issue #1 / 5VDLT6HH)", () => {
	it("auto-re-arms unlock when a stale persisted unlockWatermark leaves residual Vertex encrypted blobs and caps auto-re-arms at 2 (fixes #1)", async () => {
		// Bug (#1 / 5VDLT6HH): A session resumed with a stale persisted unlockWatermark=2 (from pre-v0.8.0
		// or a single slipped Vertex turn) stripped idx < 2 while leaving Vertex blobs at idx >= 2,
		// pinning every subsequent turn to Google Vertex (1.0x) forever.
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		const configPath = join(dir, "gear.json");
		const reportsDir = join(dir, "gear-reports");

		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now(),
						endpoints: [
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "google-vertex/global", provider_name: "Google", service_tier: null, quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", service_tier: null, quantization: "unknown", max_completion_tokens: 65536 },
							{ tag: "google-vertex/global/priority", provider_name: "Google", service_tier: "priority", quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "google-ai-studio/priority", provider_name: "Google AI Studio", service_tier: "priority", quantization: "unknown", max_completion_tokens: 943718 },
						],
					},
				},
				zdr: {
					fetchedAt: Date.now(),
					tagsByModel: { "google/gemini-4-hydrogen": ["google-vertex/global", "google-vertex/global/priority"] },
				},
			},
			cachePath,
		);

		const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
		const notifications: Array<{ msg: string; level: string }> = [];
		const persistedEntries: any[] = [];

		const mockPi: any = {
			registerFlag: () => {},
			getFlag: () => undefined,
			registerCommand: () => {},
			registerTool: () => {},
			on: (ev: string, fn: any) => {
				const arr = handlers.get(ev) ?? [];
				arr.push(fn);
				handlers.set(ev, arr);
			},
			appendEntry: (_type: string, data: any) => persistedEntries.push(data),
			events: { emit: () => {}, on: () => {} },
		};

		piGearExtension(mockPi, { cachePath, errorsPath, configPath, reportsDir });

		// Simulate resuming a session with stale persisted unlockWatermark=2 on a 4-message branch
		const ctx: any = {
			hasUI: true,
			model: { provider: "openrouter", id: "google/gemini-4-hydrogen", api: "openai-completions" },
			sessionManager: {
				getBranch: () => [
					{ type: "custom", customType: "pi-gear.state", data: { gear: "slow", strict: false, unlockPending: false, unlockWatermark: 2 } },
				],
				getSessionId: () => "sess-issue-1",
			},
			modelRegistry: { isUsingOAuth: () => false },
			ui: {
				notify: (msg: string, level = "info") => notifications.push({ msg, level }),
				setStatus: () => {},
			},
		};
		for (const fn of handlers.get("session_start") ?? []) await fn({}, ctx);

		// Turn A: idx 0 stripped, idx 2 residual Vertex blob remains -> slips to Google (default)
		let patchedA: any;
		for (const fn of handlers.get("before_provider_request") ?? []) {
			patchedA = await fn(
				{
					payload: {
						model: "google/gemini-4-hydrogen",
						messages: [
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "old-pre" }] },
							{ role: "user", content: "q1" },
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "residual-post" }] },
							{ role: "user", content: "q2" },
						],
					},
				},
				ctx,
			);
		}
		expect(patchedA.messages[2].reasoning_details).toBeDefined();

		for (const fn of handlers.get("provider_stream_event") ?? []) {
			await fn({ data: { provider: "Google", service_tier: "default" } }, ctx);
		}
		expect(notifications.some((n) => n.msg.includes("Auto-re-armed unlock"))).toBe(true);

		// Turn B: auto-re-armed unlock advances unlockWatermark to messages.length (4) and strips idx 2!
		let patchedB: any;
		for (const fn of handlers.get("before_provider_request") ?? []) {
			patchedB = await fn(
				{
					payload: {
						model: "google/gemini-4-hydrogen",
						messages: [
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "old-pre" }] },
							{ role: "user", content: "q1" },
							{ role: "assistant", reasoning_details: [{ type: "reasoning.encrypted", data: "residual-post" }] },
							{ role: "user", content: "q2" },
						],
					},
				},
				ctx,
			);
		}
		expect(patchedB.messages[0].reasoning_details).toBeUndefined();
		expect(patchedB.messages[2].reasoning_details).toBeUndefined();
		expect(persistedEntries.at(-1)?.unlockWatermark).toBe(4);
	});

	it("resolves OpenRouter policyVerdict from cache, keeps Issue #1-sized browser URL untruncated, and omits render:markdown on YAML diagnostics (fixes #1)", () => {
		const dir = makeTempDir();
		const cachePath = join(dir, "gear-cache.json");
		const errorsPath = join(dir, "gear-errors.jsonl");
		writeGearCache(
			{
				version: 1,
				models: {
					"google/gemini-4-hydrogen": {
						fetchedAt: Date.now() - 3600_000,
						endpoints: [
							{ tag: "google-ai-studio/flex", provider_name: "Google AI Studio", service_tier: "flex", quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "google-vertex/global", provider_name: "Google", service_tier: null, quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "google-ai-studio", provider_name: "Google AI Studio", service_tier: null, quantization: "unknown", max_completion_tokens: 65536 },
							{ tag: "google-vertex/global/priority", provider_name: "Google", service_tier: "priority", quantization: "unknown", max_completion_tokens: 943718 },
							{ tag: "google-ai-studio/priority", provider_name: "Google AI Studio", service_tier: "priority", quantization: "unknown", max_completion_tokens: 943718 },
						],
					},
				},
				zdr: {
					fetchedAt: Date.now(),
					tagsByModel: { "google/gemini-4-hydrogen": ["google-vertex/global", "google-vertex/global/priority"] },
				},
			},
			cachePath,
		);
		logGearIncident(
			{
				code: "5VDLT6HH",
				kind: "unlock_pin_persisted",
				provider: "openrouter",
				surface: "openrouter",
				modelId: "google/gemini-4-hydrogen",
				requestedGear: "slow",
				servedTier: "default",
				strict: false,
				detail: "Post-unlock turn still slipped as pinned (unlockWatermark=339, outboundMessages=400, residualPin=true, strippedMessages=126, observedProvider=Google, servedTier=default).",
			},
			errorsPath,
		);

		const bundle = collectDiagnosticBundle({
			piGearVersion: "0.8.1",
			piAiVersion: "1.8.0",
			currentModel: {
				provider: "openrouter",
				id: "google/gemini-4-hydrogen",
				api: "openai-completions",
				baseUrl: "https://openrouter.ai/api/v1",
			},
			activeGear: "slow",
			strict: false,
			lastServedTier: "default",
			slipCause: "pinned",
			cachePath,
			errorLogPath: errorsPath,
			incidentCode: "5VDLT6HH",
			routingContext: {
				unlockWatermark: 339,
				unlockPending: true,
				lastUnlockStrippedMessages: 126,
				outboundMessageCount: 400,
				turnHasOutboundEncryptedPin: true,
			},
			nowMs: Date.parse("2026-12-16T00:25:26Z"),
		});

		// Policy verdict must reflect OpenRouter cached catalog ("supported" via "cache"), never "unknown"
		expect(bundle.policyVerdict.support).toBe("supported");
		expect(bundle.policyVerdict.source).toBe("cache");
		expect(bundle.policyVerdict.supportedGears).toContain("slow");

		// Full Issue #1-sized bundle fits 100% UNTRUNCATED in GitHub browser URL and round-trips JSON cleanly
		const { url, truncated } = buildGitHubIssueUrl(bundle);
		expect(truncated).toBe(false);
		expect(url.length).toBeLessThanOrEqual(MAX_GITHUB_URL_LENGTH);
		const diagParam = new URL(url).searchParams.get("diagnostics") ?? "";
		const reparsed = parseReportBundleFromMarkdown(diagParam);
		expect(reparsed?.incident.code).toBe("5VDLT6HH");
		expect(reparsed?.matrixDiagnostics?.matrixLastVerified).toBeTruthy();

		// YAML diagnostics textarea must NOT set `render: markdown` (which double-fences markdown on GitHub)
		const yaml = readFileSync(
			join(process.cwd(), ".github", "ISSUE_TEMPLATE", TRANSPORT_ISSUE_TEMPLATE),
			"utf8",
		);
		expect(yaml).not.toContain("render: markdown");
	});
});
