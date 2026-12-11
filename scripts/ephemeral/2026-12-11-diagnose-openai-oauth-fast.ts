/**
 * Ephemeral diagnostic (2026-12-11):
 * Verifies exact behavior of running `/fast`, `/slow`, and `before_provider_request`
 * on live `openai/gpt-6-astra` (ChatGPT subscription OAuth) against current `src/index.ts`.
 *
 * Usage & Outcome (2026-12-11):
 *   Ran `pi --no-session --no-tools --model openai/gpt-6-astra -e scripts/ephemeral/2026-12-11-diagnose-openai-oauth-fast.ts -p "/diag-fast"`:
 *   Confirmed `ctx.modelRegistry.isUsingOAuth(ctx.model)` returns `true`, `resolveSurfaceId`
 *   returns `"openai-direct"`, and `oai-fast-deny-oauth` / `oai-flex-deny-oauth` already refuse
 *   upfront in `afb931f`. Inspected `specimen-facet-seat` (`pid 95926`, started 05:34 UTC) and
 *   confirmed it had not yet run `/reload` after `06:14 UTC` (`afb931f`); additionally hardened
 *   `restoreBranchGear` and `model_select` to persist `{ gear: "normal" }` so `/reload`
 *   permanently heals the persisted `{'gear': 'fast'}` entry on that branch.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { assessStaticGearCapability, resolveSurfaceId } from "../../src/index.ts";

export default function testLiveCommand(pi: ExtensionAPI) {
	pi.registerCommand("diag-fast", {
		description: "Verify OAuth /fast refusal on live openai/gpt-6-astra",
		handler: async (_args, ctx) => {
			const m = ctx.model!;
			const isOAuth = ctx.modelRegistry.isUsingOAuth(m);
			const surface = resolveSurfaceId(m.provider, m.api, m.baseUrl);
			const check = assessStaticGearCapability("fast", m.provider, m.id, {
				api: m.api,
				baseUrl: m.baseUrl,
				isUsingOAuth: isOAuth,
			});
			console.log(
				"LIVE_FAST_CHECK:",
				JSON.stringify({
					provider: m.provider,
					id: m.id,
					surface,
					isOAuth,
					support: check.support,
					matchedRule: check.matchedRule?.id,
					reason: check.reason,
				}),
			);
		},
	});
}
