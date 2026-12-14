# OUTAGE RUN (not a data-quality result): Fabric capacity was Inactive

Generated 2026-12-06T06:39:48.342Z by observability-agent-console/scripts/contracts-reconcile.mjs (repeat 2). Each row compares the contract KQL run directly with what the app's server operation returns (MCP call, Zod validation, cross-contract consistency checks). Integers must match exactly; percentiles within 1%; rates within 0.0006.

Outcomes: PASS = shown and identical; SAFE-FAIL = rejected/errored so nothing wrong is displayed; WRONG = displayed but different (must be 0).

Result: PASS 7, SAFE-FAIL 75, WRONG 0 of 82.

| Filters | Contract | Outcome | Details |
|---|---|---|---|
| full range #1 | kpis | PASS |  |
| full range #1 | volumeDaily | PASS |  |
| full range #1 | tokensDaily | PASS |  |
| full range #1 | tokensByModel | PASS |  |
| full range #1 | agents | PASS |  |
| full range #1 | failureTypes | PASS |  |
| full range #1 | failureDetails | PASS |  |
| full range #1 | latencyDaily | SAFE-FAIL | rejected: protocol |
| full range #1 | latencyOperations | SAFE-FAIL | rejected: protocol |
| full range #1 | tokenHeavy | SAFE-FAIL | rejected: protocol |
| full range #1 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| full range #1 | appSummary | SAFE-FAIL | rejected: protocol |
| full range #1 | transactions(page 1, status=business) | SAFE-FAIL | rejected: protocol |
| full range #1 | trace(first 40 spans) | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | kpis | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | volumeDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | tokensDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | tokensByModel | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | agents | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | failureTypes | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | failureDetails | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | latencyDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | latencyOperations | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | tokenHeavy | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | appSummary | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #1 | transactions(page 1, status=business) | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | kpis | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | volumeDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | tokensDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | tokensByModel | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | agents | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | failureTypes | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | failureDetails | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | latencyDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | latencyOperations | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | tokenHeavy | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | appSummary | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | transactions(page 1, status=business) | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #1 | trace(first 40 spans) | SAFE-FAIL | rejected: protocol |
| full range #2 | kpis | SAFE-FAIL | rejected: protocol |
| full range #2 | volumeDaily | SAFE-FAIL | rejected: protocol |
| full range #2 | tokensDaily | SAFE-FAIL | rejected: protocol |
| full range #2 | tokensByModel | SAFE-FAIL | rejected: protocol |
| full range #2 | agents | SAFE-FAIL | rejected: protocol |
| full range #2 | failureTypes | SAFE-FAIL | rejected: protocol |
| full range #2 | failureDetails | SAFE-FAIL | rejected: protocol |
| full range #2 | latencyDaily | SAFE-FAIL | rejected: protocol |
| full range #2 | latencyOperations | SAFE-FAIL | rejected: protocol |
| full range #2 | tokenHeavy | SAFE-FAIL | rejected: protocol |
| full range #2 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| full range #2 | appSummary | SAFE-FAIL | rejected: protocol |
| full range #2 | transactions(page 1, status=business) | SAFE-FAIL | rejected: protocol |
| full range #2 | trace(first 40 spans) | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | kpis | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | volumeDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | tokensDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | tokensByModel | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | agents | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | failureTypes | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | failureDetails | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | latencyDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | latencyOperations | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | tokenHeavy | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | appSummary | SAFE-FAIL | rejected: protocol |
| 2026-11-24..27 + agent "Review Agent" #2 | transactions(page 1, status=business) | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | kpis | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | volumeDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | tokensDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | tokensByModel | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | agents | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | failureTypes | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | failureDetails | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | latencyDaily | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | latencyOperations | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | tokenHeavy | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | telemetryGaps | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | appSummary | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | transactions(page 1, status=business) | SAFE-FAIL | rejected: protocol |
| 2026-11-25..26 (single day) #2 | trace(first 40 spans) | SAFE-FAIL | rejected: protocol |