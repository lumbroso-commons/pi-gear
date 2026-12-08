<!-- Target: https://github.com/championswimmer/pi-faster/issues/new (Day 1 — 100% PURE TECHNICAL NOTE: zero mention of pi-gear or RFC-0001) -->
<!-- Title: Vertex AI `vertex-header` rule note: PayGo-only projects without Provisioned Throughput -->

Hi Arnav — thanks for `pi-faster`! The declarative `fast-config.json` design and the 10-minute cooldown on `402`/`403`/`429`/`529` are really clean.

Quick field note on the `vertex-header` rule in `fast-config.json`:

```json
{
  "id": "vertex-header",
  "description": "Vertex Priority PayGo via header. Deliberately no X-Vertex-AI-LLM-Request-Type: shared, so Provisioned Throughput is used first.",
  "inject": [
    {
      "op": "setHeader",
      "path": "config.httpOptions.headers",
      "name": "X-Vertex-AI-LLM-Shared-Request-Type",
      "value": "priority"
    }
  ]
}
```

I really appreciated that comment explaining the deliberate trade-off to let Provisioned Throughput take precedence when present. One gotcha we ran into against Google's current Vertex AI Priority PayGo docs: for GCP projects **without** Provisioned Throughput reservations, Vertex PayGo Priority requires **both** headers:

- `X-Vertex-AI-LLM-Request-Type: shared`
- `X-Vertex-AI-LLM-Shared-Request-Type: priority`

On PayGo-only projects, sending only `X-Vertex-AI-LLM-Shared-Request-Type: priority` without `X-Vertex-AI-LLM-Request-Type: shared` can fall back to standard on-demand (`usageMetadata.trafficType: "ON_DEMAND"` instead of `"ON_DEMAND_PRIORITY"`).

Since `fast-config.json` is already user-editable, even a 1-line note in the README (or a commented optional `setHeader` entry for PayGo-only users) could save Vertex PayGo users a subtle silent fallback!
