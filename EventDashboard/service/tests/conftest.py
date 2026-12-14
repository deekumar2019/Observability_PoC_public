from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pytest

from app import queries
from app.config import Settings
from app.repository import SourceUnavailable

SETTINGS = Settings(cache_ttl_seconds=60)
T = SETTINGS.table
NOW = datetime(2026, 12, 7, 15, 30, 12, tzinfo=timezone.utc)


class FakeRepo:
    """Returns canned rows per query and records every call (query text + parameters)."""

    def __init__(self, rows: dict[str, list[dict[str, Any]]] | None = None, fail: str | None = None):
        self.calls: list[tuple[str, dict[str, str] | None]] = []
        self.fail = fail
        self.rows = {
            queries.summary(T): [dict(transactions=1000, business_failures=1, input_tokens=600, output_tokens=400, total_tokens=1000)],
            queries.entities(T): [
                dict(dim="application", total=3, active=3, new_in_period=0),
                dict(dim="agent", total=36, active=36, new_in_period=1),
                dict(dim="client", total=74, active=67, new_in_period=1),
                dict(dim="use_case", total=7, active=4, new_in_period=0),
            ],
            queries.daily(T): [
                dict(day="2026-11-16", transactions=100, business_failures=1, input_tokens=10, output_tokens=5),
                dict(day="2026-11-18", transactions=200, business_failures=0, input_tokens=20, output_tokens=10),
            ],
            queries.by_application(T): [dict(application="IntakeApp", transactions=700), dict(application="AppHelpDesk", transactions=300)],
            queries.top_clients(T): [dict(client="Northwind", transactions=3, input_tokens=2, output_tokens=2, total_tokens=4)],
            queries.active_clients_by_application(T): [
                dict(application="IntakeApp", active_clients=19, active_agents=10, transactions=3, input_tokens=2, output_tokens=2, total_tokens=5)
            ],
            queries.filter_options(T): [
                dict(dim="environment", value="Prod"),
                dict(dim="client", value="Northwind"),
                dict(dim="client", value="Fabrikam"),
                dict(dim="application", value="IntakeApp"),
            ],
            queries.data_range(T): [dict(min_time="2026-11-20T00:42:48", max_time="2026-11-30T23:59:56")],
        }
        if rows:
            self.rows.update(rows)

    def query(self, kql: str, params: dict[str, str] | None = None):
        self.calls.append((kql, params))
        if self.fail:
            raise SourceUnavailable(self.fail)
        return self.rows[kql]


@pytest.fixture
def repo() -> FakeRepo:
    return FakeRepo()
