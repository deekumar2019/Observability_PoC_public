# EventDashboard

Fabric app (Rayfin, React + TypeScript) with two dashboards backed by an Eventhouse (KQL database):

- **Executive Overview** (`#/`): the **Event Dashboard** layout.
- **Support Engineer Console** (`#/support/...`): Transactions, Tokens, Latency, Failures, Explorer and Deep Dive, with nine global filters.

```
Browser (React, Fabric SSO)  ->  Rayfin function (TypeScript, packages/functions)  ->  Eventhouse (KQL)
                 local dev:  ->  Python service (service/, azure-kusto-data)         ->  Eventhouse (KQL)
```

- **Deployed path**: Rayfin functions (`getDashboard`, `getFilterOptions`, `getSupportFilterOptions`, `getSupportOverview`, `getSupportTransactions`, `getSupportTrace`) query the Eventhouse with the app identity's token (server-side only). The Eventhouse accepts the token of Rayfin's built-in `Sql` audience (`https://database.windows.net`); a custom Kusto audience is rejected by the platform (`GenericConnectionCustomAudienceRequiresItemIdentity`).
- **Python SDK service** (`service/`): the same contracts using `azure-kusto-data` (Azure CLI sign-in, tokens in memory only). It is the local development backend and the reference implementation: `scripts/parity.mjs` and `scripts/parity-support.mjs` check that the TypeScript path returns **identical** results on the live Eventhouse.
- The Support Console KQL has one source, `service/app/support_queries.py`. `scripts/gen_support_kql.py` renders it into `packages/functions/src/support_kql.generated.ts` (a Python test fails if the file is stale).
- Fabric Apps host TypeScript functions only, which is why the deployed app does not run the Python service.

## Data source
Defaults to `eh_observability` / `sample_obs_data` (workspace `Observability_Demo`). Point at the full table with server-side settings (no code change): `EVENTHOUSE_QUERY_URI`, `EVENTHOUSE_DATABASE`, `EVENTHOUSE_TABLE`. The table needs these columns: `transaction_id, event_time, environment, client_name, app_name, use_case_name, agent_name, gen_ai_operation_name, transaction_error_type, input_tokens, output_tokens, total_tokens`.

## Definitions
| Tile / chart | Definition |
|---|---|
| Transaction | distinct `transaction_id`, assigned to the window of its first span |
| Automation success rate | `1 - business-failure transactions / transactions` (`transaction_error_type == "BusinessFailure"`) |
| Tokens | summed over LLM-call spans (`chat.completions`) only; `invoke_agent` spans carry rollup values that would double count |
| Token output ratio | `output tokens / total tokens` |
| Total / Active / Inactive / New (applications, agents, clients, use cases) | Total = distinct values in the filtered scope; Active = has events in the window; Inactive = Total - Active; New = first seen inside the window. Agents are `invoke_agent` span names |
| Date range | "Last N days" = N days ending today (UTC), exclusive upper bound; custom end date is inclusive |
| Filters | Date Range, Environment, Client, Application (All = no filter); sent as typed KQL parameters, never concatenated |

## Support Engineer Console
Reference images are in `docs/reference/support-engineer/` (git-ignored: they contain customer names). Tabs: **Transactions, Tokens, Latency, Failures** (KPI strip with change vs the previous period, View By, chart, details table, highlights sidebar), **Explorer** (server-side search, status filter, sort, paging; selecting a details row opens the Explorer filtered to that entity) and **Deep Dive** (summary, anomaly checks, span tree with raw JSON).

Filters: Environment, App, Client, Use Case, Agent, Model, Failure Type, Exclude Weekends, Time Range (UTC). Relative ranges end at the latest data in the table (so the console is not empty when the data is older than today); the previous period is the same length immediately before.

| Item | Definition |
|---|---|
| Failed transaction | `transaction_status == "error"` on any span; failure type = `transaction_error_type` (note: this is the Executive Overview's "business failure" plus other error types) |
| Handling time (AHT) | `max(event_time + duration_ms) - min(event_time)` per transaction; P95 uses KQL `percentile()` (approximate, can differ in the last digits between a group and the overall figure) |
| Agent calls | `invoke_agent` spans with an agent name |
| Agent / Model views and filters | LLM spans carry no agent name, so a transaction counts toward **every** agent / model that took part in it; agent and model rows can add up to more than the total |
| Peak P95 | highest per-bucket P95 in the period (bucket: 5 min up to 6 h, hourly up to 14 days, daily beyond) |
| Est. cost | **estimate** from assumed list prices (`PRICE_INPUT_PER_MILLION`=2.0, `PRICE_OUTPUT_PER_MILLION`=8.0 USD per 1M tokens; not billing data), computed from the overall token totals |
| Failure trend (↑ ↓ →) | failures in the second half of the period vs the first half |
| Anomaly checks | Latency, Tokens and Loop/Repeat compare the transaction with the P95 of the same application's previous 28 days in this table (needs 20+ transactions); Path has no baseline because the data carries no expected flow |
| App Unique ID | `agent_request_id` (the non-null value of the transaction); only part of the transactions carry one, the others show "–" |
| Span error type / message | the span's own `error_type` / `exception_message`, otherwise `transaction_error_type` / `transaction_error_message` on a failed span (this is where the detail lives in this data) |
| Raw JSON (Span Trace) | collapsible, colored tree of the span's **stored columns**. The table does not hold the original telemetry `Properties` (custom dimensions such as `UsesLLM`), so those cannot be shown |

Not built because the data cannot support it or it was not in the reference images: **Missing Telemetry** panel, **Agent Drift** columns, **AI Insights** and **DAG View** tabs.

## Run locally
```
cd service
python -m venv .venv ; .venv\Scripts\python -m pip install --upgrade pip
.venv\Scripts\python -m pip install -r requirements.txt
az login                                  # signed-in Azure CLI session; nothing is stored by this project
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
# in another terminal, repo root of EventDashboard:
set VITE_BACKEND=python && npm run dev:frontend
```
Tests: `service\.venv\Scripts\python -m pytest -q` (Python), `npm test` (frontend), `npm run -w @rayfin-app/functions test` (functions), `node scripts/parity.mjs` and `node scripts/parity-support.mjs` (TS vs Python on the live Eventhouse; run `npm run build -w packages/functions` first), `service\.venv\Scripts\python scripts\gen_support_kql.py` (regenerate the TypeScript queries after editing `support_queries.py`).

## Credentials
None are stored. Local runs use your Azure CLI session; the deployed app uses the app identity (the item owner) through Rayfin's `ctx.Tokens.Sql`. The app owner needs read access to the KQL database.
