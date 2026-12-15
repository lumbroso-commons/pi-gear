import type { CapabilityAssessment, GearConfigFile, GearMode, PiModelApi, SurfaceGearPolicy, SurfaceId } from "../types.ts";
import { ANTHROPIC_DIRECT_SURFACE, AWS_BEDROCK_SURFACE, CLAUDE_PLATFORM_AWS_SURFACE } from "./anthropic.ts";
import {
	assessStaticGearCapabilityWithRegistry,
	evaluateRuleEligibility,
	findSurfaceGearPolicyInList,
	formatUnsupportedGearMessage,
	isAnthropicFastModel,
	needsAnthropicFastBetaHeader,
	resolveSameCheckpointAliasInMap,
	resolveSurfaceIdFromDescriptors,
} from "./engine.ts";
import { GOOGLE_DEV_SURFACE, GOOGLE_VERTEX_SURFACE } from "./google.ts";
import { MOONSHOT_SURFACE } from "./moonshot.ts";
import { AZURE_OPENAI_SURFACE, OPENAI_DIRECT_SURFACE } from "./openai.ts";
import { OPENROUTER_SURFACE } from "./openrouter.ts";
import {
	CEREBRAS_SURFACE,
	COHERE_SURFACE,
	DEEPSEEK_DIRECT_SURFACE,
	FIREWORKS_SURFACE,
	GROQ_SURFACE,
	MISTRAL_SURFACE,
	TOGETHER_SURFACE,
} from "./secondary.ts";
import type { SameCheckpointAlias, SurfaceDescriptor } from "./types.ts";
import { XAI_SURFACE } from "./xai.ts";
import { ZAI_SURFACE } from "./zai.ts";

export type { SameCheckpointAlias, SurfaceDescriptor } from "./types.ts";
export * from "./compatibility-matrix.ts";
export {
	evaluateRuleEligibility,
	formatUnsupportedGearMessage,
	isAnthropicFastModel,
	needsAnthropicFastBetaHeader,
} from "./engine.ts";

/**
 * Ordered registry of all provider surfaces (ADR-0012 / Simon AoC).
 * Order matters only where more specific cloud wrappers precede generic vendor matchers
 * (e.g., `openrouter`, `aws-bedrock`, `claude-platform-aws`, `google-vertex` before `anthropic-direct` / `google-dev`).
 */
export const SURFACE_DESCRIPTORS: readonly SurfaceDescriptor[] = [
	OPENROUTER_SURFACE,
	AWS_BEDROCK_SURFACE,
	CLAUDE_PLATFORM_AWS_SURFACE,
	GOOGLE_VERTEX_SURFACE,
	GOOGLE_DEV_SURFACE,
	AZURE_OPENAI_SURFACE,
	ANTHROPIC_DIRECT_SURFACE,
	OPENAI_DIRECT_SURFACE,
	DEEPSEEK_DIRECT_SURFACE,
	XAI_SURFACE,
	GROQ_SURFACE,
	CEREBRAS_SURFACE,
	FIREWORKS_SURFACE,
	MISTRAL_SURFACE,
	TOGETHER_SURFACE,
	COHERE_SURFACE,
	MOONSHOT_SURFACE,
	ZAI_SURFACE,
];

/** Flattened policy table assembled from every `SurfaceDescriptor` in `SURFACE_DESCRIPTORS`. */
export const SURFACE_GEAR_POLICIES: SurfaceGearPolicy[] = SURFACE_DESCRIPTORS.flatMap((d) => d.policies);

/** Flattened attested same-checkpoint alias table (ADR-0004 QST-DEPLOYMENT-ALIAS-RULE Option B). */
export const VERIFIED_SAME_CHECKPOINT_ALIASES: Record<string, SameCheckpointAlias> = Object.assign(
	{},
	...SURFACE_DESCRIPTORS.map((d) => d.sameCheckpointAliases ?? {}),
);

export function resolveSurfaceId(
	provider: string | undefined,
	api?: PiModelApi,
	baseUrl?: string,
): SurfaceId | undefined {
	return resolveSurfaceIdFromDescriptors(SURFACE_DESCRIPTORS, provider, api, baseUrl);
}

export function findSurfaceGearPolicy(surface: SurfaceId | undefined, gear: GearMode): SurfaceGearPolicy | undefined {
	return findSurfaceGearPolicyInList(SURFACE_GEAR_POLICIES, surface, gear);
}

export function resolveSameCheckpointDeploymentAlias(
	surface: SurfaceId | undefined,
	gear: GearMode,
	modelId: string | undefined,
): { targetModelId: string; attestedBy: string } | undefined {
	return resolveSameCheckpointAliasInMap(VERIFIED_SAME_CHECKPOINT_ALIASES, surface, gear, modelId);
}

export function assessStaticGearCapability(
	gear: GearMode,
	provider: string | undefined,
	modelId: string | undefined,
	options?: {
		api?: PiModelApi;
		baseUrl?: string;
		config?: GearConfigFile;
		nowMs?: number;
		isUsingOAuth?: boolean;
		cachePath?: string;
	},
): CapabilityAssessment {
	return assessStaticGearCapabilityWithRegistry(
		SURFACE_DESCRIPTORS,
		SURFACE_GEAR_POLICIES,
		VERIFIED_SAME_CHECKPOINT_ALIASES,
		gear,
		provider,
		modelId,
		options,
	);
}
