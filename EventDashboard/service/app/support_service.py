"""Builds Support Engineer Console payloads from Eventhouse query results."""

from __future__ import annotations

import math
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from . import queries, support_queries as sq
from .config import Settings
from .repository import Repository
from .support_schemas import (
    AppliedSupportFilters,
    CostAssumption,
    FailureType,
    GroupRow,
    PeriodKpis,
    SeriesPoint,
    SupportFilterOptions,
    SupportOverview,
    TimeStat,
    Trace,
    TraceCheck,
    TraceSpan,
    TraceSummary,
    TransactionPage,
    TransactionRow,
)

ISO = "%Y-%m-%dT%H:%M:%SZ"
VIEW_BY = {"global", "app", "client", "use_case", "agent", "model"}
STATUSES = {"", "FAILED", "SUCCESS"}
DRILL_DIMS = {"", "app", "client", "use_case", "agent", "model"}
GUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
MAX_TRACE_SPANS = 2000
BASELINE_MIN_TRANSACTIONS = 20


class InvalidInput(ValueError):
    """A request value failed validation. The message is a safe error code."""


@dataclass(frozen=True)
class SupportFilters:
    from_utc: datetime
    to_utc: datetime  # exclusive
    environment: str | None = None
    application: str | None = None
    client: str | None = None
    use_case: str | None = None
    agent: str | None = None
    model: str | None = None
    failure_type: str | None = None
    exclude_weekends: bool = False
    view_by: str = "global"

    def __post_init__(self) -> None:
        if self.view_by not in VIEW_BY:
            raise InvalidInput("invalid_view_by")

    @property
    def previous_from_utc(self) -> datetime:
        return self.from_utc - (self.to_utc - self.from_utc)

    @property
    def dim(self) -> str:
        return "app" if self.view_by == "global" else self.view_by

    def query_params(self, bin_seconds: int | None = None) -> dict[str, str]:
        return {
            "p_from": self.from_utc.strftime(ISO),
            "p_to": self.to_utc.strftime(ISO),
            "p_prev_from": self.previous_from_utc.strftime(ISO),
            "p_env": self.environment or "",
            "p_app": self.application or "",
            "p_client": self.client or "",
            "p_use_case": self.use_case or "",
            "p_agent": self.agent or "",
            "p_model": self.model or "",
            "p_failure_type": self.failure_type or "",
            "p_weekdays_only": "true" if self.exclude_weekends else "false",
            "p_bin": timespan(bin_seconds or bucket_seconds(self.from_utc, self.to_utc)),
        }

    def key(self) -> tuple:
        return (self.from_utc, self.to_utc, self.environment, self.application, self.client, self.use_case, self.agent, self.model, self.failure_type, self.exclude_weekends, self.view_by)

    def scope_key(self) -> tuple:
        """Everything except view_by; the explorer does not depend on it."""
        return self.key()[:-1]


def bucket_seconds(from_utc: datetime, to_utc: datetime) -> int:
    """Chart resolution: 5 minutes up to 6 hours, hourly up to 14 days, daily beyond."""
    span = to_utc - from_utc
    if span <= timedelta(hours=6):
        return 300
    if span <= timedelta(days=14):
        return 3600
    return 86400


def timespan(seconds: int) -> str:
    days, rem = divmod(seconds, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, secs = divmod(rem, 60)
    base = f"{hours:02}:{minutes:02}:{secs:02}"
    return f"{days}.{base}" if days else base


def avg_per_transaction(total: int, transactions: int) -> int:
    """Whole tokens per transaction, rounded half up (same rule as the Executive Overview)."""
    return int(total / transactions + 0.5) if transactions else 0


def _round_half_up(value: float, digits: int) -> float:
    """Same rule as the TypeScript path (Math.round on value * 10^digits), so both backends agree to the last digit."""
    scale = 10**digits
    return math.floor(value * scale + 0.5) / scale


def est_cost(input_tokens: int, output_tokens: int, settings: Settings) -> float:
    return _round_half_up((input_tokens * settings.price_input_per_million + output_tokens * settings.price_output_per_million) / 1_000_000, 2)


def _f(value: Any) -> float | None:
    if value is None:
        return None
    number = float(value)
    return None if number != number else _round_half_up(number, 3)  # NaN (empty percentile) becomes null


def _i(value: Any) -> int:
    return int(value) if value is not None else 0


def _kpis(row: dict[str, Any] | None) -> PeriodKpis:
    r = row or {}
    return PeriodKpis(
        transactions=_i(r.get("transactions")),
        agent_calls=_i(r.get("agent_calls")),
        input_tokens=_i(r.get("input_tokens")),
        output_tokens=_i(r.get("output_tokens")),
        total_tokens=_i(r.get("total_tokens")),
        failures=_i(r.get("failures")),
        avg_handling_seconds=_f(r.get("avg_handling_s")),
        p95_handling_seconds=_f(r.get("p95_handling_s")),
    )


def build_overview(repo: Repository, settings: Settings, f: SupportFilters, now: datetime | None = None) -> SupportOverview:
    t = settings.table
    seconds = bucket_seconds(f.from_utc, f.to_utc)
    params = f.query_params(seconds)
    jobs = {
        "kpis": sq.kpis(t),
        "groups": sq.groups(t),
        "time_stats": sq.time_stats(t),
        "series": sq.series(t, f.dim),
        "failure_types": sq.failure_types(t),
    }
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        futures = {name: pool.submit(repo.query, kql, params) for name, kql in jobs.items()}
        results = {name: fut.result() for name, fut in futures.items()}

    by_period = {r["period"]: r for r in results["kpis"]}
    return SupportOverview(
        filters=_applied(f),
        as_of_utc=(now or datetime.now(timezone.utc)).strftime(ISO),
        previous_from_utc=f.previous_from_utc.strftime(ISO),
        bucket_seconds=seconds,
        current=_kpis(by_period.get("cur")),
        previous=_kpis(by_period.get("prev")),
        series=[
            SeriesPoint(
                name=r["name"],
                bucket=r["bucket"],
                transactions=_i(r["transactions"]),
                agent_calls=_i(r["agent_calls"]),
                input_tokens=_i(r["input_tokens"]),
                output_tokens=_i(r["output_tokens"]),
                total_tokens=_i(r["total_tokens"]),
                failures=_i(r["failures"]),
                avg_tokens_per_transaction=avg_per_transaction(_i(r["total_tokens"]), _i(r["transactions"])),
                p95_handling_seconds=_f(r["p95_handling_s"]),
            )
            for r in results["series"]
        ],
        groups=[
            GroupRow(
                dim=r["dim"],
                name=r["name"],
                period=r["period"],
                transactions=_i(r["transactions"]),
                agent_calls=_i(r["agent_calls"]),
                input_tokens=_i(r["input_tokens"]),
                output_tokens=_i(r["output_tokens"]),
                total_tokens=_i(r["total_tokens"]),
                failures=_i(r["failures"]),
                failures_first_half=_i(r["failures_first_half"]),
                failures_second_half=_i(r["failures_second_half"]),
                avg_handling_seconds=_f(r["avg_handling_s"]),
                p95_handling_seconds=_f(r["p95_handling_s"]),
                top_reason=r["top_reason"] or "",
                est_cost_usd=est_cost(_i(r["input_tokens"]), _i(r["output_tokens"]), settings),
            )
            for r in results["groups"]
        ],
        time_stats=[
            TimeStat(grain=r["grain"], key=r["key"], transactions=_i(r["transactions"]), failures=_i(r["failures"]), p95_handling_seconds=_f(r["p95_handling_s"]))
            for r in results["time_stats"]
        ],
        failure_types=[FailureType(name=r["failure_type"], count=_i(r["count"])) for r in results["failure_types"]],
        cost=CostAssumption(input_usd_per_million=settings.price_input_per_million, output_usd_per_million=settings.price_output_per_million),
    )


def _applied(f: SupportFilters) -> AppliedSupportFilters:
    return AppliedSupportFilters(
        from_utc=f.from_utc.strftime(ISO),
        to_utc=f.to_utc.strftime(ISO),
        environment=f.environment,
        application=f.application,
        client=f.client,
        use_case=f.use_case,
        agent=f.agent,
        model=f.model,
        failure_type=f.failure_type,
        exclude_weekends=f.exclude_weekends,
        view_by=f.view_by,
    )


def build_filter_options(repo: Repository, settings: Settings) -> SupportFilterOptions:
    t = settings.table
    with ThreadPoolExecutor(max_workers=2) as pool:
        opts_f = pool.submit(repo.query, sq.filter_options(t), None)
        range_f = pool.submit(repo.query, queries.data_range(t), None)
        rows, rng = opts_f.result(), range_f.result()

    def values(dim: str) -> list[str]:
        return [str(r["value"]) for r in rows if r["dim"] == dim]

    r0 = rng[0] if rng else {}
    mn, mx = r0.get("min_time"), r0.get("max_time")
    return SupportFilterOptions(
        environments=values("environment"),
        applications=values("application"),
        clients=values("client"),
        use_cases=values("use_case"),
        agents=values("agent"),
        models=values("model"),
        failure_types=values("failure_type"),
        data_min_utc=f"{mn}Z" if mn else None,
        data_max_utc=f"{mx}Z" if mx else None,
    )


def build_transactions(
    repo: Repository,
    settings: Settings,
    f: SupportFilters,
    page: int = 1,
    page_size: int = 25,
    search: str = "",
    status: str = "",
    drill_dim: str = "",
    drill_name: str = "",
    sort: str = "time",
    direction: str = "desc",
) -> TransactionPage:
    if status not in STATUSES:
        raise InvalidInput("invalid_status")
    if drill_dim not in DRILL_DIMS:
        raise InvalidInput("invalid_drill")
    if sort not in sq.SORT_COLUMNS or direction not in sq.SORT_DIRECTIONS:
        raise InvalidInput("invalid_sort")
    if page < 1 or not 1 <= page_size <= 100:
        raise InvalidInput("invalid_page")
    params = {
        **f.query_params(),
        "p_search": search.strip(),
        "p_status": status,
        "p_drill_dim": drill_dim,
        "p_drill_name": drill_name,
        "p_offset": str((page - 1) * page_size),
        "p_size": str(page_size),
    }
    t = settings.table
    with ThreadPoolExecutor(max_workers=2) as pool:
        rows_f = pool.submit(repo.query, sq.explorer_rows(t, sort, direction), params)
        count_f = pool.submit(repo.query, sq.explorer_count(t), params)
        rows, counts = rows_f.result(), count_f.result()
    c = counts[0] if counts else {}
    return TransactionPage(
        total=_i(c.get("total")),
        failed=_i(c.get("failed")),
        page=page,
        page_size=page_size,
        rows=[
            TransactionRow(
                transaction_id=r["transaction_id"],
                app_unique_id=r["app_unique_id"] or "",
                started_at=r["started_at"],
                app=r["app"],
                client=r["client"],
                use_case=r["use_case"],
                agent=r["agent"],
                model=r["model"],
                agent_calls=_i(r["agent_calls"]),
                status=r["status"],
                failure_type=r["failure_type"] or "",
                total_tokens=_i(r["total_tokens"]),
                duration_seconds=float(r["duration_s"] or 0),
                spans_error=_i(r["spans_error"]),
                spans_total=_i(r["spans_total"]),
            )
            for r in rows
        ],
    )


def _duration(seconds: float) -> str:
    if seconds >= 3600:
        return f"{seconds / 3600:.2f} hr"
    if seconds >= 60:
        return f"{seconds / 60:.2f} min"
    return f"{seconds:.2f} s"


def _checks(summary: TraceSummary, base: dict[str, Any] | None, max_repeat: int) -> list[TraceCheck]:
    """Anomaly checks against a 28-day baseline of the same application (the dataset's own history, not an external SLA)."""
    have = bool(base) and _i(base.get("transactions")) >= BASELINE_MIN_TRANSACTIONS
    checks = [TraceCheck(check="Path", severity="No baseline", actual="-", expected="-", variance="-", details=f"{summary.agents} agents · {summary.agent_calls} calls")]

    if have:
        p95, avg, mx = float(base["p95_s"]), float(base["avg_s"]), float(base["max_s"])
        diff = summary.duration_seconds - p95
        checks.append(
            TraceCheck(
                check="Latency",
                severity="Anomaly" if diff > 0 else "Normal",
                actual=_duration(summary.duration_seconds),
                expected=f"P95 {_duration(p95)} · Avg {_duration(avg)} · Max {_duration(mx)}",
                variance=f"{'+' if diff >= 0 else '-'}{_duration(abs(diff))}",
                details="Handling time vs the 28-day P95 of the same application",
            )
        )
        tp95, tavg, tmax = float(base["p95_tokens"]), float(base["avg_tokens"]), float(base["max_tokens"])
        tdiff = summary.total_tokens - tp95
        checks.append(
            TraceCheck(
                check="Tokens",
                severity="Anomaly" if tdiff > 0 else "Normal",
                actual=f"{summary.total_tokens:,}",
                expected=f"P95 {tp95:,.0f} · Avg {tavg:,.0f} · Max {tmax:,.0f}",
                variance=f"{'+' if tdiff >= 0 else '-'}{abs(tdiff):,.0f}",
                details="LLM tokens vs the 28-day P95 of the same application",
            )
        )
        rep95 = float(base["p95_repeat"])
        checks.append(
            TraceCheck(
                check="Loop / Repeat",
                severity="Anomaly" if max_repeat > rep95 else "Normal",
                actual=f"{max_repeat}",
                expected=f"P95 {rep95:.0f}",
                variance=f"{max_repeat - rep95:+.0f}",
                details="Most calls to a single agent vs the 28-day P95",
            )
        )
    else:
        for name in ("Latency", "Tokens", "Loop / Repeat"):
            checks.append(TraceCheck(check=name, severity="No baseline", actual="-", expected="-", variance="-", details=f"Fewer than {BASELINE_MIN_TRANSACTIONS} prior transactions for this application"))
    return checks


def build_trace(repo: Repository, settings: Settings, transaction_id: str) -> Trace | None:
    if not GUID.match(transaction_id):
        raise InvalidInput("invalid_transaction_id")
    params = {"p_tx": transaction_id.lower()}
    t = settings.table
    with ThreadPoolExecutor(max_workers=3) as pool:
        spans_f = pool.submit(repo.query, sq.trace_spans(t), params)
        summary_f = pool.submit(repo.query, sq.trace_summary(t), params)
        base_f = pool.submit(repo.query, sq.trace_baseline(t), params)
        spans, summary_rows, base_rows = spans_f.result(), summary_f.result(), base_f.result()
    if not spans or not summary_rows or _i(summary_rows[0].get("spans")) == 0:
        return None
    s = summary_rows[0]
    summary = TraceSummary(
        transaction_id=s["transaction_id"],
        app_unique_id=s["app_unique_id"] or "",
        started_at=s["start_time"],
        day=s["day_utc"],
        duration_seconds=float(s["duration_s"] or 0),
        spans=_i(s["spans"]),
        failed_spans=_i(s["failed_spans"]),
        failed=bool(_i(s["failed"])),
        failure_type=s["failure_type"] or "",
        app=s["app"],
        client=s["client"],
        use_case=s["use_case"],
        environment=s["environment"],
        agent_calls=_i(s["agent_calls"]),
        agents=_i(s["agents"]),
        models=_i(s["models"]),
        input_tokens=_i(s["input_tokens"]),
        output_tokens=_i(s["output_tokens"]),
        total_tokens=_i(s["total_tokens"]),
    )
    return Trace(
        summary=summary,
        checks=_checks(summary, base_rows[0] if base_rows else None, _i(s["max_repeat"])),
        spans=[
            TraceSpan(
                span_order=_i(r["span_order"]),
                span_id=r["span_id"],
                parent_span_id=r["parent_span_id"] or "",
                depth=_i(r["depth"]),
                name=r["name"],
                span_kind=r["span_kind"],
                clock=r["clock"],
                success=bool(r["success"]),
                error_type=r["error_type"] or "",
                error_message=r["error_message"] or "",
                duration_ms=_i(r["duration_ms"]),
                dep_type=r["dep_type"] or "",
                agent=r["agent"] or "",
                model=r["model"] or "",
                input_tokens=_i(r["input_tokens"]),
                output_tokens=_i(r["output_tokens"]),
                total_tokens=_i(r["total_tokens"]),
                raw=r["raw"] or "",
            )
            for r in spans
        ],
        truncated=summary.spans > MAX_TRACE_SPANS,
    )
