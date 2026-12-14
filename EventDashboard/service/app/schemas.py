"""Response contract (camelCase JSON). The TypeScript frontend validates the same shape with Zod."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Entity(Model):
    total: int
    active: int
    inactive: int
    new_in_period: int


class Kpis(Model):
    applications: Entity
    agents: Entity
    clients: Entity
    use_cases: Entity
    automation_success_rate: float | None  # fraction 0..1; None when there are no transactions
    transaction_volume: int
    total_tokens: int
    input_tokens: int
    output_tokens: int
    token_output_ratio: float | None  # output / total tokens, fraction 0..1


class DailyPoint(Model):
    date: str  # yyyy-MM-dd (UTC)
    transactions: int
    business_failures: int
    input_tokens: int
    output_tokens: int
    automation_success_rate: float | None


class ApplicationVolume(Model):
    application: str
    transactions: int


class ClientRow(Model):
    client: str
    total_tokens: int
    input_tokens: int
    output_tokens: int
    transaction_volume: int
    avg_tokens_per_transaction: int


class ApplicationRow(Model):
    application: str
    active_clients: int
    active_agents: int
    transaction_volume: int
    total_tokens: int
    input_tokens: int
    output_tokens: int
    avg_tokens_per_transaction: int


class AppliedFilters(Model):
    from_utc: str
    to_utc: str
    environment: str | None
    client: str | None
    application: str | None


class Dashboard(Model):
    filters: AppliedFilters
    as_of_utc: str
    kpis: Kpis
    daily: list[DailyPoint]
    by_application: list[ApplicationVolume]
    top_clients: list[ClientRow]
    active_clients_by_application: list[ApplicationRow]


class FilterOptions(Model):
    environments: list[str]
    clients: list[str]
    applications: list[str]
    data_min_utc: str | None
    data_max_utc: str | None
