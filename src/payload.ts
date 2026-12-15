import {
	assessStaticGearCapability,
	resolveSameCheckpointDeploymentAlias,
	resolveSurfaceId,
} from "./surfaces.ts";
import {
	ALLOWED_NON_FP4_QUANTIZATIONS,
	DEFAULT_TIER_MAX_OUTPUT_TOKENS,
	type GearConfigFile,
	type GearMode,
	type PiModelApi,
	type SwitchableProviderPreference,
} from "./types.ts";

const PLAIN_REASONING_FIELDS = new Set(["reasoning_content", "reasoning", "reasoning_text"]);

export function isProviderBoundReasoningDetail(detail: unknown): boolean {
	if (!detail || typeof detail !== "object" || Array.isArray(detail)) return false;
	const d = detail as Record<string, unknown>;
	if (d.type === "reasoning.encrypted" && typeof d.data === "string" && d.data.length > 0) {
		return true;
	}
	if (d.type === "reasoning.text" && typeof d.signature === "string" && d.signature.length > 0) {
		return true;
	}
	return false;
}

export function isProviderBoundThinkingSignature(signature: unknown): boolean {
	if (typeof signature !== "string" || !signature) return false;
	if (PLAIN_REASONING_FIELDS.has(signature)) return false;
	if (signature[0] === "[") {
		try {
			const parsed = JSON.parse(signature) as unknown;
			return Array.isArray(parsed) && parsed.some(isProviderBoundReasoningDetail);
		} catch {
			return false;
		}
	}
	if (signature[0] === "{") {
		try {
			const parsed = JSON.parse(signature) as Record<string, unknown>;
			return typeof parsed.reasoning_opaque === "string" && parsed.reasoning_opaque.length > 0;
		} catch {
			return false;
		}
	}
	// Non-field opaque signature (e.g., native Anthropic thinking.signature)
	return true;
}

export function hasOutboundEncryptedReasoning(messages: unknown): boolean {
	if (!Array.isArray(messages)) return false;
	for (const rawMsg of messages) {
		if (!rawMsg || typeof rawMsg !== "object" || Array.isArray(rawMsg)) continue;
		const msg = rawMsg as Record<string, unknown>;
		if (msg.role === "reasoning" && typeof msg.encrypted_content === "string" && msg.encrypted_content.length > 0) {
			return true;
		}
		if (msg.role !== "assistant") continue;
		if (Array.isArray(msg.reasoning_details) && msg.reasoning_details.some(isProviderBoundReasoningDetail)) {
			return true;
		}
		if (typeof msg.reasoning_opaque === "string" && msg.reasoning_opaque.length > 0) return true;
	}
	return false;
}

export function hasBranchEncryptedReasoning(branchEntries: ReadonlyArray<unknown>): boolean {
	for (const raw of branchEntries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") continue;
		const msg = entry.message as Record<string, unknown>;
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const block of msg.content) {
			if (!block || typeof block !== "object") continue;
			const b = block as Record<string, unknown>;
			if (b.redacted === true) return true;
			if (isProviderBoundThinkingSignature(b.thinkingSignature)) return true;
			if (typeof b.thoughtSignature === "string" && b.thoughtSignature.length > 0) return true;
		}
	}
	return false;
}

/**
 * Strip provider-bound encrypted reasoning fields strictly in-memory on all messages below
 * the unlock watermark (`idx < watermark`), preserving post-unlock turns and active tool loops
 * at `idx >= watermark` while leaving `$PI_SESSION_FILE` completely untouched.
 */
export function stripOutboundReasoningBeforeWatermark(
	messages: unknown[],
	watermark: number,
): { messages: unknown[]; strippedCount: number } {
	if (watermark <= 0) return { messages, strippedCount: 0 };

	let strippedCount = 0;
	const nextMessages = messages.map((rawMsg, idx) => {
		if (idx >= watermark || !rawMsg || typeof rawMsg !== "object" || Array.isArray(rawMsg)) {
			return rawMsg;
		}
		const msg = rawMsg as Record<string, unknown>;
		if (msg.role !== "assistant") return rawMsg;
		if (!hasOutboundEncryptedReasoning([msg])) return rawMsg;
		const copy: Record<string, unknown> = { ...msg };
		delete copy.reasoning_details;
		delete copy.reasoning_opaque;
		strippedCount += 1;
		return copy;
	});
	return { messages: strippedCount > 0 ? nextMessages : messages, strippedCount };
}

export function buildPayloadPatch(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: { api?: PiModelApi; baseUrl?: string; config?: GearConfigFile; isUsingOAuth?: boolean; cachePath?: string },
): Record<string, unknown> | undefined {
	if (!provider) return undefined;
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	// ADR-0008: async is a detached Batch/Deferred process, never an inline streaming service_tier
	if (gear === "async") return undefined;
	if (gear === "normal") {
		if (surface === "openrouter") {
			return { service_tier: "default" };
		}
		return undefined;
	}

	const assessment = assessStaticGearCapability(gear, provider, modelId, options);
	const wire = assessment.effectiveWire;
	if (!wire) {
		if (surface === "openrouter") {
			if (gear === "slow") return { service_tier: "flex" };
			if (gear === "fast") return { service_tier: "priority" };
			if (gear === "ultrafast") return { service_tier: "ultrafast" };
		}
		return undefined;
	}

	if (wire.kind === "openrouter") {
		return { service_tier: wire.serviceTier };
	}
	if (wire.kind === "body") {
		if (assessment.support === "unsupported") return undefined;
		return { [wire.field]: wire.value, ...(wire.extras ?? {}) };
	}
	if (wire.kind === "google-genai-config") {
		if (assessment.support === "unsupported") return undefined;
		return { config: { serviceTier: wire.serviceTier } };
	}
	if (wire.kind === "bedrock-converse") {
		if (assessment.support === "unsupported") return undefined;
		return { serviceTier: { type: wire.serviceTierType } };
	}
	if (wire.kind === "deployment-alias") {
		const alias = resolveSameCheckpointDeploymentAlias(surface, gear, modelId);
		return alias ? { model: alias.targetModelId } : undefined;
	}
	return undefined;
}

export function applyGearPayloadPatchDetailed(
	payload: Record<string, unknown>,
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		strict?: boolean;
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		isUsingOAuth?: boolean;
		cachePath?: string;
		tierEndpointTags?: string[];
		preferTierOrderTags?: string[];
		switchablePref?: SwitchableProviderPreference;
		targetMaxCompletionTokens?: number | null;
		stripReasoningBeforeIndex?: number;
		yieldNormalPin?: boolean;
	},
): { payload: Record<string, unknown> | undefined; strippedMessages: number } {
	const surface = resolveSurfaceId(provider, options?.api, options?.baseUrl);
	const isOpenRouter = surface === "openrouter";
	// RFC-0001 Rev 3 §6.1: when inactive (normal) and a peer controller is active, yield completely
	if (gear === "normal" && options?.yieldNormalPin) {
		return { payload: undefined, strippedMessages: 0 };
	}
	const patch = buildPayloadPatch(gear, provider, modelId, options);
	if (!patch && !isOpenRouter) return { payload: undefined, strippedMessages: 0 };

	const next: Record<string, unknown> = { ...payload };
	let mutated = false;
	let strippedMessages = 0;

	if (patch) {
		// Preserve existing nested `config` on @google/genai GenerateContentParameters
		if (patch.config && typeof patch.config === "object") {
			const existingConfig =
				next.config && typeof next.config === "object" && !Array.isArray(next.config)
					? (next.config as Record<string, unknown>)
					: {};
			next.config = { ...existingConfig, ...(patch.config as Record<string, unknown>) };
			mutated = true;
		} else if (isOpenRouter && gear === "normal") {
			// Only pin service_tier: "default" when unset so sibling extensions aren't overwritten
			if (next.service_tier === undefined) {
				next.service_tier = patch.service_tier;
				mutated = true;
			}
		} else {
			Object.assign(next, patch);
			mutated = true;
		}
	}

	if (isOpenRouter) {
		const existingProvider =
			next.provider && typeof next.provider === "object" && !Array.isArray(next.provider)
				? (next.provider as Record<string, unknown>)
				: {};
		const nextProvider: Record<string, unknown> = { ...existingProvider };
		let providerMutated = false;

		// BAN FP4 unconditionally on OpenRouter unless caller already supplied a stricter allowlist
		if (nextProvider.quantizations === undefined) {
			nextProvider.quantizations = [...ALLOWED_NON_FP4_QUANTIZATIONS];
			providerMutated = true;
		}
		// Default blockHumanReview=true: prevents silent routing to training/human-review endpoints
		// (e.g. Google Contributor Tier) unless explicitly disabled in ~/.pi/agent/gear.json.
		const blockTraining =
			options?.config?.blockHumanReview !== undefined
				? options.config.blockHumanReview
				: !(options?.config?.allowDataCollection ?? false);
		if (nextProvider.data_collection === undefined && blockTraining) {
			nextProvider.data_collection = "deny";
			providerMutated = true;
		}
		// ADR-0005 Red-Team #4: client-side zdrRequired enforces provider.zdr: true even if account ZDR is off
		if (options?.config?.zdrRequired && nextProvider.zdr === undefined) {
			nextProvider.zdr = true;
			providerMutated = true;
		}
		// ADR-0005 Option B (Diaeresis): softly prefer switchable family on normal when zdrRequired is false
		if (
			gear === "normal" &&
			options?.config?.preferSwitchableFamily !== false &&
			!options?.config?.zdrRequired &&
			options?.switchablePref &&
			nextProvider.order === undefined &&
			nextProvider.only === undefined
		) {
			nextProvider.order = [options.switchablePref.standardTag];
			providerMutated = true;
		}
		// Non-strict post-unlock steering: prefer target tier endpoints ahead of old pinned endpoint
		if (
			!options?.strict &&
			gear !== "normal" &&
			options?.preferTierOrderTags &&
			options.preferTierOrderTags.length > 0 &&
			nextProvider.order === undefined &&
			nextProvider.only === undefined
		) {
			nextProvider.order = [...options.preferTierOrderTags];
			providerMutated = true;
		}
		// Uniform strict economy/SLA lock across all non-normal gears (ADR-0003 & ADR-0004).
		if (options?.strict && gear !== "normal") {
			nextProvider.allow_fallbacks = false;
			if (options.tierEndpointTags && options.tierEndpointTags.length > 0) {
				if (Array.isArray(nextProvider.only) && nextProvider.only.length > 0) {
					const allowed = new Set(options.tierEndpointTags);
					nextProvider.only = nextProvider.only.filter((t) => typeof t === "string" && allowed.has(t));
				} else {
					nextProvider.only = [...options.tierEndpointTags];
				}
			}
			providerMutated = true;
		}
		if (providerMutated) {
			next.provider = nextProvider;
			mutated = true;
		}

		// ADR-0005 Carbon Catch B: watermark-scoped outbound encrypted reasoning stripping
		if (
			typeof options?.stripReasoningBeforeIndex === "number" &&
			options.stripReasoningBeforeIndex > 0 &&
			Array.isArray(next.messages)
		) {
			const stripped = stripOutboundReasoningBeforeWatermark(next.messages, options.stripReasoningBeforeIndex);
			if (stripped.strippedCount > 0) {
				next.messages = stripped.messages;
				strippedMessages = stripped.strippedCount;
				mutated = true;
			}
		}

		// OpenRouter 402 pre-authorization guard (ADR-0001) + Carbon Catch A dynamic endpoint cap (e.g. 32768 on AI Studio standard)
		const endpointCap =
			typeof options?.targetMaxCompletionTokens === "number" && options.targetMaxCompletionTokens > 0
				? Math.min(DEFAULT_TIER_MAX_OUTPUT_TOKENS, options.targetMaxCompletionTokens)
				: DEFAULT_TIER_MAX_OUTPUT_TOKENS;
		if (typeof next.max_tokens === "number" && next.max_tokens > endpointCap && gear !== "async") {
			next.max_tokens = endpointCap;
			mutated = true;
		} else if (
			((gear !== "normal" && gear !== "async") || endpointCap < DEFAULT_TIER_MAX_OUTPUT_TOKENS) &&
			next.max_tokens === undefined &&
			next.max_completion_tokens === undefined &&
			next.max_output_tokens === undefined
		) {
			next.max_tokens = endpointCap;
			mutated = true;
		}
		if (typeof next.max_completion_tokens === "number" && next.max_completion_tokens > endpointCap) {
			next.max_completion_tokens = endpointCap;
			mutated = true;
		}
		if (typeof next.max_output_tokens === "number" && next.max_output_tokens > endpointCap) {
			next.max_output_tokens = endpointCap;
			mutated = true;
		}
	}

	return { payload: mutated ? next : undefined, strippedMessages };
}

export function applyGearPayloadPatch(
	payload: Record<string, unknown>,
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		strict?: boolean;
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		isUsingOAuth?: boolean;
		cachePath?: string;
		tierEndpointTags?: string[];
		preferTierOrderTags?: string[];
		switchablePref?: SwitchableProviderPreference;
		targetMaxCompletionTokens?: number | null;
		stripReasoningBeforeIndex?: number;
		yieldNormalPin?: boolean;
	},
): Record<string, unknown> | undefined {
	return applyGearPayloadPatchDetailed(payload, gear, provider, modelId, options).payload;
}

export function buildHeaderPatch(
	gear: GearMode,
	provider: string | undefined,
	modelId?: string,
	options?: { api?: PiModelApi; baseUrl?: string; config?: GearConfigFile },
): Record<string, string> | undefined {
	if (gear === "normal" || !provider) return undefined;
	const assessment = assessStaticGearCapability(gear, provider, modelId, options);
	if (assessment.support === "unsupported") return undefined;

	const headers: Record<string, string> = {};
	if (assessment.effectiveWire?.kind === "headers") {
		Object.assign(headers, assessment.effectiveWire.headers);
	}
	if (assessment.extraHeaders) {
		Object.assign(headers, assessment.extraHeaders);
	}
	return Object.keys(headers).length > 0 ? headers : undefined;
}
