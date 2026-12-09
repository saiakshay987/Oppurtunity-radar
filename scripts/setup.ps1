# OppRadar one-time setup (Windows PowerShell 5.1+). Run from anywhere:
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$Venv = Join-Path $Backend ".venv"
$Py = Join-Path $Venv "Scripts\python.exe"

function Assert-LastExit([string]$what) {
    if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" }
}

Write-Host "==> Backend: Python venv" -ForegroundColor Cyan
if (-not (Test-Path $Py)) {
    py -3.11 -m venv $Venv
    Assert-LastExit "Creating venv (is Python 3.11 installed? try: py -0)"
}
& $Py -m pip install --upgrade pip
Assert-LastExit "pip upgrade"

Write-Host "==> Backend: CPU torch wheel (before sentence-transformers)" -ForegroundColor Cyan
& $Py -m pip install torch --index-url https://download.pytorch.org/whl/cpu
Assert-LastExit "torch install"

Write-Host "==> Backend: requirements.txt" -ForegroundColor Cyan
& $Py -m pip install -r (Join-Path $Backend "requirements.txt")
Assert-LastExit "pip install -r requirements.txt"

$EnvFile = Join-Path $Backend ".env"
if (-not (Test-Path $EnvFile)) {
    Copy-Item (Join-Path $Backend ".env.example") $EnvFile
    Write-Host "    created backend\.env from .env.example"
}

Write-Host "==> Frontend: npm packages" -ForegroundColor Cyan
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm not found. Install Node.js 20+ from https://nodejs.org and open a new terminal."
}
Push-Location $Frontend
try {
    # npm ci = exact versions from package-lock.json, never rewrites the lockfile
    if (Test-Path (Join-Path $Frontend "package-lock.json")) {
        npm ci
        Assert-LastExit "npm ci (close any running 'npm run dev' window first: it locks node_modules)"
    } else {
        npm install
        Assert-LastExit "npm install"
    }
} finally {
    Pop-Location
}

Write-Host "==> Verify" -ForegroundColor Cyan
Push-Location $Backend
try {
    & $Py -c "import app.main; print('backend import OK')"
    Assert-LastExit "backend import"
} finally {
    Pop-Location
}

Write-Host "Setup complete. Start dev servers with: powershell -ExecutionPolicy Bypass -File scripts\dev.ps1" -ForegroundColor Green
