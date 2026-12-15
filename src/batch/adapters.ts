import type { GearJobStatus, PiBatchCollectedItem, PiBatchItemInput } from "./types.ts";

export const BATCH_SUPPORTED_SURFACES = [
	"openrouter",
	"anthropic-direct",
	"claude-platform-aws",
	"openai-direct",
	"google-dev",
	"xai",
] as const;

export const MAX_ITEMS_PER_JOB = 50_000;

export function supportsBatchSurface(surface: string | undefined): boolean {
	if (!surface) return false;
	return (BATCH_SUPPORTED_SURFACES as readonly string[]).includes(surface);
}

/**
 * Per-surface batch pricing multiplier (ADR-0012):
 * xAI Batch is -20% (0.8×) on grok-4.20..4.7 (and 1.0× on other models), whereas
 * Anthropic, OpenAI, Google Gemini, and OpenRouter batch routes are typically -50% (0.5×).
 */
export function getBatchSurfaceDiscountMultiplier(surface: string | undefined, modelId?: string): number {
	if (surface === "xai") {
		if (!modelId || /^grok-(4\.[3567]|4\.20)/i.test(modelId.trim())) return 0.8;
		return 1.0;
	}
	return 0.5;
}

export interface BatchAuthHeaders {
	apiKey?: string;
	headers?: Record<string, string>;
	baseUrl?: string;
}

export interface BatchSubmitPayload {
	surface: string;
	modelId: string;
	systemPrompt?: string;
	items: PiBatchItemInput[];
	auth: BatchAuthHeaders;
	blockHumanReview: boolean;
	quantizations: string[];
	openRouterOnlyProviders?: string[];
	maxCompletionTokensCap?: number;
	consumer: string;
	fetchFn?: typeof fetch;
}

export interface BatchSubmitAdapterResult {
	ok: true;
	providerJobId: string;
	wireMechanism: "batch" | "deferred";
	status: GearJobStatus;
	resultsUrl?: string;
	customIdMap?: Record<string, string>;
	expiresAt?: number;
}

export interface BatchErrorAdapterResult {
	ok: false;
	code: "unsupported_surface" | "zdr_blocked" | "auth_missing" | "provider_error";
	reason: string;
}

export interface BatchPollResult {
	ok: true;
	status: GearJobStatus;
	completedCount?: number;
	totalCount?: number;
	resultsUrl?: string;
	actualCostUsd?: number;
	items?: PiBatchCollectedItem[];
	error?: string;
}

function stripTrailingSlash(url: string): string {
	return url.replace(/\/+$/, "");
}

function buildAuthHeaders(auth: BatchAuthHeaders, mode: "bearer" | "anthropic" | "google"): Record<string, string> {
	const headers: Record<string, string> = {};
	if (auth.headers) {
		for (const [k, v] of Object.entries(auth.headers)) {
			headers[k] = v;
		}
	}
	const hasAuth = Object.keys(headers).some((k) => k.toLowerCase() === "authorization");
	const hasAnthropicKey = Object.keys(headers).some((k) => k.toLowerCase() === "x-api-key");
	const hasGoogleKey = Object.keys(headers).some((k) => k.toLowerCase() === "x-goog-api-key");

	if (mode === "bearer" && auth.apiKey && !hasAuth) {
		headers["Authorization"] = `Bearer ${auth.apiKey}`;
	} else if (mode === "anthropic") {
		if (auth.apiKey && !hasAnthropicKey && !hasAuth) {
			headers["x-api-key"] = auth.apiKey;
		}
		if (!Object.keys(headers).some((k) => k.toLowerCase() === "anthropic-version")) {
			headers["anthropic-version"] = "2023-06-01";
		}
	} else if (mode === "google" && auth.apiKey && !hasGoogleKey && !hasAuth) {
		headers["x-goog-api-key"] = auth.apiKey;
	}
	return headers;
}

async function readErrorBody(res: Response): Promise<string> {
	try {
		const txt = await res.text();
		return txt.length > 400 ? `${txt.slice(0, 400)}...` : txt;
	} catch {
		return `HTTP ${res.status}`;
	}
}

function sanitizeAnthropicCustomIds(items: PiBatchItemInput[]): {
	wireItems: Array<{ wireId: string; item: PiBatchItemInput }>;
	customIdMap: Record<string, string>;
} {
	const customIdMap: Record<string, string> = {};
	const used = new Set<string>();
	const wireItems = items.map((item, idx) => {
		let candidate = item.customId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
		if (!candidate || used.has(candidate)) {
			candidate = `item-${idx}-${candidate}`.slice(0, 64);
		}
		while (used.has(candidate)) {
			candidate = `item-${idx}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 64);
		}
		used.add(candidate);
		customIdMap[candidate] = item.customId;
		return { wireId: candidate, item };
	});
	return { wireItems, customIdMap };
}

function parseJsonLines(raw: string): Array<Record<string, unknown>> {
	const out: Array<Record<string, unknown>> = [];
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			const parsed = JSON.parse(trimmed) as Record<string, unknown>;
			if (parsed && typeof parsed === "object") out.push(parsed);
		} catch {
			// Skip malformed line
		}
	}
	return out;
}

function extractOpenRouterRow(row: Record<string, unknown>): PiBatchCollectedItem {
	const customId = String(row.custom_id ?? "");
	const err = row.error as { message?: string; type?: string; error_type?: string } | null | undefined;
	if (err) {
		return {
			customId,
			ok: false,
			code: String(err.error_type ?? err.type ?? "provider_error"),
			reason: String(err.message ?? "Batch request failed"),
		};
	}
	const resp = row.response as { status_code?: number; body?: Record<string, unknown> } | undefined;
	const body = resp?.body;
	if (!body || (typeof resp?.status_code === "number" && resp.status_code >= 400)) {
		return {
			customId,
			ok: false,
			code: `http_${resp?.status_code ?? 500}`,
			reason: "Batch item returned non-2xx response",
		};
	}
	let text = "";
	if (Array.isArray(body.choices) && body.choices.length > 0) {
		const choice = body.choices[0] as { message?: { content?: string | Array<{ text?: string }> } };
		if (typeof choice?.message?.content === "string") {
			text = choice.message.content;
		} else if (Array.isArray(choice?.message?.content)) {
			text = choice.message.content.map((p) => p.text ?? "").join("");
		}
	} else if (Array.isArray(body.output)) {
		const msg = (body.output as Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>).find(
			(o) => o.type === "message",
		);
		text =
			msg?.content
				?.filter((p) => typeof p.text === "string")
				.map((p) => p.text ?? "")
				.join("") ?? "";
	}
	const usageRaw = body.usage as
		| { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number; cost?: number }
		| undefined;
	const usage = usageRaw
		? {
				input: Number(usageRaw.prompt_tokens ?? usageRaw.input_tokens ?? 0),
				output: Number(usageRaw.completion_tokens ?? usageRaw.output_tokens ?? 0),
				...(typeof usageRaw.cost === "number" ? { costUsd: usageRaw.cost } : {}),
			}
		: undefined;
	return { customId, ok: true, text, ...(usage ? { usage } : {}) };
}

function mapOpenRouterStatus(rawStatus: string | undefined): GearJobStatus {
	switch (rawStatus) {
		case "validating":
			return "pending";
		case "in_progress":
		case "finalizing":
			return "running";
		case "completed":
			return "completed";
		case "expired":
			return "expired";
		case "cancelled":
			return "cancelled";
		case "failed":
			return "failed";
		default:
			return "running";
	}
}

export async function submitProviderBatch(
	input: BatchSubmitPayload,
): Promise<BatchSubmitAdapterResult | BatchErrorAdapterResult> {
	const fetchFn = input.fetchFn ?? fetch;

	if (input.surface === "openrouter") {
		const base = stripTrailingSlash(input.auth.baseUrl || "https://openrouter.ai/api/v1");
		const headers = {
			...buildAuthHeaders(input.auth, "bearer"),
			"Content-Type": "application/json",
		};
		// OpenRouter /api/v1/batches rejects provider.quantizations & data_collection (batch never trains by policy).
		// Only emit provider.only when endpoint inspection actively excludes an fp4 endpoint.
		const cap =
			typeof input.maxCompletionTokensCap === "number" && input.maxCompletionTokensCap > 0
				? Math.min(16384, input.maxCompletionTokensCap)
				: 16384;
		// Key order matters for OpenRouter streaming parser: endpoint/model/provider/completion_window BEFORE requests
		const payload: Record<string, unknown> = {
			endpoint: "/v1/chat/completions",
			model: input.modelId,
		};
		if (input.openRouterOnlyProviders && input.openRouterOnlyProviders.length > 0) {
			payload.provider = { only: input.openRouterOnlyProviders };
		}
		payload.completion_window = "24h";
		payload.requests = input.items.map((item) => {
			const messages: Array<{ role: string; content: string }> = [];
			if (input.systemPrompt) messages.push({ role: "system", content: input.systemPrompt });
			messages.push({ role: "user", content: item.userMessage });
			const boundedMaxTokens =
				item.maxOutputTokens !== undefined
					? input.maxCompletionTokensCap && input.maxCompletionTokensCap > 0
						? Math.min(item.maxOutputTokens, input.maxCompletionTokensCap)
						: item.maxOutputTokens
					: cap;
			return {
				custom_id: item.customId,
				body: {
					model: input.modelId,
					messages,
					max_tokens: boundedMaxTokens,
				},
			};
		});
		const res = await fetchFn(`${base}/batches`, {
			method: "POST",
			headers,
			body: JSON.stringify(payload),
		});
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `OpenRouter batch submit failed (${res.status}): ${msg}` };
		}
		const data = (await res.json()) as { id?: string; status?: string; expires_at?: number };
		if (!data.id) {
			return { ok: false, code: "provider_error", reason: "OpenRouter batch response missing batch id" };
		}
		return {
			ok: true,
			providerJobId: data.id,
			wireMechanism: "batch",
			status: mapOpenRouterStatus(data.status),
			...(typeof data.expires_at === "number" ? { expiresAt: data.expires_at * 1000 } : {}),
		};
	}

	if (input.surface === "anthropic-direct" || input.surface === "claude-platform-aws") {
		const rawBase = stripTrailingSlash(input.auth.baseUrl || "https://api.anthropic.com");
		const base = rawBase.endsWith("/v1") ? rawBase.slice(0, -3) : rawBase;
		const headers = {
			...buildAuthHeaders(input.auth, "anthropic"),
			"Content-Type": "application/json",
		};
		const { wireItems, customIdMap } = sanitizeAnthropicCustomIds(input.items);
		const payload = {
			requests: wireItems.map(({ wireId, item }) => ({
				custom_id: wireId,
				params: {
					model: input.modelId,
					max_tokens: item.maxOutputTokens ?? 4096,
					...(input.systemPrompt ? { system: input.systemPrompt } : {}),
					messages: [{ role: "user", content: item.userMessage }],
				},
			})),
		};
		const res = await fetchFn(`${base}/v1/messages/batches`, {
			method: "POST",
			headers,
			body: JSON.stringify(payload),
		});
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `Anthropic batch submit failed (${res.status}): ${msg}` };
		}
		const data = (await res.json()) as {
			id?: string;
			processing_status?: string;
			results_url?: string;
			expires_at?: string;
		};
		if (!data.id) {
			return { ok: false, code: "provider_error", reason: "Anthropic batch response missing id" };
		}
		return {
			ok: true,
			providerJobId: data.id,
			wireMechanism: "batch",
			status: data.processing_status === "ended" ? "completed" : "running",
			...(data.results_url ? { resultsUrl: data.results_url } : {}),
			customIdMap,
			...(data.expires_at ? { expiresAt: Date.parse(data.expires_at) || undefined } : {}),
		};
	}

	if (input.surface === "openai-direct") {
		const rawBase = stripTrailingSlash(input.auth.baseUrl || "https://api.openai.com/v1");
		const base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
		const bearerHeaders = buildAuthHeaders(input.auth, "bearer");

		const jsonl =
			input.items
				.map((item) => {
					const messages: Array<{ role: string; content: string }> = [];
					if (input.systemPrompt) messages.push({ role: "system", content: input.systemPrompt });
					messages.push({ role: "user", content: item.userMessage });
					return JSON.stringify({
						custom_id: item.customId,
						method: "POST",
						url: "/v1/chat/completions",
						body: {
							model: input.modelId,
							messages,
							...(item.maxOutputTokens !== undefined ? { max_completion_tokens: item.maxOutputTokens } : {}),
						},
					});
				})
				.join("\n") + "\n";

		const form = new FormData();
		form.append("purpose", "batch");
		form.append("file", new Blob([jsonl], { type: "application/jsonl" }), "batchinput.jsonl");

		const uploadRes = await fetchFn(`${base}/files`, {
			method: "POST",
			headers: bearerHeaders,
			body: form,
		});
		if (!uploadRes.ok) {
			const msg = await readErrorBody(uploadRes);
			return { ok: false, code: "provider_error", reason: `OpenAI batch file upload failed (${uploadRes.status}): ${msg}` };
		}
		const fileData = (await uploadRes.json()) as { id?: string };
		if (!fileData.id) {
			return { ok: false, code: "provider_error", reason: "OpenAI file upload missing file id" };
		}

		const createRes = await fetchFn(`${base}/batches`, {
			method: "POST",
			headers: {
				...bearerHeaders,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				input_file_id: fileData.id,
				endpoint: "/v1/chat/completions",
				completion_window: "24h",
			}),
		});
		if (!createRes.ok) {
			const msg = await readErrorBody(createRes);
			return { ok: false, code: "provider_error", reason: `OpenAI batch create failed (${createRes.status}): ${msg}` };
		}
		const batchData = (await createRes.json()) as { id?: string; status?: string; expires_at?: number };
		if (!batchData.id) {
			return { ok: false, code: "provider_error", reason: "OpenAI batch create response missing id" };
		}
		return {
			ok: true,
			providerJobId: batchData.id,
			wireMechanism: "batch",
			status: mapOpenRouterStatus(batchData.status),
			...(typeof batchData.expires_at === "number" ? { expiresAt: batchData.expires_at * 1000 } : {}),
		};
	}

	if (input.surface === "google-dev") {
		const rawBase = stripTrailingSlash(input.auth.baseUrl || "https://generativelanguage.googleapis.com/v1beta");
		const base = rawBase.endsWith("/v1beta") ? rawBase : `${rawBase}/v1beta`;
		const headers = {
			...buildAuthHeaders(input.auth, "google"),
			"Content-Type": "application/json",
		};
		const modelPath = input.modelId.startsWith("models/") ? input.modelId : `models/${input.modelId}`;
		const payload = {
			batch: {
				display_name: `pi-gear-${input.consumer}`,
				input_config: {
					requests: {
						requests: input.items.map((item) => ({
							request: {
								contents: [{ role: "user", parts: [{ text: item.userMessage }] }],
								...(input.systemPrompt ? { system_instruction: { parts: [{ text: input.systemPrompt }] } } : {}),
								...(item.maxOutputTokens !== undefined
									? { generation_config: { maxOutputTokens: item.maxOutputTokens } }
									: {}),
							},
							metadata: { key: item.customId },
						})),
					},
				},
			},
		};
		const res = await fetchFn(`${base}/${modelPath}:batchGenerateContent`, {
			method: "POST",
			headers,
			body: JSON.stringify(payload),
		});
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `Gemini batch submit failed (${res.status}): ${msg}` };
		}
		const data = (await res.json()) as { name?: string; metadata?: { state?: string }; state?: string };
		if (!data.name) {
			return { ok: false, code: "provider_error", reason: "Gemini batch response missing resource name" };
		}
		return {
			ok: true,
			providerJobId: data.name,
			wireMechanism: "batch",
			status: mapGeminiState(data.metadata?.state ?? data.state),
		};
	}

	if (input.surface === "xai") {
		const rawBase = stripTrailingSlash(input.auth.baseUrl || "https://api.x.ai/v1");
		const base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
		const headers = {
			...buildAuthHeaders(input.auth, "bearer"),
			"Content-Type": "application/json",
		};
		const createRes = await fetchFn(`${base}/batches`, {
			method: "POST",
			headers,
			body: JSON.stringify({ name: `pi-gear-${input.consumer}` }),
		});
		if (!createRes.ok) {
			const msg = await readErrorBody(createRes);
			return { ok: false, code: "provider_error", reason: `xAI batch create failed (${createRes.status}): ${msg}` };
		}
		const batchData = (await createRes.json()) as { batch_id?: string; id?: string; expire_time?: string };
		const batchId = batchData.batch_id ?? batchData.id;
		if (!batchId) {
			return { ok: false, code: "provider_error", reason: "xAI batch create response missing batch_id" };
		}

		const batchRequests = input.items.map((item) => {
			const messages: Array<{ role: string; content: string }> = [];
			if (input.systemPrompt) messages.push({ role: "system", content: input.systemPrompt });
			messages.push({ role: "user", content: item.userMessage });
			return {
				batch_request_id: item.customId,
				batch_request: {
					chat_get_completion: {
						model: input.modelId,
						messages,
						...(item.maxOutputTokens !== undefined ? { max_tokens: item.maxOutputTokens } : {}),
					},
				},
			};
		});

		const addRes = await fetchFn(`${base}/batches/${encodeURIComponent(batchId)}/requests`, {
			method: "POST",
			headers,
			body: JSON.stringify({ batch_requests: batchRequests }),
		});
		if (!addRes.ok) {
			const msg = await readErrorBody(addRes);
			return { ok: false, code: "provider_error", reason: `xAI batch add-requests failed (${addRes.status}): ${msg}` };
		}

		const expiresAt = batchData.expire_time ? Date.parse(batchData.expire_time) || undefined : undefined;
		return {
			ok: true,
			providerJobId: batchId,
			wireMechanism: "batch",
			status: "running",
			...(expiresAt ? { expiresAt } : {}),
		};
	}

	return {
		ok: false,
		code: "unsupported_surface",
		reason: `Surface "${input.surface}" does not support detached batch submission.`,
	};
}

function mapGeminiState(raw: string | undefined): GearJobStatus {
	switch (raw) {
		case "BATCH_STATE_PENDING":
		case "JOB_STATE_PENDING":
			return "pending";
		case "BATCH_STATE_RUNNING":
		case "JOB_STATE_RUNNING":
			return "running";
		case "BATCH_STATE_SUCCEEDED":
		case "JOB_STATE_SUCCEEDED":
			return "completed";
		case "BATCH_STATE_FAILED":
		case "JOB_STATE_FAILED":
			return "failed";
		case "BATCH_STATE_CANCELLED":
		case "JOB_STATE_CANCELLED":
			return "cancelled";
		case "BATCH_STATE_EXPIRED":
		case "JOB_STATE_EXPIRED":
			return "expired";
		default:
			return "pending";
	}
}

export async function pollProviderBatch(params: {
	surface: string;
	providerJobId: string;
	resultsUrl?: string;
	customIdMap?: Record<string, string>;
	inputCustomIds?: string[];
	auth: BatchAuthHeaders;
	fetchFn?: typeof fetch;
}): Promise<BatchPollResult | { ok: false; code: "expired" | "provider_error"; reason: string }> {
	const fetchFn = params.fetchFn ?? fetch;

	if (params.surface === "openrouter") {
		const base = stripTrailingSlash(params.auth.baseUrl || "https://openrouter.ai/api/v1");
		const headers = buildAuthHeaders(params.auth, "bearer");
		const res = await fetchFn(`${base}/batches/${encodeURIComponent(params.providerJobId)}`, { headers });
		if (res.status === 410) {
			return { ok: false, code: "expired", reason: "OpenRouter batch results expired (410 Gone)" };
		}
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `OpenRouter batch poll failed (${res.status}): ${msg}` };
		}
		const batch = (await res.json()) as {
			status?: string;
			request_counts?: { total?: number; completed?: number; failed?: number };
			usage?: { cost?: number } | null;
			results?: Array<Record<string, unknown>> | null;
			error?: { message?: string } | null;
		};
		const status = mapOpenRouterStatus(batch.status);
		if (status !== "completed") {
			return {
				ok: true,
				status,
				completedCount: batch.request_counts?.completed,
				totalCount: batch.request_counts?.total,
				...(batch.error?.message ? { error: batch.error.message } : {}),
			};
		}

		let rawRows: Array<Record<string, unknown>> = [];
		if (Array.isArray(batch.results)) {
			rawRows = batch.results;
		} else {
			let after: string | undefined;
			for (;;) {
				const qs = new URLSearchParams({ limit: "100" });
				if (after) qs.set("after", after);
				const pageRes = await fetchFn(
					`${base}/batches/${encodeURIComponent(params.providerJobId)}/results?${qs.toString()}`,
					{ headers },
				);
				if (pageRes.status === 409) {
					return {
						ok: true,
						status: "running",
						completedCount: batch.request_counts?.completed,
						totalCount: batch.request_counts?.total,
					};
				}
				if (pageRes.status === 410) {
					return { ok: false, code: "expired", reason: "OpenRouter batch results expired (410 Gone)" };
				}
				if (!pageRes.ok) {
					const msg = await readErrorBody(pageRes);
					return { ok: false, code: "provider_error", reason: `OpenRouter results fetch failed (${pageRes.status}): ${msg}` };
				}
				const page = (await pageRes.json()) as {
					data?: Array<Record<string, unknown>>;
					results?: Array<Record<string, unknown>>;
					has_more?: boolean;
					last_id?: string;
				};
				const pageRows = page.data ?? page.results ?? [];
				rawRows.push(...pageRows);
				if (!page.has_more || !page.last_id) break;
				after = page.last_id;
			}
		}

		return {
			ok: true,
			status: "completed",
			completedCount: batch.request_counts?.completed,
			totalCount: batch.request_counts?.total,
			...(typeof batch.usage?.cost === "number" ? { actualCostUsd: batch.usage.cost } : {}),
			items: rawRows.map(extractOpenRouterRow),
		};
	}

	if (params.surface === "anthropic-direct" || params.surface === "claude-platform-aws") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://api.anthropic.com");
		const base = rawBase.endsWith("/v1") ? rawBase.slice(0, -3) : rawBase;
		const headers = buildAuthHeaders(params.auth, "anthropic");
		const res = await fetchFn(`${base}/v1/messages/batches/${encodeURIComponent(params.providerJobId)}`, { headers });
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `Anthropic batch poll failed (${res.status}): ${msg}` };
		}
		const batch = (await res.json()) as {
			processing_status?: string;
			results_url?: string;
			request_counts?: {
				succeeded?: number;
				errored?: number;
				expired?: number;
				canceled?: number;
				processing?: number;
			};
		};
		const counts = batch.request_counts;
		const totalCount =
			(counts?.succeeded ?? 0) +
			(counts?.errored ?? 0) +
			(counts?.expired ?? 0) +
			(counts?.canceled ?? 0) +
			(counts?.processing ?? 0);
		if (batch.processing_status !== "ended") {
			return {
				ok: true,
				status: "running",
				completedCount: (counts?.succeeded ?? 0) + (counts?.errored ?? 0),
				totalCount: totalCount || undefined,
				...(batch.results_url ? { resultsUrl: batch.results_url } : {}),
			};
		}

		const resultsEndpoint =
			batch.results_url || params.resultsUrl || `${base}/v1/messages/batches/${encodeURIComponent(params.providerJobId)}/results`;
		const rRes = await fetchFn(resultsEndpoint, { headers });
		if (rRes.status === 410) {
			return { ok: false, code: "expired", reason: "Anthropic batch results expired" };
		}
		if (!rRes.ok) {
			const msg = await readErrorBody(rRes);
			return { ok: false, code: "provider_error", reason: `Anthropic results fetch failed (${rRes.status}): ${msg}` };
		}
		const lines = parseJsonLines(await rRes.text());
		const items: PiBatchCollectedItem[] = lines.map((line) => {
			const wireId = String(line.custom_id ?? "");
			const customId = params.customIdMap?.[wireId] ?? wireId;
			const result = line.result as
				| {
						type?: string;
						message?: {
							content?: Array<{ type?: string; text?: string }>;
							usage?: { input_tokens?: number; output_tokens?: number };
						};
						error?: { error?: { type?: string; message?: string }; type?: string; message?: string };
				  }
				| undefined;
			if (result?.type === "succeeded" && result.message) {
				const text = (result.message.content ?? [])
					.filter((b) => b.type === "text" && typeof b.text === "string")
					.map((b) => b.text ?? "")
					.join("");
				const u = result.message.usage;
				return {
					customId,
					ok: true,
					text,
					...(u ? { usage: { input: Number(u.input_tokens ?? 0), output: Number(u.output_tokens ?? 0) } } : {}),
				};
			}
			const errObj = result?.error?.error ?? result?.error;
			return {
				customId,
				ok: false,
				code: String(errObj?.type ?? result?.type ?? "errored"),
				reason: String(errObj?.message ?? `Batch item ended with ${result?.type ?? "unknown"}`),
			};
		});
		return {
			ok: true,
			status: "completed",
			completedCount: items.filter((i) => i.ok).length,
			totalCount: items.length || totalCount,
			items,
		};
	}

	if (params.surface === "openai-direct") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://api.openai.com/v1");
		const base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
		const headers = buildAuthHeaders(params.auth, "bearer");
		const res = await fetchFn(`${base}/batches/${encodeURIComponent(params.providerJobId)}`, { headers });
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `OpenAI batch poll failed (${res.status}): ${msg}` };
		}
		const batch = (await res.json()) as {
			status?: string;
			output_file_id?: string | null;
			error_file_id?: string | null;
			request_counts?: { total?: number; completed?: number; failed?: number };
		};
		const status = mapOpenRouterStatus(batch.status);
		if (status !== "completed") {
			return {
				ok: true,
				status,
				completedCount: batch.request_counts?.completed,
				totalCount: batch.request_counts?.total,
			};
		}

		const items: PiBatchCollectedItem[] = [];
		for (const fileId of [batch.output_file_id, batch.error_file_id]) {
			if (!fileId) continue;
			const fRes = await fetchFn(`${base}/files/${encodeURIComponent(fileId)}/content`, { headers });
			if (fRes.status === 410 || fRes.status === 404) {
				if (fileId === batch.output_file_id) {
					return { ok: false, code: "expired", reason: "OpenAI batch output file expired or missing" };
				}
				continue;
			}
			if (!fRes.ok) {
				const msg = await readErrorBody(fRes);
				return { ok: false, code: "provider_error", reason: `OpenAI batch file download failed (${fRes.status}): ${msg}` };
			}
			const rows = parseJsonLines(await fRes.text());
			for (const row of rows) {
				items.push(extractOpenRouterRow(row));
			}
		}

		return {
			ok: true,
			status: "completed",
			completedCount: batch.request_counts?.completed,
			totalCount: batch.request_counts?.total,
			items,
		};
	}

	if (params.surface === "google-dev") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://generativelanguage.googleapis.com/v1beta");
		const base = rawBase.endsWith("/v1beta") ? rawBase : `${rawBase}/v1beta`;
		const headers = buildAuthHeaders(params.auth, "google");
		const resourcePath = params.providerJobId.replace(/^\/+/, "");
		const res = await fetchFn(`${base}/${resourcePath}`, { headers });
		if (res.status === 404 || res.status === 410) {
			return { ok: false, code: "expired", reason: `Gemini batch job not found or expired (${res.status})` };
		}
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `Gemini batch poll failed (${res.status}): ${msg}` };
		}
		const data = (await res.json()) as {
			done?: boolean;
			state?: string;
			metadata?: { state?: string; batchStats?: { requestCount?: string; successfulRequestCount?: string } };
			batchStats?: { requestCount?: string; successfulRequestCount?: string };
			error?: { message?: string };
			response?: {
				inlinedResponses?: {
					inlinedResponses?: Array<{
						response?: {
							candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
							usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
						};
						error?: { code?: number; message?: string };
						metadata?: { key?: string };
					}>;
				};
			};
			dest?: {
				inlinedResponses?: Array<{
					response?: {
						candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
						usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
					};
					error?: { code?: number; message?: string };
					metadata?: { key?: string };
				}>;
			};
		};
		const stateRaw = data.metadata?.state ?? data.state ?? (data.done ? (data.error ? "BATCH_STATE_FAILED" : "BATCH_STATE_SUCCEEDED") : "BATCH_STATE_RUNNING");
		const status = mapGeminiState(stateRaw);
		const stats = data.metadata?.batchStats ?? data.batchStats;
		if (status !== "completed") {
			return {
				ok: true,
				status,
				...(stats?.successfulRequestCount ? { completedCount: Number(stats.successfulRequestCount) } : {}),
				...(stats?.requestCount ? { totalCount: Number(stats.requestCount) } : {}),
				...(data.error?.message ? { error: data.error.message } : {}),
			};
		}

		const rawInlined =
			data.response?.inlinedResponses?.inlinedResponses ?? data.dest?.inlinedResponses ?? [];
		const items: PiBatchCollectedItem[] = rawInlined.map((entry, idx) => {
			const customId = entry.metadata?.key ?? params.inputCustomIds?.[idx] ?? `item-${idx}`;
			if (entry.error) {
				return {
					customId,
					ok: false,
					code: String(entry.error.code ?? "gemini_error"),
					reason: String(entry.error.message ?? "Gemini batch item failed"),
				};
			}
			const parts = entry.response?.candidates?.[0]?.content?.parts ?? [];
			const text = parts.map((p) => p.text ?? "").join("");
			const u = entry.response?.usageMetadata;
			return {
				customId,
				ok: true,
				text,
				...(u
					? {
							usage: {
								input: Number(u.promptTokenCount ?? 0),
								output: Number(u.candidatesTokenCount ?? 0),
							},
						}
					: {}),
			};
		});

		return {
			ok: true,
			status: "completed",
			completedCount: items.filter((i) => i.ok).length,
			totalCount: items.length,
			items,
		};
	}

	if (params.surface === "xai") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://api.x.ai/v1");
		const base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
		const headers = buildAuthHeaders(params.auth, "bearer");
		const res = await fetchFn(`${base}/batches/${encodeURIComponent(params.providerJobId)}`, { headers });
		if (res.status === 404 || res.status === 410) {
			return { ok: false, code: "expired", reason: `xAI batch not found or expired (${res.status})` };
		}
		if (!res.ok) {
			const msg = await readErrorBody(res);
			return { ok: false, code: "provider_error", reason: `xAI batch poll failed (${res.status}): ${msg}` };
		}
		const batch = (await res.json()) as {
			cancel_time?: string | null;
			cancel_by_xai_message?: string | null;
			state?: {
				num_requests?: number;
				num_pending?: number;
				num_success?: number;
				num_error?: number;
				num_cancelled?: number;
			};
		};
		const st = batch.state;
		const totalCount = st?.num_requests ?? 0;
		const pending = st?.num_pending ?? 0;
		const completedCount = (st?.num_success ?? 0) + (st?.num_error ?? 0);

		if (batch.cancel_time && pending === 0 && (st?.num_success ?? 0) === 0) {
			return {
				ok: true,
				status: "cancelled",
				completedCount,
				totalCount: totalCount || undefined,
				...(batch.cancel_by_xai_message ? { error: batch.cancel_by_xai_message } : {}),
			};
		}
		if (pending > 0 || totalCount === 0) {
			return {
				ok: true,
				status: completedCount > 0 ? "running" : "pending",
				completedCount,
				totalCount: totalCount || undefined,
			};
		}

		// Fetch paginated results
		const items: PiBatchCollectedItem[] = [];
		let pageToken: string | undefined;
		for (;;) {
			const qs = new URLSearchParams({ limit: "100" });
			if (pageToken) qs.set("pagination_token", pageToken);
			const rRes = await fetchFn(
				`${base}/batches/${encodeURIComponent(params.providerJobId)}/results?${qs.toString()}`,
				{ headers },
			);
			if (rRes.status === 410) {
				return { ok: false, code: "expired", reason: "xAI batch results expired (410 Gone)" };
			}
			if (!rRes.ok) {
				const msg = await readErrorBody(rRes);
				return { ok: false, code: "provider_error", reason: `xAI results fetch failed (${rRes.status}): ${msg}` };
			}
			const page = (await rRes.json()) as {
				results?: Array<Record<string, unknown>>;
				succeeded?: Array<Record<string, unknown>>;
				failed?: Array<Record<string, unknown>>;
				pagination_token?: string | null;
			};
			const rows = [...(page.results ?? []), ...(page.succeeded ?? []), ...(page.failed ?? [])];
			for (const row of rows) {
				const customId = String(row.batch_request_id ?? row.custom_id ?? "");
				const br = (row.batch_result ?? row) as Record<string, unknown>;
				const errObj = (br.error ?? row.error) as { message?: string; code?: string | number } | null | undefined;
				if (errObj && (errObj.message || errObj.code)) {
					items.push({
						customId,
						ok: false,
						code: String(errObj.code ?? "xai_error"),
						reason: String(errObj.message ?? "xAI batch request failed"),
					});
					continue;
				}
				const respWrap = (br.response ?? row.response) as Record<string, unknown> | undefined;
				const chatBody = (respWrap?.chat_get_completion ?? respWrap?.body ?? respWrap) as
					| Record<string, unknown>
					| undefined;
				let text = "";
				if (Array.isArray(chatBody?.choices) && chatBody.choices.length > 0) {
					const ch = chatBody.choices[0] as { message?: { content?: string | Array<{ text?: string }> } };
					if (typeof ch?.message?.content === "string") text = ch.message.content;
					else if (Array.isArray(ch?.message?.content)) text = ch.message.content.map((p) => p.text ?? "").join("");
				}
				const u = chatBody?.usage as
					| { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number }
					| undefined;
				items.push({
					customId,
					ok: true,
					text,
					...(u
						? {
								usage: {
									input: Number(u.prompt_tokens ?? u.input_tokens ?? 0),
									output: Number(u.completion_tokens ?? u.output_tokens ?? 0),
								},
							}
						: {}),
				});
			}
			if (!page.pagination_token) break;
			pageToken = page.pagination_token;
		}

		return {
			ok: true,
			status: "completed",
			completedCount: items.filter((i) => i.ok).length,
			totalCount: items.length || totalCount,
			items,
		};
	}

	return { ok: false, code: "provider_error", reason: `Unsupported batch surface "${params.surface}"` };
}

export async function cancelProviderBatch(params: {
	surface: string;
	providerJobId: string;
	auth: BatchAuthHeaders;
	fetchFn?: typeof fetch;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
	const fetchFn = params.fetchFn ?? fetch;
	if (params.surface === "openrouter") {
		const base = stripTrailingSlash(params.auth.baseUrl || "https://openrouter.ai/api/v1");
		const res = await fetchFn(`${base}/batches/${encodeURIComponent(params.providerJobId)}/cancel`, {
			method: "POST",
			headers: buildAuthHeaders(params.auth, "bearer"),
		});
		if (!res.ok) return { ok: false, reason: `OpenRouter cancel failed (${res.status}): ${await readErrorBody(res)}` };
		return { ok: true };
	}
	if (params.surface === "anthropic-direct" || params.surface === "claude-platform-aws") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://api.anthropic.com");
		const base = rawBase.endsWith("/v1") ? rawBase.slice(0, -3) : rawBase;
		const res = await fetchFn(`${base}/v1/messages/batches/${encodeURIComponent(params.providerJobId)}/cancel`, {
			method: "POST",
			headers: buildAuthHeaders(params.auth, "anthropic"),
		});
		if (!res.ok) return { ok: false, reason: `Anthropic cancel failed (${res.status}): ${await readErrorBody(res)}` };
		return { ok: true };
	}
	if (params.surface === "openai-direct") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://api.openai.com/v1");
		const base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
		const res = await fetchFn(`${base}/batches/${encodeURIComponent(params.providerJobId)}/cancel`, {
			method: "POST",
			headers: buildAuthHeaders(params.auth, "bearer"),
		});
		if (!res.ok) return { ok: false, reason: `OpenAI cancel failed (${res.status}): ${await readErrorBody(res)}` };
		return { ok: true };
	}
	if (params.surface === "google-dev") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://generativelanguage.googleapis.com/v1beta");
		const base = rawBase.endsWith("/v1beta") ? rawBase : `${rawBase}/v1beta`;
		const resourcePath = params.providerJobId.replace(/^\/+/, "");
		const res = await fetchFn(`${base}/${resourcePath}:cancel`, {
			method: "POST",
			headers: buildAuthHeaders(params.auth, "google"),
		});
		if (!res.ok) return { ok: false, reason: `Gemini cancel failed (${res.status}): ${await readErrorBody(res)}` };
		return { ok: true };
	}
	if (params.surface === "xai") {
		const rawBase = stripTrailingSlash(params.auth.baseUrl || "https://api.x.ai/v1");
		const base = rawBase.endsWith("/v1") ? rawBase : `${rawBase}/v1`;
		const res = await fetchFn(`${base}/batches/${encodeURIComponent(params.providerJobId)}:cancel`, {
			method: "POST",
			headers: buildAuthHeaders(params.auth, "bearer"),
		});
		if (!res.ok) return { ok: false, reason: `xAI cancel failed (${res.status}): ${await readErrorBody(res)}` };
		return { ok: true };
	}
	return { ok: false, reason: `Unsupported batch surface "${params.surface}"` };
}
