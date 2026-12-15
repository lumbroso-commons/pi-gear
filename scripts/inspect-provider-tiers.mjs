#!/usr/bin/env node
/**
 * pi-gear Provider Service-Tier Inspection Verifier
 *
 * Audits `src/surfaces.ts`, `src/types.ts`, and the dated `## Provider Service-Tier Inspection Ledger`
 * table in `README.md` for staleness, expiring promotional multipliers, unmapped surfaces,
 * README/code date drift, and (with `--live`) live OpenRouter catalog invariants and vendor doc
 * URL reachability.
 *
 * IMPORTANT: This script NEVER auto-stamps `lastVerified` or `Last Inspected` dates. Every date
 * stamp must reflect an actual human/agent inspection of the underlying vendor documentation
 * (see `docs/INSPECTION-PLAYBOOK.md`).
 *
 * Usage:
 *   node scripts/inspect-provider-tiers.mjs [--live] [--json] [--max-age-days 45]
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	COMPATIBILITY_MATRIX_LAST_VERIFIED,
	SURFACE_DESCRIPTORS,
	SURFACE_GEAR_POLICIES,
	renderCompatibilityMatrixMarkdown,
	renderHalfPriceSlowBulletsMarkdown,
} from "../src/surfaces.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

function parseArgs(argv) {
	let live = false;
	let json = false;
	let matrix = false;
	let write = false;
	let maxAgeDays = 45;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--live") live = true;
		else if (arg === "--json") json = true;
		else if (arg === "--matrix") matrix = true;
		else if (arg === "--write") write = true;
		else if (arg === "--max-age-days" && argv[i + 1]) {
			const n = Number(argv[++i]);
			if (Number.isFinite(n) && n > 0) maxAgeDays = n;
		} else if (arg === "--help" || arg === "-h") {
			console.log(
				"Usage: node scripts/inspect-provider-tiers.mjs [--live] [--matrix] [--write] [--json] [--max-age-days 45]",
			);
			process.exit(0);
		}
	}
	return { live, json, matrix, write, maxAgeDays };
}

function parseDeclaredSurfaceIds(typesSource) {
	const match = typesSource.match(/export type SurfaceId\s*=([\s\S]*?);/);
	if (!match) return [];
	return [...match[1].matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
}

function daysBetween(dateStr, nowMs) {
	const ts = Date.parse(`${dateStr}T00:00:00Z`);
	if (!Number.isFinite(ts)) return Number.POSITIVE_INFINITY;
	return Math.floor((nowMs - ts) / (24 * 60 * 60 * 1000));
}

function parseReadmeLedgerDates(readmeSource) {
	const headingIdx = readmeSource.indexOf("## Provider Service-Tier Inspection Ledger");
	if (headingIdx < 0) return [];
	const slice = readmeSource.slice(headingIdx);
	const nextHeadingMatch = slice.slice(10).search(/\n## /);
	const section = nextHeadingMatch >= 0 ? slice.slice(0, nextHeadingMatch + 10) : slice;
	const rows = [];
	for (const line of section.split(/\r?\n/)) {
		if (!line.startsWith("| **")) continue;
		const cells = line
			.split("|")
			.slice(1, -1)
			.map((c) => c.trim());
		if (cells.length < 8) continue;
		const providerCell = cells[0];
		const dateCell = cells[cells.length - 1].replace(/`/g, "").trim();
		const surfaceTokens = [...providerCell.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
		rows.push({
			provider: providerCell.replace(/\*\*/g, ""),
			surfaceTokens,
			lastInspected: dateCell,
		});
	}
	return rows;
}

// Derived dynamically from SURFACE_DESCRIPTORS (ADR-0012 Empty World Hypothesis — zero duplicate maps)
const README_TOKEN_TO_SURFACE = Object.fromEntries(
	SURFACE_DESCRIPTORS.flatMap((desc) => desc.readmeTokens.map((tok) => [tok, desc.id])),
);

async function runLiveOpenRouterCanaries() {
	const checks = [];
	const zdrRes = await fetch("https://openrouter.ai/api/v1/endpoints/zdr");
	if (!zdrRes.ok) {
		return [{ name: "OpenRouter /endpoints/zdr", status: "fail", detail: `HTTP ${zdrRes.status}` }];
	}
	const zdrJson = await zdrRes.json();
	const zdrByModel = new Map();
	for (const item of zdrJson.data ?? []) {
		const set = zdrByModel.get(item.model_id) ?? new Set();
		set.add(item.tag);
		zdrByModel.set(item.model_id, set);
	}

	const models = [
		"google/gemini-4-carbon",
		"google/gemini-4-neon",
		"anthropic/claude-opus-5.5",
		"anthropic/claude-fable-5.2",
		"openai/gpt-6.3-astra",
		"openai/gpt-6.2-sol",
		"openai/gpt-6.1-sol",
		"openai/gpt-oss-120b",
		"deepseek/deepseek-v4.1-flash",
		"x-ai/grok-4.7",
	];

	const endpointData = new Map();
	await Promise.all(
		models.map(async (modelId) => {
			try {
				const res = await fetch(`https://openrouter.ai/api/v1/models/${modelId}/endpoints`);
				if (!res.ok) {
					checks.push({ name: `OR catalog ${modelId}`, status: "warn", detail: `HTTP ${res.status}` });
					return;
				}
				const json = await res.json();
				endpointData.set(modelId, json.data?.endpoints ?? []);
			} catch (err) {
				checks.push({
					name: `OR catalog ${modelId}`,
					status: "fail",
					detail: err instanceof Error ? err.message : String(err),
				});
			}
		}),
	);

	const assertCheck = (name, ok, detail) => {
		checks.push({ name, status: ok ? "ok" : "warn", detail });
	};

	const carbonEps = endpointData.get("google/gemini-4-carbon") ?? [];
	const carbonFlex = carbonEps.find((e) => e.tag === "google-ai-studio/flex" && e.service_tier === "flex");
	const carbonZdr = zdrByModel.get("google/gemini-4-carbon") ?? new Set();
	assertCheck(
		"Gemini 4 Carbon flex & ZDR split",
		Boolean(carbonFlex) && !carbonZdr.has("google-ai-studio/flex") && carbonZdr.has("google-vertex/global"),
		carbonFlex
			? `flex=${carbonFlex.tag} (zdr=${carbonZdr.has(carbonFlex.tag)}), vertex zdr=${carbonZdr.has("google-vertex/global")}`
			: "google-ai-studio/flex missing!",
	);

	const gpt63Eps = endpointData.get("openai/gpt-6.3-astra") ?? [];
	assertCheck(
		"OpenAI GPT-6.3 Astra excludes flex on OpenRouter",
		gpt63Eps.length > 0 && !gpt63Eps.some((e) => e.service_tier === "flex"),
		`tiers=[${gpt63Eps.map((e) => `${e.tag}:${e.service_tier ?? "std"}`).join(", ")}]`,
	);

	const gpt62Eps = endpointData.get("openai/gpt-6.2-sol") ?? [];
	assertCheck(
		"OpenAI GPT-6.2 Sol has priority+ultrafast and no flex",
		gpt62Eps.some((e) => e.service_tier === "priority") &&
			gpt62Eps.some((e) => e.service_tier === "ultrafast") &&
			!gpt62Eps.some((e) => e.service_tier === "flex"),
		`tiers=[${gpt62Eps.map((e) => `${e.tag}:${e.service_tier ?? "std"}`).join(", ")}]`,
	);

	const gpt61Eps = endpointData.get("openai/gpt-6.1-sol") ?? [];
	assertCheck(
		"OpenAI GPT-6.1 Sol retains flex endpoint",
		gpt61Eps.some((e) => e.service_tier === "flex"),
		`flex=${gpt61Eps.filter((e) => e.service_tier === "flex").map((e) => e.tag).join(",") || "none"}`,
	);

	const opusEps = endpointData.get("anthropic/claude-opus-5.5") ?? [];
	assertCheck(
		"Claude Opus 5.5 exposes anthropic/fast as priority",
		opusEps.some((e) => e.tag === "anthropic/fast" && e.service_tier === "priority"),
		`fast=${opusEps.filter((e) => e.service_tier === "priority").map((e) => e.tag).join(",") || "none"}`,
	);

	const ossEps = endpointData.get("openai/gpt-oss-120b") ?? [];
	const dsEps = endpointData.get("deepseek/deepseek-v4.1-flash") ?? [];
	const fp4Priority = [...ossEps, ...dsEps].filter(
		(e) =>
			e.service_tier === "priority" &&
			["fp4", "mxfp4", "nvfp4", "int4"].includes(String(e.quantization ?? "").toLowerCase()),
	);
	assertCheck(
		"BAN FP4 live relevance (fp4 priority endpoints present on catalog)",
		fp4Priority.length > 0,
		fp4Priority.length > 0
			? `detected ${fp4Priority.map((e) => `${e.tag}(${e.quantization})`).join(", ")}`
			: "no fp4 priority endpoints observed today",
	);

	const grokEps = endpointData.get("x-ai/grok-4.7") ?? [];
	assertCheck(
		"xAI Grok 4.7 exposes priority endpoints",
		grokEps.some((e) => e.service_tier === "priority"),
		`priority=${grokEps.filter((e) => e.service_tier === "priority").map((e) => e.tag).join(",") || "none"}`,
	);

	return checks;
}

async function checkDocUrls(urls) {
	const results = [];
	await Promise.all(
		urls.map(async (url) => {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), 10_000);
			try {
				let res = await fetch(url, { method: "HEAD", redirect: "follow", signal: controller.signal });
				if (res.status === 405 || res.status === 501) {
					res = await fetch(url, { method: "GET", redirect: "follow", signal: controller.signal });
				}
				const lastModified = res.headers.get("last-modified") ?? undefined;
				let status = "ok";
				if (res.status === 404 || res.status === 410) status = "fail";
				else if (res.status === 403 || res.status === 429 || res.status >= 500) status = "warn";
				results.push({ url, httpStatus: res.status, status, lastModified });
			} catch (err) {
				results.push({
					url,
					httpStatus: 0,
					status: "warn",
					error: err instanceof Error ? err.message : String(err),
				});
			} finally {
				clearTimeout(timer);
			}
		}),
	);
	return results.sort((a, b) => a.url.localeCompare(b.url));
}

async function main() {
	const opts = parseArgs(process.argv.slice(2));
	const nowMs = Date.now();
	const todayStr = new Date(nowMs).toISOString().slice(0, 10);

	const expectedMatrixMd = renderCompatibilityMatrixMarkdown();
	const expectedSlowBullets = renderHalfPriceSlowBulletsMarkdown();
	const matrixPath = join(ROOT, "docs", "COMPATIBILITY-MATRIX.md");
	const readmePath = join(ROOT, "README.md");

	if (opts.matrix) {
		if (opts.write) {
			writeFileSync(matrixPath, expectedMatrixMd, "utf8");
			const curReadme = readFileSync(readmePath, "utf8");
			const markerRe = /<!-- HALF-PRICE-SLOW-MODELS:START[\s\S]*?<!-- HALF-PRICE-SLOW-MODELS:END -->/;
			if (markerRe.test(curReadme)) {
				writeFileSync(readmePath, curReadme.replace(markerRe, expectedSlowBullets), "utf8");
			}
			console.log(`Wrote ${matrixPath} and synced README.md half-price /slow callout (verified ${COMPATIBILITY_MATRIX_LAST_VERIFIED}).`);
		} else {
			console.log(expectedMatrixMd);
		}
		process.exit(0);
	}

	const typesSource = readFileSync(join(ROOT, "src", "types.ts"), "utf8");
	const readmeSource = readFileSync(readmePath, "utf8");

	const declaredSurfaces = parseDeclaredSurfaceIds(typesSource);
	const policyBySurface = new Map();
	for (const policy of SURFACE_GEAR_POLICIES) {
		const list = policyBySurface.get(policy.surface) ?? [];
		list.push(policy);
		policyBySurface.set(policy.surface, list);
	}

	const failures = [];
	const warnings = [];
	const surfaceSummaries = [];

	for (const surface of declaredSurfaces) {
		const policies = policyBySurface.get(surface) ?? [];
		if (policies.length === 0) {
			failures.push(`SurfaceId "${surface}" has zero entries in SURFACE_GEAR_POLICIES`);
			continue;
		}
		const dates = [];
		const expiringSoon = [];
		for (const pol of policies) {
			for (const rule of pol.rules) {
				dates.push(rule.lastVerified);
				const age = daysBetween(rule.lastVerified, nowMs);
				if (age > opts.maxAgeDays) {
					failures.push(
						`Stale rule ${surface}/${pol.gear}/${rule.id}: lastVerified=${rule.lastVerified} (${age}d > ${opts.maxAgeDays}d)`,
					);
				}
				if (rule.validUntil) {
					const daysLeft = -daysBetween(rule.validUntil, nowMs);
					if (daysLeft < 0) {
						failures.push(
							`Expired promo rule ${surface}/${pol.gear}/${rule.id}: validUntil=${rule.validUntil}`,
						);
					} else if (daysLeft <= 30) {
						expiringSoon.push(`${rule.id} (${rule.validUntil}, ${daysLeft}d left)`);
						warnings.push(
							`Promo rule expiring soon: ${surface}/${pol.gear}/${rule.id} validUntil=${rule.validUntil} (${daysLeft}d left)`,
						);
					}
				}
			}
		}
		const newest = dates.sort().at(-1) ?? "unverified";
		const oldest = dates.sort().at(0) ?? "unverified";
		surfaceSummaries.push({
			surface,
			policies: policies.length,
			oldestVerified: oldest,
			newestVerified: newest,
			expiringSoon,
		});
	}

	// Cross-check README inspection ledger dates against src/surfaces.ts
	const readmeRows = parseReadmeLedgerDates(readmeSource);
	const readmeSurfacesSeen = new Set();
	if (readmeRows.length === 0) {
		failures.push("README.md is missing the `## Provider Service-Tier Inspection Ledger` table");
	}
	for (const row of readmeRows) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(row.lastInspected)) {
			failures.push(`README ledger row "${row.provider}" has invalid Last Inspected date "${row.lastInspected}"`);
			continue;
		}
		const age = daysBetween(row.lastInspected, nowMs);
		if (age > opts.maxAgeDays) {
			failures.push(
				`README ledger row "${row.provider}" is stale (${row.lastInspected}, ${age}d > ${opts.maxAgeDays}d)`,
			);
		}
		for (const tok of row.surfaceTokens) {
			const mapped = README_TOKEN_TO_SURFACE[tok];
			if (!mapped) continue;
			readmeSurfacesSeen.add(mapped);
			const summary = surfaceSummaries.find((s) => s.surface === mapped);
			if (summary && summary.newestVerified !== "unverified" && row.lastInspected > summary.newestVerified) {
				failures.push(
					`README date drift on "${mapped}": README says ${row.lastInspected} but src/surfaces.ts is ${summary.newestVerified}`,
				);
			}
		}
	}
	for (const surface of declaredSurfaces) {
		if (!readmeSurfacesSeen.has(surface)) {
			failures.push(`SurfaceId "${surface}" is missing from README.md Provider Service-Tier Inspection Ledger`);
		}
	}

	// Verify internal compatibility matrix freshness + generated docs/COMPATIBILITY-MATRIX.md + README half-price /slow bullets
	const matrixAge = daysBetween(COMPATIBILITY_MATRIX_LAST_VERIFIED, nowMs);
	if (matrixAge > opts.maxAgeDays) {
		failures.push(
			`Internal MODEL_COMPATIBILITY_MATRIX is stale (${COMPATIBILITY_MATRIX_LAST_VERIFIED}, ${matrixAge}d > ${opts.maxAgeDays}d)`,
		);
	}
	if (!existsSync(matrixPath)) {
		failures.push("docs/COMPATIBILITY-MATRIX.md is missing (run `npm run inspect:tiers -- --matrix --write`)");
	} else {
		const actualMatrixMd = readFileSync(matrixPath, "utf8");
		if (actualMatrixMd !== expectedMatrixMd) {
			failures.push(
				"docs/COMPATIBILITY-MATRIX.md is out of sync with src/surfaces/compatibility-matrix.ts (run `npm run inspect:tiers -- --matrix --write`)",
			);
		}
	}
	const slowBlockMatch = readmeSource.match(
		/<!-- HALF-PRICE-SLOW-MODELS:START[\s\S]*?<!-- HALF-PRICE-SLOW-MODELS:END -->/,
	);
	if (!slowBlockMatch) {
		failures.push("README.md is missing the HALF-PRICE-SLOW-MODELS generated block");
	} else if (slowBlockMatch[0] !== expectedSlowBullets) {
		failures.push(
			"README.md HALF-PRICE-SLOW-MODELS bullets are out of sync with src/surfaces/compatibility-matrix.ts (run `npm run inspect:tiers -- --matrix --write`)",
		);
	}

	let liveOpenRouter = [];
	let liveDocs = [];
	if (opts.live) {
		const uniqueUrls = [...new Set(SURFACE_GEAR_POLICIES.map((p) => p.sourceDocUrl))].sort();
		[liveOpenRouter, liveDocs] = await Promise.all([
			runLiveOpenRouterCanaries(),
			checkDocUrls(uniqueUrls),
		]);
		for (const c of liveOpenRouter) {
			if (c.status === "fail") failures.push(`Live OpenRouter canary failed: ${c.name} (${c.detail})`);
			else if (c.status === "warn") warnings.push(`Live OpenRouter canary warning: ${c.name} (${c.detail})`);
		}
		for (const d of liveDocs) {
			if (d.status === "fail") failures.push(`Broken vendor doc URL (HTTP ${d.httpStatus}): ${d.url}`);
			else if (d.status === "warn") {
				warnings.push(
					`Doc URL needs manual/browser check (HTTP ${d.httpStatus || "err"}): ${d.url}${d.error ? ` (${d.error})` : ""}`,
				);
			}
		}
	}

	const report = {
		inspectedAt: todayStr,
		mode: opts.live ? "live" : "static",
		maxAgeDays: opts.maxAgeDays,
		declaredSurfaces: declaredSurfaces.length,
		policyRows: SURFACE_GEAR_POLICIES.length,
		readmeLedgerRows: readmeRows.length,
		surfaces: surfaceSummaries,
		...(opts.live ? { liveOpenRouter, liveDocs } : {}),
		warnings,
		failures,
		ok: failures.length === 0,
	};

	if (opts.json) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		console.log(`pi-gear Provider Service-Tier Inspection Audit (${todayStr} · mode=${report.mode})`);
		console.log(
			`Surfaces: ${report.declaredSurfaces} declared · ${report.policyRows} SurfaceGearPolicy rows · ${report.readmeLedgerRows} README ledger rows`,
		);
		console.log("");
		for (const s of surfaceSummaries) {
			const range =
				s.oldestVerified === s.newestVerified
					? s.newestVerified
					: `${s.oldestVerified}..${s.newestVerified}`;
			console.log(`  ✓ ${s.surface.padEnd(20)} policies=${String(s.policies).padEnd(2)} verified=${range}`);
		}
		if (opts.live) {
			console.log("\nLive OpenRouter Catalog Canaries:");
			for (const c of liveOpenRouter) {
				const icon = c.status === "ok" ? "✓" : c.status === "warn" ? "⚠" : "✗";
				console.log(`  ${icon} ${c.name}: ${c.detail}`);
			}
			console.log("\nPrimary Vendor Doc Reachability:");
			for (const d of liveDocs) {
				const icon = d.status === "ok" ? "✓" : d.status === "warn" ? "⚠" : "✗";
				const lm = d.lastModified ? ` (Last-Modified: ${d.lastModified})` : "";
				console.log(`  ${icon} [${d.httpStatus || "ERR"}] ${d.url}${lm}`);
			}
		}
		if (warnings.length > 0) {
			console.log(`\nWarnings (${warnings.length}):`);
			for (const w of warnings) console.log(`  ⚠ ${w}`);
		}
		if (failures.length > 0) {
			console.log(`\nFailures (${failures.length}):`);
			for (const f of failures) console.log(`  ✗ ${f}`);
		} else {
			console.log("\nInspection gate PASSED (0 failures).");
		}
	}

	process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
