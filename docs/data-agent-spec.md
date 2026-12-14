# Data Agent spec

| Field | Value |
|---|---|
| Name | Observability Data Agent |
| Item ID | <DATA_AGENT_ID> (type DataAgent, workspace Observability_Demo `<WORKSPACE_ID>`) |
| Source | KQL database `eh_observability` (`<KQL_DATABASE_ID>`), table `sample_obs_data` only (33 columns selected); no functions exist in the database |
| Published | yes (draft and published stages identical; published via definition update with `publish_info.json`) |
| MCP URL | `https://api.fabric.microsoft.com/v1/mcp/workspaces/<WORKSPACE_ID>/dataagents/<DATA_AGENT_ID>/agent` |
| MCP tool | `DataAgent_Observability_Data_Agent`, argument `userQuestion` (string), `readOnlyHint: true`, `taskSupport: optional` |
| Protocol | MCP streamable HTTP, protocol 2025-06-18; initialize → notifications/initialized (202) → tools/list → tools/call; JSON responses; `Mcp-Session-Id` not required |
| Auth | Fabric token for `https://api.fabric.microsoft.com`; never stored or logged |

## Description (published)
Read-only observability analytics agent for application, transaction, agent, token, failure, latency, and distributed-trace questions over the `sample_obs_data` table in the KQL database hosted by `eh_observability`. Use it for the Observability Fabric App dashboards and support-engineer investigation. It must not modify data or infer causes that are not directly supported by telemetry.

## Sources of truth in the repo (deployed by `scripts/deploy-data-agent.ps1`)
- `data-agent/agent-instructions.md`: Objective / Data sources / Key terminology / Response guidelines / Handling common topics (≈ 6.4 k chars).
- `data-agent/datasource-instructions.md`: table grain, null semantics (`"null"` strings), population by span type, single-valued columns, query patterns.
- Column descriptions for all 33 columns (in the deploy script).
- `data-agent/examples/*.kql` (16 hand-written families) and `data-agent/examples/contracts/*.kql` (27, generated from the app's KQL builders by `observability-agent-console/scripts/export-contract-examples.mjs`): **43 few-shot examples** in total, each validated against the live table by `scripts/validate-examples.ps1`.

## Example-question families (all validated against direct read-only KQL)
Totals + automation success; technical error rate; volume by day; tokens by day/model; top agents/applications; failure categories; P50/P95/P99; slowest operations (min sample); latest transactions; ordered trace; missing telemetry; strict-JSON chart contract (plus full-range totals, failure categories by type, token-heavy transactions, total tokens).

## Findings that changed the configuration
1. First answer overcounted transactions (7,571 vs exact 7,556) by grouping on `transaction_id` plus another column → explicit rule "transaction_id is the only grouping key for the rollup" + example.
2. Token totals: `invoke_agent` spans carry **rollup** tokens (13.9 M) in addition to the LLM spans' 16.5 M; summing everything double-counts. Definition changed to LLM spans only (instructions, column descriptions, examples, reconciliation truth).
3. Failure categories answered 11 instead of 88 business failures → explicit failure-category rule + example.
4. Dashboard-contract requests were re-written by the agent (empty arrays, inflated totals, unparseable JSON; 27/39 reconciled) → verbatim-execution rule + 27 contract few-shots + server-side Zod/consistency validation (see validation docs).

## Validation results
Raw natural-language validation runs are not included in this public copy because they contain environment-specific output; `scripts/reconcile.ps1` regenerates them. See `docs/validation-contracts.md` (every dashboard contract, direct KQL vs the app's server operation, three filter variants). Latency per call: ≈ 7–15 s for questions, ≈ 10–35 s for contracts, ≈ 60–75 s for 40-span trace pages (long JSON).
Known limitation: the agent is an LLM and is intermittently wrong or unavailable (observed ~1–3 % of natural-language answers, e.g. an occasional "I could not retrieve per-day counts"). The app never displays unvalidated/inconsistent answers; free-form chat (Ask Observability) is the one surface where an LLM answer is shown as text without a machine check.
