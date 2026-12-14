from __future__ import annotations

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import TtlCache, create_app

from .conftest import NOW, SETTINGS, FakeRepo


def client(repo=None, **kw) -> tuple[TestClient, FakeRepo]:
    repo = repo or FakeRepo()
    return TestClient(create_app(repo=repo, settings=SETTINGS, clock=lambda: NOW, **kw)), repo


def test_dashboard_defaults_to_the_last_14_days_through_today_and_returns_camel_case():
    c, repo = client()
    r = c.get("/api/dashboard")
    assert r.status_code == 200
    j = r.json()
    assert j["filters"] == {"fromUtc": "2025-01-01T00:00:00Z".replace("2025-01-01", "2026-11-24"), "toUtc": "2026-12-08T00:00:00Z", "environment": None, "client": None, "application": None}
    assert {"kpis", "daily", "byApplication", "topClients", "activeClientsByApplication", "asOfUtc"} <= set(j)
    assert j["kpis"]["automationSuccessRate"] == pytest.approx(0.999)
    assert j["kpis"]["clients"]["newInPeriod"] == 1
    assert repo.calls[0][1]["p_from"] == "2026-11-24T00:00:00Z"


def test_all_four_filters_reach_the_query_as_parameters():
    c, repo = client()
    r = c.get("/api/dashboard", params={"from": "2026-11-16T00:00:00Z", "to": "2026-12-01T00:00:00Z", "environment": "Prod", "client": "Northwind", "application": "IntakeApp"})
    assert r.status_code == 200
    assert {tuple(sorted(p.items())) for _, p in repo.calls} == {
        tuple(sorted({"p_from": "2026-11-16T00:00:00Z", "p_to": "2026-12-01T00:00:00Z", "p_env": "Prod", "p_client": "Northwind", "p_app": "IntakeApp"}.items()))
    }
    assert r.json()["filters"]["client"] == "Northwind"


def test_blank_filters_mean_all():
    c, repo = client()
    c.get("/api/dashboard", params={"environment": " ", "client": "", "application": ""})
    assert all(p["p_env"] == p["p_client"] == p["p_app"] == "" for _, p in repo.calls)


@pytest.mark.parametrize(
    "params,code",
    [
        ({"from": "2026-12-01T00:00:00Z", "to": "2026-11-01T00:00:00Z"}, "invalid_range"),
        ({"from": "2026-11-01T00:00:00Z", "to": "2026-11-01T00:00:00Z"}, "invalid_range"),
        ({"from": "2024-01-01T00:00:00Z", "to": "2026-01-01T00:00:00Z"}, "range_too_large"),
        ({"client": "bad\nvalue"}, "invalid_filter"),
        ({"application": "x" * 101}, "invalid_filter"),
    ],
)
def test_invalid_input_is_rejected_before_any_query(params, code):
    c, repo = client()
    r = c.get("/api/dashboard", params=params)
    assert r.status_code == 400 and r.json()["detail"]["code"] == code
    assert repo.calls == []


def test_malformed_dates_are_rejected_by_validation():
    c, repo = client()
    assert c.get("/api/dashboard", params={"from": "yesterday"}).status_code == 422
    assert repo.calls == []


def test_identical_requests_are_served_from_cache():
    c, repo = client()
    c.get("/api/dashboard", params={"environment": "Prod"})
    n = len(repo.calls)
    c.get("/api/dashboard", params={"environment": "Prod"})
    assert len(repo.calls) == n
    c.get("/api/dashboard", params={"environment": "Dev"})
    assert len(repo.calls) > n


def test_source_failures_return_a_safe_code_and_are_not_cached():
    bad = FakeRepo(fail="not_signed_in")
    c, _ = client(bad)
    r = c.get("/api/dashboard")
    assert r.status_code == 503 and r.json() == {"detail": {"code": "not_signed_in"}}
    bad.fail = None
    assert c.get("/api/dashboard").status_code == 200


def test_filters_endpoint_and_health():
    c, _ = client()
    f = c.get("/api/filters").json()
    assert f["environments"] == ["Prod"] and f["clients"] == ["Northwind", "Fabrikam"] and f["dataMaxUtc"] == "2026-11-30T23:59:56Z"
    assert c.get("/api/health").json() == {"status": "ok", "table": "sample_obs_data", "database": "eh_observability"}


def test_api_docs_are_not_exposed():
    c, _ = client()
    assert c.get("/docs").status_code == 404 and c.get("/openapi.json").status_code == 404


def test_ttl_cache_expires_and_is_bounded():
    t = [0.0]
    cache = TtlCache(10, clock=lambda: t[0])
    cache.put("a", 1)
    assert cache.get("a") == 1
    t[0] = 11
    assert cache.get("a") is None
    for i in range(150):
        cache.put(i, i)
    assert cache.get(0) is None and cache.get(149) == 149
