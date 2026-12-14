---
mode: agent
description: "Create a Fabric Data Agent over eh_observability/sample_obs_data, then build a fresh Rayfin Fabric App in Observability_demo that reproduces the observability dashboards."
---

# Build a fresh Observability Fabric App through a Fabric Data Agent

Work as the implementation agent. Perform the discovery, coding, testing, and documented deployment preparation yourself. Do not merely print generic instructions.

## Confirmed scope

Use these values exactly and preserve case:

- Fabric workspace: `Observability_demo`
- Existing Eventhouse: `eh_observability`
- Existing table: `sample_obs_data`
- New Fabric Data Agent default name: `Observability Data Agent`
- New Fabric App default name: `observability-agent-console`
- App framework: Microsoft Fabric Apps / Rayfin
- App frontend: React + TypeScript
- Data path: **Fabric App -> server-side Rayfin Function -> published Fabric Data Agent MCP endpoint -> KQL database in `eh_observability` -> `sample_obs_data`**
- Design reference, when available locally: `Observavbility-screenshots.pptx`
- Optional source-reference file, when available locally: `o11y-sample-data.csv`

## Non-negotiable decisions

1. Native Eventhouse/KQL connectors are not the application data path for this build. Do not revisit native Eventhouse connectivity and do not substitute a Lakehouse, Warehouse, semantic model, Real-Time Dashboard, or copied table.
2. A Fabric Data Agent grounded on the KQL database that contains `sample_obs_data` is the only approved bridge between the app and Eventhouse data.
3. Start from a new, empty local project. Do not inspect, import, copy, or reuse previous app source, configuration, prompts, deployment metadata, `.env` files, Git history, generated dashboards, or hard-coded KPI results.
4. Existing Fabric resources are source resources, not permission to modify them. Do not alter `eh_observability`, its KQL database, `sample_obs_data`, schema, retention, policies, ingestion, functions, or rows.
5. Treat the live `sample_obs_data` table as authoritative. The PowerPoint is the design reference. The CSV is only a schema/data-shape aid and must never be re-ingested.
6. Never invent a table, column, measure, KPI, relationship, query result, item ID, endpoint, permission, or supported Rayfin API.
7. Keep every Fabric token, MCP bearer token, item ID that is considered sensitive, and connection value server-side. Never expose a Fabric token to browser code, logs, screenshots, or Git.
8. Do not create, update, publish, share, or deploy a Fabric item until the user approves the corresponding mutation checkpoint described below.
9. Do not deploy the Fabric App until the final deployment checkpoint is approved.
10. If the installed Rayfin version or its version-matched skills explicitly hold or prohibit Data Agent authoring, do not bypass that hold with hand-written connector configuration. Follow the version gate below.

## Required working files

Create and maintain:

- `docs/discovery.md` — verified workspace/item IDs, source KQL database, live schema, row/time coverage, installed versions, and permission findings.
- `docs/architecture.md` — final component diagram, identity flow, MCP flow, caching approach, and version-gate decision.
- `docs/dashboard-map.md` — slide-to-page mapping, visual inventory, available fields, KPI definitions, and documented gaps.
- `docs/data-agent-spec.md` — agent name, description, selected schema, instructions, data-source instructions, example questions/KQL, validation results, item ID, and MCP URL after publication.
- `docs/build-log.md` — timestamped commands and outcomes, excluding secrets, tokens, prompt/answer payloads, and sensitive exception bodies.
- `docs/validation.md` — test evidence, KPI reconciliation, query contracts, performance, accessibility, and unresolved issues.
- `docs/deployment-plan.md` — dry-run output, minimum permissions, rollback steps, and exact resources to be created or changed.

Use UTC for machine timestamps and state the display timezone used in the UI.

# PHASE 0 — Clean-room check and current skills

## 0.1 Verify the folder is clean

Before installing or scaffolding anything:

- List the current directory.
- If app source, `rayfin.yml`, deployment metadata, an existing `.git` history, or prior project files are present, stop and ask for a new empty folder.
- A folder containing only this prompt and optional files under `reference/` is acceptable.
- Initialize a new Git repository only after the clean-room check.
- Add `.env*`, credentials, tokens, generated identity files, build output, and local state to `.gitignore` before any authentication step.

## 0.2 Install/update Microsoft Fabric skills

Use the current official installation path; do not rely on remembered commands.

For GitHub Copilot CLI, prefer the official marketplace flow:

```text
/plugin marketplace add microsoft/skills-for-fabric
/plugin install fabric-skills@fabric-collection
/plugin marketplace add microsoft/rayfin
/plugin install rayfin@rayfin-skills
```

If this host uses APM instead, install/update `microsoft/skills-for-fabric` for the Copilot target and record the exact command and resolved versions. Do not use the retired `fabric-authoring`, `fabric-consumption`, or `fabric-operations` bundles.

After scaffolding, preserve and read the CLI-managed project skills and MCP configuration. At minimum, read the current, version-matched guidance for:

- Rayfin core workflow and CLI
- Rayfin functions
- Rayfin authentication and Fabric audience tokens
- Rayfin connectors
- Fabric Data Agent integration
- Fabric workspace/item discovery
- Eventhouse/KQL read-only inspection
- Fabric Data Agent creation/configuration/publishing

Read installed package documentation from `node_modules` using each package's `rayfinDocs` metadata or `rayfin docs` commands. Installed version-matched docs override examples in this prompt when APIs or commands differ. Record every relevant version and document path in `docs/discovery.md`.

## 0.3 Authenticate read-only first

- Verify Node.js LTS, npm, Python 3.10+, Git, Azure CLI, and the Rayfin CLI.
- Authenticate to the correct tenant.
- Prove a Fabric token can be acquired for `https://api.fabric.microsoft.com` without printing the token.
- Start required Fabric MCP servers only from the installed official configuration.
- Perform no mutation in this phase.

# PHASE 1 — Read-only Fabric discovery

Perform a complete read-only discovery and write the results to `docs/discovery.md`.

1. Resolve the workspace ID for the exact workspace name `Observability_demo`.
2. Resolve the Eventhouse item ID for the exact item name `eh_observability`.
3. Enumerate the KQL database items associated with that Eventhouse.
4. Find the single KQL database that actually contains `sample_obs_data` by querying metadata. Do not guess its name.
5. Resolve and record that KQL database's Fabric artifact ID, query URI, and ingestion URI if visible. Do not store tokens.
6. Inspect the live table schema and column types.
7. Run bounded, read-only KQL to establish:
   - row count;
   - distinct transaction count if a transaction field exists;
   - minimum and maximum event timestamps;
   - null/empty rates for key fields;
   - distinct values and cardinality for application, client, use case, agent, model, environment, status, dependency type, and error fields when present;
   - whether span hierarchy fields support a trace/DAG;
   - whether token and duration fields are numeric and usable;
   - which existing KQL functions, if any, are safe and relevant.
8. List Data Agents in the workspace. If an item named `Observability Data Agent` already exists, inspect it read-only and report whether it is already grounded on the correct KQL database/table. Do not reuse or modify it without approval.
9. List Fabric Apps in the workspace and detect a naming conflict with `observability-agent-console`.
10. Verify current user permissions and the capacity/tenant prerequisites needed for Data Agents and Fabric Apps.

The optional CSV header is expected to resemble the following, but live KQL schema wins:

`transaction_id, span_id, parent_span_id, agent_request_id, hierarchy_depth, span_order, span_type, event_time, name, result_code, duration_ms, success, dependency_type, target, error_type, exception_message, input_tokens, output_tokens, total_tokens, service, details, tree_view, app_name, client_name, use_case_name, agent_name, model_name, report_date, environment, gen_ai_operation_name, transaction_status, transaction_error_type, transaction_error_message`

Do not continue if multiple KQL databases contain a table with that name, if the workspace/item names do not match exactly, or if source permissions are insufficient. Present the ambiguity or blocker with evidence.

# PHASE 2 — Inspect the dashboard design and define metrics

If `reference/Observavbility-screenshots.pptx` or another user-provided path exists, inspect every slide and use it as the visual authority. If the file is unavailable, use the embedded specification below and log that pixel-level comparison is pending.

Build these app views:

1. **Executive** — application onboarding snapshot with KPI cards, transaction-volume trend, token-consumption trend, automation-success trend, transactions by application/agent, top clients, active clients by application, and an application summary.
2. **Transactions** — support snapshot with total transactions, agent calls, total tokens, total failures, average handling time, transaction details, agent status, and missing-telemetry indicators.
3. **Tokens** — token consumption over time, input/output split, token usage by app/model, average tokens per transaction/call, and the most token-heavy transactions.
4. **Failures** — failure trends, failure category/type distribution, worst use case/application, and failure details.
5. **Latency** — handling-time and span-latency trends, P50/P95/P99, latency by dependency/operation, and slowest operations.
6. **Transaction Explorer** — searchable/sortable transaction table with date, app, client, use case, agent calls, model, status, tokens, duration, and error-span count.
7. **Trace / DAG** — selected transaction summary, ordered indented span tree, parent/child call graph, path, token, latency, repeat/loop, and failure/anomaly cues.
8. **Ask Observability** — a collapsible natural-language panel on every page, backed by the same Data Agent.

Match the reference's overall interaction model: dark navy operations-console theme, compact global filters, KPI strip, dense trend charts, sortable detail tables, status colors, and drill from a transaction row into the trace/DAG view. Make the app responsive and keyboard accessible; do not sacrifice readability to imitate screenshot artifacts.

## Metric-definition rules

Derive definitions from the live schema and document them before implementation. At minimum define:

- transaction grain;
- agent call and LLM call;
- business failure;
- technical failure;
- total failure count versus failed-transaction count;
- automation success rate;
- technical error rate;
- handling time;
- span latency and P50/P95/P99;
- input/output/total tokens;
- missing telemetry;
- trace ordering and parent-child relationships.

When the live schema supports the reference definitions, use these starting semantics:

- Transaction: one distinct `transaction_id`.
- Business failure: transaction-level status/error fields indicate failure.
- Technical failure: one or more spans have `success == false` or a non-success result code, distinguished from business failure.
- Automation success rate: `1 - business-failure transactions / total transactions`.
- Technical error rate: `transactions with at least one failed technical span / total transactions`.
- Handling time: last span end minus first span start within a transaction, or the best supported transaction-duration equivalent.
- Agent call: an `invoke_agent`-type span, if that classification exists.
- LLM call: a GenAI/chat-completion span, if that classification exists.

Do not hard-code sample KPI values. Compute a baseline from the live table for its actual time range, save the queries and results to `docs/validation.md`, and later require the Data Agent and app to reproduce that baseline.

# CHECKPOINT A — Architecture and mutation approval

Before creating or changing any Fabric item, present:

- exact workspace, Eventhouse, KQL database, table, and resolved IDs;
- live schema and time coverage;
- existing Data Agent/App conflicts;
- source non-modification confirmation;
- proposed Data Agent name and selected schema;
- proposed app name;
- current Rayfin/Data Agent version-gate result;
- required permissions and tenant/capacity settings;
- a list of every Fabric mutation planned.

Wait for explicit approval before Phase 3.

# PHASE 3 — Create and configure the Fabric Data Agent

After approval, create the Data Agent with the current supported Fabric Data Agent SDK or the official Fabric portal/API workflow documented by the installed skills. Prefer the SDK for repeatability when supported. Pin the resolved SDK version in project requirements or a lockfile and note that the SDK is preview if it remains preview.

## 3.1 Identity and item handling

- If no item named `Observability Data Agent` exists, create it in `Observability_demo`.
- If the name exists, do not overwrite it. Either reuse the verified compatible item after approval or create an approved alternate name.
- Add the KQL database artifact discovered in Phase 1 as the Data Agent source. A Data Agent attaches to the KQL database artifact, not to the Eventhouse name or table name alone.
- Select only `sample_obs_data` and existing approved read-only KQL functions that materially improve the use cases. Do not select unrelated tables/functions.
- Grant no write permission to the source.

## 3.2 Data Agent description

Use a specific published description similar to:

> Read-only observability analytics agent for application, transaction, agent, token, failure, latency, and distributed-trace questions over the `sample_obs_data` table in the KQL database hosted by `eh_observability`. Use it for the Observability Fabric App dashboards and support-engineer investigation. It must not modify data or infer causes that are not directly supported by telemetry.

## 3.3 Agent instructions

Create detailed agent-level instructions using the official Objective / Data sources / Key terminology / Response guidelines / Handling common topics structure. Include these rules:

- Use only the approved KQL database, `sample_obs_data`, and selected read-only functions.
- Always state the effective UTC time range and applied filters.
- Use exact live column names and valid KQL.
- Never fabricate missing dimensions or infer causal root cause from correlation.
- Distinguish business failures, technical failures, failed spans, and failed transactions.
- Use transaction-level aggregation before calculating transaction rates.
- Avoid double counting span-grain token/transaction fields.
- For agent filtering, determine whether the agent field exists only on agent spans; if so, scope transactions by the set of transaction IDs that invoked the selected agent.
- For trace questions, order spans by supported timestamp/order fields and preserve parent-child relationships.
- For dashboard-contract questions, return only the requested bounded JSON object/array with exact keys, primitive values, and ISO-8601 UTC timestamps. No Markdown table and no extra prose.
- For free-form chat questions, give a short answer, the supporting values, applied filters, and the generated KQL when the product can safely expose it.

## 3.4 Data-source instructions

Document the table grain, every selected field, types, null semantics, valid status values, relationships, business definitions, and query patterns discovered earlier. Include warnings about fields that are populated only for certain span types.

## 3.5 Example queries

Create and validate at least these example-question families with real KQL generated from the live schema:

1. Total transactions and automation success rate for a specified time range.
2. Technical error rate and failed-transaction count.
3. Transaction volume by hour/day.
4. Input, output, and total tokens by day and model.
5. Top applications, clients, use cases, and agents by transaction/token volume.
6. Failure categories and top failure reasons.
7. P50/P95/P99 handling time and span latency.
8. Slowest operations with minimum sample-size protection.
9. Latest bounded transaction list with status, tokens, duration, and error spans.
10. Ordered trace for one transaction ID.
11. Missing-telemetry checks.
12. A bounded chart-contract query that returns exact JSON keys.

Validate each example against direct read-only KQL. Reject examples that do not match direct KQL results.

## 3.6 Publish and validate

- Publish the Data Agent.
- Open its Model Context Protocol settings and capture the server URL and advertised tool name without capturing a token.
- The expected URL shape is `https://api.fabric.microsoft.com/v1/mcp/workspaces/{WorkspaceId}/dataagents/{DataAgentId}/agent`; use the actual published value.
- Validate the MCP flow with `initialize`, `notifications/initialized`, `tools/list`, and `tools/call`; do not treat the endpoint as a generic REST API.
- Acquire the Fabric token for `https://api.fabric.microsoft.com/.default` using the supported identity flow.
- Test the 12 example families, including one long-running request if practical.
- Record accuracy, latency, malformed-output rate, and direct-KQL reconciliation in `docs/data-agent-spec.md` and `docs/validation.md`.

Do not proceed to the app if the Data Agent cannot reliably answer the dashboard contracts from the live table. Fix schema selection, descriptions, instructions, and examples; never hard-code results to hide a reliability problem.

# PHASE 4 — Rayfin version gate and fresh app scaffold

## 4.1 Determine the supported Data Agent integration path

After installing the latest Rayfin package/plugin, read its generated `fabric-data-agent`, `rayfin-functions`, and `rayfin-connectors` skills plus version-matched package docs.

Use this decision:

- **Supported path:** If the installed guidance allows a Fabric Data Agent MCP call from a server-side Rayfin function, implement it exactly as documented.
- **Held connector authoring:** If the installed version says `fabric-dataagent` authoring is held, do not hand-author a connector or pretend the hold does not apply. Check whether the same version's official `fabric-data-agent` function skill explicitly supports the server-side MCP pattern. If it does, use that documented pattern. If it does not, stop and present supported choices: use an officially supported Rayfin version/template after approval, or keep the published Data Agent and defer app integration until the hold is removed.
- Do not replace the Data Agent with direct Eventhouse access, an intermediate Lakehouse/Warehouse, or browser-side MCP calls.

Record the exact evidence and decision in `docs/architecture.md`.

## 4.2 Scaffold

Create the app from scratch with the current supported command, normally based on:

```bash
npm create @microsoft/rayfin@latest observability-agent-console
```

Then:

- initialize/update current Rayfin AI files and project-managed skills;
- enable only required services: Fabric SSO, server-side Functions, protected static hosting, and app-managed Data only if needed for validated snapshot/cache storage;
- do not enable Storage, anonymous access, external databases, or write-capable Fabric connectors unless a new requirement is explicitly approved;
- use TypeScript strict mode;
- use React with an accessible charting library supported by the scaffold;
- preserve the lockfile and record package versions.

# PHASE 5 — Server-side Data Agent client

Implement the Data Agent client only in the Rayfin Functions package.

When current version-matched guidance matches the official pattern:

- declare the Fabric audience literally in the function context annotation;
- read the server-side token from `ctx.Tokens.Fabric` (do not use deprecated token APIs);
- send it only as `Authorization: Bearer <token>` to the published Data Agent MCP server;
- use the app identity/user identity behavior documented for the deployed function and grant minimum required workspace/Data Agent/KQL read access;
- implement the complete streamable-HTTP MCP exchange: initialize, initialized notification, tools/list, discover the advertised tool and question argument, then tools/call;
- accept JSON and server-sent-event responses; treat `Mcp-Session-Id` as optional and forward it when supplied;
- support MCP task/polling behavior if the current SDK/docs expose it;
- bound question size, answer size, time range, and row count;
- use cancellation, timeouts, and retry with jitter only for retryable 429/5xx failures;
- never log question text, answer bodies, bearer tokens, provider payloads, or sensitive exception bodies.

Create these server-side operations:

1. `refreshDashboardSnapshots(filters)` — requests each dashboard contract with bounded concurrency, validates the structured response, and atomically replaces only successful snapshots.
2. `getDashboardSnapshot(key, filters)` — returns the latest validated snapshot and its as-of time.
3. `getTransactions(filters, cursor)` — returns a bounded, paginated transaction list.
4. `getTrace(transactionId)` — validates the ID and returns a bounded ordered span tree/edge list.
5. `askObservability(question, filters)` — free-form chat with safe bounds and no source mutation.

Use Zod or equivalent runtime schemas for every dashboard contract. If the Data Agent returns malformed or inconsistent data, retry once with the validation error summarized; otherwise return a visible error and retain the last good snapshot. Never substitute fabricated demo data.

Because Data Agent responses can be slower than dashboard rendering, use app-managed read-only snapshot/cache records only if the Rayfin Data service is enabled and explicit authenticated permissions are defined. Suggested records:

- `MetricSnapshot { cacheKey, page, filtersHash, payloadJson, asOfUtc, status, errorCode? }`
- `RefreshRun { id, startedAtUtc, finishedAtUtc, successCount, errorCount, triggeredBy }`

Do not store bearer tokens, raw free-form questions, raw answers, or sensitive trace payloads in the cache.

# PHASE 6 — Frontend implementation

Build a pixel-close but maintainable React experience.

## 6.1 Global shell

- Left navigation: Executive, Transactions, Tokens, Failures, Latency, Transaction Explorer, Trace / DAG.
- Global filters: UTC time range, environment, application, client, use case, and agent, limited to fields actually present.
- Persistent compact header with current data-as-of time, refresh state, source health, and user identity.
- Collapsible right-side **Ask Observability** panel.
- Deep-linkable routes and filter state.

## 6.2 Visual behavior

- Dark navy background, high-contrast cards, compact typography, green success, amber technical warning, red business/fatal failure, and neutral cyan/blue series.
- KPI strips with comparison text only when a valid comparison period is available.
- Line/area charts for trends; stacked bars for status/tokens; horizontal bars for ranked agents/apps; donut only for small stable category sets; sortable/virtualized tables for detail.
- Every chart must have a title, units, tooltip, empty/error/loading state, and accessible tabular fallback.
- Preserve the last good snapshot when refresh fails and show a non-blocking stale-data warning.
- Never present agent prose as a numeric chart. Render only schema-validated structured payloads.

## 6.3 Transaction and trace interaction

- Search and paginate transactions server-side.
- Validate transaction IDs before sending them to the backend.
- Clicking a row opens Trace / DAG with an indented tree and graph based on `span_id` / `parent_span_id` or the live equivalents.
- Highlight failed spans, duration, tokens, target, result code, exception type/message, and gaps in parentage.
- Do not claim anomaly detection unless a documented deterministic rule is implemented. Label baseline comparisons as heuristics, not causal explanations.

# PHASE 7 — Test and reconcile

## 7.1 Automated checks

Run and fix:

- formatting and lint;
- TypeScript type-check;
- unit tests for metric schemas, MCP parser, retries, filters, trace construction, and permission boundaries;
- component tests for loading/error/stale/empty states;
- accessibility tests;
- production build;
- secret scan and dependency audit appropriate to the environment.

## 7.2 Data reconciliation

For the same explicit time range and filters:

1. Run direct read-only KQL baseline queries.
2. Ask the Data Agent for the matching contract.
3. Refresh the app snapshot.
4. Compare all KPI values, group totals, units, and row counts.

Require exact agreement for integer counts and documented numeric tolerance only for percentile/rounded displays. Report every mismatch; do not normalize it away.

## 7.3 Functional review

Verify:

- all seven views render;
- all global filters affect every relevant contract consistently;
- transaction drill opens the correct trace;
- no browser request contains a Fabric bearer token;
- unauthorized users cannot invoke functions or read cached data;
- malformed agent output never reaches a chart;
- source Eventhouse/table metadata and row counts remain unchanged;
- no prior project assets were reused.

# CHECKPOINT B — Deployment approval

Before any app deployment or sharing change, provide:

- current Git diff and commit summary;
- installed versions and version-gate decision;
- Data Agent item, publication status, MCP URL shape, and validation summary;
- dashboard screenshot comparison and known visual gaps;
- direct KQL -> Data Agent -> app reconciliation table;
- authorization model and minimum runtime permissions;
- dry-run/preview output for deployment;
- exact Fabric items that will be created or changed;
- rollback plan;
- source non-modification evidence;
- unresolved preview-feature, compliance-boundary, cross-geo, performance, or licensing risks.

Wait for explicit approval.

# PHASE 8 — Deploy only after approval

After approval:

- deploy with the current supported Rayfin command;
- monitor deployment status;
- verify protected hosting and Fabric SSO;
- run smoke tests against the deployed URL;
- confirm the deployed app identity/users have only the required access to the published Data Agent and KQL source;
- do not broaden permissions as a shortcut;
- return the hosted app URL, Fabric item links, created/changed item list, final commit, and manual follow-up actions.

# Definition of done

The task is complete only when:

- `Observability Data Agent` is grounded on the KQL database containing `eh_observability.sample_obs_data`, configured with focused schema/instructions/examples, published, and reconciled with direct KQL;
- the app uses the Data Agent MCP path from a server-side Rayfin function and never connects directly to Eventhouse from the browser;
- Executive, Transactions, Tokens, Failures, Latency, Transaction Explorer, and Trace / DAG views work with live, validated data;
- the Ask Observability panel uses the same Data Agent;
- the source Eventhouse/table is unchanged;
- no prior app code/configuration/history was reused;
- all checks pass;
- deployment and sharing occurred only after explicit approval;
- documentation and rollback instructions are complete.

Begin now with PHASE 0. Do not skip the read-only discovery or either approval checkpoint.
