/**
 * Ephemeral live probe (2026-12-08): compare OpenRouter routing outcomes for
 * `google/gemini-4-hydrogen` across 4 `service_tier` / `provider` combinations.
 * Context: Live sessions in consulate and pi-gear observed `slipped->1x` even with
 * `allow_fallbacks: false` (incident X5BWFDEX); testing whether `provider.only`
 * or `provider.quantizations` affects `google-ai-studio/flex` selection.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const auth = JSON.parse(readFileSync(join(homedir(), ".pi", "agent", "auth.json"), "utf8"));
const apiKey = process.env.OPENROUTER_API_KEY || auth.openrouter?.key || auth.openrouter?.apiKey;
if (!apiKey) {
	console.error("No openrouter key found in auth.json");
	process.exit(1);
}

const NON_FP4 = ["int8", "fp6", "fp8", "mxfp8", "fp16", "bf16", "fp32", "unknown"];

const cases = [
	{
		name: "1. service_tier=flex only",
		body: {
			model: "google/gemini-4-hydrogen",
			service_tier: "flex",
			max_tokens: 16,
			messages: [{ role: "user", content: "Reply with OK" }],
		},
	},
	{
		name: "2. service_tier=flex + quantizations allowlist",
		body: {
			model: "google/gemini-4-hydrogen",
			service_tier: "flex",
			provider: { quantizations: NON_FP4 },
			max_tokens: 16,
			messages: [{ role: "user", content: "Reply with OK" }],
		},
	},
	{
		name: "3. service_tier=flex + quantizations + allow_fallbacks=false",
		body: {
			model: "google/gemini-4-hydrogen",
			service_tier: "flex",
			provider: { quantizations: NON_FP4, allow_fallbacks: false },
			max_tokens: 16,
			messages: [{ role: "user", content: "Reply with OK" }],
		},
	},
	{
		name: "4. service_tier=flex + provider.only=[google-ai-studio/flex] + allow_fallbacks=false",
		body: {
			model: "google/gemini-4-hydrogen",
			service_tier: "flex",
			provider: { only: ["google-ai-studio/flex"], allow_fallbacks: false, quantizations: NON_FP4 },
			max_tokens: 16,
			messages: [{ role: "user", content: "Reply with OK" }],
		},
	},
	{
		name: "5. provider.only=[google-ai-studio/flex] + allow_fallbacks=false (no service_tier)",
		body: {
			model: "google/gemini-4-hydrogen",
			provider: { only: ["google-ai-studio/flex"], allow_fallbacks: false },
			max_tokens: 16,
			messages: [{ role: "user", content: "Reply with OK" }],
		},
	},
];

for (const c of cases) {
	const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(c.body),
	});
	const text = await resp.text();
	let summary;
	try {
		const j = JSON.parse(text);
		summary = {
			status: resp.status,
			provider: j.provider,
			service_tier: j.service_tier,
			usage_tier: j.usage?.service_tier,
			cost: j.usage?.cost,
			prompt_tokens: j.usage?.prompt_tokens,
			completion_tokens: j.usage?.completion_tokens,
			error: j.error,
		};
	} catch {
		summary = { status: resp.status, raw: text.slice(0, 300) };
	}
	console.log(c.name, "=>", JSON.stringify(summary));
}

/*
 * Outcome (2026-12-08):
 * - Cases 1, 2, 3 (service_tier: "flex", including allow_fallbacks: false) ALL returned
 *   HTTP 200 with provider="Google", service_tier="default", cost=$0.0001755 ($1.50/$7.50).
 * - Cases 4 & 5 (provider.only: ["google-ai-studio/flex"]) returned HTTP 404:
 *   "ZDR violation (account settings): 1 endpoint excluded; configurable at https://openrouter.ai/settings/privacy"
 *   (reason: "zdr-violation-by-account").
 * - Conclusion: Neither evening capacity nor BAN FP4 was the blocker; account-level ZDR on OpenRouter
 *   silently pruned google-ai-studio/flex before tier routing ran, falling through to ZDR-compliant
 *   google-vertex/global (default). Strict mode on OpenRouter MUST set provider.only to the cached
 *   non-FP4 tier endpoint tags alongside allow_fallbacks: false so tier spillover/ZDR pruning fails
 *   loudly instead of silently billing 1x.
 */
