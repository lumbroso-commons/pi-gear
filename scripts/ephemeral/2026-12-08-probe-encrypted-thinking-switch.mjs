/**
 * Ephemeral live probe (2026-12-08): test whether:
 *   A) Vertex -> AI Studio flex fails with 400 when `reasoning_details` is replayed.
 *   B) Stripping `reasoning_details` on text and tool-call assistant turns lets Vertex history
 *      continue on `google-ai-studio/flex` (50% off).
 *   C) `google-ai-studio` (standard) -> `google-ai-studio/flex` shares encrypted reasoning
 *      natively without stripping.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const auth = JSON.parse(readFileSync(join(homedir(), ".pi", "agent", "auth.json"), "utf8"));
const apiKey = process.env.OPENROUTER_API_KEY || auth.openrouter?.key || auth.openrouter?.apiKey;
if (!apiKey) process.exit(1);

async function call(body) {
	const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
		method: "POST",
		headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	const j = await resp.json();
	return { status: resp.status, data: j };
}

// 1. Get a real encrypted reasoning_details blob (plus a tool call) from google-vertex/global
const t1 = await call({
	model: "google/gemini-4-hydrogen",
	provider: { only: ["google-vertex/global"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 512,
	tools: [
		{
			type: "function",
			function: {
				name: "echo",
				description: "Echo a word",
				parameters: { type: "object", properties: { word: { type: "string" } }, required: ["word"] },
			},
		},
	],
	messages: [{ role: "user", content: "Call the echo tool with word='hello' right now." }],
});
const msg1 = t1.data.choices?.[0]?.message;
console.log("Turn 1 (vertex):", {
	status: t1.status,
	provider: t1.data.provider,
	hasReasoningDetails: Boolean(msg1?.reasoning_details),
	detailTypes: msg1?.reasoning_details?.map((d) => d.type),
	hasToolCalls: Boolean(msg1?.tool_calls?.length),
});

if (!msg1) process.exit(1);

const baseMessages = [
	{ role: "user", content: "Call the echo tool with word='hello' right now." },
	msg1,
	...(msg1.tool_calls?.[0]
		? [{ role: "tool", tool_call_id: msg1.tool_calls[0].id, content: "hello" }]
		: []),
	{ role: "user", content: "Now reply with DONE." },
];

// Test A: With reasoning_details preserved -> expect 400
const testA = await call({
	model: "google/gemini-4-hydrogen",
	service_tier: "flex",
	provider: { only: ["google-ai-studio/flex"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 128,
	messages: baseMessages,
});
console.log("Test A (vertex -> ai-studio/flex WITH reasoning_details):", {
	status: testA.status,
	error: testA.data.error?.message?.slice(0, 140),
});

// Test B1: Strip reasoning_details on tool-call turn -> test if Gemini 4 allows tool history without thought_signature
const strippedMsgs = baseMessages.map((m) => {
	if (m.role !== "assistant") return m;
	const { reasoning_details: _rd, reasoning_opaque: _ro, reasoning: _r, ...rest } = m;
	return rest;
});
const testB1 = await call({
	model: "google/gemini-4-hydrogen",
	service_tier: "flex",
	provider: { only: ["google-ai-studio/flex"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 128,
	tools: [
		{
			type: "function",
			function: {
				name: "echo",
				description: "Echo a word",
				parameters: { type: "object", properties: { word: { type: "string" } }, required: ["word"] },
			},
		},
	],
	messages: strippedMsgs,
});
console.log("Test B1 (vertex tool-turn -> ai-studio/flex STRIPPED):", {
	status: testB1.status,
	provider: testB1.data.provider,
	service_tier: testB1.data.service_tier,
	cost: testB1.data.usage?.cost,
	reply: testB1.data.choices?.[0]?.message?.content,
	error: testB1.data.error?.message?.slice(0, 200),
});

// Test B2: Strip reasoning_details on text-only turn
const textOnlyT1 = await call({
	model: "google/gemini-4-hydrogen",
	provider: { only: ["google-vertex/global"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 256,
	messages: [{ role: "user", content: "Say 'alpha' and think briefly." }],
});
const textMsg1 = textOnlyT1.data.choices?.[0]?.message;
const { reasoning_details: _rd2, reasoning_opaque: _ro2, reasoning: _r2, ...strippedTextMsg1 } = textMsg1 ?? {};
const testB2 = await call({
	model: "google/gemini-4-hydrogen",
	service_tier: "flex",
	provider: { only: ["google-ai-studio/flex"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 128,
	messages: [
		{ role: "user", content: "Say 'alpha' and think briefly." },
		strippedTextMsg1,
		{ role: "user", content: "Now say 'beta'." },
	],
});
console.log("Test B2 (vertex text-turn -> ai-studio/flex STRIPPED):", {
	status: testB2.status,
	provider: testB2.data.provider,
	service_tier: testB2.data.service_tier,
	cost: testB2.data.usage?.cost,
	reply: testB2.data.choices?.[0]?.message?.content,
	error: testB2.data.error?.message?.slice(0, 200),
});

// Test C: google-ai-studio (standard) -> google-ai-studio/flex WITH reasoning_details KEPT
const studioT1 = await call({
	model: "google/gemini-4-hydrogen",
	provider: { only: ["google-ai-studio"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 512,
	tools: [
		{
			type: "function",
			function: {
				name: "echo",
				description: "Echo a word",
				parameters: { type: "object", properties: { word: { type: "string" } }, required: ["word"] },
			},
		},
	],
	messages: [{ role: "user", content: "Call the echo tool with word='hello' right now." }],
});
const studioMsg1 = studioT1.data.choices?.[0]?.message;
const studioMsgs = [
	{ role: "user", content: "Call the echo tool with word='hello' right now." },
	studioMsg1,
	...(studioMsg1?.tool_calls?.[0]
		? [{ role: "tool", tool_call_id: studioMsg1.tool_calls[0].id, content: "hello" }]
		: []),
	{ role: "user", content: "Now reply with DONE." },
];
const testC = await call({
	model: "google/gemini-4-hydrogen",
	service_tier: "flex",
	provider: { only: ["google-ai-studio/flex"], allow_fallbacks: false },
	reasoning: { effort: "high" },
	max_tokens: 128,
	tools: [
		{
			type: "function",
			function: {
				name: "echo",
				description: "Echo a word",
				parameters: { type: "object", properties: { word: { type: "string" } }, required: ["word"] },
			},
		},
	],
	messages: studioMsgs,
});
console.log("Test C (ai-studio standard -> ai-studio/flex WITH reasoning_details KEPT):", {
	status: testC.status,
	provider: testC.data.provider,
	service_tier: testC.data.service_tier,
	cost: testC.data.usage?.cost,
	reply: testC.data.choices?.[0]?.message?.content,
	error: testC.data.error?.message?.slice(0, 200),
});

/*
 * Outcome (2026-12-08):
 * - Test A (vertex -> ai-studio/flex WITH reasoning_details): HTTP 400 Filter by Encrypted Payload Endpoint.
 * - Test B1 (vertex tool-call turn -> ai-studio/flex STRIPPED): HTTP 200 Google AI Studio, service_tier="flex", reply="DONE" ($0.00016875).
 * - Test B2 (vertex text-only turn -> ai-studio/flex STRIPPED): HTTP 200 Google AI Studio, service_tier="flex", reply="beta" ($0.0003285).
 * - Test C (ai-studio standard -> ai-studio/flex WITH reasoning_details KEPT): HTTP 200 Google AI Studio, service_tier="flex", reply="DONE" ($0.00024675).
 * - Conclusion:
 *   1) Stripping outbound `reasoning_details`/`reasoning_opaque` on `before_provider_request` (without touching
 *      the persisted $PI_SESSION_FILE JSONL) cleanly unblocks mid-session migration from Vertex to AI Studio flex
 *      even across tool-calling turns.
 *   2) `google-ai-studio` (standard) and `google-ai-studio/flex` share the same encrypted reasoning domain, so
 *      staying inside AI Studio allows seamless normal <-> slow <-> fast shifts with zero stripping.
 */
