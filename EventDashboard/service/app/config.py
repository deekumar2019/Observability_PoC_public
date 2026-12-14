"""Runtime configuration. None of these values is a credential: authentication uses the signed-in Azure CLI
identity (or a managed identity when hosted), and tokens are kept in memory only."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass

# eh_observability / sample_obs_data in workspace Observability_Demo. Point EVENTHOUSE_TABLE (and, if needed,
# the URI/database) at the full dataset later; the table must expose the columns listed in README.md.
DEFAULT_QUERY_URI = "https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com"
DEFAULT_DATABASE = "eh_observability"
DEFAULT_TABLE = "sample_obs_data"

_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
_DB = re.compile(r"^[A-Za-z0-9_\-. ]{1,128}$")
_URI = re.compile(r"^https://[A-Za-z0-9.\-]+(:\d+)?/?$")


@dataclass(frozen=True)
class Settings:
    query_uri: str = DEFAULT_QUERY_URI
    database: str = DEFAULT_DATABASE
    table: str = DEFAULT_TABLE
    auth_mode: str = "az_cli"  # "az_cli" (developer machine) or "managed_identity" (hosted)
    cache_ttl_seconds: int = 60
    query_timeout_seconds: int = 120
    max_range_days: int = 366
    # Assumed list prices (USD per 1M tokens) for the *estimated* cost figure; not read from billing data.
    price_input_per_million: float = 2.0
    price_output_per_million: float = 8.0

    def validate(self) -> "Settings":
        if not _URI.match(self.query_uri):
            raise ValueError("EVENTHOUSE_QUERY_URI must be an https URI")
        if not _DB.match(self.database):
            raise ValueError("EVENTHOUSE_DATABASE contains unsupported characters")
        if not _IDENT.match(self.table):
            raise ValueError("EVENTHOUSE_TABLE must be a plain identifier")
        if self.auth_mode not in {"az_cli", "managed_identity"}:
            raise ValueError("AUTH_MODE must be az_cli or managed_identity")
        return self


def load_settings(env: dict[str, str] | None = None) -> Settings:
    e = os.environ if env is None else env
    return Settings(
        query_uri=e.get("EVENTHOUSE_QUERY_URI", DEFAULT_QUERY_URI),
        database=e.get("EVENTHOUSE_DATABASE", DEFAULT_DATABASE),
        table=e.get("EVENTHOUSE_TABLE", DEFAULT_TABLE),
        auth_mode=e.get("AUTH_MODE", "az_cli"),
        cache_ttl_seconds=int(e.get("CACHE_TTL_SECONDS", "60")),
        price_input_per_million=float(e.get("PRICE_INPUT_PER_MILLION", "2.0")),
        price_output_per_million=float(e.get("PRICE_OUTPUT_PER_MILLION", "8.0")),
    ).validate()
