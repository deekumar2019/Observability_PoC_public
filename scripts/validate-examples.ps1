param([string]$Dir = (Join-Path $PSScriptRoot '..\data-agent\examples'))
$ErrorActionPreference = 'Stop'
$uri = 'https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com'
$tok = az account get-access-token --resource $uri --query accessToken -o tsv
foreach ($f in Get-ChildItem $Dir -Filter *.kql | Sort-Object Name) {
  $csl = Get-Content $f.FullName -Raw
  $body = @{ db = 'eh_observability'; csl = $csl } | ConvertTo-Json
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $r = Invoke-RestMethod -Method Post -Uri "$uri/v1/rest/query" -Headers @{ Authorization = "Bearer $tok" } -ContentType 'application/json; charset=utf-8' -Body $body
    $t = $r.Tables[0]
    "{0,-40} OK   rows={1,-4} {2}ms cols={3}" -f $f.Name, $t.Rows.Count, $sw.ElapsedMilliseconds, ($t.Columns.ColumnName -join ',')
    if ($t.Rows.Count -le 3) { $t.Rows | ForEach-Object { '    ' + (($_ | ForEach-Object { "$_" }) -join ' | ').Substring(0, [Math]::Min(400, (($_ | ForEach-Object { "$_" }) -join ' | ').Length)) } }
  } catch { "{0,-40} FAIL {1}" -f $f.Name, $_.ErrorDetails.Message }
}
