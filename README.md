# Observability PoC

A proof of concept that turns span-level AI-agent telemetry in a Microsoft Fabric Eventhouse into observability dashboards.

| Folder | What it is |
|---|---|
| [`data-agent/`](data-agent) | Instructions and few-shot KQL examples for the Fabric Data Agent that sits over the telemetry table. |
| [`observability-agent-console/`](observability-agent-console) | Rayfin Fabric App: server-side functions call the Data Agent over MCP and render executive, failure, trace and "ask" views. |
| [`EventDashboard/`](EventDashboard) | Rayfin Fabric App with a Python SDK service that queries the Eventhouse directly, including a support-engineer console. |
| [`scripts/`](scripts) | PowerShell helpers to deploy the Data Agent and validate it against direct KQL. |
| [`docs/`](docs) | Architecture, dashboard map, Data Agent spec, deployment plan and schema notes. |

## This is a sanitized public copy

Customer, tenant and environment details were removed. Names of customers, applications and agents in fixtures and examples are fictional, and the sample data itself is not included.

Replace these placeholders with your own values:

| Placeholder | Where it appears |
|---|---|
| `<TENANT_ID>`, `<WORKSPACE_ID>`, `<CAPACITY_ID>`, `<EVENTHOUSE_ID>`, `<KQL_DATABASE_ID>`, `<DATA_AGENT_ID>`, `<APP_ITEM_ID>` | `scripts/*.ps1` and `docs/` |
| `<WORKSPACE_ID>` / `<DATA_AGENT_ID>` in the MCP URL | `observability-agent-console/packages/functions/src/agent.ts` (or set `DATA_AGENT_MCP_URL`) |
| `trd-your-eventhouse` Kusto host | `EventDashboard/packages/functions/src/kusto.ts` and `EventDashboard/service/app/config.py` (or set `EVENTHOUSE_QUERY_URI`), plus the `scripts/` and `observability-agent-console/scripts/` helpers |
| `your-app-westus3` redirect URI | `rayfin.yml` in both apps (`allowedRedirectUris`) |

No credentials are stored in this repo. Authentication uses the signed-in Azure CLI identity or Fabric SSO, and tokens are kept in memory only.

## Notes

- The apps are built on Rayfin and Fabric Data Agents, which are preview features; behaviour may change.
- Generated validation output (`docs/validation.md` and similar) is git-ignored because it can contain real data from your own environment.
