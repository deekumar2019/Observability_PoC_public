param(
  [string]$Question,
  [string]$Url = 'https://api.fabric.microsoft.com/v1/mcp/workspaces/<WORKSPACE_ID>/dataagents/<DATA_AGENT_ID>/agent',
  [int]$TimeoutSec = 300
)
$ErrorActionPreference = 'Stop'
$tok = az account get-access-token --resource https://api.fabric.microsoft.com --query accessToken -o tsv
$h = @{ Authorization = "Bearer $tok"; Accept = 'application/json, text/event-stream' }
$script:sid = $null
function Rpc($obj, [switch]$Notify) {
  $hh = $h.Clone(); if ($script:sid) { $hh['Mcp-Session-Id'] = $script:sid }
  $r = Invoke-WebRequest -Method Post -Uri $Url -Headers $hh -ContentType 'application/json' -Body ($obj | ConvertTo-Json -Depth 10 -Compress) -TimeoutSec $TimeoutSec -SkipHttpErrorCheck
  if ($r.Headers['Mcp-Session-Id']) { $script:sid = [string]($r.Headers['Mcp-Session-Id'] | Select-Object -First 1) }
  if ($Notify) { return "HTTP $($r.StatusCode)" }
  $text = if ($r.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($r.Content) } else { [string]$r.Content }
  if ($r.StatusCode -ge 400) { return "HTTP $($r.StatusCode): $($text.Substring(0,[Math]::Min(300,$text.Length)))" }
  $data = ($text -split "`n" | Where-Object { $_ -like 'data:*' } | ForEach-Object { $_.Substring(5).Trim() }) -join ''
  if (-not $data) { $data = $text }
  $data | ConvertFrom-Json
}
$init = Rpc @{ jsonrpc = '2.0'; id = 1; method = 'initialize'; params = @{ protocolVersion = '2025-06-18'; capabilities = @{}; clientInfo = @{ name = 'obs-validate'; version = '0.1' } } }
"initialize: " + ($init | ConvertTo-Json -Depth 6 -Compress).Substring(0, 400)
"initialized: " + (Rpc @{ jsonrpc = '2.0'; method = 'notifications/initialized' } -Notify)
$tools = Rpc @{ jsonrpc = '2.0'; id = 2; method = 'tools/list' }
"tools/list: " + ($tools | ConvertTo-Json -Depth 8 -Compress)
if ($Question) {
  $tool = $tools.result.tools[0]
  $arg = ($tool.inputSchema.properties.PSObject.Properties.Name | Select-Object -First 1)
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $call = Rpc @{ jsonrpc = '2.0'; id = 3; method = 'tools/call'; params = @{ name = $tool.name; arguments = @{ $arg = $Question } } }
  "tools/call ($($sw.Elapsed.TotalSeconds)s): " + ($call.result.content | ForEach-Object { $_.text }) -join "`n"
}
