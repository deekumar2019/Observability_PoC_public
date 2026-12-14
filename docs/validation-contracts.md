# Contract reconciliation: direct KQL vs app server operations

Each row compares the contract KQL run **directly** against `eh_observability.sample_obs_data` with what the app's real server operation returns (`refreshDashboardSnapshotsOp` / `getTransactionsOp` / `getTraceOp`: MCP call to the published Data Agent, Zod validation, cross-contract consistency checks). Integers must match exactly; percentiles within 1 %; rates within 0.0006.
Outcomes: **PASS** = shown and identical; **SAFE-FAIL** = rejected/errored so nothing wrong is displayed; **WRONG** = displayed but different (must be 0).
Harness: `observability-agent-console/scripts/contracts-reconcile.mjs`.

## History (honest record)
| Run | Agent / app state | Result |
|---|---|---|
| 1 | Agent asked to "run exactly this KQL" with no few-shots; app had Zod validation only | **27 / 39 PASS** (failures: empty arrays, inflated totals e.g. 665 M tokens from a join explosion, unparseable JSON) |
| 2 | + verbatim-execution rule, 43 few-shots (27 generated from the app's KQL), server-side consistency layer | **40 PASS, 0 SAFE-FAIL, 1 WRONG of 41** (table below) |
| fix | After run 2 the one WRONG (`failureTypes` showed 100 vs 82 for the top category) was closed by a new consistency rule (BusinessFailure rows must not exceed the business-failure KPI, and must cover it when the list is not truncated); unit-tested in `operations.spec.ts` | not yet re-run live |
| 3 | Re-run of the final code, 2 repeats, interrupted by a capacity outage (`validation-contracts-outage-run.md`: 7 PASS, 75 SAFE-FAIL, 0 WRONG; not a data-quality result) | superseded by run 4 |
| 4 | **Final code, capacity Active, 2 repeats** (`validation-contracts-final.md`) | **81 PASS, 1 SAFE-FAIL, 0 WRONG of 82.** The single safe-fail was a transient `protocol` error on `telemetryGaps` (agent-scoped variant, repeat 1); nothing wrong was displayed. The earlier `failureTypes` discrepancy no longer occurs |

## Run 2 detail (40 PASS / 1 WRONG of 41)
Filter variants: (A) full range 2026-11-20..2026-12-01; (B) 2026-11-24..27 scoped to agent "Review Agent"; (C) single day 2026-11-25..26. Each variant covers the 12 contracts + a transactions page (status=business); A and C also cover a 40-span trace page.

| Variant | Contract | Outcome | Details |
|---|---|---|---|
| A | kpis, volumeDaily, tokensDaily, tokensByModel, agents | PASS | |
| A | **failureTypes** | **WRONG** | `data[0].failedTransactions: direct=82 app=100` (closed afterwards by the new consistency rule) |
| A | failureDetails, latencyDaily, latencyOperations, tokenHeavy, telemetryGaps, appSummary | PASS | |
| A | transactions(page 1, status=business), trace(first 40 spans) | PASS | |
| B | all 12 contracts + transactions(page 1, status=business) | PASS (13/13) | agent-scoped transaction sets reconcile exactly |
| C | all 12 contracts + transactions + trace | PASS (14/14) | |
