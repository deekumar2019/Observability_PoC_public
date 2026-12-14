# Waits for the Fabric capacity to become Active, confirms the Data Agent MCP endpoint answers, then runs the full
# verification (NL suite x3 + contract reconciliation x2). It never resumes capacity and never deploys.
param([int]$MaxHours = 10, [int]$PollSeconds = 300)
$ErrorActionPreference = 'Continue'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$log = Join-Path $root 'docs\overnight-verify.log'
function Log($m) { "$(Get-Date -AsUTC -Format 'yyyy-MM-dd HH:mm:ss')Z $m" | Add-Content $log }
$cap = '<CAPACITY_ID>'
$mcp = 'https://api.fabric.microsoft.com/v1/mcp/workspaces/<WORKSPACE_ID>/dataagents/<DATA_AGENT_ID>/agent'
Log "watcher started (max $MaxHours h, poll $PollSeconds s)"
$deadline = (Get-Date).AddHours($MaxHours)
$ready = $false
while ((Get-Date) -lt $deadline) {
  try {
    $tok = az account get-access-token --resource https://api.fabric.microsoft.com --query accessToken -o tsv
    $state = (Invoke-RestMethod -Headers @{ Authorization = "Bearer $tok" } -Uri 'https://api.fabric.microsoft.com/v1/capacities').value | Where-Object id -eq $cap | Select-Object -ExpandProperty state
    if ($state -eq 'Active') {
      $r = Invoke-WebRequest -Method Post -Uri $mcp -SkipHttpErrorCheck -ContentType 'application/json' -Headers @{ Authorization = "Bearer $tok"; Accept = 'application/json, text/event-stream' } -Body '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"watch","version":"1"}}}'
      if ([string]$r.Content -notmatch 'EndpointNotFound' -and $r.StatusCode -eq 200) { $ready = $true; Log 'capacity Active and MCP endpoint answering'; break }
      Log 'capacity Active but MCP endpoint not ready yet'
    } else { Log "capacity state: $state" }
  } catch { Log "poll error: $($_.Exception.Message)" }
  Start-Sleep -Seconds $PollSeconds
}
if (-not $ready) { Log 'gave up waiting; nothing run'; return }
Start-Sleep -Seconds 120
Log 'running NL reconciliation (3 runs per test)'
Copy-Item (Join-Path $root 'docs\validation.md') (Join-Path $root 'docs\validation-before-contract-fewshots.md') -Force
& (Join-Path $PSScriptRoot 'reconcile.ps1') -Repeat 3 2>&1 | ForEach-Object { Log "NL: $_" }
Log 'running contract reconciliation (2 repeats)'
Push-Location (Join-Path $root 'observability-agent-console')
node scripts/contracts-reconcile.mjs --repeat 2 --out ../docs/validation-contracts-final.md 2>&1 | ForEach-Object { Log "CONTRACTS: $_" }
Pop-Location
Log 'verification finished; deployment was NOT attempted'
