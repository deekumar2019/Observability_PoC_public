"""Builds the dashboard payload from Eventhouse query results."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any

from . import queries
from .config import Settings
from .repository import Repository
from .schemas import (
    ApplicationRow,
    ApplicationVolume,
    AppliedFilters,
    ClientRow,
    DailyPoint,
    Dashboard,
    Entity,
    FilterOptions,
    Kpis,
)

ISO = "%Y-%m-%dT%H:%M:%SZ"


@dataclass(frozen=True)
class Filters:
    from_utc: datetime
    to_utc: datetime  # exclusive
    environment: str | None = None
    client: str | None = None
    application: str | None = None

    def query_params(self) -> dict[str, str]:
        return {
            "p_from": self.from_utc.strftime(ISO),
            "p_to": self.to_utc.strftime(ISO),
            "p_env": self.environment or "",
            "p_client": self.client or "",
            "p_app": self.application or "",
        }

    def key(self) -> tuple:
        return (self.from_utc, self.to_utc, self.environment, self.client, self.application)


def avg_per_transaction(total: int, transactions: int) -> int:
    """Whole tokens per transaction, rounded half up (the dashboard shows integers)."""
    return int(total / transactions + 0.5) if transactions else 0


def _ratio(numerator: int, denominator: int) -> float | None:
    return numerator / denominator if denominator else None


def _entity(rows: list[dict[str, Any]], dim: str) -> Entity:
    row = next((r for r in rows if r["dim"] == dim), None)
    total = int(row["total"]) if row else 0
    active = int(row["active"]) if row else 0
    new = int(row["new_in_period"]) if row else 0
    return Entity(total=total, active=active, inactive=total - active, new_in_period=new)


def _fill_days(rows: list[dict[str, Any]]) -> list[DailyPoint]:
    """One point per day between the first and last day that has data; gaps inside the range become zero days.
    Days outside the observed range are not invented."""
    by_day = {r["day"]: r for r in rows}
    if not by_day:
        return []
    days = sorted(by_day)
    cur, last = date.fromisoformat(days[0]), date.fromisoformat(days[-1])
    out: list[DailyPoint] = []
    while cur <= last:
        r = by_day.get(cur.isoformat())
        tx = int(r["transactions"]) if r else 0
        bf = int(r["business_failures"]) if r else 0
        out.append(
            DailyPoint(
                date=cur.isoformat(),
                transactions=tx,
                business_failures=bf,
                input_tokens=int(r["input_tokens"]) if r else 0,
                output_tokens=int(r["output_tokens"]) if r else 0,
                automation_success_rate=(1 - bf / tx) if tx else None,
            )
        )
        cur += timedelta(days=1)
    return out


def build_dashboard(repo: Repository, settings: Settings, f: Filters, now: datetime | None = None) -> Dashboard:
    t = settings.table
    params = f.query_params()
    jobs = {
        "summary": queries.summary(t),
        "entities": queries.entities(t),
        "daily": queries.daily(t),
        "by_app": queries.by_application(t),
        "clients": queries.top_clients(t),
        "apps": queries.active_clients_by_application(t),
    }
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        futures = {name: pool.submit(repo.query, kql, params) for name, kql in jobs.items()}
        results = {name: fut.result() for name, fut in futures.items()}

    s = results["summary"][0] if results["summary"] else {}
    tx = int(s.get("transactions", 0))
    failures = int(s.get("business_failures", 0))
    inp, out, tot = int(s.get("input_tokens", 0)), int(s.get("output_tokens", 0)), int(s.get("total_tokens", 0))
    ent = results["entities"]

    kpis = Kpis(
        applications=_entity(ent, "application"),
        agents=_entity(ent, "agent"),
        clients=_entity(ent, "client"),
        use_cases=_entity(ent, "use_case"),
        automation_success_rate=(1 - failures / tx) if tx else None,
        transaction_volume=tx,
        total_tokens=tot,
        input_tokens=inp,
        output_tokens=out,
        token_output_ratio=_ratio(out, tot),
    )
    return Dashboard(
        filters=AppliedFilters(
            from_utc=f.from_utc.strftime(ISO),
            to_utc=f.to_utc.strftime(ISO),
            environment=f.environment,
            client=f.client,
            application=f.application,
        ),
        as_of_utc=(now or datetime.now(timezone.utc)).strftime(ISO),
        kpis=kpis,
        daily=_fill_days(results["daily"]),
        by_application=[ApplicationVolume(application=r["application"], transactions=int(r["transactions"])) for r in results["by_app"]],
        top_clients=[
            ClientRow(
                client=r["client"],
                total_tokens=int(r["total_tokens"]),
                input_tokens=int(r["input_tokens"]),
                output_tokens=int(r["output_tokens"]),
                transaction_volume=int(r["transactions"]),
                avg_tokens_per_transaction=avg_per_transaction(int(r["total_tokens"]), int(r["transactions"])),
            )
            for r in results["clients"]
        ],
        active_clients_by_application=[
            ApplicationRow(
                application=r["application"],
                active_clients=int(r["active_clients"]),
                active_agents=int(r["active_agents"]),
                transaction_volume=int(r["transactions"]),
                total_tokens=int(r["total_tokens"]),
                input_tokens=int(r["input_tokens"]),
                output_tokens=int(r["output_tokens"]),
                avg_tokens_per_transaction=avg_per_transaction(int(r["total_tokens"]), int(r["transactions"])),
            )
            for r in results["apps"]
        ],
    )


def build_filter_options(repo: Repository, settings: Settings) -> FilterOptions:
    t = settings.table
    with ThreadPoolExecutor(max_workers=2) as pool:
        opts_f = pool.submit(repo.query, queries.filter_options(t), None)
        range_f = pool.submit(repo.query, queries.data_range(t), None)
        rows, rng = opts_f.result(), range_f.result()

    def values(dim: str) -> list[str]:
        return [str(r["value"]) for r in rows if r["dim"] == dim]

    r0 = rng[0] if rng else {}
    mn, mx = r0.get("min_time"), r0.get("max_time")
    return FilterOptions(
        environments=values("environment"),
        clients=values("client"),
        applications=values("application"),
        data_min_utc=f"{mn}Z" if mn else None,
        data_max_utc=f"{mx}Z" if mx else None,
    )
