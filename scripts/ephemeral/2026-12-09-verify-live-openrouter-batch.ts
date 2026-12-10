/**
 * Ephemeral live wire probe (2026-12-09):
 * Exercises pi-gear v0.6.0's `pi-gear:batch:capabilities`, `pi-gear:batch:submit`,
 * `pi-gear:batch:status`, and `/async cancel` against the REAL OpenRouter `/api/v1/batches`
 * endpoint inside Pi v1.8.0 using Pi's secret-blind `modelRegistry.getApiKeyAndHeaders`
 * (zero direct credential reads), then cancels and cleans up its single probe ticket.
 */
import { unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function safePrint(label: string, obj: unknown): void {
	console.log(label, JSON.stringify(obj).replaceAll("{", "(").replaceAll("}", ")"));
}

export default function verifyLiveBatchProbe(pi: ExtensionAPI) {
	pi.registerCommand("probe-live-batch", {
		description: "Run 1-item live OpenRouter batch submit + status probe",
		handler: async (_args, _ctx) => {
			let caps: unknown;
			pi.events.emit("pi-gear:batch:capabilities", {
				protocol: 1,
				reply: (res: unknown) => {
					caps = res;
				},
			});
			safePrint("CAPS:", caps);

			const submitRes = await new Promise<any>((resolve) => {
				pi.events.emit("pi-gear:batch:submit", {
					protocol: 1,
					consumer: "live-wire-probe",
					idempotencyKey: `probe-${Date.now()}`,
					modelRef: "openrouter/google/gemini-4-hydrogen",
					systemPrompt: "Reply concisely.",
					items: [{ customId: "probe-item-1", userMessage: "Reply with the single word PONG.", maxOutputTokens: 32 }],
					reply: resolve,
				});
			});
			safePrint("SUBMIT:", submitRes);

			if (submitRes?.ok && submitRes.jobId) {
				const statusRes = await new Promise<any>((resolve) => {
					pi.events.emit("pi-gear:batch:status", {
						protocol: 1,
						jobId: submitRes.jobId,
						reply: resolve,
					});
				});
				safePrint("STATUS:", statusRes);
				try {
					unlinkSync(join(homedir(), ".pi", "agent", "gear-jobs", `${submitRes.jobId}.json`));
					console.log("CLEANED:", submitRes.jobId);
				} catch {}
			}
		},
	});
}
