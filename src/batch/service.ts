import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	BATCH_SUPPORTED_SURFACES,
	cancelProviderBatch,
	getBatchSurfaceDiscountMultiplier,
	MAX_ITEMS_PER_JOB,
	pollProviderBatch,
	submitProviderBatch,
	supportsBatchSurface,
	type BatchAuthHeaders,
} from "./adapters.ts";
import {
	estimateColdBatchCostUsd,
	EXPIRY_WARNING_AGE_MS,
	findJobByIdempotencyKey,
	generateGearJobId,
	isBashTargetingGearJobs,
	isGearJobsProtectedPath,
	listGearJobs,
	readGearJob,
	resolveGitHead,
	writeGearJob,
} from "./spool.ts";
import {
	ASYNC_TEACHING_BRIDGE,
	BATCH_CAPABILITIES_EVENT,
	BATCH_COLLECT_EVENT,
	BATCH_COMPLETED_EVENT,
	BATCH_STATUS_EVENT,
	BATCH_SUBMIT_EVENT,
	type GearJobRecord,
	type PiBatchCapabilitiesRequest,
	type PiBatchCollectRequest,
	type PiBatchCompletedEvent,
	type PiBatchStatusRequest,
	type PiBatchSubmitRequest,
	type PiBatchSubmitResult,
} from "./types.ts";

export interface BatchServiceDependencies {
	pi: ExtensionAPI;
	jobsDir: string;
	allowedNonFp4Quantizations: readonly string[];
	readConfig: () => { zdrRequired?: boolean; blockHumanReview?: boolean };
	resolveSurface: (provider?: string, api?: string, baseUrl?: string) => string | undefined;
	resolveOpenRouterBatchGuard?: (modelId: string) => {
		blockedByFp4Only?: boolean;
		nonFp4OnlyProviders?: string[];
		maxCompletionTokensCap?: number;
	};
	logIncident: (record: {
		kind: "unsupported_gear" | "strict_zdr_blocked";
		provider: string;
		surface?: string;
		modelId: string;
		requestedGear: "async";
		strict: boolean;
		detail: string;
	}) => string;
	onBatchCollected?: (job: GearJobRecord) => void;
	fetchFn?: typeof fetch;
}

export interface ParsedAsyncCommand {
	action: "list" | "submit" | "status" | "collect" | "cancel";
	jobId?: string;
	prompt?: string;
	outFile?: string;
}

function unquoteShellArg(s: string): string {
	const t = s.trim();
	if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
		return t.slice(1, -1);
	}
	return t;
}

export function parseAsyncCommandArgs(rawArgs: string): ParsedAsyncCommand {
	const trimmed = rawArgs.trim();
	if (!trimmed) return { action: "list" };

	if (trimmed === "status" || trimmed.startsWith("status ")) {
		const rest = trimmed.slice(6).trim();
		return { action: "status", ...(rest ? { jobId: rest.split(/\s+/)[0] } : {}) };
	}

	if (trimmed === "cancel" || trimmed.startsWith("cancel ")) {
		const rest = trimmed.slice(6).trim();
		return { action: "cancel", ...(rest ? { jobId: rest.split(/\s+/)[0] } : {}) };
	}

	if (trimmed === "collect" || trimmed.startsWith("collect ")) {
		const rest = trimmed.slice(7).trim();
		let outFile: string | undefined;
		let jobId: string | undefined;
		const outMatch = rest.match(/(?:^|\s)--out\s+("[^"]+"|'[^']+'|\S+)/);
		if (outMatch) {
			outFile = unquoteShellArg(outMatch[1]);
		}
		const withoutOut = rest.replace(/(?:^|\s)--out\s+("[^"]+"|'[^']+'|\S+)/, " ").trim();
		if (withoutOut) {
			jobId = withoutOut.split(/\s+/)[0];
		}
		return { action: "collect", ...(jobId ? { jobId } : {}), ...(outFile ? { outFile } : {}) };
	}

	if (trimmed === "submit" || trimmed.startsWith("submit ")) {
		const prompt = unquoteShellArg(trimmed.slice(6).trim());
		if (!prompt) return { action: "list" };
		return { action: "submit", prompt };
	}

	return { action: "submit", prompt: unquoteShellArg(trimmed) };
}

function splitModelRef(modelRef: string): { provider: string; modelId: string } {
	const idx = modelRef.indexOf("/");
	if (idx <= 0 || idx === modelRef.length - 1) {
		return { provider: "", modelId: modelRef };
	}
	return {
		provider: modelRef.slice(0, idx),
		modelId: modelRef.slice(idx + 1),
	};
}

function notifyOrPrint(ctx: ExtensionContext, msg: string, level: "info" | "warning" | "error" = "info"): void {
	if (ctx.hasUI) {
		ctx.ui.notify(msg, level);
	} else {
		console.log(msg);
	}
}

export function createBatchService(deps: BatchServiceDependencies) {
	let latestCtx: ExtensionContext | undefined;

	function getWorkingDir(): string {
		const candidate = (latestCtx as { cwd?: string } | undefined)?.cwd;
		return candidate || process.cwd();
	}

	function getSessionId(ctx?: ExtensionContext): string | undefined {
		const target = ctx ?? latestCtx;
		return (target?.sessionManager as { getSessionId?: () => string } | undefined)?.getSessionId?.();
	}

	async function resolveAuthForModel(
		provider: string,
		modelId: string,
	): Promise<{ ok: true; auth: BatchAuthHeaders; modelCost?: { input?: number; output?: number }; api?: string; baseUrl?: string } | { ok: false; reason: string }> {
		const reg = (latestCtx as { modelRegistry?: { find?: (p: string, m: string) => any; getApiKeyAndHeaders?: (model: any) => Promise<any> } } | undefined)?.modelRegistry;
		const activeModel = latestCtx?.model;
		const modelObj =
			activeModel && activeModel.provider === provider && activeModel.id === modelId
				? activeModel
				: reg?.find?.(provider, modelId);

		if (reg?.getApiKeyAndHeaders) {
			const targetModel = modelObj ?? { provider, id: modelId };
			const resolved = await reg.getApiKeyAndHeaders(targetModel);
			if (!resolved?.ok) {
				return { ok: false, reason: String(resolved?.error ?? `No API key found for "${provider}"`) };
			}
			return {
				ok: true,
				auth: {
					apiKey: resolved.apiKey,
					headers: resolved.headers,
					baseUrl: resolved.baseUrl ?? modelObj?.baseUrl,
				},
				modelCost: modelObj?.cost,
				api: modelObj?.api,
				baseUrl: modelObj?.baseUrl,
			};
		}
		return { ok: false, reason: `Pi modelRegistry auth is unavailable in this context for "${provider}/${modelId}"` };
	}

	function emitCompletedIfNeeded(job: GearJobRecord): void {
		if (job.status !== "completed" || job.completedBroadcastSent) return;
		job.completedBroadcastSent = true;
		writeGearJob(deps.jobsDir, job);
		const items = job.items ?? [];
		const payload: PiBatchCompletedEvent = {
			protocol: 1,
			jobId: job.jobId,
			providerJobId: job.providerJobId,
			consumer: job.consumer,
			cwd: job.cwd,
			...(job.originSessionId ? { originSessionId: job.originSessionId } : {}),
			...(job.gitHeadAtSubmit ? { gitHeadAtSubmit: job.gitHeadAtSubmit } : {}),
			modelRef: job.modelRef,
			surface: job.surface,
			wireMechanism: job.wireMechanism,
			itemCount: job.itemCount,
			succeededCount: items.filter((i) => i.ok).length,
			failedCount: items.filter((i) => !i.ok).length,
			completedAt: job.completedAt ?? Date.now(),
		};
		deps.pi.events?.emit(BATCH_COMPLETED_EVENT, payload);
	}

	async function syncJobFromProvider(job: GearJobRecord): Promise<GearJobRecord> {
		const needsFetch =
			job.status === "pending" ||
			job.status === "running" ||
			(job.status === "completed" && (!job.items || job.items.length === 0));
		if (!needsFetch) return job;
		const resolved = await resolveAuthForModel(job.provider, job.modelId);
		if (!resolved.ok) return job;
		const polled = await pollProviderBatch({
			surface: job.surface,
			providerJobId: job.providerJobId,
			resultsUrl: job.resultsUrl,
			customIdMap: job.customIdMap,
			inputCustomIds: job.inputCustomIds,
			auth: resolved.auth,
			fetchFn: deps.fetchFn,
		});
		if (!polled.ok) {
			if (polled.code === "expired") {
				job.status = "expired";
				job.error = polled.reason;
				writeGearJob(deps.jobsDir, job);
			}
			return job;
		}
		job.status = polled.status;
		if (polled.completedCount !== undefined) job.completedCount = polled.completedCount;
		if (polled.resultsUrl) job.resultsUrl = polled.resultsUrl;
		if (polled.actualCostUsd !== undefined) job.actualCostUsd = polled.actualCostUsd;
		if (polled.error) job.error = polled.error;
		if (polled.status === "completed") {
			job.completedAt = job.completedAt ?? Date.now();
			if (polled.items) job.items = polled.items;
			writeGearJob(deps.jobsDir, job);
			emitCompletedIfNeeded(job);
		} else {
			writeGearJob(deps.jobsDir, job);
		}
		return job;
	}

	async function submitBatch(req: PiBatchSubmitRequest): Promise<PiBatchSubmitResult> {
		if (req.protocol !== 1) {
			return {
				ok: false,
				code: "protocol_mismatch",
				reason: `Unsupported protocol version ${String(req.protocol)}; pi-gear batch service supports protocol: 1`,
			};
		}
		if (!Array.isArray(req.items) || req.items.length === 0) {
			return {
				ok: false,
				code: "provider_error",
				reason: "Batch submission requires at least 1 item",
			};
		}
		if (req.idempotencyKey) {
			const existing = findJobByIdempotencyKey(deps.jobsDir, req.consumer, req.idempotencyKey);
			if (existing) {
				return {
					ok: true,
					deduped: true,
					jobId: existing.jobId,
					providerJobId: existing.providerJobId,
					surface: existing.surface,
					wireMechanism: existing.wireMechanism,
					itemCount: existing.itemCount,
					...(existing.estimatedColdCostUsd !== undefined ? { estimatedColdCostUsd: existing.estimatedColdCostUsd } : {}),
				};
			}
		}

		const { provider, modelId } = splitModelRef(req.modelRef);
		if (!provider || !modelId) {
			return {
				ok: false,
				code: "unsupported_surface",
				reason: `Invalid modelRef "${req.modelRef}" (expected "<provider>/<modelId>")`,
			};
		}

		const authRes = await resolveAuthForModel(provider, modelId);
		const surface = deps.resolveSurface(provider, authRes.ok ? authRes.api : undefined, authRes.ok ? authRes.baseUrl : undefined);
		const config = deps.readConfig();

		if (!supportsBatchSurface(surface)) {
			const code = deps.logIncident({
				kind: "unsupported_gear",
				provider,
				surface,
				modelId,
				requestedGear: "async",
				strict: false,
				detail: `Surface "${surface ?? provider}" does not support detached Batch API`,
			});
			return {
				ok: false,
				code: "unsupported_surface",
				reason: `Surface "${surface ?? provider}" does not support detached Batch API.`,
				incidentCode: code,
			};
		}

		if (surface === "openrouter" && config.zdrRequired) {
			const code = deps.logIncident({
				kind: "strict_zdr_blocked",
				provider,
				surface,
				modelId,
				requestedGear: "async",
				strict: true,
				detail: "OpenRouter Batch retains requests/results for 30 days and is blocked when zdrRequired is true",
			});
			return {
				ok: false,
				code: "zdr_blocked",
				reason: "OpenRouter Batch retains inputs/outputs for 30 days and is blocked while zdrRequired is active.",
				incidentCode: code,
			};
		}

		if (!authRes.ok) {
			return {
				ok: false,
				code: "auth_missing",
				reason: authRes.reason,
			};
		}

		const guard = surface === "openrouter" ? deps.resolveOpenRouterBatchGuard?.(modelId) : undefined;
		if (guard?.blockedByFp4Only) {
			const code = deps.logIncident({
				kind: "unsupported_gear",
				provider,
				surface,
				modelId,
				requestedGear: "async",
				strict: false,
				detail: `All OpenRouter endpoints for "${modelId}" are 4-bit quantized (BAN FP4)`,
			});
			return {
				ok: false,
				code: "unsupported_surface",
				reason: `All listed endpoints for ${modelId} are fp4/4-bit-quantized (BAN FP4).`,
				incidentCode: code,
			};
		}

		const batchMultiplier = getBatchSurfaceDiscountMultiplier(surface, modelId);
		const estimatedColdCostUsd = estimateColdBatchCostUsd(
			req.items,
			req.systemPrompt,
			authRes.modelCost,
			batchMultiplier,
		);
		const adapterRes = await submitProviderBatch({
			surface: surface!,
			modelId,
			systemPrompt: req.systemPrompt,
			items: req.items,
			auth: authRes.auth,
			blockHumanReview: config.blockHumanReview !== false,
			quantizations: [...deps.allowedNonFp4Quantizations],
			...(guard?.nonFp4OnlyProviders ? { openRouterOnlyProviders: guard.nonFp4OnlyProviders } : {}),
			...(guard?.maxCompletionTokensCap ? { maxCompletionTokensCap: guard.maxCompletionTokensCap } : {}),
			consumer: req.consumer,
			fetchFn: deps.fetchFn,
		});

		if (!adapterRes.ok) {
			return {
				ok: false,
				code: adapterRes.code,
				reason: adapterRes.reason,
			};
		}

		const cwd = getWorkingDir();
		const job: GearJobRecord = {
			version: 1,
			jobId: generateGearJobId(),
			providerJobId: adapterRes.providerJobId,
			consumer: req.consumer,
			cwd,
			...(getSessionId() ? { originSessionId: getSessionId() } : {}),
			...(resolveGitHead(cwd) ? { gitHeadAtSubmit: resolveGitHead(cwd) } : {}),
			modelRef: req.modelRef,
			provider,
			modelId,
			surface: surface!,
			wireMechanism: adapterRes.wireMechanism,
			status: adapterRes.status,
			...(req.idempotencyKey ? { idempotencyKey: req.idempotencyKey } : {}),
			zdrAtSubmit: Boolean(config.zdrRequired),
			itemCount: req.items.length,
			...(estimatedColdCostUsd !== undefined ? { estimatedColdCostUsd } : {}),
			submittedAt: Date.now(),
			...(adapterRes.expiresAt ? { expiresAt: adapterRes.expiresAt } : {}),
			...(adapterRes.resultsUrl ? { resultsUrl: adapterRes.resultsUrl } : {}),
			...(adapterRes.customIdMap ? { customIdMap: adapterRes.customIdMap } : {}),
			inputCustomIds: req.items.map((i) => i.customId),
		};
		writeGearJob(deps.jobsDir, job);

		return {
			ok: true,
			jobId: job.jobId,
			providerJobId: job.providerJobId,
			surface: job.surface,
			wireMechanism: job.wireMechanism,
			itemCount: job.itemCount,
			...(estimatedColdCostUsd !== undefined ? { estimatedColdCostUsd } : {}),
		};
	}

	// Register zero-dependency pi.events batch channels (protocol: 1)
	const stopCaps = deps.pi.events?.on(BATCH_CAPABILITIES_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const req = msg as Partial<PiBatchCapabilitiesRequest>;
		if (req.protocol !== 1 || typeof req.reply !== "function") return;
		req.reply({
			protocols: [1],
			surfaces: [...BATCH_SUPPORTED_SURFACES],
			maxItemsPerJob: MAX_ITEMS_PER_JOB,
		});
	});

	const stopSubmit = deps.pi.events?.on(BATCH_SUBMIT_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const req = msg as Partial<PiBatchSubmitRequest>;
		if (typeof req.reply !== "function") return;
		void submitBatch(req as PiBatchSubmitRequest).then(
			(res) => req.reply!(res),
			(err) =>
				req.reply!({
					ok: false,
					code: "provider_error",
					reason: err instanceof Error ? err.message : String(err),
				}),
		);
	});

	const stopStatus = deps.pi.events?.on(BATCH_STATUS_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const req = msg as Partial<PiBatchStatusRequest>;
		if (req.protocol !== 1 || typeof req.reply !== "function") return;
		void (async () => {
			const config = deps.readConfig();
			if (req.jobId) {
				const raw = readGearJob(deps.jobsDir, req.jobId);
				if (!raw) {
					req.reply!({ ok: false, code: "not_found", reason: `No batch job found for "${req.jobId}"` });
					return;
				}
				const job = await syncJobFromProvider(raw);
				req.reply!({
					ok: true,
					jobs: [
						{
							jobId: job.jobId,
							providerJobId: job.providerJobId,
							consumer: job.consumer,
							modelRef: job.modelRef,
							surface: job.surface,
							wireMechanism: job.wireMechanism,
							status: job.status,
							itemCount: job.itemCount,
							...(job.completedCount !== undefined ? { completedCount: job.completedCount } : {}),
							submittedAt: job.submittedAt,
							...(job.completedAt !== undefined ? { completedAt: job.completedAt } : {}),
							...(job.gitHeadAtSubmit ? { gitHeadAtSubmit: job.gitHeadAtSubmit } : {}),
							...(!job.zdrAtSubmit && config.zdrRequired ? { preZdrStraggler: true } : {}),
						},
					],
				});
				return;
			}
			const list = listGearJobs(deps.jobsDir, { cwd: getWorkingDir(), consumer: req.consumer });
			const synced = await Promise.all(list.map(syncJobFromProvider));
			req.reply!({
				ok: true,
				jobs: synced.map((job) => ({
					jobId: job.jobId,
					providerJobId: job.providerJobId,
					consumer: job.consumer,
					modelRef: job.modelRef,
					surface: job.surface,
					wireMechanism: job.wireMechanism,
					status: job.status,
					itemCount: job.itemCount,
					...(job.completedCount !== undefined ? { completedCount: job.completedCount } : {}),
					submittedAt: job.submittedAt,
					...(job.completedAt !== undefined ? { completedAt: job.completedAt } : {}),
					...(job.gitHeadAtSubmit ? { gitHeadAtSubmit: job.gitHeadAtSubmit } : {}),
					...(!job.zdrAtSubmit && config.zdrRequired ? { preZdrStraggler: true } : {}),
				})),
			});
		})().catch((err) => {
			req.reply!({
				ok: false,
				code: "provider_error",
				reason: err instanceof Error ? err.message : String(err),
			});
		});
	});

	const stopCollect = deps.pi.events?.on(BATCH_COLLECT_EVENT, (msg) => {
		if (!msg || typeof msg !== "object") return;
		const req = msg as Partial<PiBatchCollectRequest>;
		if (req.protocol !== 1 || typeof req.reply !== "function" || !req.jobId) return;
		void (async () => {
			const raw = readGearJob(deps.jobsDir, req.jobId!);
			if (!raw) {
				req.reply!({ ok: false, code: "not_found", reason: `No batch job found for "${req.jobId}"` });
				return;
			}
			const job = await syncJobFromProvider(raw);
			if (job.status === "expired") {
				req.reply!({ ok: false, code: "expired", reason: job.error ?? "Batch job expired on provider" });
				return;
			}
			if (job.status === "failed" || job.status === "cancelled") {
				req.reply!({ ok: false, code: "provider_error", reason: job.error ?? `Batch job ended with status "${job.status}"` });
				return;
			}
			if (job.status === "pending" || job.status === "running") {
				req.reply!({
					ok: true,
					status: job.status,
					...(job.completedCount !== undefined ? { completedCount: job.completedCount } : {}),
					totalCount: job.itemCount,
				});
				return;
			}
			job.collectedAt = job.collectedAt ?? Date.now();
			writeGearJob(deps.jobsDir, job);
			deps.onBatchCollected?.(job);
			req.reply!({
				ok: true,
				status: "completed",
				modelRef: job.modelRef,
				wireMechanism: job.wireMechanism,
				...(job.originSessionId ? { originSessionId: job.originSessionId } : {}),
				submittedAt: job.submittedAt,
				...(job.gitHeadAtSubmit ? { gitHeadAtSubmit: job.gitHeadAtSubmit } : {}),
				items: job.items ?? [],
			});
		})().catch((err) => {
			req.reply!({
				ok: false,
				code: "provider_error",
				reason: err instanceof Error ? err.message : String(err),
			});
		});
	});

	// Jurisdiction-clean self-protection over $PI_CODING_AGENT_DIR/gear-jobs/**
	deps.pi.on("tool_call", (event, ctx) => {
		latestCtx = ctx;
		const cwd = (ctx as { cwd?: string } | undefined)?.cwd ?? process.cwd();
		const toolName = (event as { toolName?: string }).toolName;
		const input = ((event as { input?: Record<string, unknown> }).input ?? {}) as Record<string, unknown>;
		if (toolName === "write" || toolName === "edit") {
			const filePath = String(input.path ?? "");
			if (isGearJobsProtectedPath(filePath, deps.jobsDir, cwd)) {
				return {
					block: true,
					reason: `pi-gear protects ${deps.jobsDir} from Worker mutation; use /async commands or pi-gear:batch:* events.`,
				};
			}
		} else if (toolName === "bash" || toolName === "powershell") {
			const command = String(input.command ?? "");
			if (isBashTargetingGearJobs(command, deps.jobsDir)) {
				return {
					block: true,
					reason: `pi-gear protects ${deps.jobsDir} from Worker shell access; use /async status or /async collect.`,
				};
			}
		}
		return undefined;
	});

	async function onSessionStart(ctx: ExtensionContext): Promise<void> {
		latestCtx = ctx;
		const jobs = listGearJobs(deps.jobsDir, { cwd: getWorkingDir() });
		if (jobs.length === 0) return;

		// Check any pending/running jobs silently (ignoring errors on startup) and look for completed uncollected jobs
		const synced = await Promise.all(jobs.map((j) => syncJobFromProvider(j).catch(() => j)));
		const completedUncollected = synced.filter((j) => j.status === "completed" && !j.collectedAt);
		if (completedUncollected.length > 0 && ctx.hasUI) {
			const newest = completedUncollected[0];
			const costPart = newest.actualCostUsd !== undefined ? `, $${newest.actualCostUsd.toFixed(4)}` : "";
			ctx.ui.notify(
				`☾ ${completedUncollected.length} async job${completedUncollected.length === 1 ? "" : "s"} complete (${newest.jobId}${costPart}, ${newest.wireMechanism} -50%) — run /async collect ${newest.jobId}`,
				"info",
			);
		}
		const now = Date.now();
		for (const j of completedUncollected) {
			if (!j.expiryWarned && now - j.submittedAt >= EXPIRY_WARNING_AGE_MS) {
				j.expiryWarned = true;
				writeGearJob(deps.jobsDir, j);
				if (ctx.hasUI) {
					ctx.ui.notify(
						`⚠︎ Async job ${j.jobId} is >28 days old and approaching provider retention expiry — run /async collect ${j.jobId} soon.`,
						"warning",
					);
				}
			}
		}
	}

	async function handleAsyncCommand(rawArgs: string, ctx: ExtensionContext): Promise<void> {
		latestCtx = ctx;
		const parsed = parseAsyncCommandArgs(rawArgs);
		const config = deps.readConfig();
		const cwd = getWorkingDir();

		if (parsed.action === "submit" && parsed.prompt) {
			if (!ctx.model?.provider || !ctx.model?.id) {
				notifyOrPrint(ctx, "No active model selected for /async dispatch.", "warning");
				return;
			}
			const modelRef = `${ctx.model.provider}/${ctx.model.id}`;
			const res = await submitBatch({
				protocol: 1,
				consumer: "pi-gear-cli",
				modelRef,
				items: [{ customId: "prompt-1", userMessage: parsed.prompt }],
				reply: () => {},
			});
			if (!res.ok) {
				const inc = res.incidentCode ? ` (Incident ${res.incidentCode})` : "";
				notifyOrPrint(ctx, `⚠︎ /async dispatch blocked: ${res.reason}${inc}`, "warning");
				return;
			}
			const mult = getBatchSurfaceDiscountMultiplier(res.surface, modelRef.split("/").slice(1).join("/"));
			const pctOff = Math.round((1 - mult) * 100);
			const discountBadge = pctOff > 0 ? `-${pctOff}%` : "1×";
			const est =
				res.estimatedColdCostUsd !== undefined
					? ` · est. cold-cache ~$${res.estimatedColdCostUsd.toFixed(4)} (${mult.toFixed(1)}×)`
					: "";
			notifyOrPrint(
				ctx,
				`☾ Dispatched ${res.jobId} via ${res.surface} (${res.wireMechanism} ${discountBadge}${est}). Check: /async status ${res.jobId} · Collect: /async collect ${res.jobId}`,
				"info",
			);
			return;
		}

		if (parsed.action === "cancel") {
			if (!parsed.jobId) {
				notifyOrPrint(ctx, "Usage: /async cancel <jobId>", "info");
				return;
			}
			const job = readGearJob(deps.jobsDir, parsed.jobId);
			if (!job) {
				notifyOrPrint(ctx, `No async job found for "${parsed.jobId}".`, "warning");
				return;
			}
			const authRes = await resolveAuthForModel(job.provider, job.modelId);
			if (!authRes.ok) {
				notifyOrPrint(ctx, `⚠︎ ${authRes.reason}`, "warning");
				return;
			}
			const cancelled = await cancelProviderBatch({
				surface: job.surface,
				providerJobId: job.providerJobId,
				auth: authRes.auth,
				fetchFn: deps.fetchFn,
			});
			if (!cancelled.ok) {
				notifyOrPrint(ctx, `⚠︎ ${cancelled.reason}`, "warning");
				return;
			}
			job.status = "cancelled";
			writeGearJob(deps.jobsDir, job);
			notifyOrPrint(ctx, `☾ Cancelled async job ${job.jobId}.`, "info");
			return;
		}

		if (parsed.action === "collect") {
			const jobs = parsed.jobId
				? [readGearJob(deps.jobsDir, parsed.jobId)].filter((j): j is GearJobRecord => Boolean(j))
				: listGearJobs(deps.jobsDir, { cwd });
			const candidate = parsed.jobId
				? jobs[0]
				: (jobs.find((j) => j.status === "completed" && !j.collectedAt) ?? jobs[0]);
			if (!candidate) {
				notifyOrPrint(
					ctx,
					parsed.jobId ? `No async job found for "${parsed.jobId}".` : "No async jobs found for this workspace.",
					"info",
				);
				return;
			}
			const job = await syncJobFromProvider(candidate);
			if (job.status === "pending" || job.status === "running") {
				notifyOrPrint(ctx, `☾ ${job.jobId} is still ${job.status} (${job.completedCount ?? 0}/${job.itemCount}).`, "info");
				return;
			}
			if (job.status !== "completed") {
				notifyOrPrint(ctx, `⚠︎ ${job.jobId} ended with status "${job.status}"${job.error ? `: ${job.error}` : ""}.`, "warning");
				return;
			}

			if (parsed.outFile) {
				const outPath = isAbsolute(parsed.outFile) ? parsed.outFile : resolve(cwd, parsed.outFile);
				if (isGearJobsProtectedPath(outPath, deps.jobsDir, cwd)) {
					notifyOrPrint(ctx, `⚠︎ Refusing --out inside protected gear-jobs directory: ${outPath}`, "warning");
					return;
				}
			}

			job.collectedAt = Date.now();
			writeGearJob(deps.jobsDir, job);
			deps.onBatchCollected?.(job);

			const currentHead = resolveGitHead(cwd);
			const driftNote =
				job.gitHeadAtSubmit && currentHead && job.gitHeadAtSubmit !== currentHead
					? ` · gitHead drift: submitted at ${job.gitHeadAtSubmit}, collecting at ${currentHead}`
					: job.gitHeadAtSubmit
						? ` · gitHead ${job.gitHeadAtSubmit}`
						: "";
			const originNote = `originSession=${job.originSessionId ?? "unknown"} · submitted=${new Date(job.submittedAt).toISOString()}${driftNote}`;
			const mult = getBatchSurfaceDiscountMultiplier(job.surface, job.modelRef.split("/").slice(1).join("/"));
			const pctOff = Math.round((1 - mult) * 100);
			const discountBadge = pctOff > 0 ? `-${pctOff}%` : "1×";
			const receiptLine = `☾ async · engaged (${job.wireMechanism} ${discountBadge})`;
			const items = job.items ?? [];
			const rendered = items
				.map((item) =>
					item.ok
						? item.text
						: `[error ${item.code}] ${item.reason}`,
				)
				.join("\n\n---\n\n");

			if (parsed.outFile) {
				const outPath = isAbsolute(parsed.outFile) ? parsed.outFile : resolve(cwd, parsed.outFile);
				mkdirSync(dirname(outPath), { recursive: true });
				const md = [
					`# Async Batch Result: ${job.jobId}`,
					`- **Model**: \`${job.modelRef}\` (${job.surface})`,
					`- **Receipt**: ${receiptLine}`,
					`- **Provenance**: ${originNote}`,
					"",
					rendered,
					"",
				].join("\n");
				writeFileSync(outPath, md, "utf8");
				notifyOrPrint(ctx, `☾ Collected ${job.jobId} → ${outPath}\n${receiptLine} · ${originNote}`, "info");
				return;
			}

			// Record usage & inject clean custom message on explicit user collect
			let totalIn = 0;
			let totalOut = 0;
			for (const item of items) {
				if (item.ok && item.usage) {
					totalIn += item.usage.input;
					totalOut += item.usage.output;
				}
			}
			if (totalIn > 0 || totalOut > 0 || job.actualCostUsd !== undefined) {
				const costTotal = job.actualCostUsd ?? 0;
				(deps.pi as { appendUsage?: (r: unknown) => void }).appendUsage?.({
					kind: "pi_gear_async",
					provider: job.provider,
					model: job.modelId,
					usage: {
						input: totalIn,
						output: totalOut,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: totalIn + totalOut,
						cost: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							total: costTotal,
							totalFromProvider: job.actualCostUsd !== undefined,
						},
					},
					note: `${job.jobId} (${job.wireMechanism} -50%)`,
				});
			}

			deps.pi.sendMessage?.(
				{
					customType: "pi-gear-async-result",
					content: `${receiptLine} · ${job.jobId} (${originNote})\n\n${rendered}`,
					display: true,
					details: {
						jobId: job.jobId,
						modelRef: job.modelRef,
						wireMechanism: job.wireMechanism,
						originSessionId: job.originSessionId,
						submittedAt: job.submittedAt,
						gitHeadAtSubmit: job.gitHeadAtSubmit,
					},
				},
				{ triggerTurn: false },
			);
			return;
		}

		// Bare /async or /async status [jobId]
		const jobs = parsed.jobId
			? [readGearJob(deps.jobsDir, parsed.jobId)].filter((j): j is GearJobRecord => Boolean(j))
			: listGearJobs(deps.jobsDir, { cwd });
		if (jobs.length === 0) {
			notifyOrPrint(ctx, `${ASYNC_TEACHING_BRIDGE}\nNo async jobs queued in this workspace yet.`, "info");
			return;
		}
		const synced = await Promise.all(jobs.map((j) => syncJobFromProvider(j).catch(() => j)));
		const lines = synced.slice(0, 12).map((j) => {
			const straggler = !j.zdrAtSubmit && config.zdrRequired ? " [pre-ZDR straggler]" : "";
			const collected = j.collectedAt ? " · collected" : "";
			const cost = j.actualCostUsd !== undefined ? ` · $${j.actualCostUsd.toFixed(4)}` : "";
			const head = j.gitHeadAtSubmit ? ` @${j.gitHeadAtSubmit}` : "";
			return `  ${j.jobId} [${j.status}${collected}] ${j.modelRef} (${j.wireMechanism} -50%, ${j.completedCount ?? (j.status === "completed" ? j.itemCount : 0)}/${j.itemCount} items${cost}${head})${straggler}`;
		});
		notifyOrPrint(
			ctx,
			`☾ Detached /async jobs (${cwd}):\n${lines.join("\n")}\nDispatch: /async "<prompt>" · Collect: /async collect <id> [--out file]`,
			"info",
		);
	}

	function shutdown(): void {
		stopCaps?.();
		stopSubmit?.();
		stopStatus?.();
		stopCollect?.();
	}

	return {
		setContext: (ctx: ExtensionContext) => {
			latestCtx = ctx;
		},
		submitBatch,
		handleAsyncCommand,
		onSessionStart,
		shutdown,
		existsInSpool: (jobId: string) => existsSync(join(deps.jobsDir, `${jobId}.json`)),
	};
}
