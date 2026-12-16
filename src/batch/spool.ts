import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, resolve } from "node:path";
import type { GearJobRecord, PiBatchItemInput } from "./types.ts";

const JOB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const EXPIRY_WARNING_AGE_MS = 28 * 24 * 60 * 60 * 1000;

export function resolveDefaultJobsDir(): string {
	const agentDir = process.env.PI_CODING_AGENT_DIR?.trim();
	if (agentDir) return join(agentDir, "gear-jobs");
	return join(homedir(), ".pi", "agent", "gear-jobs");
}

export function generateGearJobId(): string {
	return `bg-${randomBytes(4).toString("hex")}`;
}

export function isValidJobId(jobId: string): boolean {
	return JOB_ID_RE.test(jobId);
}

export function getGearJobPath(jobsDir: string, jobId: string): string | undefined {
	if (!isValidJobId(jobId)) return undefined;
	return join(jobsDir, `${jobId}.json`);
}

export function readGearJob(jobsDir: string, jobId: string): GearJobRecord | undefined {
	const filePath = getGearJobPath(jobsDir, jobId);
	if (!filePath || !existsSync(filePath)) return undefined;
	try {
		const raw = JSON.parse(readFileSync(filePath, "utf8")) as Partial<GearJobRecord>;
		if (raw && raw.version === 1 && typeof raw.jobId === "string" && typeof raw.providerJobId === "string") {
			return raw as GearJobRecord;
		}
	} catch {
		// Corrupted record ignored safely
	}
	return undefined;
}

export function writeGearJob(jobsDir: string, record: GearJobRecord): void {
	const filePath = getGearJobPath(jobsDir, record.jobId);
	if (!filePath) throw new Error(`Invalid gear job ID: ${record.jobId}`);
	mkdirSync(jobsDir, { recursive: true, mode: 0o700 });
	writeFileSync(filePath, JSON.stringify(record, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
}

export function listGearJobs(
	jobsDir: string,
	filter?: { cwd?: string; consumer?: string; includeAllCwds?: boolean },
): GearJobRecord[] {
	if (!existsSync(jobsDir)) return [];
	let entries: string[];
	try {
		entries = readdirSync(jobsDir);
	} catch {
		return [];
	}
	const out: GearJobRecord[] = [];
	const targetCwd = filter?.cwd ? normalize(resolve(filter.cwd)) : undefined;
	for (const entry of entries) {
		if (!entry.endsWith(".json")) continue;
		const id = entry.slice(0, -5);
		const rec = readGearJob(jobsDir, id);
		if (!rec) continue;
		if (!filter?.includeAllCwds && targetCwd && normalize(resolve(rec.cwd)) !== targetCwd) continue;
		if (filter?.consumer && rec.consumer !== filter.consumer) continue;
		out.push(rec);
	}
	out.sort((a, b) => b.submittedAt - a.submittedAt);
	return out;
}

export function findJobByIdempotencyKey(
	jobsDir: string,
	consumer: string,
	idempotencyKey: string,
): GearJobRecord | undefined {
	if (!idempotencyKey) return undefined;
	const all = listGearJobs(jobsDir, { consumer, includeAllCwds: true });
	return all.find(
		(j) =>
			j.idempotencyKey === idempotencyKey &&
			j.status !== "failed" &&
			j.status !== "expired" &&
			j.status !== "cancelled",
	);
}

export function resolveGitHead(cwd: string): string | undefined {
	try {
		const out = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
			cwd,
			timeout: 500,
			stdio: ["ignore", "pipe", "ignore"],
		})
			.toString("utf8")
			.trim();
		return out || undefined;
	} catch {
		return undefined;
	}
}

export function estimateColdBatchCostUsd(
	items: PiBatchItemInput[],
	systemPrompt: string | undefined,
	modelCost?: { input?: number; output?: number },
	batchMultiplier = 0.5,
): number | undefined {
	if (!modelCost || typeof modelCost.input !== "number" || typeof modelCost.output !== "number") {
		return undefined;
	}
	const sysTokens = systemPrompt ? Math.ceil(systemPrompt.length / 4) : 0;
	let inputTokens = 0;
	let estOutputTokens = 0;
	for (const item of items) {
		inputTokens += sysTokens + Math.max(1, Math.ceil(item.userMessage.length / 4));
		estOutputTokens += Math.min(item.maxOutputTokens ?? 1024, 1024);
	}
	// modelCost fields in Pi are USD per 1M tokens; batch discount varies by surface (0.5x default, 0.8x on xAI Grok)
	const usd = ((inputTokens * modelCost.input + estOutputTokens * modelCost.output) / 1_000_000) * batchMultiplier;
	return Math.round(usd * 1_000_000) / 1_000_000;
}

export function resolveExpandCandidatePath(rawPath: string, cwd: string): string {
	let p = rawPath.trim();
	if (p.startsWith("~/")) {
		p = join(homedir(), p.slice(2));
	} else if (p === "~") {
		p = homedir();
	}
	if (p.includes("$HOME")) {
		p = p.replaceAll("$HOME", homedir());
	}
	if (p.includes("${HOME}")) {
		p = p.replaceAll("${HOME}", homedir());
	}
	if (p.includes("$PI_CODING_AGENT_DIR")) {
		const agentDir = process.env.PI_CODING_AGENT_DIR?.trim() || join(homedir(), ".pi", "agent");
		p = p.replaceAll("$PI_CODING_AGENT_DIR", agentDir);
	}
	const resolved = isAbsolute(p) ? normalize(p) : normalize(resolve(cwd, p));
	if (existsSync(resolved)) {
		try {
			return realpathSync(resolved);
		} catch {
			return resolved;
		}
	}
	// Walk up to the nearest existing ancestor so symlinked directories targeting non-existent files are caught
	const tail: string[] = [];
	let cursor = resolved;
	for (;;) {
		const parent = dirname(cursor);
		if (parent === cursor) break;
		tail.unshift(basename(cursor));
		cursor = parent;
		if (existsSync(cursor)) {
			try {
				return join(realpathSync(cursor), ...tail);
			} catch {
				return join(cursor, ...tail);
			}
		}
	}
	return resolved;
}

export function isGearJobsProtectedPath(targetPath: string, jobsDir: string, cwd = process.cwd()): boolean {
	if (!targetPath) return false;
	const normTarget = resolveExpandCandidatePath(targetPath, cwd);
	let normJobs = normalize(resolve(jobsDir));
	try {
		if (existsSync(normJobs)) normJobs = realpathSync(normJobs);
	} catch {
		// Ignore
	}
	return normTarget === normJobs || normTarget.startsWith(`${normJobs}/`) || normTarget.startsWith(`${normJobs}\\`);
}

export function isBashTargetingGearJobs(command: string, jobsDir: string): boolean {
	if (!command) return false;
	const normJobs = normalize(resolve(jobsDir));
	const lower = command.toLowerCase();
	if (command.includes(normJobs) || command.includes(jobsDir)) return true;
	// Catch symbolic references such as ~/.pi/agent/gear-jobs or $PI_CODING_AGENT_DIR/gear-jobs
	if (lower.includes("gear-jobs")) return true;
	return false;
}
