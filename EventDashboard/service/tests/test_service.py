from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app import queries
from app.config import Settings, load_settings
from app.service import Filters, avg_per_transaction, build_dashboard, build_filter_options

from .conftest import NOW, SETTINGS, FakeRepo

F = Filters(datetime(2026, 11, 16, tzinfo=timezone.utc), datetime(2026, 11, 30, tzinfo=timezone.utc), "Prod", None, None)


def test_every_dashboard_query_is_fully_parameterised(repo):
    for kql in (queries.summary("t"), queries.entities("t"), queries.daily("t"), queries.by_application("t"), queries.top_clients("t"), queries.active_clients_by_application("t")):
        assert kql.startswith("declare query_parameters(p_from:datetime, p_to:datetime, p_env:string, p_client:string, p_app:string);")
        assert "['t']" in kql
    # user values never appear in query text: they travel as parameters
    build_dashboard(repo, SETTINGS, Filters(F.from_utc, F.to_utc, 'x" | drop', None, None))
    assert all('drop' not in kql for kql, _ in repo.calls)
    assert all(p["p_env"] == 'x" | drop' for _, p in repo.calls)


def test_tokens_are_counted_on_llm_spans_only_and_clients_are_ranked_with_a_valid_sort():
    assert 'sumif(total_tokens, gen_ai_operation_name == "chat.completions")' in queries.summary("t")
    top = queries.top_clients("t", limit=10)
    assert "| order by total_tokens desc, client asc" in top and top.rstrip().endswith("| take 10")


def test_settings_reject_unsafe_table_names_and_uris():
    with pytest.raises(ValueError):
        load_settings({"EVENTHOUSE_TABLE": "t'] | drop table x //"})
    with pytest.raises(ValueError):
        load_settings({"EVENTHOUSE_QUERY_URI": "http://insecure.example"})
    with pytest.raises(ValueError):
        Settings(auth_mode="password").validate()
    assert load_settings({}).table == "sample_obs_data"


def test_kpis_are_derived_from_query_rows(repo):
    d = build_dashboard(repo, SETTINGS, F, now=NOW)
    k = d.kpis
    assert (k.transaction_volume, k.total_tokens, k.input_tokens, k.output_tokens) == (1000, 1000, 600, 400)
    assert k.automation_success_rate == pytest.approx(0.999)
    assert k.token_output_ratio == pytest.approx(0.4)
    assert (k.clients.total, k.clients.active, k.clients.inactive, k.clients.new_in_period) == (74, 67, 7, 1)
    assert (k.use_cases.total, k.use_cases.inactive) == (7, 3)
    assert d.as_of_utc == "2026-12-07T15:30:12Z"


def test_empty_window_yields_nulls_not_nan_or_division_errors():
    empty = FakeRepo(
        {
            queries.summary(SETTINGS.table): [dict(transactions=0, business_failures=0, input_tokens=0, output_tokens=0, total_tokens=0)],
            queries.entities(SETTINGS.table): [],
            queries.daily(SETTINGS.table): [],
            queries.by_application(SETTINGS.table): [],
            queries.top_clients(SETTINGS.table): [],
            queries.active_clients_by_application(SETTINGS.table): [],
        }
    )
    d = build_dashboard(empty, SETTINGS, F, now=NOW)
    assert d.kpis.automation_success_rate is None and d.kpis.token_output_ratio is None
    assert d.kpis.applications.total == 0 and d.daily == [] and d.top_clients == []


def test_daily_series_fills_gaps_inside_the_observed_range_only(repo):
    d = build_dashboard(repo, SETTINGS, F, now=NOW)
    assert [p.date for p in d.daily] == ["2026-11-16", "2026-11-17", "2026-11-18"]
    gap = d.daily[1]
    assert (gap.transactions, gap.input_tokens, gap.automation_success_rate) == (0, 0, None)
    assert d.daily[0].automation_success_rate == pytest.approx(0.99)


def test_average_tokens_per_transaction_rounds_half_up_and_guards_zero():
    assert avg_per_transaction(5, 2) == 3  # 2.5 -> 3 (not banker's rounding)
    assert avg_per_transaction(4_998_035_050, 136_801) == 36_535
    assert avg_per_transaction(10, 0) == 0


def test_tables_map_every_column(repo):
    d = build_dashboard(repo, SETTINGS, F, now=NOW)
    c = d.top_clients[0]
    assert (c.client, c.total_tokens, c.transaction_volume, c.avg_tokens_per_transaction) == ("Northwind", 4, 3, 1)
    a = d.active_clients_by_application[0]
    assert (a.application, a.active_clients, a.active_agents, a.total_tokens, a.avg_tokens_per_transaction) == ("IntakeApp", 19, 10, 5, 2)
    assert [(r.application, r.transactions) for r in d.by_application] == [("IntakeApp", 700), ("AppHelpDesk", 300)]


def test_filter_options_and_data_range(repo):
    o = build_filter_options(repo, SETTINGS)
    assert (o.environments, o.clients, o.applications) == (["Prod"], ["Northwind", "Fabrikam"], ["IntakeApp"])
    assert (o.data_min_utc, o.data_max_utc) == ("2026-11-20T00:42:48Z", "2026-11-30T23:59:56Z")
