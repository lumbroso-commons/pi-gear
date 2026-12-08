#!/usr/bin/env python3
"""
Ephemeral diagnostic script (2026-12-08) — Prism 4 (Gemini 4 Neon)

Purpose: Stream published npm tarballs of pi.dev speed, telemetry, and provider
extensions directly into memory (no /tmp files) and extract their exact hook
registrations, wire payload mutations, header mutations, pi.events usage,
model-switching behavior, and config schemas for primary-source verification.

Used to ground:
  docs/research/prior-art/2026-12-08-pi-dev-speed-ecosystem-positioning-and-federation-strategy.md

Outcome (2026-12-08):
  Successfully audited 11 published npm tarballs in memory (plus confirmed live
  npm E404 unpublish of pi-model-speed at 2026-12-08T11:22:27Z). Caught 3 bonus
  packages (pi-service-tier, pi-flex-processing, pi-openai-codex-fast), verified
  wire bugs in sibling extensions (pi-service-tier Anthropic service_tier vs speed,
  Vertex dual-header omissions, @richardgill/pi-speed gpt-6.2 flex, pi-fast-lane
  retired Opus 4.8), confirmed pi-openai-codex-compat before_provider_request
  composability, and caught a resolveSurfaceId prefix bug in pi-gear itself
  (p.startsWith("openai-") matching openai-codex-fast / openai-codex-ultrafast).
"""

import io
import json
import re
import subprocess
import sys
import tarfile
import urllib.request

PACKAGES = [
    "pi-faster",
    "@richardgill/pi-speed",
    "pi-llm-speed",
    "pi-fast-lane",
    "pi-token-speed",
    "pi-flex-processing",
    "pi-service-tier",
    "pi-openai-codex-fast",
    "pi-wallaby-provider",
    "@zgltyq/pi-provider-kimi-code",
    "pi-openai-codex-compat",
]

PATTERNS = [
    r"pi\.on\([^)]+\)",
    r"pi\.events\.\w+\([^)]*\)",
    r"pi\.registerCommand\([^,]+",
    r"pi\.registerFlag\([^,]+",
    r"pi\.registerProvider\([^,]+",
    r"pi\.registerTool\([^,]+",
    r"pi\.setModel\(",
    r"setModel\(",
    r"before_provider_request",
    r"before_provider_headers",
    r"after_provider_response",
    r"provider_stream_event",
    r"service_tier",
    r"serviceTier",
    r"X-Vertex-AI",
    r"anthropic-beta",
    r"fast-mode-",
    r"setStatus\(",
    r"setFooter\(",
    r"setWidget\(",
]

def fetch_tarball(pkg: str):
    out = subprocess.check_output(
        ["npm", "view", pkg, "dist.tarball", "--json"],
        text=True,
        stderr=subprocess.DEVNULL,
    ).strip()
    url = json.loads(out)
    data = urllib.request.urlopen(url, timeout=20).read()
    return tarfile.open(fileobj=io.BytesIO(data), mode="r:gz")


def audit_package(pkg: str, dump_files: list[str] | None = None):
    tf = fetch_tarball(pkg)
    print(f"\n==================== {pkg} ====================")
    hits: dict[str, set[str]] = {p: set() for p in PATTERNS}
    for m in tf.getmembers():
        if not m.isfile():
            continue
        if not (m.name.endswith((".ts", ".js", ".mjs", ".json")) and "CHANGELOG" not in m.name):
            continue
        raw = tf.extractfile(m).read().decode("utf-8", errors="replace")
        if dump_files and any(m.name.endswith(df) for df in dump_files):
            print(f"\n--- FILE: {m.name} ({len(raw)} bytes) ---")
            print(raw[:12000])
            if len(raw) > 12000:
                print(f"... [truncated {len(raw)-12000} bytes]")
        for p in PATTERNS:
            for match in re.findall(p, raw):
                hits[p].add(f"{m.name}: {match}")
    if not dump_files:
        for p, found in hits.items():
            if found:
                sample = sorted(found)[:8]
                print(f"  [{p}] ({len(found)}): " + " | ".join(sample))


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--dump":
        pkg = sys.argv[2]
        files = sys.argv[3:]
        audit_package(pkg, files)
    else:
        targets = sys.argv[1:] or PACKAGES
        for p in targets:
            audit_package(p)
