"""KQL for the Support Engineer Console. Single source of truth: `scripts/gen_support_kql.py` renders these into
`packages/functions/src/support_kql.generated.ts`, so the deployed TypeScript functions run identical query text.

All user-controlled values travel as typed query parameters (`declare query_parameters`). The only values ever placed
in query text are the table name (restricted to a plain identifier by the configuration) and fixed keywords chosen from
the whitelists below (view-by dimension, sort column, sort direction).

Definitions (shared with the Executive Overview and the first observability app, see README.md):
- transaction: one distinct transaction_id, assigned to the window of its first span (min event_time)
- failed transaction: transaction_status == "error" on any span; failure type = transaction_error_type
- handling time: max(event_time + duration_ms) - min(event_time) per transaction
- tokens: LLM-call spans only (gen_ai_operation_name == "chat.completions"); invoke_agent spans carry rollups
- agent calls: invoke_agent spans with an agent name
- agent / model dimensions: a transaction counts toward every agent / model that took part in it
"""

from __future__ import annotations

from . import queries

CHAT = queries.CHAT
AGENT = queries.AGENT
MODEL = f'{CHAT} and model_name != "null" and model_name != ""'

VIEW_DIMS = {"app": "app", "client": "client", "use_case": "use_case", "agent": "agents", "model": "models"}
SORT_COLUMNS = {"time": "start_time", "duration": "handling_s", "tokens": "total_tokens", "calls": "agent_calls", "spans": "spans"}
SORT_DIRECTIONS = {"asc", "desc"}

PARAM_TYPES = {
    "p_from": "datetime",
    "p_to": "datetime",
    "p_prev_from": "datetime",
    "p_env": "string",
    "p_app": "string",
    "p_client": "string",
    "p_use_case": "string",
    "p_agent": "string",
    "p_model": "string",
    "p_failure_type": "string",
    "p_weekdays_only": "bool",
    "p_bin": "timespan",
    "p_search": "string",
    "p_status": "string",
    "p_drill_dim": "string",
    "p_drill_name": "string",
    "p_offset": "long",
    "p_size": "long",
    "p_tx": "string",
}
FILTER_PARAMS = ["p_from", "p_to", "p_prev_from", "p_env", "p_app", "p_client", "p_use_case", "p_agent", "p_model", "p_failure_type", "p_weekdays_only"]
EXPLORER_PARAMS = FILTER_PARAMS + ["p_search", "p_status", "p_drill_dim", "p_drill_name", "p_offset", "p_size"]


def declare(names: list[str]) -> str:
    return "declare query_parameters(" + ", ".join(f"{n}:{PARAM_TYPES[n]}" for n in names) + ");"


def txn(table: str, names: list[str] | None = None) -> str:
    """Declares the parameters and builds `txn`: one row per transaction in [p_prev_from, p_to) after all filters."""
    return f"""{declare(names or FILTER_PARAMS)}
let txn = ['{table}']
| where (p_env == "" or environment == p_env)
| where (p_app == "" or app_name == p_app)
| where (p_client == "" or client_name == p_client)
| where (p_use_case == "" or use_case_name == p_use_case)
| summarize start_time = min(event_time),
    end_time = max(event_time + duration_ms * 1ms),
    agent_calls = countif({AGENT}),
    input_tokens = sumif(input_tokens, {CHAT}),
    output_tokens = sumif(output_tokens, {CHAT}),
    total_tokens = sumif(total_tokens, {CHAT}),
    failed = max(toint(transaction_status == "error")),
    failure_type = take_anyif(transaction_error_type, transaction_error_type != "null" and transaction_error_type != ""),
    spans = count(),
    failed_spans = countif(success == false),
    app = take_any(app_name),
    client = take_any(client_name),
    use_case = take_any(use_case_name),
    app_unique_id = take_anyif(agent_request_id, agent_request_id != "null" and agent_request_id != ""),
    agents = make_set_if(agent_name, {AGENT}),
    models = make_set_if(model_name, {MODEL})
    by transaction_id
| where start_time >= p_prev_from and start_time < p_to
| where not(p_weekdays_only) or dayofweek(start_time) between (1d .. 5d)
| where p_agent == "" or set_has_element(agents, p_agent)
| where p_model == "" or set_has_element(models, p_model)
| where p_failure_type == "" or (failed == 1 and failure_type == p_failure_type)
| extend handling_s = (end_time - start_time) / 1s, period = iff(start_time >= p_from, "cur", "prev");"""


def _iso(column: str) -> str:
    return f'strcat(format_datetime({column}, "yyyy-MM-dd"), "T", format_datetime({column}, "HH:mm:ss"), "Z")'


def kpis(table: str) -> str:
    return f"""{txn(table)}
txn
| summarize transactions = count(),
    agent_calls = tolong(coalesce(sum(agent_calls), 0)),
    input_tokens = tolong(coalesce(sum(input_tokens), 0)),
    output_tokens = tolong(coalesce(sum(output_tokens), 0)),
    total_tokens = tolong(coalesce(sum(total_tokens), 0)),
    failures = tolong(coalesce(sum(failed), 0)),
    avg_handling_s = avg(handling_s),
    p95_handling_s = percentile(handling_s, 95)
    by period"""


def groups(table: str) -> str:
    """Per-dimension rollups (app, client, use_case, agent, model) for both periods: feeds the details tables and sidebars."""
    return f"""{txn(table)}
let mid = p_from + (p_to - p_from) / 2;
let expanded = union
    (txn | extend dim = "app", name = app),
    (txn | extend dim = "client", name = client),
    (txn | extend dim = "use_case", name = use_case),
    (txn | mv-expand name = agents to typeof(string) | extend dim = "agent"),
    (txn | mv-expand name = models to typeof(string) | extend dim = "model")
| where name != "" and name != "null";
let agg = expanded
| summarize transactions = count(),
    agent_calls = tolong(coalesce(sum(agent_calls), 0)),
    input_tokens = tolong(coalesce(sum(input_tokens), 0)),
    output_tokens = tolong(coalesce(sum(output_tokens), 0)),
    total_tokens = tolong(coalesce(sum(total_tokens), 0)),
    failures = tolong(coalesce(sum(failed), 0)),
    failures_first_half = tolong(coalesce(sumif(failed, start_time < mid), 0)),
    failures_second_half = tolong(coalesce(sumif(failed, start_time >= mid), 0)),
    avg_handling_s = avg(handling_s),
    p95_handling_s = percentile(handling_s, 95)
    by period, dim, name;
let reasons = expanded
| where failed == 1
| summarize n = count() by period, dim, name, reason = coalesce(failure_type, "Unknown")
| summarize arg_max(n, reason) by period, dim, name
| project period, dim, name, top_reason = reason;
agg
| join kind = leftouter reasons on period, dim, name
| project period, dim, name, transactions, agent_calls, input_tokens, output_tokens, total_tokens, failures,
    failures_first_half, failures_second_half, avg_handling_s, p95_handling_s, top_reason = coalesce(top_reason, "")
| order by period asc, dim asc, transactions desc, name asc"""


def time_stats(table: str) -> str:
    return f"""{txn(table)}
let cur = txn | where period == "cur";
union
    (cur | summarize transactions = count(), failures = tolong(coalesce(sum(failed), 0)), p95_handling_s = percentile(handling_s, 95)
        by key = format_datetime(bin(start_time, 1d), "yyyy-MM-dd") | extend grain = "day"),
    (cur | summarize transactions = count(), failures = tolong(coalesce(sum(failed), 0)), p95_handling_s = percentile(handling_s, 95)
        by key = tostring(hourofday(start_time)) | extend grain = "hour")
| project grain, key, transactions, failures, p95_handling_s
| order by grain asc, key asc"""


def series(table: str, dim: str) -> str:
    """Time series per group of the chosen dimension, for the selected period only."""
    column = VIEW_DIMS[dim]
    expand = f"| mv-expand name = {column} to typeof(string)" if dim in {"agent", "model"} else f"| extend name = {column}"
    return f"""{txn(table, FILTER_PARAMS + ["p_bin"])}
txn
| where period == "cur"
{expand}
| where name != "" and name != "null"
| summarize transactions = count(),
    agent_calls = tolong(coalesce(sum(agent_calls), 0)),
    input_tokens = tolong(coalesce(sum(input_tokens), 0)),
    output_tokens = tolong(coalesce(sum(output_tokens), 0)),
    total_tokens = tolong(coalesce(sum(total_tokens), 0)),
    failures = tolong(coalesce(sum(failed), 0)),
    p95_handling_s = percentile(handling_s, 95)
    by name, bucket = bin(start_time, p_bin)
| project name, bucket = {_iso("bucket")}, transactions, agent_calls, input_tokens, output_tokens, total_tokens, failures, p95_handling_s
| order by name asc, bucket asc"""


def failure_types(table: str) -> str:
    return f"""{txn(table)}
txn
| where period == "cur" and failed == 1
| summarize count_ = count() by failure_type = coalesce(failure_type, "Unknown")
| project failure_type, count = count_
| order by count desc, failure_type asc"""


def filter_options(table: str) -> str:
    t = f"['{table}']"
    dim = lambda name, column, where="": f'({t}{(" | where " + where) if where else ""} | summarize by value = tostring({column}) | extend dim = "{name}")'  # noqa: E731
    return f"""union
{dim("environment", "environment")},
{dim("application", "app_name")},
{dim("client", "client_name")},
{dim("use_case", "use_case_name")},
{dim("agent", "agent_name", AGENT)},
{dim("model", "model_name", MODEL)},
{dim("failure_type", "transaction_error_type")}
| where value != "null" and value != ""
| order by dim asc, value asc"""


def _explorer_scope(table: str) -> str:
    return f"""{txn(table, EXPLORER_PARAMS)}
let rows = txn
| where period == "cur"
| where p_status == "" or (p_status == "FAILED" and failed == 1) or (p_status == "SUCCESS" and failed == 0)
| where p_drill_name == "" or (p_drill_dim == "app" and app == p_drill_name) or (p_drill_dim == "client" and client == p_drill_name)
    or (p_drill_dim == "use_case" and use_case == p_drill_name) or (p_drill_dim == "agent" and set_has_element(agents, p_drill_name))
    or (p_drill_dim == "model" and set_has_element(models, p_drill_name))
| where p_search == "" or tostring(transaction_id) contains p_search or app contains p_search or client contains p_search
    or use_case contains p_search or tostring(agents) contains p_search or tostring(models) contains p_search
    or app_unique_id contains p_search;"""


def explorer_rows(table: str, sort: str = "time", direction: str = "desc") -> str:
    column = SORT_COLUMNS[sort]
    if direction not in SORT_DIRECTIONS:
        raise ValueError("direction")
    return f"""{_explorer_scope(table)}
rows
| order by {column} {direction}, transaction_id asc
| serialize rn = row_number()
| where rn > p_offset and rn <= p_offset + p_size
| project transaction_id = tostring(transaction_id), app_unique_id = coalesce(app_unique_id, ""), started_at = {_iso("start_time")}, app, client, use_case,
    agent = strcat_array(array_sort_asc(agents), ", "), model = strcat_array(array_sort_asc(models), ", "),
    agent_calls, status = iff(failed == 1, "FAILED", "SUCCESS"), failure_type = coalesce(failure_type, ""),
    total_tokens, duration_s = round(handling_s, 2), spans_error = failed_spans, spans_total = spans"""


def explorer_count(table: str) -> str:
    return f"""{_explorer_scope(table)}
rows
| summarize total = count(), failed = tolong(coalesce(sum(failed), 0))"""


_TRACE_PARAMS = ["p_tx"]
_TX = "['{t}'] | where transaction_id == toguid(p_tx)"


def trace_spans(table: str) -> str:
    return f"""{declare(_TRACE_PARAMS)}
{_TX.format(t=table)}
| extend raw = tostring(pack_all())
| extend span_kind = case(
    hierarchy_depth == 0, "Root",
    gen_ai_operation_name startswith "invoke_agent", "Agent",
    gen_ai_operation_name startswith "invoke_", "Invoke",
    gen_ai_operation_name == "chat.completions", "LLM",
    gen_ai_operation_name == "execute_tool", "Tool",
    dependency_type has "SQL", "SQL",
    name has "oauth" or name has "/token", "Auth",
    dependency_type == "HTTP", "HTTP",
    success == false, "Exception",
    "Other")
| order by span_order asc
| take 2000
| project span_order, span_id, parent_span_id, depth = hierarchy_depth, name, span_kind,
    clock = format_datetime(event_time, "HH:mm:ss.fff"), success,
    error_type = iff(error_type != "null" and error_type != "", error_type, iff(success == false and transaction_error_type != "null", transaction_error_type, "")),
    error_message = substring(iff(exception_message != "null" and exception_message != "", exception_message, iff(success == false and transaction_error_message != "null", transaction_error_message, "")), 0, 300),
    duration_ms, dep_type = dependency_type, agent = iff(agent_name == "null", "", agent_name),
    model = iff(model_name == "null", "", model_name), input_tokens, output_tokens, total_tokens,
    raw = substring(raw, 0, 8000)"""


def trace_summary(table: str) -> str:
    return f"""{declare(_TRACE_PARAMS)}
let tx = {_TX.format(t=table)};
let repeats = toscalar(tx | where {AGENT} | summarize c = count() by agent_name | summarize max(c));
tx
| summarize start_time = min(event_time),
    end_time = max(event_time + duration_ms * 1ms),
    spans = count(),
    failed_spans = countif(success == false),
    failed = max(toint(transaction_status == "error")),
    failure_type = take_anyif(transaction_error_type, transaction_error_type != "null" and transaction_error_type != ""),
    app = take_any(app_name),
    client = take_any(client_name),
    use_case = take_any(use_case_name),
    environment = take_any(environment),
    app_unique_id = take_anyif(agent_request_id, agent_request_id != "null" and agent_request_id != ""),
    agent_calls = countif({AGENT}),
    agents = make_set_if(agent_name, {AGENT}),
    models = make_set_if(model_name, {MODEL}),
    input_tokens = sumif(input_tokens, {CHAT}),
    output_tokens = sumif(output_tokens, {CHAT}),
    total_tokens = sumif(total_tokens, {CHAT})
| project transaction_id = p_tx, start_time = {_iso("start_time")}, day_utc = format_datetime(start_time, "yyyy-MM-dd"),
    duration_s = round((end_time - start_time) / 1s, 2), spans, failed_spans, failed, failure_type = coalesce(failure_type, ""),
    app, client, use_case, environment, app_unique_id = coalesce(app_unique_id, ""), agent_calls, agents = array_length(agents), models = array_length(models),
    input_tokens, output_tokens, total_tokens, max_repeat = coalesce(repeats, 0)"""


def trace_baseline(table: str) -> str:
    """28-day baseline for the same application, ending at the start of the inspected transaction (excluded)."""
    return f"""{declare(_TRACE_PARAMS)}
let tx = {_TX.format(t=table)} | summarize start_time = min(event_time), app = take_any(app_name);
let s = toscalar(tx | project start_time);
let a = toscalar(tx | project app);
let scope = ['{table}'] | where app_name == a and event_time >= s - 28d and event_time < s;
let per_tx = scope
| summarize start_time = min(event_time), end_time = max(event_time + duration_ms * 1ms), tokens = sumif(total_tokens, {CHAT}) by transaction_id
| extend handling_s = (end_time - start_time) / 1s;
let per_agent = scope | where {AGENT}
| summarize c = count() by transaction_id, agent_name
| summarize max_repeat = max(c) by transaction_id;
per_tx
| join kind = leftouter per_agent on transaction_id
| summarize transactions = count(),
    p95_s = percentile(handling_s, 95), avg_s = avg(handling_s), max_s = max(handling_s),
    p95_tokens = percentile(tokens, 95), avg_tokens = avg(tokens), max_tokens = max(tokens),
    p95_repeat = percentile(coalesce(max_repeat, 0), 95)"""
