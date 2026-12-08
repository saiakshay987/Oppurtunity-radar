# Triggers a refresh and polls until it finishes.
#   powershell -ExecutionPolicy Bypass -File scripts\refresh.ps1 [-Sources devpost,greenhouse] [-BaseUrl http://127.0.0.1:8000]
param(
    [string[]]$Sources,
    [string]$BaseUrl = "http://127.0.0.1:8000"
)
$ErrorActionPreference = "Stop"

$body = "{}"
if ($Sources) {
    # `-File` passes "a,b" as one string; split so both invocation styles work
    $list = @($Sources | ForEach-Object { $_ -split "," } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $body = (@{ sources = $list } | ConvertTo-Json -Compress)
}

$start = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/refresh" -ContentType "application/json" -Body $body
$runId = $start.run_id
Write-Host "Started refresh $runId"

do {
    Start-Sleep -Milliseconds 1500
    $run = Invoke-RestMethod -Method Get -Uri "$BaseUrl/api/refresh/$runId"
    Write-Host ("  status={0} new={1}" -f $run.status, $run.new_count)
} while ($run.status -eq "queued" -or $run.status -eq "running")

$run.per_source.PSObject.Properties | ForEach-Object {
    $r = $_.Value
    Write-Host ("  {0,-14} {1,-8} count={2} new={3} {4}" -f $_.Name, $r.status, $r.count, $r.new, $r.error)
}
if ($run.status -eq "failed") { exit 1 }
