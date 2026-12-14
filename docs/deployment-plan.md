# Deployment plan

## Dry run (`npx rayfin up --dry-run`, no resources created or modified)
```
npx rayfin up --dry-run --tenant <TENANT_ID> \
  --workspace-id <WORKSPACE_ID> --item-name observability-agent-console --output plain

Workspace: "Observability_Demo" (ID: <WORKSPACE_ID>)
Planned operations:
  ✓ Check whether the target workspace has usable Fabric capacity
  ✓ Select one premium capacity automatically; require interaction when several are available
  ✓ Start a Fabric trial if required
  ✓ Require confirmation before assigning the selected or trial capacity
  ✓ Create or reuse Rayfin item "observability-agent-console" (AppBackend)
  ✓ POST runtime settings (auth=true, data=false)
  ✓ Declare package versions: @microsoft/rayfin-auth 2.1.0, @microsoft/rayfin-cli 2.1.0
  ✓ Build, package, and deploy static content
  ✓ Build, package, and deploy functions
  ✓ Persist deployment metadata to rayfin/.deployments.json (git-ignored)
```
The workspace already has capacity `<CAPACITY_ID>` (West US 3), so no capacity assignment or trial is expected.

## Fabric items created or changed
| Action | Item |
|---|---|
| **Create** | AppBackend `observability-agent-console` in workspace `Observability_Demo` (protected static hosting + one Functions app, Fabric SSO, Data service disabled) |
| Already done (Phase 3, approved) | Data Agent `Observability Data Agent` created and published |
| **Not touched** | Eventhouse `eh_observability`, KQL database `eh_observability`, table `sample_obs_data` (schema, retention, policies, ingestion, rows) |

## Minimum runtime permissions
- Signed-in app users: only what the Rayfin/Fabric app grants for opening the app. The functions require an authenticated user (`ctx.user.id`).
- Deployed **function (app) identity**: needs *read* on the published Data Agent and *read/query* on the KQL database the agent is grounded on. Nothing else, and no write permission on the source. Grant at item level (not workspace Admin/Member) if the tenant allows; do not broaden permissions as a shortcut.
- The deploying user (workspace Admin) already has the access needed to create the item.

## Post-deploy verification (smoke tests)
1. Open the hosted URL; confirm Fabric SSO is required (unauthenticated → sign-in gate).
2. Executive view loads (KPI strip + charts) or shows a visible error code (e.g. `forbidden` means the app identity still needs read access to the Data Agent / KQL database).
3. Drill failed transaction → trace; run one Ask Observability question.
4. Confirm browser network calls contain no Fabric bearer token (only same-origin function invocations).
5. Re-run `observability-agent-console/scripts/contracts-reconcile.mjs` (direct KQL vs server code path) and check source row counts unchanged (52,036 rows / 7,556 transactions at discovery time).

## Rollback
1. Delete the AppBackend item `observability-agent-console` in `Observability_Demo` (Fabric portal or Items API). It is the only item the deployment creates.
2. Remove `rayfin/.deployments.json` locally (generated state).
3. The Data Agent can be kept (read-only) or deleted independently; the source is unaffected either way.

## Risks and open items
- Fabric Apps / Rayfin and Fabric Data Agents are **preview**; behavior and limits may change. `fabric-dataagent` connector authoring is held in Rayfin 2.1.0; this app uses the documented server-side function pattern instead.
- Data Agent answers are LLM-generated: mitigated by few-shots, Zod validation and cross-contract consistency checks, but a refresh can fail (visible error, last good snapshot kept). Typical refresh: 1–2 minutes per page (cold).
- Per-instance in-memory cache only (no Data service); each cold function instance re-asks the agent.
- Data Agent / MCP calls run as the app identity: confirm compliance boundary and cross-geo settings for the tenant (capacity region West US 3).
- Node v26 on the build machine is outside Rayfin's supported engines (20/22/24); builds, tests and the dry run succeeded, but CI should use Node 22/24.
- The Rayfin CLI's own tooling pins zod 4.3.6 (advisory GHSA-mrhx-c7xc-m3w5); the app's functions package uses zod 4.6.7.
- Design reference deck not available: pixel-level comparison pending.
