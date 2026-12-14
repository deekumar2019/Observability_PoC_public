"""FastAPI service for the EventDashboard frontend. Read-only; binds to loopback by default."""

from __future__ import annotations

import re
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Callable

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse

from .config import Settings, load_settings
from .repository import KustoRepository, Repository, SourceUnavailable
from .schemas import Dashboard, FilterOptions
from .service import Filters, build_dashboard, build_filter_options
from .support_schemas import SupportFilterOptions, SupportOverview, Trace, TransactionPage
from .support_service import (
    InvalidInput,
    SupportFilters,
    build_filter_options as build_support_filter_options,
    build_overview,
    build_trace,
    build_transactions,
)

_TEXT = re.compile(r"^[^\x00-\x1f\x7f]{1,100}$")
_MAX_CACHE = 100
FILTER_CACHE_SECONDS = 300


class TtlCache:
    def __init__(self, ttl: int, clock: Callable[[], float] = time.monotonic):
        self._ttl, self._clock = ttl, clock
        self._items: dict[object, tuple[float, object]] = {}
        self._lock = threading.Lock()

    def get(self, key: object):
        with self._lock:
            hit = self._items.get(key)
            if hit and self._clock() - hit[0] < self._ttl:
                return hit[1]
            self._items.pop(key, None)
            return None

    def put(self, key: object, value: object) -> None:
        with self._lock:
            self._items[key] = (self._clock(), value)
            while len(self._items) > _MAX_CACHE:
                self._items.pop(next(iter(self._items)))


def _utc(value: datetime) -> datetime:
    return (value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)).replace(microsecond=0)


def _text(value: str | None, name: str) -> str | None:
    if value is None or value.strip() == "":
        return None
    if not _TEXT.match(value):
        raise HTTPException(400, detail={"code": "invalid_filter", "field": name})
    return value.strip()


def create_app(repo: Repository | None = None, settings: Settings | None = None, clock: Callable[[], datetime] | None = None) -> FastAPI:
    cfg = settings or load_settings()
    now = clock or (lambda: datetime.now(timezone.utc))
    holder: dict[str, Repository] = {}
    if repo is not None:
        holder["repo"] = repo

    def repository() -> Repository:
        # Created lazily so importing the app never requires a signed-in Azure CLI session.
        if "repo" not in holder:
            holder["repo"] = KustoRepository(cfg)
        return holder["repo"]

    dashboards = TtlCache(cfg.cache_ttl_seconds)
    filters_cache = TtlCache(FILTER_CACHE_SECONDS)
    app = FastAPI(title="EventDashboard service", docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(SourceUnavailable)
    async def _unavailable(_request, exc: SourceUnavailable):
        return JSONResponse(status_code=503, content={"detail": {"code": exc.code}})

    @app.exception_handler(InvalidInput)
    async def _invalid(_request, exc: InvalidInput):
        return JSONResponse(status_code=400, content={"detail": {"code": str(exc)}})

    support_cache = TtlCache(cfg.cache_ttl_seconds)

    def support_filters(
        from_: datetime | None,
        to: datetime | None,
        environment: str | None,
        application: str | None,
        client: str | None,
        use_case: str | None,
        agent: str | None,
        model: str | None,
        failure_type: str | None,
        exclude_weekends: bool,
        view_by: str,
    ) -> SupportFilters:
        current = now()
        end = _utc(to) if to else current.replace(microsecond=0)
        start = _utc(from_) if from_ else end - timedelta(days=7)
        if start >= end:
            raise HTTPException(400, detail={"code": "invalid_range", "field": "from"})
        if end - start > timedelta(days=cfg.max_range_days):
            raise HTTPException(400, detail={"code": "range_too_large", "field": "to"})
        return SupportFilters(
            start,
            end,
            _text(environment, "environment"),
            _text(application, "application"),
            _text(client, "client"),
            _text(use_case, "use_case"),
            _text(agent, "agent"),
            _text(model, "model"),
            _text(failure_type, "failure_type"),
            exclude_weekends,
            view_by,
        )

    @app.get("/api/support/filters", response_model=SupportFilterOptions, response_model_by_alias=True)
    def support_filter_options():
        cached = filters_cache.get("support")
        if cached is not None:
            return cached
        result = build_support_filter_options(repository(), cfg)
        filters_cache.put("support", result)
        return result

    @app.get("/api/support/overview", response_model=SupportOverview, response_model_by_alias=True)
    def support_overview(
        from_: datetime | None = Query(None, alias="from"),
        to: datetime | None = Query(None),
        environment: str | None = Query(None),
        application: str | None = Query(None),
        client: str | None = Query(None),
        use_case: str | None = Query(None),
        agent: str | None = Query(None),
        model: str | None = Query(None),
        failure_type: str | None = Query(None),
        exclude_weekends: bool = Query(False),
        view_by: str = Query("global"),
    ):
        f = support_filters(from_, to, environment, application, client, use_case, agent, model, failure_type, exclude_weekends, view_by)
        cached = support_cache.get(("overview", f.key()))
        if cached is not None:
            return cached
        result = build_overview(repository(), cfg, f, now=now())
        support_cache.put(("overview", f.key()), result)
        return result

    @app.get("/api/support/transactions", response_model=TransactionPage, response_model_by_alias=True)
    def support_transactions(
        from_: datetime | None = Query(None, alias="from"),
        to: datetime | None = Query(None),
        environment: str | None = Query(None),
        application: str | None = Query(None),
        client: str | None = Query(None),
        use_case: str | None = Query(None),
        agent: str | None = Query(None),
        model: str | None = Query(None),
        failure_type: str | None = Query(None),
        exclude_weekends: bool = Query(False),
        page: int = Query(1),
        page_size: int = Query(25),
        search: str = Query(""),
        status: str = Query(""),
        drill_dim: str = Query(""),
        drill_name: str = Query(""),
        sort: str = Query("time"),
        direction: str = Query("desc"),
    ):
        f = support_filters(from_, to, environment, application, client, use_case, agent, model, failure_type, exclude_weekends, "global")
        if len(search) > 100 or len(drill_name) > 100:
            raise HTTPException(400, detail={"code": "invalid_filter", "field": "search"})
        key = ("transactions", f.scope_key(), page, page_size, search, status, drill_dim, drill_name, sort, direction)
        cached = support_cache.get(key)
        if cached is not None:
            return cached
        result = build_transactions(repository(), cfg, f, page, page_size, search, status, drill_dim, drill_name, sort, direction)
        support_cache.put(key, result)
        return result

    @app.get("/api/support/trace", response_model=Trace, response_model_by_alias=True)
    def support_trace(transaction_id: str = Query(...)):
        key = ("trace", transaction_id.lower())
        cached = support_cache.get(key)
        if cached is not None:
            return cached
        result = build_trace(repository(), cfg, transaction_id)
        if result is None:
            raise HTTPException(404, detail={"code": "not_found"})
        support_cache.put(key, result)
        return result

    @app.get("/api/health")
    def health():
        return {"status": "ok", "table": cfg.table, "database": cfg.database}

    @app.get("/api/filters", response_model=FilterOptions, response_model_by_alias=True)
    def filters():
        cached = filters_cache.get("filters")
        if cached is not None:
            return cached
        result = build_filter_options(repository(), cfg)
        filters_cache.put("filters", result)
        return result

    @app.get("/api/dashboard", response_model=Dashboard, response_model_by_alias=True)
    def dashboard(
        from_: datetime | None = Query(None, alias="from"),
        to: datetime | None = Query(None),
        environment: str | None = Query(None),
        client: str | None = Query(None),
        application: str | None = Query(None),
    ):
        current = now()
        end = _utc(to) if to else (current + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        start = _utc(from_) if from_ else end - timedelta(days=14)
        if start >= end:
            raise HTTPException(400, detail={"code": "invalid_range", "field": "from"})
        if end - start > timedelta(days=cfg.max_range_days):
            raise HTTPException(400, detail={"code": "range_too_large", "field": "to"})
        f = Filters(start, end, _text(environment, "environment"), _text(client, "client"), _text(application, "application"))
        cached = dashboards.get(f.key())
        if cached is not None:
            return cached
        result = build_dashboard(repository(), cfg, f, now=current)
        dashboards.put(f.key(), result)
        return result

    return app


app = create_app()
