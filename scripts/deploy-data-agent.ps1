<#
 Builds the Fabric Data Agent definition from data-agent/ sources and creates or updates the item.
 -DryRun builds and prints a summary only (no Fabric call). -Publish also writes the published/ parts.
 Tokens are acquired through Azure CLI and never printed.
#>
param(
  [ValidateSet('Create', 'Update')][string]$Mode = 'Create',
  [string]$ItemId,
  [switch]$Publish,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$ws = '<WORKSPACE_ID>'
$kqlDbId = '<KQL_DATABASE_ID>'
$name = 'Observability Data Agent'
$src = Join-Path $PSScriptRoot '..\data-agent'
$itemDescription = 'Read-only observability analytics over sample_obs_data in eh_observability: transactions, agents, tokens, failures, latency and traces.'
$publishDescription = 'Read-only observability analytics agent for application, transaction, agent, token, failure, latency, and distributed-trace questions over the sample_obs_data table in the KQL database hosted by eh_observability. Use it for the Observability Fabric App dashboards and support-engineer investigation. It must not modify data or infer causes that are not directly supported by telemetry.'

$columns = [ordered]@{
  transaction_id = @('string', 'Transaction identifier (GUID). One transaction has many span rows.')
  span_id = @('string', 'Span identifier; unique together with transaction_id.')
  parent_span_id = @('string', 'Parent span id; usually refers to a span not present in the table.')
  agent_request_id = @('string', 'Agent request identifier.')
  hierarchy_depth = @('long', 'Depth of the span in the call hierarchy (0-8).')
  span_order = @('long', 'Order of the span within its transaction (1-10681).')
  span_type = @('string', 'Span type; always dependency.')
  event_time = @('datetime', 'Span start time (UTC).')
  name = @('string', 'Operation name of the span.')
  result_code = @('long', 'Result code: 200, 0, 401, 500 or 502.')
  duration_ms = @('long', 'Span duration in milliseconds.')
  success = @('bool', 'False marks a failed span (technical failure).')
  dependency_type = @('string', 'HTTP, InProc or GenAI | openai.')
  target = @('string', 'Dependency target.')
  error_type = @('string', 'Span error type; the string "null" when absent.')
  exception_message = @('string', 'Exception message of a failed span; "null" when absent.')
  input_tokens = @('long', 'Input tokens of an LLM call (chat.completions). Also present as a rollup on invoke_agent spans; do not add the two.')
  output_tokens = @('long', 'Output tokens of an LLM call (chat.completions). Also a rollup on invoke_agent spans; do not add the two.')
  total_tokens = @('long', 'Total tokens = input + output. Sum over chat.completions spans only; invoke_agent values are a rollup (double counting).')
  service = @('string', 'Service name.')
  details = @('string', 'Span details.')
  tree_view = @('string', 'Indented display label of the span in the trace tree.')
  app_name = @('string', 'Application name; always ExceptionTriage.')
  client_name = @('string', 'Client name; always Contoso Ltd.')
  use_case_name = @('string', 'Use case name; always ExceptionTriageLogger.')
  agent_name = @('string', 'Agent name; set only on invoke_agent spans, otherwise "null".')
  model_name = @('string', 'Model name (gpt-4.1); set only on chat.completions spans, otherwise "null".')
  report_date = @('datetime', 'Reporting date (UTC day).')
  environment = @('string', 'Environment; always Prod.')
  gen_ai_operation_name = @('string', 'execute_tool, chat.completions or "invoke_agent <agent>"; "null" for other spans.')
  transaction_status = @('string', '"error" on spans that carry the transaction failure; otherwise "null".')
  transaction_error_type = @('string', 'BusinessFailure or ConnectionError on failing transactions; otherwise "null".')
  transaction_error_message = @('string', 'Transaction-level error message; "null" when absent.')
}
$children = foreach ($c in $columns.Keys) {
  [ordered]@{ id = [guid]::NewGuid().ToString(); display_name = $c; type = 'kusto.column'; data_type = $columns[$c][0]; description = $columns[$c][1]; is_selected = $true }
}
$datasource = [ordered]@{
  '$schema' = 'https://developer.microsoft.com/json-schemas/fabric/item/dataAgent/definition/dataSource/1.0.0/schema.json'
  artifactId = $kqlDbId
  workspaceId = $ws
  displayName = 'eh_observability'
  type = 'kusto'
  userDescription = 'KQL database holding the span-grain observability table sample_obs_data. Read-only.'
  dataSourceInstructions = (Get-Content (Join-Path $src 'datasource-instructions.md') -Raw).Trim()
  elements = @([ordered]@{ id = [guid]::NewGuid().ToString(); display_name = 'sample_obs_data'; type = 'kusto.table'; is_selected = $true; description = 'One row per span.'; children = @($children) })
}
$fewShots = foreach ($f in Get-ChildItem (Join-Path $src 'examples') -Filter *.kql -Recurse | Sort-Object FullName) {
  $lines = Get-Content $f.FullName
  $q = ($lines | Where-Object { $_ -like '// question:*' }) -replace '^// question:\s*', ''
  $kql = ($lines | Where-Object { $_ -notlike '//*' }) -join "`n"
  [ordered]@{ id = [guid]::NewGuid().ToString(); question = $q; query = $kql }
}
$stage = [ordered]@{
  '$schema' = 'https://developer.microsoft.com/json-schemas/fabric/item/dataAgent/definition/stageConfiguration/1.0.0/schema.json'
  aiInstructions = (Get-Content (Join-Path $src 'agent-instructions.md') -Raw).Trim()
}
$fewShotDoc = [ordered]@{ '$schema' = 'https://developer.microsoft.com/json-schemas/fabric/item/dataAgent/definition/fewShots/1.0.0/schema.json'; fewShots = @($fewShots) }
$dsPath = 'kusto-eh_observability'
$files = [ordered]@{
  'Files/Config/data_agent.json' = [ordered]@{ '$schema' = 'https://developer.microsoft.com/json-schemas/fabric/item/dataAgent/definition/dataAgent/2.1.0/schema.json' }
  'Files/Config/draft/stage_config.json' = $stage
  "Files/Config/draft/$dsPath/datasource.json" = $datasource
  "Files/Config/draft/$dsPath/fewshots.json" = $fewShotDoc
}
if ($Publish) {
  $files['Files/Config/published/stage_config.json'] = $stage
  $files["Files/Config/published/$dsPath/datasource.json"] = $datasource
  $files["Files/Config/published/$dsPath/fewshots.json"] = $fewShotDoc
  $files['Files/Config/publish_info.json'] = [ordered]@{ '$schema' = 'https://developer.microsoft.com/json-schemas/fabric/item/dataAgent/definition/publishInfo/1.0.0/schema.json'; description = $publishDescription }
}
$parts = foreach ($p in $files.Keys) {
  $json = $files[$p] | ConvertTo-Json -Depth 20
  [ordered]@{ path = $p; payload = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)); payloadType = 'InlineBase64' }
}
$definition = [ordered]@{ parts = @($parts) }
"Parts: $($files.Keys -join ', ')"
"FewShots: $(@($fewShots).Count); columns: $($columns.Count); instructions chars: $($stage.aiInstructions.Length)"
if ($DryRun) { 'DRY RUN - no Fabric call made.'; return }

$tok = az account get-access-token --resource https://api.fabric.microsoft.com --query accessToken -o tsv
$h = @{ Authorization = "Bearer $tok" }
if ($Mode -eq 'Create') {
  $body = [ordered]@{ displayName = $name; description = $itemDescription; definition = $definition } | ConvertTo-Json -Depth 20
  $uri = "https://api.fabric.microsoft.com/v1/workspaces/$ws/dataAgents"
} else {
  $body = [ordered]@{ definition = $definition } | ConvertTo-Json -Depth 20
  $uri = "https://api.fabric.microsoft.com/v1/workspaces/$ws/dataAgents/$ItemId/updateDefinition"
}
$resp = Invoke-WebRequest -Method Post -Uri $uri -Headers $h -ContentType 'application/json' -Body $body -SkipHttpErrorCheck
"HTTP $($resp.StatusCode)"
if ($resp.StatusCode -eq 202) {
  $opId = [string]($resp.Headers['x-ms-operation-id'] | Select-Object -First 1)
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 3
    $s = Invoke-RestMethod -Uri "https://api.fabric.microsoft.com/v1/operations/$opId" -Headers $h
    "operation: $($s.status)"
    if ($s.status -in 'Succeeded', 'Failed') { if ($s.status -eq 'Failed') { $s | ConvertTo-Json -Depth 5 }; break }
  }
} else { $resp.Content }
