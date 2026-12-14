# Discovery (read-only, sanitized)

IDs, hostnames and names of customers or applications have been replaced with placeholders. Aggregate figures describe the original sample dataset.

## Resolved Fabric resources
| Item | Name | ID |
|---|---|---|
| Workspace | **Observability_Demo** (see discrepancy) | <WORKSPACE_ID> |
| Capacity | (West US 3) | <CAPACITY_ID> |
| Eventhouse | eh_observability | <EVENTHOUSE_ID> |
| KQL database | eh_observability (ReadWrite) | <KQL_DATABASE_ID> |
| Query URI | https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com | |
| Ingestion URI | https://ingest-trd-your-eventhouse.z1.kusto.fabric.microsoft.com | |

The workspace contains only the Eventhouse and the KQL database. There is no Data Agent named `Observability Data Agent` and no Fabric App named `observability-agent-console` (no other items exist; the REST `apps` endpoint returns 404, so conflict detection relies on the item listing).

### Discrepancy (blocks the exact-match rule)
The prompt says workspace `Observability_demo`; the live workspace is `Observability_Demo` (capital D). Only one such workspace exists.

## Live schema — `sample_obs_data` (33 columns; the only table; zero stored functions)
transaction_id guid; span_id, parent_span_id, agent_request_id string; hierarchy_depth, span_order long; span_type string; event_time datetime; name string; result_code long; duration_ms long; success bool; dependency_type, target, error_type, exception_message string; input_tokens, output_tokens, total_tokens long; service, details, tree_view, app_name, client_name, use_case_name, agent_name, model_name string; report_date datetime; environment, gen_ai_operation_name, transaction_status, transaction_error_type, transaction_error_message string.
Retention: SoftDeletePeriod 36500d.

## Coverage (exact: `summarize by transaction_id | count`; `dcount` is approximate and must not be used for baselines)
- Rows 52,036; distinct transactions **7,556**.
- event_time 2026-11-20T00:42:48Z → 2026-11-30T23:59:56Z (UTC); report_date 2026-11-20 → 2026-11-30.
- Approximate daily transactions (dcount): 11-20 978, 11-21 33, 11-22 111, 11-23 984, 11-24 1171, 11-25 841, 11-26 1324, 11-27 832, 11-28 89, 11-29 149, 11-30 1046. Exact values to be recomputed in validation.

## Field findings
- **Missing values are the literal string `"null"`, not empty/NULL** (agent_name, model_name, gen_ai_operation_name, transaction_status, transaction_error_type, transaction_error_message, error_type). `isempty()` returned 0 for every column. Queries and agent instructions must treat `"null"` as absent.
- Single-valued dimensions: app_name=ExceptionTriage, client_name=Contoso Ltd, use_case_name=ExceptionTriageLogger, environment=Prod, span_type=dependency. Filters on them have no analytic value today.
- agent_name: 14 agents, populated only on `invoke_agent …` spans (47,971 rows are "null"). model_name: gpt-4.1 on 3,603 `chat.completions` rows only.
- dependency_type: HTTP 34,735; InProc 13,698; GenAI | openai 3,603.
- result_code: 200 (33,865), 0 (18,107), 401 (58), 502 (5), 500 (1).
- Agent calls (`invoke_agent*`): 4,065 spans across 2,913 transactions. LLM calls (`chat.completions`): 3,603.
- Tokens: numeric; total = input + output on every row; non-zero on 4,245 span rows, of which **3,511 are `chat.completions` spans (LLM calls: input 15,339,776 / output 1,172,911 / total 16,512,687) and 734 are `invoke_agent` spans (13,933,275 total tokens) that are a rollup of their LLM calls**. Summing all rows (30,445,962) double counts; token metrics use LLM spans only. (Corrected after the first reconciliation run.)
- duration_ms: numeric, no negatives; span p50 605, p95 43,736, p99 150,046, max 10,421,538 (heavy tail).
- Failures (exact, 7,556 transactions): technical (any span success=false) **776**; business (transaction_error_type=BusinessFailure) **88**; transaction_status=error **89**; 88 transactions are both. 1,232 failed spans; 64 spans with result codes other than 0/200.
- Transaction-level status/error fields are set only on 107 span rows (all depth 1) covering 89 transactions. The remaining 7,467 transactions carry no status, so status must be derived with a transaction-level aggregation.
- Business error types: BusinessFailure 106 rows / 88 txns; ConnectionError 1 row / 1 txn.

## Trace / DAG support
- hierarchy_depth 0–8; span_order 1–10,681; at most 754 spans in one transaction.
- Only 388 rows have depth 0, and no span has an empty/"null" parent. **48,646 of 52,036 spans reference a parent_span_id that is absent from the table**, so the table does not hold a complete parent-child tree. Render traces with hierarchy_depth + span_order (indented tree) and show explicit "missing parent" indicators; edges exist only where the parent is present (~3,390 spans).
- 39 span_id values repeat across transactions; the key is transaction_id + span_id (0 duplicates within a transaction).

## Permissions / prerequisites
- The caller is workspace Admin; read access to KQL verified by running read-only KQL. Tenant settings for Data Agents / Fabric Apps are **not yet verified** (not readable with the current token); confirm at creation time.

## Rayfin version-gate evidence (@microsoft/rayfin-guide 2.1.0: docs/cli/connectors/{index,add,category-b-function-bridge,search}.md)
- "`fabric-dataagent` authoring is held in this release, and the connector remains experimental"; `connector add --type fabric-dataagent` refuses; `types`/`search` omit it.
- No function-level Data Agent MCP pattern or `fabric-data-agent` skill appears in the installed docs. Generic functions docs document `ctx.Tokens.Fabric` + `fetch` for the Fabric REST API (functions/connections/add-fabric-resource.md).
- **Resolved after scaffolding:** the scaffold's project-managed skill `.agents/skills/fabric-data-agent` (+ `references/mcp-streamable-http.md`) explicitly documents the server-side Rayfin Function pattern (`AudienceType.Fabric`, `ctx.Tokens.Fabric`, MCP exchange). The app uses that documented pattern; no connector is hand-authored. See `architecture.md`.
- Eventhouse connector authoring is also held (not used, per decision).
- Installed after scaffold: `@microsoft/rayfin-cli` 2.1.0, `@microsoft/rayfin-functions` 2.1.0, `@microsoft/fabric-user-data-functions` ^2.1.0, rayfin-guide 2.1.0 (docs read from `node_modules/@microsoft/rayfin-guide/assets/docs`).
