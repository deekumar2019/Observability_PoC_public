from __future__ import annotations

import importlib.util
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app import queries, support_queries as sq, support_service as ss
from app.config import Settings
from app.main import create_app
from app.repository import SourceUnavailable

SETTINGS = Settings(cache_ttl_seconds=60)
T = SETTINGS.table
NOW = datetime(2026, 12, 7, 15, 30, 12, tzinfo=timezone.utc)
TX = "9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4"
FROM = datetime(2026, 11, 23, tzinfo=timezone.utc)
TO = datetime(2026, 11, 30, tzinfo=timezone.utc)


def _group(dim: str, name: str, period: str, tx: int, failures: int) -> dict[str, Any]:
    return dict(
        period=period, dim=dim, name=name, transactions=tx, agent_calls=tx * 2, input_tokens=1_000_000, output_tokens=500_000, total_tokens=1_500_000,
        failures=failures, failures_first_half=failures, failures_second_half=0, avg_handling_s=100.0, p95_handling_s=float("nan"), top_reason="BusinessFailure" if failures else "",
    )


BASELINE = dict(transactions=500, p95_s=60.0, avg_s=20.0, max_s=900.0, p95_tokens=2000.0, avg_tokens=1000.0, max_tokens=9000.0, p95_repeat=1.0)
SUMMARY = dict(
    transaction_id=TX, app_unique_id="1000000001", start_time="2026-11-30T23:17:27Z", day_utc="2026-11-30", duration_s=120.0, spans=13, failed_spans=2, failed=1, failure_type="BusinessFailure",
    app="ExceptionTriage", client="Contoso Ltd", use_case="Logger", environment="Prod", agent_calls=7, agents=4, models=1, input_tokens=3000, output_tokens=500, total_tokens=3500, max_repeat=3,
)
SPAN = dict(
    span_order=1, span_id="s1", parent_span_id=None, depth=0, name="Root", span_kind="Root", clock="23:17:27.883", success=True, error_type="", error_message="",
    duration_ms=1000, dep_type="InProc", agent="", model="", input_tokens=0, output_tokens=0, total_tokens=0, raw="{}",
)
TX_ROW = dict(
    transaction_id=TX, app_unique_id="1000000001", started_at="2026-11-30T23:17:27Z", app="A", client="C", use_case="U", agent="X Agent", model="", agent_calls=4, status="FAILED",
    failure_type="BusinessFailure", total_tokens=10, duration_s=20.65, spans_error=3, spans_total=29,
)


class FakeRepo:
    def __init__(self, fail: str | None = None, spans: list[dict[str, Any]] | None = None, baseline: dict[str, Any] | None = BASELINE):
        self.calls: list[tuple[str, dict[str, str] | None]] = []
        self.fail = fail
        self.rows: dict[str, list[dict[str, Any]]] = {
            sq.kpis(T): [
                dict(period="cur", transactions=1380, agent_calls=2760, input_tokens=1000, output_tokens=100, total_tokens=1100, failures=12, avg_handling_s=120.5, p95_handling_s=270.7),
                dict(period="prev", transactions=1420, agent_calls=2840, input_tokens=900, output_tokens=90, total_tokens=990, failures=10, avg_handling_s=110.0, p95_handling_s=250.0),
            ],
            sq.groups(T): [_group("app", "ExceptionTriage", "cur", 1380, 12), _group("agent", "Review Agent", "cur", 300, 0)],
            sq.time_stats(T): [dict(grain="day", key="2026-11-24", transactions=700, failures=7, p95_handling_s=280.0)],
            sq.failure_types(T): [dict(failure_type="BusinessFailure", count=11)],
            sq.filter_options(T): [dict(dim="environment", value="Prod"), dict(dim="agent", value="Review Agent"), dict(dim="failure_type", value="BusinessFailure"), dict(dim="use_case", value="Logger")],
            queries.data_range(T): [dict(min_time="2026-11-20T00:42:48", max_time="2026-11-30T23:59:56")],
            sq.explorer_rows(T, "time", "desc"): [TX_ROW],
            sq.explorer_count(T): [dict(total=89, failed=89)],
            sq.trace_spans(T): spans if spans is not None else [SPAN],
            sq.trace_summary(T): [SUMMARY],
            sq.trace_baseline(T): [baseline] if baseline else [],
        }
        for dim in sq.VIEW_DIMS:
            self.rows[sq.series(T, dim)] = [dict(name="X", bucket="2026-11-24T00:00:00Z", transactions=3, agent_calls=6, input_tokens=100, output_tokens=10, total_tokens=110, failures=1, p95_handling_s=12.3456)]

    def query(self, kql: str, params: dict[str, str] | None = None):
        self.calls.append((kql, params))
        if self.fail:
            raise SourceUnavailable(self.fail)
        return self.rows[kql]


def filters(**kw: Any) -> ss.SupportFilters:
    return ss.SupportFilters(kw.pop("from_utc", FROM), kw.pop("to_utc", TO), **kw)


# --- query safety -----------------------------------------------------------------------------------------------

ALL_QUERIES = {
    "kpis": sq.kpis(T),
    "groups": sq.groups(T),
    "time_stats": sq.time_stats(T),
    "failure_types": sq.failure_types(T),
    "explorer_count": sq.explorer_count(T),
    "trace_spans": sq.trace_spans(T),
    "trace_summary": sq.trace_summary(T),
    "trace_baseline": sq.trace_baseline(T),
    **{f"series:{d}": sq.series(T, d) for d in sq.VIEW_DIMS},
    **{f"explorer:{c}:{d}": sq.explorer_rows(T, c, d) for c in sq.SORT_COLUMNS for d in sq.SORT_DIRECTIONS},
}


@pytest.mark.parametrize("name", list(ALL_QUERIES))
def test_every_parameter_a_query_uses_is_declared_and_no_value_is_interpolated(name: str):
    kql = ALL_QUERIES[name]
    declared = set(re.findall(r"(p_\w+):", kql.split(";", 1)[0]))
    used = set(re.findall(r"\bp_\w+\b", kql.split(";", 1)[1])) if ";" in kql else set()
    assert used <= declared
    assert f"['{T}']" in kql


def test_dimension_sort_and_direction_come_from_whitelists():
    with pytest.raises(KeyError):
        sq.series(T, "app; drop table x")
    with pytest.raises(KeyError):
        sq.explorer_rows(T, "time; drop", "desc")
    with pytest.raises(ValueError):
        sq.explorer_rows(T, "time", "desc; drop")


def test_failed_spans_take_their_error_details_from_the_transaction_columns_and_invoke_spans_are_classified():
    # exception_message / error_type are empty on failed spans in this data; the detail lives in transaction_error_*.
    kql = sq.trace_spans(T)
    assert 'iff(success == false and transaction_error_type != "null", transaction_error_type, "")' in kql
    assert 'iff(success == false and transaction_error_message != "null", transaction_error_message, "")' in kql
    assert 'gen_ai_operation_name startswith "invoke_", "Invoke"' in kql
    assert kql.index('startswith "invoke_agent"') < kql.index('startswith "invoke_", "Invoke"')  # Agent wins over Invoke
    assert kql.index("extend raw = tostring(pack_all())") < kql.index("extend span_kind")  # raw JSON holds stored columns only


def test_app_unique_id_comes_from_the_non_null_agent_request_id_and_is_searchable():
    assert 'take_anyif(agent_request_id, agent_request_id != "null" and agent_request_id != "")' in sq.explorer_rows(T)
    assert "app_unique_id contains p_search" in sq.explorer_count(T)


def test_agent_and_model_views_expand_the_sets_and_others_do_not():
    assert "mv-expand name = agents" in sq.series(T, "agent")
    assert "mv-expand name = models" in sq.series(T, "model")
    assert "mv-expand" not in sq.series(T, "app")


def test_no_kql_reserved_words_are_used_as_output_columns():
    # `kind`, `time` and `date` are reserved in KQL and failed on the live Eventhouse.
    for kql in ALL_QUERIES.values():
        assert not re.search(r"\|\s*(project|extend)[^|]*\b(kind|time|date)\s*=", kql)


def test_generated_typescript_queries_are_up_to_date():
    path = Path(__file__).resolve().parents[2] / "scripts" / "gen_support_kql.py"
    spec = importlib.util.spec_from_file_location("gen_support_kql", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.TARGET.read_text(encoding="utf-8") == module.render()


# --- service ----------------------------------------------------------------------------------------------------


def test_bucket_size_follows_the_range_and_timespan_literals():
    assert ss.bucket_seconds(FROM, FROM + timedelta(hours=2)) == 300
    assert ss.bucket_seconds(FROM, FROM + timedelta(days=7)) == 3600
    assert ss.bucket_seconds(FROM, FROM + timedelta(days=30)) == 86400
    assert [ss.timespan(s) for s in (300, 3600, 86400)] == ["00:05:00", "01:00:00", "1.00:00:00"]


def test_previous_period_is_the_same_length_immediately_before():
    p = filters().query_params()
    assert p["p_prev_from"] == "2026-11-16T00:00:00Z"
    assert p["p_from"] == "2026-11-23T00:00:00Z" and p["p_to"] == "2026-11-30T00:00:00Z"
    assert p["p_weekdays_only"] == "false" and filters(exclude_weekends=True).query_params()["p_weekdays_only"] == "true"


def test_overview_maps_every_section_and_estimates_cost_from_assumed_prices():
    o = ss.build_overview(FakeRepo(), SETTINGS, filters(environment="Prod", view_by="agent"), now=NOW)
    assert o.current.transactions == 1380 and o.previous.transactions == 1420 and o.current.failures == 12
    assert o.bucket_seconds == 3600 and o.filters.view_by == "agent" and o.filters.environment == "Prod"
    assert o.series[0].avg_tokens_per_transaction == 37 and o.series[0].p95_handling_seconds == 12.346
    app = next(g for g in o.groups if g.dim == "app")
    assert app.est_cost_usd == 6.0  # 1M in x $2 + 0.5M out x $8
    assert app.p95_handling_seconds is None  # NaN percentile becomes null, never NaN
    assert o.failure_types[0].count == 11 and o.cost.input_usd_per_million == 2.0


def test_overview_runs_the_series_query_for_the_chosen_dimension_and_global_means_app():
    repo = FakeRepo()
    ss.build_overview(repo, SETTINGS, filters(view_by="global"), now=NOW)
    assert sq.series(T, "app") in [kql for kql, _ in repo.calls]
    repo = FakeRepo()
    ss.build_overview(repo, SETTINGS, filters(view_by="model"), now=NOW)
    assert sq.series(T, "model") in [kql for kql, _ in repo.calls]


def test_invalid_view_by_is_rejected():
    with pytest.raises(ss.InvalidInput, match="invalid_view_by"):
        filters(view_by="x")


def test_filter_options_cover_all_nine_filters_and_the_data_range():
    o = ss.build_filter_options(FakeRepo(), SETTINGS)
    assert o.environments == ["Prod"] and o.agents == ["Review Agent"] and o.failure_types == ["BusinessFailure"] and o.use_cases == ["Logger"]
    assert o.data_min_utc == "2026-11-20T00:42:48Z" and o.data_max_utc == "2026-11-30T23:59:56Z"


def test_transactions_page_offsets_and_maps_rows():
    repo = FakeRepo()
    page = ss.build_transactions(repo, SETTINGS, filters(), page=3, page_size=25, search=" x ", status="FAILED", drill_dim="agent", drill_name="X Agent")
    params = next(p for kql, p in repo.calls if kql == sq.explorer_rows(T, "time", "desc"))
    assert params["p_offset"] == "50" and params["p_size"] == "25" and params["p_search"] == "x"
    assert params["p_status"] == "FAILED" and params["p_drill_dim"] == "agent" and params["p_drill_name"] == "X Agent"
    assert page.total == 89 and page.failed == 89 and page.rows[0].duration_seconds == 20.65 and page.rows[0].spans_error == 3
    assert page.rows[0].app_unique_id == "1000000001"


@pytest.mark.parametrize(
    "kw,code",
    [({"page": 0}, "invalid_page"), ({"page_size": 101}, "invalid_page"), ({"status": "x"}, "invalid_status"), ({"drill_dim": "x"}, "invalid_drill"), ({"sort": "x"}, "invalid_sort"), ({"direction": "x"}, "invalid_sort")],
)
def test_transactions_rejects_invalid_requests(kw: dict[str, Any], code: str):
    with pytest.raises(ss.InvalidInput, match=code):
        ss.build_transactions(FakeRepo(), SETTINGS, filters(), **kw)


def test_trace_validates_the_id_and_returns_none_when_unknown():
    with pytest.raises(ss.InvalidInput, match="invalid_transaction_id"):
        ss.build_trace(FakeRepo(), SETTINGS, "not-a-guid")
    assert ss.build_trace(FakeRepo(spans=[]), SETTINGS, TX) is None


def test_trace_maps_summary_spans_and_anomaly_checks_against_the_baseline():
    t = ss.build_trace(FakeRepo(), SETTINGS, TX.upper())
    assert t is not None and t.summary.failed and t.summary.failure_type == "BusinessFailure" and t.spans[0].parent_span_id == "" and not t.truncated
    assert t.summary.app_unique_id == "1000000001"
    by = {c.check: c for c in t.checks}
    assert by["Path"].severity == "No baseline" and by["Path"].details == "4 agents · 7 calls"
    assert (by["Latency"].severity, by["Latency"].variance) == ("Anomaly", "+1.00 min")  # 120 s vs P95 60 s
    assert by["Latency"].expected == "P95 1.00 min · Avg 20.00 s · Max 15.00 min"
    assert (by["Tokens"].severity, by["Tokens"].variance) == ("Anomaly", "+1,500")
    assert (by["Loop / Repeat"].severity, by["Loop / Repeat"].variance) == ("Anomaly", "+2")


def test_checks_are_normal_below_the_p95_and_have_no_baseline_with_too_little_history():
    normal = ss.build_trace(FakeRepo(baseline={**BASELINE, "p95_s": 300.0, "p95_tokens": 9000.0, "p95_repeat": 5.0}), SETTINGS, TX)
    assert {c.check: c.severity for c in normal.checks} == {"Path": "No baseline", "Latency": "Normal", "Tokens": "Normal", "Loop / Repeat": "Normal"}
    few = ss.build_trace(FakeRepo(baseline={**BASELINE, "transactions": 5}), SETTINGS, TX)
    assert all(c.severity == "No baseline" for c in few.checks)
    none = ss.build_trace(FakeRepo(baseline=None), SETTINGS, TX)
    assert all(c.severity == "No baseline" for c in none.checks)


# --- API --------------------------------------------------------------------------------------------------------


def client(repo: FakeRepo | None = None) -> tuple[TestClient, FakeRepo]:
    repo = repo or FakeRepo()
    return TestClient(create_app(repo=repo, settings=SETTINGS, clock=lambda: NOW)), repo


def test_api_overview_returns_camel_case_and_passes_every_filter_as_a_parameter():
    c, repo = client()
    r = c.get(
        "/api/support/overview",
        params={"from": "2026-11-23T00:00:00Z", "to": "2026-11-30T00:00:00Z", "environment": "Prod", "application": "A", "client": "C", "use_case": "U", "agent": "G", "model": "M", "failure_type": "F", "exclude_weekends": "true", "view_by": "client"},
    )
    assert r.status_code == 200
    j = r.json()
    assert {"current", "previous", "series", "groups", "timeStats", "failureTypes", "bucketSeconds", "cost"} <= set(j)
    assert j["filters"]["viewBy"] == "client" and j["filters"]["excludeWeekends"] is True
    params = repo.calls[0][1]
    assert (params["p_env"], params["p_app"], params["p_client"], params["p_use_case"], params["p_agent"], params["p_model"], params["p_failure_type"], params["p_weekdays_only"]) == ("Prod", "A", "C", "U", "G", "M", "F", "true")


def test_api_rejects_bad_input_with_safe_codes():
    c, _ = client()
    assert c.get("/api/support/overview", params={"view_by": "x"}).json() == {"detail": {"code": "invalid_view_by"}}
    assert c.get("/api/support/overview", params={"from": "2026-11-30T00:00:00Z", "to": "2026-11-23T00:00:00Z"}).status_code == 400
    assert c.get("/api/support/transactions", params={"page_size": 500}).json() == {"detail": {"code": "invalid_page"}}
    assert c.get("/api/support/transactions", params={"search": "x" * 101}).status_code == 400
    assert c.get("/api/support/trace", params={"transaction_id": "nope"}).json() == {"detail": {"code": "invalid_transaction_id"}}


def test_api_transactions_trace_and_not_found():
    c, _ = client()
    j = c.get("/api/support/transactions", params={"from": "2026-11-23T00:00:00Z", "to": "2026-11-30T00:00:00Z"}).json()
    assert j["total"] == 89 and j["rows"][0]["transactionId"] == TX and j["pageSize"] == 25
    t = c.get("/api/support/trace", params={"transaction_id": TX}).json()
    assert t["summary"]["failed"] is True and t["spans"][0]["spanKind"] == "Root"
    missing, _ = client(FakeRepo(spans=[]))
    assert missing.get("/api/support/trace", params={"transaction_id": TX}).json() == {"detail": {"code": "not_found"}}


def test_api_filters_and_source_failures_map_to_503():
    c, _ = client()
    assert c.get("/api/support/filters").json()["useCases"] == ["Logger"]
    down, _ = client(FakeRepo(fail="forbidden"))
    r = down.get("/api/support/overview", params={"from": "2026-11-23T00:00:00Z", "to": "2026-11-30T00:00:00Z"})
    assert r.status_code == 503 and r.json() == {"detail": {"code": "forbidden"}}
