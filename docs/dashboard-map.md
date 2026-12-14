# Dashboard map

The design reference `reference/Observavbility-screenshots.pptx` was **not available**, so views follow the prompt's embedded specification; pixel-level comparison against the slides is **pending**. Visual language: dark navy console, compact filters, KPI strip, dense trend charts, sortable tables, green/amber/red status colors, drill from a transaction row into the trace view.

## Views, contracts and visuals
| View (route) | Contracts used | Visuals |
|---|---|---|
| Executive `#/executive` | kpis, volumeDaily, tokensDaily, agents, appSummary | KPI strip (transactions, automation success, technical error rate, LLM tokens, agent calls, avg handling); volume line; token stacked bars; automation-success trend (derived from volumeDaily); transactions-by-agent bars; application summary table (application / client / use case / environment) |
| Transactions `#/transactions` | kpis, volumeDaily, agents, telemetryGaps, failureDetails | KPI strip (total transactions, agent calls, tokens, failed, technical failures, avg handling); volume + agent-calls line; agent status table; missing-telemetry indicators; recent failed transactions (row → trace) |
| Tokens `#/tokens` | kpis, tokensDaily, tokensByModel, tokenHeavy | input/output/total KPIs, avg tokens per transaction and per LLM call; token stacked bars; by-model bars + table; most token-heavy transactions (row → trace) |
| Failures `#/failures` | kpis, volumeDaily, failureTypes, failureDetails, appSummary | business/technical failure trend; category bars + table; failures by application/use case (sortable → worst first); failure details (row → trace) |
| Latency `#/latency` | kpis, latencyDaily, latencyOperations | P50/P95/P99 handling KPIs; daily percentile lines; slowest operations (P95, ≥ 20 calls) bars + table |
| Transaction Explorer `#/explorer` | transactions (paged) | search by id prefix, status filter, server-side pagination (25/page), sortable columns, row → trace |
| Trace / DAG `#/trace?tx=…` | trace (paged, 40 spans/page) | summary KPIs, deterministic cues, indented span tree (span_order/hierarchy_depth), call graph, failed-span highlight |
| Ask Observability (panel on every page, `ask=1`) | askObservability | same Data Agent; text answers only, never charted |

Global filters (URL-synced, deep-linkable): UTC from/to (inclusive end date → exclusive bound), agent (options from the live `agents` contract). Application, client, use case and environment each have a **single value** in the source, so they are shown in the application summary rather than as no-op filters.

## Metric definitions (live schema `sample_obs_data`)
| Metric | Definition |
|---|---|
| Transaction | one distinct `transaction_id`; belongs to the window of its first span `min(event_time)` |
| Agent call | span with `gen_ai_operation_name` starting `invoke_agent` |
| LLM call | span with `gen_ai_operation_name == "chat.completions"` |
| Business failure | transaction with `transaction_error_type == "BusinessFailure"` on any span |
| Technical failure | transaction with ≥ 1 span `success == false`; a *failed span* is a single such span |
| Failed transactions vs total failures | failed transactions count transactions (business ∪ technical shown separately); failed spans count spans |
| Automation success rate | `1 − business-failure transactions / total transactions` |
| Technical error rate | `technical-failure transactions / total transactions` |
| Handling time | `max(event_time + duration_ms) − min(event_time)` per transaction |
| Span latency, P50/P95/P99 | `duration_ms`, KQL `percentile()` |
| Tokens | input/output/total summed over **chat.completions spans only**; `invoke_agent` spans carry rollup values (labelled "rollup tokens*", never added) |
| Missing telemetry | LLM spans without tokens, agent spans without name, failed spans without exception message, transactions without an agent call |
| Trace ordering / parentage | order by `span_order`; indent by `hierarchy_depth`; edges only where `parent_span_id` exists in the table |

## Documented gaps
- ~93% of spans reference a `parent_span_id` that is not in the table, so the call graph is partial (parent-gap markers instead of invented parents).
- No client/application dimension to rank "top clients" or "active clients by application" (single client and application in data); the application summary table covers the available fields.
- Values are literal `"null"` strings in the source; handled in every query.
- Comparison text ("vs previous period") is not shown: no validated comparison period is computed.
- Pixel-level slide comparison pending (reference deck unavailable).
