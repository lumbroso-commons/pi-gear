/**
 * Ratified zero-dependency `pi.events` batch contract (ADR-0008 + RFC-0001 §3.3, protocol: 1).
 */

export const BATCH_CAPABILITIES_EVENT = "pi-gear:batch:capabilities";
export const BATCH_SUBMIT_EVENT = "pi-gear:batch:submit";
export const BATCH_STATUS_EVENT = "pi-gear:batch:status";
export const BATCH_COLLECT_EVENT = "pi-gear:batch:collect";
export const BATCH_COMPLETED_EVENT = "pi-gear:batch:completed";

export const ASYNC_TEACHING_BRIDGE =
	'☾ async is the dispatch gear — it runs jobs, not turns. Dispatch: /async "<prompt>" · check: /async status · fetch: /async collect [id]';

export interface PiBatchCapabilitiesRequest {
	protocol: 1;
	reply: (caps: { protocols: number[]; surfaces: string[]; maxItemsPerJob: number }) => void;
}

export interface PiBatchItemInput {
	customId: string; // e.g. toolCallId in pi-tribune
	userMessage: string;
	maxOutputTokens?: number;
}

export interface PiBatchSubmitRequest {
	protocol: 1;
	consumer: string; // e.g. "pi-tribune" or "pi-gear-cli"
	/** Optional content-hashed key so crash-restarts dedupe to the existing jobId instead of double-billing. */
	idempotencyKey?: string;
	/** "<provider>/<modelId>", e.g. "anthropic/claude-opus-5-5" or "openrouter/google/gemini-4-carbon" */
	modelRef: string;
	systemPrompt?: string;
	items: PiBatchItemInput[];
	/** In-process ack callback only — completion across restarts is pull-only via `collect` by `jobId`. */
	reply: (result: PiBatchSubmitResult) => void;
}

export type PiBatchSubmitResult =
	| {
			ok: true;
			deduped?: boolean;
			jobId: string; // pi-gear durable primary key, e.g. "bg-8f3a12c4"
			providerJobId: string;
			surface: string;
			wireMechanism: "batch" | "deferred";
			itemCount: number;
			estimatedColdCostUsd?: number; // upfront cold-cache cost disclosure
	  }
	| {
			ok: false;
			code: "unsupported_surface" | "zdr_blocked" | "auth_missing" | "provider_error" | "protocol_mismatch";
			reason: string;
			incidentCode?: string;
	  };

export interface PiBatchStatusRequest {
	protocol: 1;
	consumer?: string;
	jobId?: string; // omit to list jobs for current cwd
	reply: (
		result:
			| {
					ok: true;
					jobs: Array<{
						jobId: string;
						providerJobId: string;
						consumer: string;
						modelRef: string;
						surface: string;
						wireMechanism: "batch" | "deferred";
						status: "pending" | "running" | "completed" | "failed" | "expired" | "cancelled";
						itemCount: number;
						completedCount?: number;
						submittedAt: number;
						completedAt?: number;
						gitHeadAtSubmit?: string;
						preZdrStraggler?: boolean;
					}>;
			  }
			| { ok: false; code: "not_found" | "provider_error"; reason: string },
	) => void;
}

export type PiBatchCollectedItem =
	| { customId: string; ok: true; text: string; usage?: { input: number; output: number; costUsd?: number } }
	| { customId: string; ok: false; code: string; reason: string };

export interface PiBatchCollectRequest {
	protocol: 1;
	consumer: string;
	jobId: string;
	reply: (
		result:
			| { ok: true; status: "pending" | "running"; completedCount?: number; totalCount: number }
			| {
					ok: true;
					status: "completed";
					modelRef: string;
					wireMechanism: "batch" | "deferred";
					originSessionId?: string;
					submittedAt: number;
					gitHeadAtSubmit?: string;
					items: PiBatchCollectedItem[];
			  }
			| { ok: false; code: "not_found" | "expired" | "provider_error"; reason: string },
	) => void;
}

/**
 * Channel: "pi-gear:batch:completed"
 * One-way in-process broadcast fired once per job at the exact moment remote completion is
 * observed and outputs are persisted locally into `$PI_CODING_AGENT_DIR/gear-jobs/<jobId>.json`.
 */
export interface PiBatchCompletedEvent {
	protocol: 1;
	jobId: string;
	providerJobId: string;
	consumer: string;
	cwd: string;
	originSessionId?: string;
	gitHeadAtSubmit?: string;
	modelRef: string;
	surface: string;
	wireMechanism: "batch" | "deferred";
	itemCount: number;
	succeededCount: number;
	failedCount: number;
	completedAt: number;
}

export type GearJobStatus = "pending" | "running" | "completed" | "failed" | "expired" | "cancelled";

export interface GearJobRecord {
	version: 1;
	jobId: string;
	providerJobId: string;
	consumer: string;
	cwd: string;
	originSessionId?: string;
	gitHeadAtSubmit?: string;
	modelRef: string;
	provider: string;
	modelId: string;
	surface: string;
	wireMechanism: "batch" | "deferred";
	status: GearJobStatus;
	idempotencyKey?: string;
	zdrAtSubmit: boolean;
	itemCount: number;
	completedCount?: number;
	estimatedColdCostUsd?: number;
	actualCostUsd?: number;
	submittedAt: number;
	completedAt?: number;
	collectedAt?: number;
	expiresAt?: number;
	expiryWarned?: boolean;
	completedBroadcastSent?: boolean;
	resultsUrl?: string;
	customIdMap?: Record<string, string>;
	inputCustomIds?: string[];
	ledgerRecorded?: boolean;
	error?: string;
	items?: PiBatchCollectedItem[];
}
