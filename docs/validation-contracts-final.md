# Contract reconciliation: direct KQL vs app server operations

Generated 2026-12-07T05:25:06.762Z by observability-agent-console/scripts/contracts-reconcile.mjs (repeat 2). Each row compares the contract KQL run directly with what the app's server operation returns (MCP call, Zod validation, cross-contract consistency checks). Integers must match exactly; percentiles within 1%; rates within 0.0006.

Outcomes: PASS = shown and identical; SAFE-FAIL = rejected/errored so nothing wrong is displayed; WRONG = displayed but different (must be 0).

Result: PASS 81, SAFE-FAIL 1, WRONG 0 of 82.

| Filters | Contract | Outcome | Details |
|---|---|---|---|
| full range #1 | kpis | PASS |  |
| full range #1 | volumeDaily | PASS |  |
| full range #1 | tokensDaily | PASS |  |
| full range #1 | tokensByModel | PASS |  |
| full range #1 | agents | PASS |  |
| full range #1 | failureTypes | PASS |  |
| full range #1 | failureDetails | PASS |  |
| full range #1 | latencyDaily | PASS |  |
| full range #1 | latencyOperations | PASS |  |
| full range #1 | tokenHeavy | PASS |  |
| full range #1 | telemetryGaps | PASS |  |
| full range #1 | appSummary | PASS |  |
| full range #1 | transactions(page 1, status=business) | PASS |  |
| full range #1 | trace(first 40 spans) | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | kpis | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | volumeDaily | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | tokensDaily | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | tokensByModel | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | agents | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | failureTypes | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | failureDetails | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | latencyDaily | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | latencyOperations | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | tokenHeavy | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | appSummary | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #1 | transactions(page 1, status=business) | PASS |  |
| 2026-11-25..26 (single day) #1 | kpis | PASS |  |
| 2026-11-25..26 (single day) #1 | volumeDaily | PASS |  |
| 2026-11-25..26 (single day) #1 | tokensDaily | PASS |  |
| 2026-11-25..26 (single day) #1 | tokensByModel | PASS |  |
| 2026-11-25..26 (single day) #1 | agents | PASS |  |
| 2026-11-25..26 (single day) #1 | failureTypes | PASS |  |
| 2026-11-25..26 (single day) #1 | failureDetails | PASS |  |
| 2026-11-25..26 (single day) #1 | latencyDaily | PASS |  |
| 2026-11-25..26 (single day) #1 | latencyOperations | PASS |  |
| 2026-11-25..26 (single day) #1 | tokenHeavy | PASS |  |
| 2026-11-25..26 (single day) #1 | telemetryGaps | PASS |  |
| 2026-11-25..26 (single day) #1 | appSummary | PASS |  |
| 2026-11-25..26 (single day) #1 | transactions(page 1, status=business) | PASS |  |
| 2026-11-25..26 (single day) #1 | trace(first 40 spans) | PASS |  |
| full range #2 | kpis | PASS |  |
| full range #2 | volumeDaily | PASS |  |
| full range #2 | tokensDaily | PASS |  |
| full range #2 | tokensByModel | PASS |  |
| full range #2 | agents | PASS |  |
| full range #2 | failureTypes | PASS |  |
| full range #2 | failureDetails | PASS |  |
| full range #2 | latencyDaily | PASS |  |
| full range #2 | latencyOperations | PASS |  |
| full range #2 | tokenHeavy | PASS |  |
| full range #2 | telemetryGaps | PASS |  |
| full range #2 | appSummary | PASS |  |
| full range #2 | transactions(page 1, status=business) | PASS |  |
| full range #2 | trace(first 40 spans) | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | kpis | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | volumeDaily | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | tokensDaily | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | tokensByModel | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | agents | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | failureTypes | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | failureDetails | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | latencyDaily | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | latencyOperations | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | tokenHeavy | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | telemetryGaps | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | appSummary | PASS |  |
| 2026-11-24..27 + agent "Review Agent" #2 | transactions(page 1, status=business) | PASS |  |
| 2026-11-25..26 (single day) #2 | kpis | PASS |  |
| 2026-11-25..26 (single day) #2 | volumeDaily | PASS |  |
| 2026-11-25..26 (single day) #2 | tokensDaily | PASS |  |
| 2026-11-25..26 (single day) #2 | tokensByModel | PASS |  |
| 2026-11-25..26 (single day) #2 | agents | PASS |  |
| 2026-11-25..26 (single day) #2 | failureTypes | PASS |  |
| 2026-11-25..26 (single day) #2 | failureDetails | PASS |  |
| 2026-11-25..26 (single day) #2 | latencyDaily | PASS |  |
| 2026-11-25..26 (single day) #2 | latencyOperations | PASS |  |
| 2026-11-25..26 (single day) #2 | tokenHeavy | PASS |  |
| 2026-11-25..26 (single day) #2 | telemetryGaps | PASS |  |
| 2026-11-25..26 (single day) #2 | appSummary | PASS |  |
| 2026-11-25..26 (single day) #2 | transactions(page 1, status=business) | PASS |  |
| 2026-11-25..26 (single day) #2 | trace(first 40 spans) | PASS |  |