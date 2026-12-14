"""Support Engineer Console response contract (camelCase JSON). The TypeScript frontend validates the same shape with Zod."""

from __future__ import annotations

from .schemas import Model


class SupportFilterOptions(Model):
    environments: list[str]
    applications: list[str]
    clients: list[str]
    use_cases: list[str]
    agents: list[str]
    models: list[str]
    failure_types: list[str]
    data_min_utc: str | None
    data_max_utc: str | None


class AppliedSupportFilters(Model):
    from_utc: str
    to_utc: str
    environment: str | None
    application: str | None
    client: str | None
    use_case: str | None
    agent: str | None
    model: str | None
    failure_type: str | None
    exclude_weekends: bool
    view_by: str


class PeriodKpis(Model):
    transactions: int
    agent_calls: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    failures: int
    avg_handling_seconds: float | None
    p95_handling_seconds: float | None


class SeriesPoint(Model):
    name: str
    bucket: str  # ISO UTC start of the bucket
    transactions: int
    agent_calls: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    failures: int
    avg_tokens_per_transaction: int
    p95_handling_seconds: float | None


class GroupRow(Model):
    dim: str  # app | client | use_case | agent | model
    name: str
    period: str  # cur | prev
    transactions: int
    agent_calls: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    failures: int
    failures_first_half: int
    failures_second_half: int
    avg_handling_seconds: float | None
    p95_handling_seconds: float | None
    top_reason: str
    est_cost_usd: float


class TimeStat(Model):
    grain: str  # day | hour
    key: str
    transactions: int
    failures: int
    p95_handling_seconds: float | None


class FailureType(Model):
    name: str
    count: int


class CostAssumption(Model):
    input_usd_per_million: float
    output_usd_per_million: float


class SupportOverview(Model):
    filters: AppliedSupportFilters
    as_of_utc: str
    previous_from_utc: str
    bucket_seconds: int
    current: PeriodKpis
    previous: PeriodKpis
    series: list[SeriesPoint]
    groups: list[GroupRow]
    time_stats: list[TimeStat]
    failure_types: list[FailureType]
    cost: CostAssumption


class TransactionRow(Model):
    transaction_id: str
    app_unique_id: str  # agent_request_id; empty when the transaction has none
    started_at: str
    app: str
    client: str
    use_case: str
    agent: str
    model: str
    agent_calls: int
    status: str  # FAILED | SUCCESS
    failure_type: str
    total_tokens: int
    duration_seconds: float
    spans_error: int
    spans_total: int


class TransactionPage(Model):
    total: int
    failed: int
    page: int
    page_size: int
    rows: list[TransactionRow]


class TraceSummary(Model):
    transaction_id: str
    app_unique_id: str
    started_at: str
    day: str
    duration_seconds: float
    spans: int
    failed_spans: int
    failed: bool
    failure_type: str
    app: str
    client: str
    use_case: str
    environment: str
    agent_calls: int
    agents: int
    models: int
    input_tokens: int
    output_tokens: int
    total_tokens: int


class TraceCheck(Model):
    check: str
    severity: str  # Normal | Anomaly | No baseline
    actual: str
    expected: str
    variance: str
    details: str


class TraceSpan(Model):
    span_order: int
    span_id: str
    parent_span_id: str
    depth: int
    name: str
    span_kind: str
    clock: str
    success: bool
    error_type: str
    error_message: str
    duration_ms: int
    dep_type: str
    agent: str
    model: str
    input_tokens: int
    output_tokens: int
    total_tokens: int
    raw: str


class Trace(Model):
    summary: TraceSummary
    checks: list[TraceCheck]
    spans: list[TraceSpan]
    truncated: bool
