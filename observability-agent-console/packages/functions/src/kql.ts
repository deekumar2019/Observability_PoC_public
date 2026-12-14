import type { ContractKey, Filters, TransactionQuery } from './contracts.js';
import { PAGE_SIZE, TRACE_PAGE_SIZE } from './contracts.js';

/**
 * KQL for every dashboard contract. The query itself shapes the contract JSON (column `contract`),
 * so the Data Agent is asked to run it and return that JSON, and validation can run the identical text directly.
 * All interpolated values are validated upstream (ISO timestamps, safe agent charset, GUIDs, hex prefixes).
 *
 * Definitions: a transaction belongs to the window of its first span; token totals count chat.completions spans only
 * (invoke_agent token values are a rollup and would double count); percentiles use KQL percentile().
 */

const ISO = (col: string) => `strcat(format_datetime(${col}, "yyyy-MM-dd"), "T", format_datetime(${col}, "HH:mm:ss"), "Z")`;
const DAY = (col: string) => `format_datetime(${col}, "yyyy-MM-dd")`;
const CHAT = 'gen_ai_operation_name == "chat.completions"';
const AGENT = 'gen_ai_operation_name startswith "invoke_agent"';

function windowLiteral(f: Filters): string {
  return `let range_start = datetime(${f.fromUtc}); let range_end = datetime(${f.toUtc});`;
}

function prelude(f: Filters): string {
  const scope = f.agent
    ? `let agent_txns = sample_obs_data | where gen_ai_operation_name == "invoke_agent ${f.agent}" | distinct transaction_id;\nlet base = sample_obs_data | join kind=leftsemi agent_txns on transaction_id;`
    : 'let base = sample_obs_data;';
  return `${windowLiteral(f)}
${scope}
let txn = base
| summarize start_time = min(event_time), end_time = max(event_time + duration_ms * 1ms), failed_spans = countif(success == false), business_failure = max(toint(transaction_error_type == "BusinessFailure")), input_tokens = sumif(input_tokens, ${CHAT}), output_tokens = sumif(output_tokens, ${CHAT}), total_tokens = sumif(total_tokens, ${CHAT}), agent_calls = countif(${AGENT}), llm_calls = countif(${CHAT}), model = coalesce(take_anyif(model_name, model_name != "null"), "") by transaction_id
| where start_time >= range_start and start_time < range_end
| extend handling_ms = datetime_diff("millisecond", end_time, start_time);
let spans = base | join kind=leftsemi (txn | project transaction_id) on transaction_id;`;
}

function head(key: string, f: Filters): string {
  return `"key", "${key}", "fromUtc", "${f.fromUtc}", "toUtc", "${f.toUtc}"`;
}

function listContract(key: string, f: Filters, itemExpr: string): string {
  return `| summarize data = make_list(${itemExpr})
| project contract = bag_pack(${head(key, f)}, "data", coalesce(data, dynamic([])))`;
}

export function contractKql(key: ContractKey, f: Filters): string {
  const p = prelude(f);
  switch (key) {
    case 'kpis':
      return `${p}
txn
| summarize totalTransactions = count(), transactionsWithAgentCalls = countif(agent_calls > 0), agentCalls = sum(agent_calls), llmCalls = sum(llm_calls), inputTokens = sum(input_tokens), outputTokens = sum(output_tokens), totalTokens = sum(total_tokens), businessFailureTransactions = sum(business_failure), technicalFailureTransactions = countif(failed_spans > 0), failedSpans = sum(failed_spans), avgHandlingMs = round(coalesce(avg(handling_ms), 0.0), 1), p50HandlingMs = coalesce(percentile(handling_ms, 50), 0), p95HandlingMs = coalesce(percentile(handling_ms, 95), 0), p99HandlingMs = coalesce(percentile(handling_ms, 99), 0)
| extend automationSuccessRate = iff(totalTransactions == 0, 0.0, round(1.0 - todouble(businessFailureTransactions) / totalTransactions, 4)), technicalErrorRate = iff(totalTransactions == 0, 0.0, round(todouble(technicalFailureTransactions) / totalTransactions, 4))
| project contract = bag_pack(${head(key, f)}, "data", bag_pack("totalTransactions", totalTransactions, "transactionsWithAgentCalls", transactionsWithAgentCalls, "agentCalls", agentCalls, "llmCalls", llmCalls, "inputTokens", inputTokens, "outputTokens", outputTokens, "totalTokens", totalTokens, "businessFailureTransactions", businessFailureTransactions, "technicalFailureTransactions", technicalFailureTransactions, "failedSpans", failedSpans, "automationSuccessRate", automationSuccessRate, "technicalErrorRate", technicalErrorRate, "avgHandlingMs", avgHandlingMs, "p50HandlingMs", todouble(p50HandlingMs), "p95HandlingMs", todouble(p95HandlingMs), "p99HandlingMs", todouble(p99HandlingMs)))`;
    case 'volumeDaily':
      return `${p}
txn
| summarize transactions = count(), businessFailures = sum(business_failure), technicalFailures = countif(failed_spans > 0), agentCalls = sum(agent_calls) by day = bin(start_time, 1d)
| order by day asc
${listContract(key, f, `bag_pack("date", ${DAY('day')}, "transactions", transactions, "businessFailures", businessFailures, "technicalFailures", technicalFailures, "agentCalls", agentCalls)`)}`;
    case 'tokensDaily':
      return `${p}
txn
| summarize inputTokens = sum(input_tokens), outputTokens = sum(output_tokens), totalTokens = sum(total_tokens), llmCalls = sum(llm_calls) by day = bin(start_time, 1d)
| order by day asc
${listContract(key, f, `bag_pack("date", ${DAY('day')}, "inputTokens", inputTokens, "outputTokens", outputTokens, "totalTokens", totalTokens, "llmCalls", llmCalls)`)}`;
    case 'tokensByModel':
      return `${p}
spans
| where ${CHAT} and model_name != "null"
| summarize i = sum(input_tokens), o = sum(output_tokens), t = sum(total_tokens), c = count() by model_name, transaction_id
| summarize inputTokens = sum(i), outputTokens = sum(o), totalTokens = sum(t), llmCalls = sum(c), transactions = count() by model = model_name
| order by totalTokens desc, model asc
${listContract(key, f, 'bag_pack("model", model, "inputTokens", inputTokens, "outputTokens", outputTokens, "totalTokens", totalTokens, "llmCalls", llmCalls, "transactions", transactions)')}`;
    case 'agents':
      return `${p}
spans
| where ${AGENT}
| summarize calls = count(), roll = sum(total_tokens) by agent_name, transaction_id
| summarize transactions = count(), agentCalls = sum(calls), rollupTokens = sum(roll) by agent = agent_name
| order by transactions desc, agent asc
| take 15
${listContract(key, f, 'bag_pack("agent", agent, "transactions", transactions, "agentCalls", agentCalls, "rollupTokens", rollupTokens)')}`;
    case 'failureTypes':
      return `${p}
spans
| where transaction_error_type != "null"
| summarize by transaction_id, errorType = transaction_error_type, message = substring(transaction_error_message, 0, 200)
| summarize failedTransactions = count() by errorType, message
| order by failedTransactions desc, errorType asc, message asc
| take 10
${listContract(key, f, 'bag_pack("errorType", errorType, "message", message, "failedTransactions", failedTransactions)')}`;
    case 'failureDetails':
      return `${p}
let errs = spans
| where transaction_error_type != "null"
| summarize errors = make_set(strcat(transaction_error_type, "|", substring(transaction_error_message, 0, 200))) by transaction_id
| extend firstErr = tostring(array_sort_asc(errors)[0])
| project transaction_id, errorType = tostring(split(firstErr, "|")[0]), message = substring(firstErr, indexof(firstErr, "|") + 1);
txn
| where business_failure == 1 or failed_spans > 0
| join kind=leftouter errs on transaction_id
| extend failureKind = iff(business_failure == 1 and failed_spans > 0, "both", iff(business_failure == 1, "business", "technical")), errorType = coalesce(errorType, "none"), message = coalesce(message, "")
| order by start_time desc, transaction_id asc
| take 25
${listContract(key, f, `bag_pack("transactionId", tostring(transaction_id), "startTime", ${ISO('start_time')}, "kind", failureKind, "errorType", errorType, "message", message, "failedSpans", failed_spans)`)}`;
    case 'latencyDaily':
      return `${p}
txn
| summarize transactions = count(), p50Ms = percentile(handling_ms, 50), p95Ms = percentile(handling_ms, 95), p99Ms = percentile(handling_ms, 99) by day = bin(start_time, 1d)
| order by day asc
${listContract(key, f, `bag_pack("date", ${DAY('day')}, "transactions", transactions, "p50Ms", todouble(p50Ms), "p95Ms", todouble(p95Ms), "p99Ms", todouble(p99Ms))`)}`;
    case 'latencyOperations':
      return `${p}
spans
| summarize calls = count(), p50Ms = percentile(duration_ms, 50), p95Ms = percentile(duration_ms, 95), maxMs = max(duration_ms) by name = substring(name, 0, 120), dependencyType = dependency_type
| where calls >= 20
| order by p95Ms desc, name asc
| take 10
${listContract(key, f, 'bag_pack("name", name, "dependencyType", dependencyType, "calls", calls, "p50Ms", todouble(p50Ms), "p95Ms", todouble(p95Ms), "maxMs", todouble(maxMs))')}`;
    case 'tokenHeavy':
      return `${p}
txn
| where llm_calls > 0
| order by total_tokens desc, transaction_id asc
| take 10
${listContract(key, f, 'bag_pack("transactionId", tostring(transaction_id), "inputTokens", input_tokens, "outputTokens", output_tokens, "totalTokens", total_tokens, "llmCalls", llm_calls)')}`;
    case 'telemetryGaps':
      return `${p}
let noAgent = toscalar(txn | summarize countif(agent_calls == 0));
spans
| summarize llmSpans = countif(${CHAT}), llmSpansWithoutTokens = countif(${CHAT} and total_tokens == 0), agentSpans = countif(${AGENT}), agentSpansWithoutName = countif(${AGENT} and agent_name == "null"), failedSpansWithoutMessage = countif(success == false and exception_message == "null")
| project contract = bag_pack(${head(key, f)}, "data", bag_pack("llmSpans", llmSpans, "llmSpansWithoutTokens", llmSpansWithoutTokens, "agentSpans", agentSpans, "agentSpansWithoutName", agentSpansWithoutName, "failedSpansWithoutMessage", failedSpansWithoutMessage, "transactionsWithoutAgentCall", coalesce(noAgent, 0)))`;
    case 'appSummary':
      return `${p}
let dims = base
| summarize application = take_any(app_name), client = take_any(client_name), useCase = take_any(use_case_name), environment = take_any(environment) by transaction_id;
txn
| join kind=inner dims on transaction_id
| summarize transactions = count(), businessFailures = sum(business_failure), technicalFailures = countif(failed_spans > 0), totalTokens = sum(total_tokens) by application, client, useCase, environment
| order by transactions desc, application asc, client asc
| take 20
${listContract(key, f, 'bag_pack("application", application, "client", client, "useCase", useCase, "environment", environment, "transactions", transactions, "businessFailures", businessFailures, "technicalFailures", technicalFailures, "totalTokens", totalTokens)')}`;
  }
}

export function transactionsKql(f: Filters, q: TransactionQuery): string {
  const status = q.status && q.status !== 'all' ? `| where status == "${q.status}"` : '';
  const search = q.search ? `| where tostring(transaction_id) startswith "${q.search.toLowerCase()}"` : '';
  return `${prelude(f)}
let rows = txn
| extend status = iff(business_failure == 1 and failed_spans > 0, "both", iff(business_failure == 1, "business", iff(failed_spans > 0, "technical", "ok")))
${status}
${search};
let total = toscalar(rows | count);
rows
| order by start_time desc, transaction_id asc
| serialize rn = row_number()
| where rn > ${q.offset} and rn <= ${q.offset + PAGE_SIZE}
| summarize data = make_list(bag_pack("transactionId", tostring(transaction_id), "startTime", ${ISO('start_time')}, "agentCalls", agent_calls, "llmCalls", llm_calls, "model", model, "totalTokens", total_tokens, "handlingMs", todouble(handling_ms), "errorSpans", failed_spans, "status", status))
| project contract = bag_pack(${head('transactions', f)}, "data", bag_pack("totalMatching", coalesce(total, 0), "offset", ${q.offset}, "rows", coalesce(data, dynamic([]))))`;
}

export function traceKql(transactionId: string, f: Filters, offset: number): string {
  return `let tid = toguid("${transactionId}");
let t = sample_obs_data | where transaction_id == tid;
let ids = toscalar(t | summarize make_set(span_id));
let summary = toscalar(t | summarize startTime = min(event_time), end_time = max(event_time + duration_ms * 1ms), agentCalls = countif(${AGENT}), llmCalls = countif(${CHAT}), totalTokens = sumif(total_tokens, ${CHAT}), errorSpans = countif(success == false), maxDepth = max(hierarchy_depth) | project pack = bag_pack("startTime", ${ISO('startTime')}, "handlingMs", todouble(datetime_diff("millisecond", end_time, startTime)), "agentCalls", agentCalls, "llmCalls", llmCalls, "totalTokens", totalTokens, "errorSpans", errorSpans, "maxDepth", maxDepth));
let spanRows = toscalar(t
| order by span_order asc, span_id asc
| serialize rn = row_number()
| where rn > ${offset} and rn <= ${offset + TRACE_PAGE_SIZE}
| summarize list = make_list(bag_pack("order", span_order, "depth", hierarchy_depth, "spanId", span_id, "parentSpanId", parent_span_id, "parentPresent", set_has_element(ids, parent_span_id), "name", substring(name, 0, 120), "operation", gen_ai_operation_name, "agent", agent_name, "dependencyType", dependency_type, "target", substring(target, 0, 80), "startTime", ${ISO('event_time')}, "durationMs", todouble(duration_ms), "success", success, "resultCode", result_code, "tokens", total_tokens, "message", substring(exception_message, 0, 120))));
print contract = bag_pack(${head('trace', f)}, "data", bag_pack("transactionId", tostring(tid), "totalSpans", toscalar(t | count), "offset", ${offset}, "summary", summary, "spans", coalesce(spanRows, dynamic([]))))`;
}

/** One-line request header shared by the app prompts and the Data Agent few-shot examples (same wording => same query). */
export function contractHeader(key: string, f: Filters): string {
  return `Dashboard contract "${key}" for UTC range ${f.fromUtc} to ${f.toUtc}${f.agent ? ` and agent "${f.agent}"` : ' (all agents)'}.`;
}

export function transactionsHeader(f: Filters, q: TransactionQuery): string {
  return `Dashboard contract "transactions" for UTC range ${f.fromUtc} to ${f.toUtc}${f.agent ? ` and agent "${f.agent}"` : ' (all agents)'}, offset ${q.offset}, status ${q.status ?? 'all'}${q.search ? `, id prefix ${q.search.toLowerCase()}` : ''}.`;
}

export function traceHeader(transactionId: string, offset: number): string {
  return `Dashboard contract "trace" for transaction ${transactionId}, span offset ${offset}.`;
}

/** Question sent to the Data Agent: run exactly this KQL and return only the JSON in column "contract". */
export function contractQuestion(kql: string, header = ''): string {
  return `${header} Execute the KQL below VERBATIM against table sample_obs_data in database eh_observability: do not rewrite, simplify, re-aggregate, add filters or change any literal. It returns exactly one row with one column named contract holding a JSON object. Reply with that JSON object only, copied exactly from the query result: no prose, no Markdown, no code fence, no truncation, no added, removed or renamed keys.\n\nKQL:\n${kql}`.trim();
}
