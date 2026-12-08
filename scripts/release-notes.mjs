#!/usr/bin/env node
/**
 * Extracts Keep-a-Changelog release notes for a given version tag (e.g. `v0.5.3` or `0.5.3`)
 * from `CHANGELOG.md` so GitHub Releases and annotated git tags carry rich, structured notes
 * instead of empty `--generate-notes` stubs when commits land directly on `main`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const rawVersion = process.argv[2];
if (!rawVersion) {
	console.error("Usage: node scripts/release-notes.mjs <vX.Y.Z | X.Y.Z> [--include-through <X.Y.Z>]");
	process.exit(1);
}

const version = rawVersion.replace(/^v/, "");
const throughIdx = process.argv.indexOf("--include-through");
const includeThrough = throughIdx >= 0 && process.argv[throughIdx + 1]
	? process.argv[throughIdx + 1].replace(/^v/, "")
	: undefined;

const changelogPath = resolve(process.cwd(), "CHANGELOG.md");
const text = readFileSync(changelogPath, "utf8");

const headingRegex = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/gm;
const sections = [];
let match;
while ((match = headingRegex.exec(text)) !== null) {
	sections.push({
		ver: match[1],
		date: match[2] ?? "",
		headingStart: match.index,
		bodyStart: match.index + match[0].length,
	});
}

// Find where bottom reference links `[Unreleased]: ...` begin
const refLinkMatch = /^\[Unreleased\]:\s+/m.exec(text);
const docEnd = refLinkMatch ? refLinkMatch.index : text.length;

for (let i = 0; i < sections.length; i++) {
	const end = i + 1 < sections.length ? sections[i + 1].headingStart : docEnd;
	sections[i].body = text.slice(sections[i].bodyStart, end).trim();
}

const startIdx = sections.findIndex((s) => s.ver === version);
if (startIdx === -1) {
	console.error(`Version [${version}] not found in CHANGELOG.md`);
	process.exit(1);
}

let endIdx = startIdx;
if (includeThrough) {
	const foundEnd = sections.findIndex((s) => s.ver === includeThrough);
	if (foundEnd >= startIdx) endIdx = foundEnd;
}

const selected = sections.slice(startIdx, endIdx + 1);
const installHeader = [
	"### Install or Update",
	"```bash",
	`pi install npm:pi-gear@${version}`,
	"```",
	"",
].join("\n");

let body;
if (selected.length === 1) {
	body = `${installHeader}${selected[0].body}`;
} else {
	const parts = selected.map((s) => `## \`v${s.ver}\`${s.date ? ` (${s.date})` : ""}\n\n${s.body}`);
	body = `${installHeader}${parts.join("\n\n---\n\n")}`;
}

const compareRegex = new RegExp(`^\\[${version.replace(/\./g, "\\.")}\\]:\\s+(\\S+)\\s*$`, "m");
const compareMatch = compareRegex.exec(text);
if (compareMatch) {
	body += `\n\n---\n**Full Changelog**: ${compareMatch[1]} · **Pi Gallery**: https://pi.dev/packages/pi-gear`;
}

process.stdout.write(`${body}\n`);
