import type { GearMode, SurfaceGearPolicy, SurfaceId } from "../types.ts";

export interface SameCheckpointAlias {
	surface: SurfaceId;
	gear: GearMode;
	/** Canonical normalized source model stem (e.g. "claude-opus-5-5", "kimi-k3.1-pro", "glm-5.3-flash"). */
	sourceModelId?: string;
	targetModelId: string;
	attestedBy: string;
}

/**
 * Self-contained, nearly-decomposable provider surface module (ADR-0012 / Simon AoC).
 * Co-locates surface matching, policies, attested same-checkpoint aliases, and README ledger tokens
 * so adding or auditing a vendor touches one ~50-line file instead of a 1,000-line monolith.
 */
export interface SurfaceDescriptor {
	id: SurfaceId;
	/** Deterministic matcher against normalized lowercase `(provider, api, baseUrl)`. */
	match: (provider: string, api: string, baseUrl: string) => boolean;
	/** Backtick tokens appearing in the README Provider Service-Tier Inspection Ledger row. */
	readmeTokens: string[];
	/** Optional attested same-checkpoint deployment/model-ID aliases (ADR-0004 Option B). */
	sameCheckpointAliases?: Record<string, SameCheckpointAlias>;
	/** Per-gear wire policies owned exclusively by this surface. */
	policies: SurfaceGearPolicy[];
}
