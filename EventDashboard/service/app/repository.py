"""Read-only Eventhouse access through the Kusto Python SDK (azure-kusto-data)."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any, Protocol

from azure.kusto.data import ClientRequestProperties, KustoClient, KustoConnectionStringBuilder

from .config import Settings

log = logging.getLogger("eventdashboard.repository")


class SourceUnavailable(Exception):
    """The Eventhouse could not be queried (auth, network, throttling or query failure). Carries a safe code only."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Repository(Protocol):
    def query(self, kql: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]: ...


class KustoRepository:
    """Executes KQL with typed query parameters. Tokens come from the Azure CLI session (or a managed identity)
    and are held in memory by the SDK; nothing is written to disk by this code."""

    def __init__(self, settings: Settings):
        self._settings = settings
        if settings.auth_mode == "managed_identity":
            kcsb = KustoConnectionStringBuilder.with_aad_managed_service_identity_authentication(settings.query_uri)
        else:
            kcsb = KustoConnectionStringBuilder.with_az_cli_authentication(settings.query_uri)
        self._client = KustoClient(kcsb)

    def query(self, kql: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]:
        props = ClientRequestProperties()
        props.set_option(ClientRequestProperties.request_timeout_option_name, timedelta(seconds=self._settings.query_timeout_seconds))
        for name, value in (params or {}).items():
            props.set_parameter(name, value)
        try:
            response = self._client.execute_query(self._settings.database, kql, props)
        except Exception as exc:  # never surface provider messages: they can echo query text
            log.warning("eventhouse query failed: %s", type(exc).__name__)
            raise SourceUnavailable(_classify(exc)) from None
        return [row.to_dict() for row in response.primary_results[0]]


def _classify(exc: Exception) -> str:
    name = type(exc).__name__.lower()
    text = str(exc).lower()
    if "az login" in text or "azure cli" in text or "credential" in name or "authentication" in name:
        return "not_signed_in"
    if "forbidden" in text or "403" in text:
        return "forbidden"
    if "timeout" in name or "timed out" in text:
        return "timeout"
    return "unavailable"
