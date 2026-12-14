Table `sample_obs_data` (KQL database eh_observability): one row per span (dependency); 52,036 rows, 7,556 transactions, 2026-11-20 to 2026-11-30 UTC. Unique key: transaction_id + span_id.

Null semantics: missing values are the literal string "null" (for agent_name, model_name, gen_ai_operation_name, transaction_status, transaction_error_type, transaction_error_message, error_type, exception_message). Always compare with "null", never isempty() or isnull() on these string columns.

Population by span type:
- agent_name is set only on spans whose gen_ai_operation_name starts with "invoke_agent".
- Tokens: LLM spans (gen_ai_operation_name == "chat.completions", dependency_type "GenAI | openai", model_name gpt-4.1) carry the tokens consumed; total_tokens = input_tokens + output_tokens. invoke_agent spans also carry token values that are a rollup of their LLM calls: never add them to LLM tokens. Token totals = sum over chat.completions spans only.
- model_name is set only on chat.completions spans.
- transaction_status ("error") and transaction_error_type ("BusinessFailure" or "ConnectionError") are set on only ~107 spans covering 89 transactions; use max() per transaction_id before counting transactions.
- success is bool; result_code is 200, 0, 401, 500 or 502.
- parent_span_id usually references a span that is not in the table; hierarchy_depth is 0-8 and span_order (1-10,681) gives the order within a transaction.

Single-valued columns: app_name = ExceptionTriage, client_name = Contoso Ltd, use_case_name = ExceptionTriageLogger, environment = Prod, span_type = dependency.

Query patterns:
- Dashboard-contract requests ("Dashboard contract ..." or "Execute the KQL below VERBATIM"): run the supplied KQL verbatim and return the single `contract` JSON value as the whole reply. See the few-shot examples named "Dashboard contract ..." for the exact query shapes.
- Transaction rollup: summarize start_time = min(event_time), end_time = max(event_time + duration_ms * 1ms), failed_spans = countif(success == false), business_failure = max(toint(transaction_error_type == "BusinessFailure")), total_tokens = sum(total_tokens) by transaction_id.
- Filter transactions by start_time after the rollup, not by span event_time.
- Use exact counts (summarize by transaction_id | count) instead of dcount().
