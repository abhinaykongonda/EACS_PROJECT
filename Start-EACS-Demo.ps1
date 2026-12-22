param(
    [string]$ProjectRoot = $PSScriptRoot
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $ProjectRoot).Path
$Backend = Join-Path $Root 'eacs-backend'
$Driver = Join-Path $Root 'eacs-driver-app'
$Police = Join-Path $Root 'eacs-police-app'
$Simulation = Join-Path $Root 'eacs-simulation'
$Watcher = Join-Path $Simulation 'bridge\watch_simulation.py'
$EnvFile = Join-Path $Backend '.env'

function Test-Port([int]$Port) {
    try {
        return [bool](Test-NetConnection -ComputerName '127.0.0.1' -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue)
    } catch { return $false }
}
function Test-Health {
    try {
        $h = Invoke-RestMethod 'http://localhost:5000/health' -TimeoutSec 3
        return ($h.status -eq 'ok' -and $h.db -eq 'connected')
    } catch { return $false }
}
function Start-Terminal([string]$Title, [string]$Dir, [string]$Command) {
    $escapedDir = $Dir.Replace("'", "''")
    $child = "`$Host.UI.RawUI.WindowTitle='$Title'; Set-Location -LiteralPath '$escapedDir'; $Command"
    Start-Process powershell.exe -WorkingDirectory $Dir -ArgumentList @('-NoExit','-ExecutionPolicy','Bypass','-Command',$child) | Out-Null
}
function Wait-Port([int]$Port,[int]$Seconds,[string]$Label) {
    for ($i=0; $i -lt $Seconds; $i++) {
        if (Test-Port $Port) { return $true }
        Start-Sleep -Seconds 1
    }
    Write-Warning "$Label did not listen on port $Port within $Seconds seconds. Check its own terminal."
    return $false
}

Write-Host ''
Write-Host '======================================================' -ForegroundColor Cyan
Write-Host ' EACS DEMO LAUNCHER' -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Cyan
Write-Host "Project root: $Root"

foreach ($required in @(
    $Backend, $Driver, $Police, $Simulation, $Watcher, $EnvFile,
    (Join-Path $Root 'eacs-backend\src\routes\simulation.js'),
    (Join-Path $Root 'eacs-police-app\src\components\GoogleAmbulanceMap.web.js')
)) {
    if (-not (Test-Path $required)) { throw "Required project item not found: $required" }
}

if (-not $env:SUMO_HOME) {
    $fallback = 'C:\Program Files (x86)\SUMO'
    if (Test-Path (Join-Path $fallback 'bin\sumo-gui.exe')) { $env:SUMO_HOME = $fallback }
}
if (-not $env:SUMO_HOME -or -not (Test-Path (Join-Path $env:SUMO_HOME 'bin\sumo-gui.exe'))) {
    throw 'SUMO_HOME is not configured or sumo-gui.exe is missing. Check the SUMO installation before continuing.'
}

$envText = Get-Content -LiteralPath $EnvFile -Raw
if ($envText -notmatch '(?m)^\s*EACS_SIMULATION_KEY\s*=\s*\S+') {
    Add-Content -LiteralPath $EnvFile -Value "`r`nEACS_SIMULATION_KEY=EACS_DEMO_LOCAL_2026_CHANGE_ME_9482"
    Write-Host '[CONFIG] Added a local demo key to eacs-backend\.env.' -ForegroundColor Yellow
}

if (Test-Health) {
    Write-Host '[OK] Backend and PostgreSQL are healthy.' -ForegroundColor Green
} elseif (Test-Port 5000) {
    throw 'Port 5000 is occupied but /health is not healthy. Inspect the existing backend terminal; no duplicate backend was started.'
} else {
    Start-Terminal 'EACS Backend' $Backend 'npm run dev'
    $healthy = $false
    for ($i=0; $i -lt 60; $i++) {
        if (Test-Health) { $healthy = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $healthy) { throw 'Backend failed to become healthy in 60 seconds. Inspect the EACS Backend terminal.' }
    Write-Host '[OK] Backend and PostgreSQL are healthy.' -ForegroundColor Green
}

if (-not (Test-Path (Join-Path $Driver 'node_modules'))) { throw 'Driver node_modules is missing. Run npm install in eacs-driver-app once.' }
if (-not (Test-Path (Join-Path $Police 'node_modules'))) { throw 'Police node_modules is missing. Run npm install in eacs-police-app once.' }

if (Test-Port 8081) {
    Write-Host '[OK] Port 8081 is already serving; leaving it untouched.' -ForegroundColor Green
} else {
    Start-Terminal 'EACS Driver Console' $Driver 'npm run web -- --clear'
    [void](Wait-Port 8081 60 'Driver Console')
}
if (Test-Port 8082) {
    Write-Host '[OK] Port 8082 is already serving; leaving it untouched.' -ForegroundColor Green
} else {
    Start-Terminal 'EACS Police Dashboard' $Police 'npm run web -- --clear'
    [void](Wait-Port 8082 60 'Police Dashboard')
}

try {
    $existingWatcher = Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {
        $_.Name -match '^python(w)?\.exe$' -and $_.CommandLine -like '*watch_simulation.py*'
    } | Select-Object -First 1
} catch { $existingWatcher = $null }
if ($existingWatcher) {
    Write-Host '[OK] Auto-simulation watcher is already running.' -ForegroundColor Green
} else {
    Start-Terminal 'EACS SOS Watcher' $Root 'python .\eacs-simulation\bridge\watch_simulation.py'
    Start-Sleep -Seconds 2
    Write-Host '[OK] SOS watcher launched. It will start SUMO after a fresh Driver SOS.' -ForegroundColor Green
}

Start-Process 'http://localhost:8081' | Out-Null
Start-Process 'http://localhost:8082' | Out-Null
Write-Host ''
Write-Host 'EACS launch sequence complete.' -ForegroundColor Green
Write-Host '1. Sign in to Driver Console and Police Dashboard (PC-RAVI).' -ForegroundColor White
Write-Host '2. End any old emergency, then trigger a fresh SOS to MGM Government Hospital.' -ForegroundColor White
Write-Host '3. SUMO-GUI should open automatically when the watcher detects SOS.' -ForegroundColor White
Write-Host '4. Keep all opened terminal windows running; acknowledge and clear each signal on the police dashboard.' -ForegroundColor White
