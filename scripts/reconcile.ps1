<#
 Reconciles Data Agent answers (via the published MCP endpoint) with direct read-only KQL on sample_obs_data.
 Each test: direct KQL -> expected values; question -> agent text; compare. Writes docs/validation.md and docs/validation-results.json.
 Answer text is not persisted, only expected/found values and PASS/FAIL.
#>
param([string[]]$Only, [int]$Repeat = 1)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$kusto = 'https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com'
$mcp = 'https://api.fabric.microsoft.com/v1/mcp/workspaces/<WORKSPACE_ID>/dataagents/<DATA_AGENT_ID>/agent'
$kt = az account get-access-token --resource $kusto --query accessToken -o tsv
$ft = az account get-access-token --resource https://api.fabric.microsoft.com --query accessToken -o tsv

function Kql($csl) {
  $b = @{ db = 'eh_observability'; csl = $csl } | ConvertTo-Json
  $r = Invoke-RestMethod -Method Post -Uri "$kusto/v1/rest/query" -Headers @{ Authorization = "Bearer $kt" } -ContentType 'application/json; charset=utf-8' -Body $b
  $cols = $r.Tables[0].Columns.ColumnName
  foreach ($row in $r.Tables[0].Rows) { $o = [ordered]@{}; for ($i = 0; $i -lt $cols.Count; $i++) { $o[$cols[$i]] = $row[$i] }; [pscustomobject]$o }
}
$script:sid = $null
function Rpc($obj, [switch]$Notify) {
  $h = @{ Authorization = "Bearer $ft"; Accept = 'application/json, text/event-stream' }
  if ($script:sid) { $h['Mcp-Session-Id'] = $script:sid }
  $r = Invoke-WebRequest -Method Post -Uri $mcp -Headers $h -ContentType 'application/json' -Body ($obj | ConvertTo-Json -Depth 10 -Compress) -TimeoutSec 400 -SkipHttpErrorCheck
  if ($r.Headers['Mcp-Session-Id']) { $script:sid = [string]($r.Headers['Mcp-Session-Id'] | Select-Object -First 1) }
  if ($Notify) { return }
  $text = [string]$r.Content
  if ($r.StatusCode -ge 400) { throw "HTTP $($r.StatusCode)" }
  $d = ($text -split "`n" | Where-Object { $_ -like 'data:*' } | ForEach-Object { $_.Substring(5).Trim() }) -join ''
  if (-not $d) { $d = $text }
  $d | ConvertFrom-Json
}
$null = Rpc @{ jsonrpc = '2.0'; id = 1; method = 'initialize'; params = @{ protocolVersion = '2025-06-18'; capabilities = @{}; clientInfo = @{ name = 'obs-reconcile'; version = '0.1' } } }
Rpc @{ jsonrpc = '2.0'; method = 'notifications/initialized' } -Notify
$tool = (Rpc @{ jsonrpc = '2.0'; id = 2; method = 'tools/list' }).result.tools[0].name
$script:n = 10
function Ask($q) {
  for ($try = 1; $try -le 2; $try++) {
    try {
      $sw = [Diagnostics.Stopwatch]::StartNew()
      $c = Rpc @{ jsonrpc = '2.0'; id = $script:n++; method = 'tools/call'; params = @{ name = $tool; arguments = @{ userQuestion = $q } } }
      if ($c.result.isError) { throw 'tool error' }
      return [pscustomobject]@{ Text = ($c.result.content | ForEach-Object { $_.text }) -join "`n"; Sec = [math]::Round($sw.Elapsed.TotalSeconds, 1) }
    } catch { if ($try -eq 2) { return [pscustomobject]@{ Text = ''; Sec = 0; Error = $_.Exception.Message } } }
  }
}
function Nums($text) { [regex]::Matches(($text -replace '(?<=\d),(?=\d{3})', ''), '-?\d+(?:\.\d+)?') | ForEach-Object { [double]$_.Value } }
# Expectation helpers: N exact/tolerant number, R rate (fraction), S string, O ordered strings
function ExN($label, $v, $tol = 0) { @{ k = 'N'; l = $label; v = [double]$v; t = $tol } }
function ExR($label, $v) { @{ k = 'R'; l = $label; v = [double]$v } }
function ExS($label, $v) { @{ k = 'S'; l = $label; v = [string]$v } }
function ExO($label, $vals) { @{ k = 'O'; l = $label; v = @($vals) } }
function Check($e, $text) {
  $nums = Nums $text
  switch ($e.k) {
    'N' { $ok = [bool]($nums | Where-Object { [math]::Abs($_ - $e.v) -le [math]::Max($e.t * [math]::Abs($e.v), 0.0001) }); $found = if ($ok) { $e.v } else { 'not found' } }
    'R' { $ok = [bool]($nums | Where-Object { [math]::Abs($_ - $e.v) -le 0.0006 -or [math]::Abs($_ - 100 * $e.v) -le 0.06 }); $found = if ($ok) { $e.v } else { 'not found' } }
    'S' { $ok = $text -match [regex]::Escape($e.v); $found = if ($ok) { $e.v } else { 'not found' } }
    'O' { $pos = @($e.v | ForEach-Object { $text.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) }); $ok = (-not ($pos -contains -1)) -and ((($pos | Sort-Object) -join ',') -eq ($pos -join ',')); $found = if ($ok) { 'present, in order' } else { 'missing or out of order' } }
  }
  [pscustomobject]@{ Label = $e.l; Expected = $(if ($e.k -eq 'O') { $e.v -join ' > ' } else { $e.v }); Found = $found; Pass = [bool]$ok }
}
$P = 'sample_obs_data | summarize s=min(event_time), end_=max(event_time + duration_ms * 1ms), fs=countif(success == false), bf=max(toint(transaction_error_type == "BusinessFailure")), se=max(toint(transaction_status == "error")), tok=sum(total_tokens), ag=countif(gen_ai_operation_name startswith "invoke_agent") by transaction_id'
$tests = @(
  @{ Id = 'T01'; Fam = 'Totals'; Q = 'How many distinct transactions are there in total across the whole data range?'; K = 'sample_obs_data | summarize by transaction_id | summarize c=count()'; E = { param($r) ExN 'distinct transactions' $r[0].c } }
  @{ Id = 'T02'; Fam = 'Totals'; Q = 'How many distinct transactions had a business failure (transaction_error_type BusinessFailure)?'; K = "$P | summarize c=sum(bf)"; E = { param($r) ExN 'business-failure transactions' $r[0].c } }
  @{ Id = 'T03'; Fam = 'Totals'; Q = 'What is the automation success rate over the full range (1 - business-failure transactions / total transactions)?'; K = "$P | summarize r=1.0-todouble(sum(bf))/count()"; E = { param($r) ExR 'automation success rate' $r[0].r } }
  @{ Id = 'T04'; Fam = 'Technical'; Q = 'How many transactions had at least one failed span (success == false)?'; K = "$P | summarize c=countif(fs>0)"; E = { param($r) ExN 'technical-failure transactions' $r[0].c } }
  @{ Id = 'T05'; Fam = 'Technical'; Q = 'What is the technical error rate (transactions with at least one failed span / total transactions)?'; K = "$P | summarize r=todouble(countif(fs>0))/count()"; E = { param($r) ExR 'technical error rate' $r[0].r } }
  @{ Id = 'T06'; Fam = 'Technical'; Q = 'How many failed spans (success == false) are there in total?'; K = 'sample_obs_data | summarize c=countif(success == false)'; E = { param($r) ExN 'failed spans' $r[0].c } }
  @{ Id = 'T07'; Fam = 'Technical'; Q = 'How many distinct transactions have transaction_status equal to error?'; K = "$P | summarize c=sum(se)"; E = { param($r) ExN 'status=error transactions' $r[0].c } }
  @{ Id = 'T08'; Fam = 'Tokens'; Q = 'What are the total input tokens, total output tokens and total tokens consumed over the whole table?'; K = 'sample_obs_data | where gen_ai_operation_name == "chat.completions" | summarize i=sum(input_tokens), o=sum(output_tokens), t=sum(total_tokens)'; E = { param($r) ExN 'input tokens' $r[0].i; ExN 'output tokens' $r[0].o; ExN 'total tokens' $r[0].t } }
  @{ Id = 'T09'; Fam = 'Tokens'; Q = 'Show total tokens by model_name, excluding spans where model_name is "null".'; K = 'sample_obs_data | where model_name != "null" | summarize t=sum(total_tokens) by model_name'; E = { param($r) foreach ($x in $r) { ExS "model $($x.model_name)" $x.model_name; ExN "tokens $($x.model_name)" $x.t } } }
  @{ Id = 'T10'; Fam = 'Calls'; Q = 'How many agent calls (invoke_agent spans) and how many LLM calls (chat.completions spans) are there?'; K = 'sample_obs_data | summarize a=countif(gen_ai_operation_name startswith "invoke_agent"), l=countif(gen_ai_operation_name == "chat.completions")'; E = { param($r) ExN 'agent calls' $r[0].a; ExN 'LLM calls' $r[0].l } }
  @{ Id = 'T11'; Fam = 'Calls'; Q = 'How many distinct transactions invoked at least one agent?'; K = "$P | summarize c=countif(ag>0)"; E = { param($r) ExN 'transactions with agent call' $r[0].c } }
  @{ Id = 'T12'; Fam = 'Calls'; Q = 'How many distinct agents (agent_name other than "null") exist?'; K = 'sample_obs_data | where agent_name != "null" | summarize c=dcount(agent_name, 4)'; E = { param($r) ExN 'distinct agents' $r[0].c } }
  @{ Id = 'T13'; Fam = 'Ranking'; Q = 'Top 3 agents by number of distinct transactions that invoked them, with the transaction counts. Rank in descending order.'; K = 'sample_obs_data | where gen_ai_operation_name startswith "invoke_agent" | summarize by agent_name, transaction_id | summarize t=count() by agent_name | top 3 by t desc'; E = { param($r) ExO 'agent order' ($r | ForEach-Object { $_.agent_name }); foreach ($x in $r) { ExN "txns $($x.agent_name)" $x.t } } }
  @{ Id = 'T14'; Fam = 'Latency'; Q = 'P50, P95 and P99 of span duration_ms over all spans.'; K = 'sample_obs_data | summarize a=percentile(duration_ms,50), b=percentile(duration_ms,95), c=percentile(duration_ms,99)'; E = { param($r) ExN 'span P50' $r[0].a 0.01; ExN 'span P95' $r[0].b 0.01; ExN 'span P99' $r[0].c 0.01 } }
  @{ Id = 'T15'; Fam = 'Latency'; Q = 'P50, P95 and P99 of transaction handling time in milliseconds, where handling time = max(event_time + duration_ms) minus min(event_time) per transaction.'; K = "$P | extend h=datetime_diff('millisecond', end_, s) | summarize a=percentile(h,50), b=percentile(h,95), c=percentile(h,99)"; E = { param($r) ExN 'handling P50' $r[0].a 0.01; ExN 'handling P95' $r[0].b 0.01; ExN 'handling P99' $r[0].c 0.01 } }
  @{ Id = 'T16'; Fam = 'Latency'; Q = 'Which 3 operations (name) have the highest P95 duration_ms, considering only names with at least 20 calls? Give call counts.'; K = 'sample_obs_data | summarize calls=count(), p95=percentile(duration_ms,95) by name | where calls >= 20 | top 3 by p95 desc'; E = { param($r) ExO 'operation order' ($r | ForEach-Object { $_.name }); foreach ($x in $r) { ExN "p95 $($x.name)" $x.p95 0.01 } } }
  @{ Id = 'T17'; Fam = 'Trend'; Q = 'Transactions per day (UTC), where a transaction belongs to the day of its first span. List every day.'; K = 'sample_obs_data | summarize s=min(event_time) by transaction_id | summarize t=count() by d=format_datetime(bin(s,1d),"yyyy-MM-dd") | order by d asc'; E = { param($r) foreach ($x in $r) { ExS "day $($x.d)" $x.d; ExN "txns $($x.d)" $x.t } } }
  @{ Id = 'T18'; Fam = 'Filter'; Q = 'How many distinct transactions started between 2026-11-24T00:00:00Z (inclusive) and 2026-11-26T00:00:00Z (exclusive)?'; K = 'sample_obs_data | summarize s=min(event_time) by transaction_id | where s >= datetime(2026-11-24) and s < datetime(2026-11-26) | summarize c=count()'; E = { param($r) ExN 'transactions in window' $r[0].c } }
  @{ Id = 'T19'; Fam = 'Failures'; Q = 'Failure categories: number of distinct failed transactions per transaction_error_type (excluding "null").'; K = 'sample_obs_data | where transaction_error_type != "null" | summarize by transaction_id, transaction_error_type | summarize t=count() by transaction_error_type | order by t desc'; E = { param($r) foreach ($x in $r) { ExS "type $($x.transaction_error_type)" $x.transaction_error_type; ExN "txns $($x.transaction_error_type)" $x.t } } }
  @{ Id = 'T20'; Fam = 'Telemetry'; Q = 'Missing telemetry: number of chat.completions spans with total_tokens equal 0, number of invoke_agent spans with agent_name "null", and number of failed spans with exception_message "null".'; K = 'sample_obs_data | summarize a=countif(gen_ai_operation_name == "chat.completions" and total_tokens == 0), b=countif(gen_ai_operation_name startswith "invoke_agent" and agent_name == "null"), c=countif(success == false and exception_message == "null")'; E = { param($r) ExN 'LLM spans w/o tokens' $r[0].a; ExN 'agent spans w/o name' $r[0].b; ExN 'failed spans w/o message' $r[0].c } }
  @{ Id = 'T21'; Fam = 'Trace'; Q = 'List the first 5 spans in span_order for transaction 3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60 with span_id, hierarchy_depth and duration_ms.'; K = 'sample_obs_data | where transaction_id == toguid("3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60") | top 5 by span_order asc | project span_order, span_id, hierarchy_depth, duration_ms | order by span_order asc'; E = { param($r) ExO 'span_id order' ($r | ForEach-Object { $_.span_id }); foreach ($x in $r) { ExN "duration $($x.span_id)" $x.duration_ms } } }
  @{ Id = 'T22'; Fam = 'Trace'; Q = 'How many spans does transaction 3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60 have, and what is its maximum hierarchy_depth?'; K = 'sample_obs_data | where transaction_id == toguid("3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60") | summarize c=count(), d=max(hierarchy_depth)'; E = { param($r) ExN 'span count' $r[0].c; ExN 'max depth' $r[0].d } }
  @{ Id = 'T23'; Fam = 'Ranking'; Q = 'Which 3 transactions consumed the most total tokens? Give transaction_id and tokens.'; K = 'sample_obs_data | where gen_ai_operation_name == "chat.completions" | summarize t=sum(total_tokens) by transaction_id | top 3 by t desc'; E = { param($r) ExO 'transaction order' ($r | ForEach-Object { "$($_.transaction_id)" }); foreach ($x in $r) { ExN "tokens $($x.transaction_id)" $x.t } } }
  @{ Id = 'T24'; Fam = 'Coverage'; Q = 'What are the earliest and latest event_time in the table (UTC)?'; K = 'sample_obs_data | summarize a=format_datetime(min(event_time),"yyyy-MM-dd HH:mm:ss"), b=format_datetime(max(event_time),"yyyy-MM-dd HH:mm:ss")'; E = { param($r) ExS 'min event_time' ($r[0].a -replace ' ', '').Substring(0, 10); ExS 'max event_time' $r[0].b.Substring(0, 10) } }
  @{ Id = 'T25'; Fam = 'Contract'; Q = 'Return only JSON, no prose and no code fence: {"key":"transactions_by_day","points":[{"date":"yyyy-MM-dd","transactions":<int>,"businessFailures":<int>}]} for every day in the data, a transaction belonging to the day of its first span.'; K = 'sample_obs_data | summarize s=min(event_time), bf=max(toint(transaction_error_type == "BusinessFailure")) by transaction_id | summarize t=count(), b=sum(bf) by d=format_datetime(bin(s,1d),"yyyy-MM-dd") | order by d asc'; Json = $true; E = { param($r) foreach ($x in $r) { ExN "txns $($x.d)" $x.t; ExN "bf $($x.d)" $x.b } } }
)
if ($Only) { $tests = $tests | Where-Object { $Only -contains $_.Id } }
$results = @()
foreach ($t in $tests) {
  $truth = @(Kql $t.K)
  $exp = @(& $t.E -r $truth)
  for ($rep = 1; $rep -le $Repeat; $rep++) {
    $a = Ask $t.Q
    $checks = @()
    if ($a.Error) { $checks = @([pscustomobject]@{ Label = 'agent call'; Expected = 'answer'; Found = $a.Error; Pass = $false }) }
    else {
      $txt = $a.Text
      if ($t.Json) {
        try { $j = $txt.Trim() | ConvertFrom-Json; $checks += [pscustomobject]@{ Label = 'strict JSON only'; Expected = 'parseable JSON, key transactions_by_day'; Found = $(if ($j.key -eq 'transactions_by_day') { 'ok' } else { 'wrong key' }); Pass = ($j.key -eq 'transactions_by_day') }
          $txt = ($j.points | ForEach-Object { "$($_.date) $($_.transactions) $($_.businessFailures)" }) -join "`n"
          $exp = @($truth | ForEach-Object { $x = $_; $pt = $j.points | Where-Object { $_.date -eq $x.d }; @{ k = 'X'; l = "day $($x.d) (txns,bf)"; ok = ($pt -and $pt.transactions -eq $x.t -and $pt.businessFailures -eq $x.b); v = "$($x.t),$($x.b)"; f = $(if ($pt) { "$($pt.transactions),$($pt.businessFailures)" } else { 'missing' }) } })
        } catch { $checks += [pscustomobject]@{ Label = 'strict JSON only'; Expected = 'parseable JSON'; Found = 'not JSON'; Pass = $false }; $exp = @() }
      }
      foreach ($e in $exp) { if ($e.k -eq 'X') { $checks += [pscustomobject]@{ Label = $e.l; Expected = $e.v; Found = $e.f; Pass = [bool]$e.ok } } else { $checks += Check $e $txt } }
    }
    $results += [pscustomobject]@{ Id = $t.Id; Family = $t.Fam; Question = $t.Q; Run = $rep; LatencySec = $a.Sec; Pass = (@($checks | Where-Object { -not $_.Pass }).Count -eq 0); Checks = $checks; FailedAnswerSnippet = $(if (@($checks | Where-Object { -not $_.Pass }).Count -gt 0 -and $a.Text) { $a.Text.Substring(0, [Math]::Min(700, $a.Text.Length)) } else { $null }) }
    "{0} run{1} {2} ({3}s) {4}/{5} checks" -f $t.Id, $rep, $(if ($results[-1].Pass) { 'PASS' } else { 'FAIL' }), $a.Sec, @($checks | Where-Object Pass).Count, $checks.Count
  }
}
$results | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $root 'docs\validation-results.json')
$md = @("# Validation: direct KQL vs Data Agent (MCP)", "", "Generated $(Get-Date -AsUTC -Format 'yyyy-MM-dd HH:mm') UTC by scripts/reconcile.ps1. Truth = read-only KQL on eh_observability.sample_obs_data; agent = published Observability Data Agent via MCP tools/call. Counts must match exactly; percentiles within 1%; rates within rounding.", "", "Runs: $($results.Count); passed: $(@($results | Where-Object Pass).Count); failed: $(@($results | Where-Object { -not $_.Pass }).Count).", "", "| Test | Family | Run | Result | Latency s | Checks passed |", "|---|---|---|---|---|---|")
foreach ($r in $results) { $md += "| $($r.Id) | $($r.Family) | $($r.Run) | $(if ($r.Pass) { 'PASS' } else { 'FAIL' }) | $($r.LatencySec) | $(@($r.Checks | Where-Object Pass).Count)/$($r.Checks.Count) |" }
$md += '', '## Test definitions and check detail', ''
foreach ($r in $results) { $md += "### $($r.Id) - $($r.Family) (run $($r.Run)): $(if ($r.Pass) { 'PASS' } else { 'FAIL' })", '', "Question: $($r.Question)", '', '| Check | Direct KQL (expected) | Data Agent (found) | Result |', '|---|---|---|---|'; foreach ($c in $r.Checks) { $md += "| $($c.Label) | $($c.Expected) | $($c.Found) | $(if ($c.Pass) { 'PASS' } else { 'FAIL' }) |" }; $md += '' }
Set-Content (Join-Path $root 'docs\validation.md') ($md -join "`n")
"Summary: $(@($results | Where-Object Pass).Count)/$($results.Count) passed"
