"""KQL builders. All user-controlled values are passed as typed query parameters (`declare query_parameters`),
never concatenated into the query text. The only interpolated value is the table name, which `config.Settings`
restricts to a plain identifier.

Definitions (see README.md):
- transaction: one distinct transaction_id; belongs to the window of its first span, min(event_time)
- automation success rate: 1 - business-failure transactions / transactions
- tokens: summed over LLM-call spans (gen_ai_operation_name == "chat.completions") only; invoke_agent spans carry
  rollup values that would double count
- entities (applications, agents, clients, use cases): Total = ever seen in the filtered scope, Active = has events in
  the window, Inactive = Total - Active, New = first seen inside the window
"""

from __future__ import annotations

CHAT = 'gen_ai_operation_name == "chat.completions"'
AGENT = 'gen_ai_operation_name startswith "invoke_agent" and agent_name != "null" and agent_name != ""'
NOT_BLANK = 'tostring({c}) != "null" and tostring({c}) != ""'

PARAMS = "declare query_parameters(p_from:datetime, p_to:datetime, p_env:string, p_client:string, p_app:string);"


def prelude(table: str) -> str:
    return f"""{PARAMS}
let base = ['{table}']
| where (p_env == "" or environment == p_env)
| where (p_client == "" or client_name == p_client)
| where (p_app == "" or app_name == p_app);
let txn = base
| summarize start_time = min(event_time),
    business_failure = max(toint(transaction_error_type == "BusinessFailure")),
    input_tokens = sumif(input_tokens, {CHAT}),
    output_tokens = sumif(output_tokens, {CHAT}),
    total_tokens = sumif(total_tokens, {CHAT}),
    application = take_any(app_name),
    client = take_any(client_name)
    by transaction_id
| where start_time >= p_from and start_time < p_to;"""


def summary(table: str) -> str:
    return f"""{prelude(table)}
txn
| summarize transactions = count(),
    business_failures = tolong(coalesce(sum(business_failure), 0)),
    input_tokens = tolong(coalesce(sum(input_tokens), 0)),
    output_tokens = tolong(coalesce(sum(output_tokens), 0)),
    total_tokens = tolong(coalesce(sum(total_tokens), 0))"""


def entities(table: str) -> str:
    def dim(name: str, column: str, where: str = "") -> str:
        w = f"| where {where}\n    " if where else ""
        return f"""(base
    {w}| where {NOT_BLANK.format(c=column)}
    | summarize first_seen = min(event_time), in_window = countif(event_time >= p_from and event_time < p_to) by name = tostring({column})
    | extend dim = "{name}")"""

    return f"""{PARAMS}
let base = ['{table}']
| where (p_env == "" or environment == p_env)
| where (p_client == "" or client_name == p_client)
| where (p_app == "" or app_name == p_app);
union
{dim("application", "app_name")},
{dim("agent", "agent_name", AGENT)},
{dim("client", "client_name")},
{dim("use_case", "use_case_name")}
| summarize total = count(), active = countif(in_window > 0), new_in_period = countif(first_seen >= p_from and first_seen < p_to) by dim"""


def daily(table: str) -> str:
    return f"""{prelude(table)}
txn
| summarize transactions = count(), business_failures = sum(business_failure),
    input_tokens = sum(input_tokens), output_tokens = sum(output_tokens) by day = bin(start_time, 1d)
| order by day asc
| project day = format_datetime(day, "yyyy-MM-dd"), transactions, business_failures = tolong(business_failures),
    input_tokens = tolong(input_tokens), output_tokens = tolong(output_tokens)"""


def by_application(table: str) -> str:
    return f"""{prelude(table)}
txn
| where {NOT_BLANK.format(c="application")}
| summarize transactions = count() by application
| order by transactions desc, application asc"""


def top_clients(table: str, limit: int = 10) -> str:
    return f"""{prelude(table)}
txn
| where {NOT_BLANK.format(c="client")}
| summarize transactions = count(), input_tokens = tolong(sum(input_tokens)), output_tokens = tolong(sum(output_tokens)),
    total_tokens = tolong(sum(total_tokens)) by client
| order by total_tokens desc, client asc
| take {int(limit)}"""


def active_clients_by_application(table: str) -> str:
    return f"""{prelude(table)}
let per_app = txn
| where {NOT_BLANK.format(c="application")}
| summarize transactions = count(), input_tokens = tolong(sum(input_tokens)), output_tokens = tolong(sum(output_tokens)),
    total_tokens = tolong(sum(total_tokens)) by application;
let clients = txn
| where {NOT_BLANK.format(c="client")}
| summarize by application, client
| summarize active_clients = count() by application;
let agents = base
| where event_time >= p_from and event_time < p_to and {AGENT}
| summarize by application = app_name, agent_name
| summarize active_agents = count() by application;
per_app
| join kind=leftouter clients on application
| join kind=leftouter agents on application
| project application, active_clients = tolong(coalesce(active_clients, 0)), active_agents = tolong(coalesce(active_agents, 0)),
    transactions, input_tokens, output_tokens, total_tokens
| order by transactions desc, application asc"""


def filter_options(table: str) -> str:
    def dim(name: str, column: str) -> str:
        return f"""(['{table}'] | summarize by value = tostring({column}) | extend dim = "{name}")"""

    return f"""union
{dim("environment", "environment")},
{dim("client", "client_name")},
{dim("application", "app_name")}
| where value != "null" and value != ""
| order by dim asc, value asc"""


def data_range(table: str) -> str:
    return f"""['{table}']
| summarize lo = min(event_time), hi = max(event_time)
| project min_time = strcat(format_datetime(lo, "yyyy-MM-dd"), "T", format_datetime(lo, "HH:mm:ss")),
    max_time = strcat(format_datetime(hi, "yyyy-MM-dd"), "T", format_datetime(hi, "HH:mm:ss"))"""
