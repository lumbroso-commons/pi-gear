# Diaeresis: Cutting AI Inference Endpoints at Their Natural Joints

**Date**: 2026-12-08  
**Authors**: Jérémie Lumbroso, Pinion 4 (Gemini 4 Hydrogen), Graphite 4 (Gemini 4 Carbon), Shipwright 5 (Claude Fable 5)  
**Topic**: How live dogfooding and ephemeral probes unmasked coercive provider bundling (ZDR, Safety Retention, `fp4`, `Contributor Tier`, and encrypted reasoning pins) — and why Platonic *diaeresis* became the core design principle of `pi-gear`

---

## The Discovery

During our first 24 hours dogfooding `pi-gear` across `consulate` (`google/gemini-4-carbon`) and `pi-gear` (`google/gemini-4-hydrogen`), a puzzle refused to go away: **`/slow` (`flex`, 50% off) slipped to `1×` (`default`) morning, noon, and night.** Zero `flex` turns ever landed in either session's JSONL.

Our first mental model blamed *evening capacity contention*. It took three layers of verification — **Direction of Fit** (`CONVENTIONS.md` / ephemeral probes), **Secondary Directive** doubts, and **cross-family peer audits** — to peel back what was actually happening:

1. **Layer 1 (`provider.only` + Ephemeral Probe `57b7d45`)**: Sending `service_tier: "flex"` with `allow_fallbacks: false` (`X5BWFDEX`) still billed `$1.50/$7.50` `default`. Pinning `provider.only: ["google-ai-studio/flex"]` immediately forced OpenRouter to reveal `HTTP 404`: **`zdr-violation-by-account`**. OpenRouter had been silently pruning `google-ai-studio/flex` at its privacy guardrail before tier routing even ran!
2. **Layer 2 (Primary-Source Terms & Privacy UI Audit)**: Even after selecting **"Allow Safety Retention"** under Google in OpenRouter's privacy settings, AI Studio stayed disabled — because **"Allow Safety Retention" is a sub-mode *inside* Google ZDR** that keeps only `google-vertex/global` enabled while disabling AI Studio! Meanwhile, Graphite 4's terms audit uncovered that Paid AI Studio does *not* train on prompts (it fails ZDR due to 55-day abuse retention), whereas Google's *separate* 50%-off **Contributor Tier** *does* train and uses human reviewers.
3. **Layer 3 (`parasail/fast` = `fp4` + Encrypted Reasoning Pin `d1c8f32`)**: Live `/endpoints` checks caught `parasail/fast` serving 4-bit `fp4` weights without putting `fp4` in its slug (`BAN FP4`). And once Google ZDR was finally turned off, `/slow strict` hit `HTTP 400 Filter by Encrypted Payload Endpoint` — because earlier turns on `google-vertex/global` had left encrypted `thinkingSignature` blobs in the transcript! An ephemeral 4-case probe (`d1c8f32`) proved that stripping outbound `reasoning_details` in-memory (while leaving `$PI_SESSION_FILE` untouched) unblocks migration, AND that `google-ai-studio` (`standard`) shares one encryption domain with `google-ai-studio/flex` (`$0.00008775` vs. `$0.0001755` — exact 50.00% off!).

## Why This Matters

Providers benefit financially and legally from collapsing unrelated dimensions into coercive binaries:
- *"Either turn on ZDR and silently lose 50%-off `flex`, or drop privacy."*
- *"Either accept silent `fp4` compression, or don't get `priority` speed."*
- *"Here is 50% off — look closely to see whether it's `Flex` (slower latency, no training) or `Contributor Tier` (human reviewers)."*

When cognitive overhead rises, humans tune out and fall into data or billing honeypots.

## Methodology at Work (Second, Fifth, & Sixth Directives)

- **Second Directive (Generative Doubts)**: Asking *"why did `flex` slip morning, noon, AND night?"* instead of shrugging off `"busy"` uncovered ZDR masking, Safety Retention UI nesting, and `Filter by Encrypted Payload Endpoint`.
- **Direction of Fit + Ephemeral Scripts**: Two 100-line scripts in `scripts/ephemeral/` (`57b7d45`, `d1c8f32`) settled every hypothesis in seconds for fractions of a cent.
- **Cross-Family Triangulation**: Gemini 4 Carbon (`Graphite 4`), Claude Fable 5 (`Shipwright 5`), the Model Council (`GPT-6.2 Sol`, `Claude Opus 5.5`, `Gemini Neon`), and Gemini 4 Hydrogen (`Pinion 4`) each caught failure modes invisible from one seat alone.

## Metacognitive Insight: Diaeresis as Engineering

In Plato's dialectic (*διαίρεσις*, *Sophist*, *Statesman*, *Phaedrus*), **diaeresis** is cutting reality cleanly along its natural joints (*κατ’ ἄρθρα ᾗ πέφυκεν*); in orthography, the diaeresis mark (`¨`, as in *naïve*) refuses to let two distinct sounds collapse into a single diphthong.

That single concept named what `pi-gear` actually builds: **software diaeresis over inference endpoints** — keeping **data policy** (`blockHumanReview`, *Safety Retention*, `ZDR`), **model fidelity** (no switching, no `fp4`), and **cost-vs-time gears** (`async`, `slow`, `normal`, `fast`) cleanly separated so human agency only has to decide what genuinely matters.
