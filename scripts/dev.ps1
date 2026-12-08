# Starts backend (uvicorn --reload, :8000) and frontend (vite, :5173) in two new PowerShell windows.
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1          # real API
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Mock    # frontend-only mocks
param([switch]$Mock)

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$Py = Join-Path $Backend ".venv\Scripts\python.exe"

if (-not (Test-Path $Py)) {
    Write-Host "Backend venv missing. Run scripts\setup.ps1 first." -ForegroundColor Red
    exit 1
}

$backendCmd = "`$Host.UI.RawUI.WindowTitle = 'OppRadar backend'; Set-Location '$Backend'; & '$Py' -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"
$npmScript = "dev"
if ($Mock) { $npmScript = "dev:mock" }
$frontendCmd = "`$Host.UI.RawUI.WindowTitle = 'OppRadar frontend'; Set-Location '$Frontend'; npm run $npmScript"

if (-not $Mock) {
    Start-Process powershell -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $backendCmd)
}
Start-Process powershell -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $frontendCmd)

Write-Host "Backend:  http://127.0.0.1:8000/docs"
Write-Host "Frontend: http://localhost:5173"
