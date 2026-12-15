/**
 * Ephemeral diagnostic (2026-12-15):
 * Inspects exact outbound `before_provider_request` payload and OpenRouter served provider
 * on a fresh Turn-1 `normal` request for `openrouter/google/gemini-4-hydrogen`.
 *
 * Usage & Outcome (2026-12-15):
 *   1. Before fix (`src/openrouter.ts`): `/diag-hydrogen` printed
 *      `PREF: {"prefix":"google-vertex","providerName":"Google","standardTag":"google-vertex/global","maxCompletionTokens":943718}`
 *      because `google-vertex/global` (which has `priority` ONLY, no `flex`) appeared before
 *      `google-ai-studio` in OpenRouter's endpoints array — explaining why Azimuth 4 and
 *      Fathom 4 both pinned to Vertex on Turn 1!
 *   2. After fix (`src/openrouter.ts` flex-first scoring): `/diag-hydrogen` returns
 *      `standardTag: "google-ai-studio"` (`flex + priority` beats `priority`-only).
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { findSwitchableProviderPreference, readGearCache } from "../../src/index.ts";

export default function diagHydrogenTurn1(pi: ExtensionAPI) {
	pi.on("before_provider_request", (event) => {
		const p = event.payload as Record<string, unknown> | undefined;
		console.log("OUTBOUND_PROVIDER:", JSON.stringify(p?.provider), "service_tier:", p?.service_tier, "max_tokens:", p?.max_tokens);
	});
	pi.on("provider_stream_event", (event) => {
		const d = event.data as Record<string, unknown> | undefined;
		if (d?.provider || d?.service_tier) {
			console.log("STREAM_META:", JSON.stringify({ provider: d.provider, service_tier: d.service_tier }));
		}
	});
	pi.registerCommand("diag-hydrogen", {
		description: "Check cached switchable preference for google/gemini-4-hydrogen",
		handler: async () => {
			const cache = readGearCache();
			const eps = cache.models["google/gemini-4-hydrogen"]?.endpoints ?? [];
			const zdr = cache.zdr?.tagsByModel["google/gemini-4-hydrogen"] ?? [];
			console.log("PREF:", JSON.stringify(findSwitchableProviderPreference(eps, zdr, false)));
		},
	});
}
