from pathlib import Path
from datetime import datetime
import shutil
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent

# This patch modifies only the simulation and map integration.
# It never edits .env files, PostgreSQL data, or node_modules.

NODES_XML = r'''<?xml version="1.0" encoding="UTF-8"?>
<nodes>
    <node id="start" x="0" y="0" type="priority" name="Ambulance Start" />
    <node id="KUC" x="1500" y="0" type="traffic_light" name="KUC Cross Junction" />
    <node id="Mulugu" x="5730" y="0" type="traffic_light" name="Mulugu Road X Road" />
    <node id="MGM" x="6825" y="0" type="traffic_light" name="MGM Circle" />
    <node id="hospital" x="7189" y="0" type="priority" name="MGM Government Hospital" />

    <node id="KUC_north" x="1500" y="180" type="priority" name="KUC North Road" />
    <node id="KUC_south" x="1500" y="-180" type="priority" name="KUC South Road" />
    <node id="Mulugu_north" x="5730" y="180" type="priority" name="Mulugu North Road" />
    <node id="Mulugu_south" x="5730" y="-180" type="priority" name="Mulugu South Road" />
    <node id="MGM_north" x="6825" y="180" type="priority" name="MGM North Road" />
    <node id="MGM_south" x="6825" y="-180" type="priority" name="MGM South Road" />
</nodes>
'''

EDGES_XML = r'''<?xml version="1.0" encoding="UTF-8"?>
<edges>
    <!-- Synthetic demonstration corridor aligned to configured GPS waypoints. -->
    <edge id="e0" from="start" to="KUC" numLanes="2" speed="16.67" priority="3" />
    <edge id="e1" from="KUC" to="Mulugu" numLanes="2" speed="16.67" priority="3" />
    <edge id="e2" from="Mulugu" to="MGM" numLanes="2" speed="16.67" priority="3" />
    <edge id="e3" from="MGM" to="hospital" numLanes="2" speed="16.67" priority="3" />

    <edge id="kuc_n_in" from="KUC_north" to="KUC" numLanes="1" speed="10.00" />
    <edge id="kuc_n_out" from="KUC" to="KUC_north" numLanes="1" speed="10.00" />
    <edge id="kuc_s_in" from="KUC_south" to="KUC" numLanes="1" speed="10.00" />
    <edge id="kuc_s_out" from="KUC" to="KUC_south" numLanes="1" speed="10.00" />

    <edge id="mulugu_n_in" from="Mulugu_north" to="Mulugu" numLanes="1" speed="10.00" />
    <edge id="mulugu_n_out" from="Mulugu" to="Mulugu_north" numLanes="1" speed="10.00" />
    <edge id="mulugu_s_in" from="Mulugu_south" to="Mulugu" numLanes="1" speed="10.00" />
    <edge id="mulugu_s_out" from="Mulugu" to="Mulugu_south" numLanes="1" speed="10.00" />

    <edge id="mgm_n_in" from="MGM_north" to="MGM" numLanes="1" speed="10.00" />
    <edge id="mgm_n_out" from="MGM" to="MGM_north" numLanes="1" speed="10.00" />
    <edge id="mgm_s_in" from="MGM_south" to="MGM" numLanes="1" speed="10.00" />
    <edge id="mgm_s_out" from="MGM" to="MGM_south" numLanes="1" speed="10.00" />
</edges>
'''

ROUTES_XML = r'''<?xml version="1.0" encoding="UTF-8"?>
<routes>
    <vType id="ambulanceType" vClass="emergency" guiShape="emergency"
           accel="2.6" decel="4.5" maxSpeed="16.67"
           length="7.0" width="2.4" color="255,255,255">
        <param key="has.bluelight.device" value="true" />
    </vType>

    <vType id="trafficCar" vClass="passenger" guiShape="passenger"
           accel="2.0" decel="4.5" maxSpeed="13.89"
           length="5.0" color="40,135,230" />

    <route id="ambulanceRoute" edges="e0 e1 e2 e3" />
    <route id="trafficFromKucNorth" edges="kuc_n_in e1 e2 e3" />
    <route id="trafficFromKucSouth" edges="kuc_s_in e1 e2 e3" />
    <route id="trafficToMuluguSouth" edges="e0 e1 mulugu_s_out" />
    <route id="trafficFromMuluguNorth" edges="mulugu_n_in e2 e3" />
    <route id="trafficAcrossMgm" edges="mgm_n_in mgm_s_out" />

    <vehicle id="AMB-01" type="ambulanceType" route="ambulanceRoute"
             depart="0" departLane="0" departSpeed="10" />

    <vehicle id="CAR-01" type="trafficCar" route="trafficFromKucNorth"
             depart="8" departLane="0" departSpeed="max" />
    <vehicle id="CAR-02" type="trafficCar" route="trafficToMuluguSouth"
             depart="20" departLane="0" departSpeed="max" />
    <vehicle id="CAR-03" type="trafficCar" route="trafficFromKucSouth"
             depart="32" departLane="0" departSpeed="max" />
    <vehicle id="CAR-04" type="trafficCar" route="trafficFromMuluguNorth"
             depart="48" departLane="0" departSpeed="max" />
    <vehicle id="CAR-05" type="trafficCar" route="trafficAcrossMgm"
             depart="64" departLane="0" departSpeed="max" />
</routes>
'''

CONFIG_XML = r'''<?xml version="1.0" encoding="UTF-8"?>
<configuration>
    <input>
        <net-file value="../network/warangal.net.xml" />
        <route-files value="../routes/ambulance.rou.xml" />
    </input>
    <gui-settings-file value="ambulance.view.xml" />
    <time>
        <begin value="0" />
        <end value="900" />
    </time>
    <processing>
        <time-to-teleport value="-1" />
    </processing>
</configuration>
'''

VIEW_XML = r'''<?xml version="1.0" encoding="UTF-8"?>
<viewsettings>
    <scheme name="standard">
        <vehicles vehicle_minSize="2.00"
                  vehicle_exaggeration="6.00"
                  vehicle_constantSize="1"
                  vehicleName_show="1"
                  vehicleName_size="18.00"
                  vehicleName_color="255,255,255" />
    </scheme>
    <delay value="100" />
</viewsettings>
'''

WATCHER_PY = r'''"""Watch for a new active EACS SOS and launch SUMO automatically."""
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND_ENV = ROOT / "eacs-backend" / ".env"
BRIDGE_SCRIPT = Path(__file__).resolve().parent / "run_simulation.py"
AMBULANCE_ID = "59ba72c1-4544-4bc2-a132-73e64c8b213a"
POLL_SECONDS = 2.0
MAX_ATTEMPTS_PER_EMERGENCY = 3
RETRY_DELAY_SECONDS = 5.0


def read_env_value(name, default=""):
    if not BACKEND_ENV.exists():
        return default

    for raw_line in BACKEND_ENV.read_text(
        encoding="utf-8", errors="replace"
    ).splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue

        key, value = line.split("=", 1)
        if key.strip() != name:
            continue

        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]

        return value

    return default


PORT = read_env_value("PORT", "5000")
API_BASE = os.environ.get(
    "EACS_BASE_URL", f"http://localhost:{PORT}/api"
).rstrip("/")
SIM_KEY = read_env_value("EACS_SIMULATION_KEY")


def current_active_emergency():
    query = urllib.parse.urlencode({"ambulance_id": AMBULANCE_ID})

    request = urllib.request.Request(
        f"{API_BASE}/simulation/bootstrap?{query}",
        headers={
            "X-EACS-Simulation-Key": SIM_KEY,
            "Accept": "application/json",
            "Cache-Control": "no-cache",
        },
        method="GET",
    )

    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            payload = json.loads(response.read().decode("utf-8"))

        emergency = (payload.get("data") or {}).get("emergency") or {}
        return emergency.get("emergency_id"), None

    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        if exc.code == 404:
            return None, None

        try:
            message = json.loads(body).get("message", body)
        except Exception:
            message = body

        return None, f"Backend returned HTTP {exc.code}: {message}"

    except urllib.error.URLError as exc:
        return None, f"Backend is not reachable at {API_BASE}: {exc.reason}"

    except (ValueError, OSError) as exc:
        return None, f"Unable to read bootstrap response: {exc}"


def main():
    if not SIM_KEY:
        print(f"[EACS watcher] EACS_SIMULATION_KEY is missing from {BACKEND_ENV}.")
        return 2

    if not BRIDGE_SCRIPT.exists():
        print(f"[EACS watcher] Bridge not found: {BRIDGE_SCRIPT}")
        return 2

    env = os.environ.copy()
    env["EACS_SIMULATION_KEY"] = SIM_KEY
    env.setdefault("EACS_BASE_URL", API_BASE)

    processed = set()
    attempts = {}
    retry_after = {}
    last_error = None

    print("=" * 68)
    print("EACS AUTO-SIMULATION WATCHER")
    print("Waiting for Driver Console SOS; SUMO-GUI starts automatically.")
    print("Keep this terminal open during the demonstration.")
    print("=" * 68)

    while True:
        emergency_id, error = current_active_emergency()

        if error != last_error:
            if error:
                print(f"[EACS watcher] {error}")
            elif last_error:
                print("[EACS watcher] Backend connection restored.")
            last_error = error

        if emergency_id and emergency_id not in processed:
            if time.time() < retry_after.get(emergency_id, 0):
                time.sleep(POLL_SECONDS)
                continue

            attempt = attempts.get(emergency_id, 0) + 1
            attempts[emergency_id] = attempt

            print(f"\n[EACS watcher] Active SOS detected: {emergency_id}")
            print(
                f"[EACS watcher] Starting SUMO bridge "
                f"(attempt {attempt}/{MAX_ATTEMPTS_PER_EMERGENCY})..."
            )

            try:
                completed = subprocess.run(
                    [sys.executable, str(BRIDGE_SCRIPT)],
                    cwd=str(ROOT),
                    env=env,
                    check=False,
                )
                code = completed.returncode

            except KeyboardInterrupt:
                print("[EACS watcher] Interrupted by user.")
                return 130

            except Exception as exc:
                print(f"[EACS watcher] Could not launch the bridge: {exc}")
                code = 1

            if code == 0:
                processed.add(emergency_id)
                print(
                    f"[EACS watcher] Simulation completed for {emergency_id}. "
                    "Waiting for next SOS."
                )

            elif code in (130, -2):
                processed.add(emergency_id)
                print(
                    "[EACS watcher] Simulation stopped manually; "
                    "it will not restart for this SOS."
                )

            elif attempts[emergency_id] < MAX_ATTEMPTS_PER_EMERGENCY:
                retry_after[emergency_id] = time.time() + RETRY_DELAY_SECONDS
                print(
                    f"[EACS watcher] Bridge exited with code {code}; "
                    f"retrying in {RETRY_DELAY_SECONDS:.0f} seconds."
                )

            else:
                processed.add(emergency_id)
                print(
                    "[EACS watcher] Bridge failed three times for this SOS. "
                    "Fix the error, end this SOS, then start a fresh SOS."
                )

        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("[EACS watcher] Stopped by user.")
        sys.exit(130)
'''

LAUNCHER_PS1 = r'''$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend = Join-Path $Root 'eacs-backend'
$Driver = Join-Path $Root 'eacs-driver-app'
$Police = Join-Path $Root 'eacs-police-app'
$AI = Join-Path $Root 'eacs-ai-engine'
$Watcher = Join-Path $Root 'eacs-simulation\bridge\watch_simulation.py'
$BackendEnv = Join-Path $Backend '.env'

function Test-PortListening([int]$Port) {
    try {
        return [bool](Test-NetConnection -ComputerName '127.0.0.1' -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue)
    } catch {
        return $false
    }
}

function Start-ProjectTerminal([string]$Title, [string]$WorkingDirectory, [string]$Command) {
    $childCommand = "Set-Location -LiteralPath '$WorkingDirectory'; `$Host.UI.RawUI.WindowTitle = '$Title'; $Command"
    $arguments = "-NoExit -ExecutionPolicy Bypass -Command `"$childCommand`""
    Start-Process -FilePath 'powershell.exe' -WorkingDirectory $WorkingDirectory -ArgumentList $arguments | Out-Null
}

function Test-BackendHealth {
    try {
        $health = Invoke-RestMethod -Uri 'http://localhost:5000/health' -TimeoutSec 3
        return ($health.status -eq 'ok' -and $health.db -eq 'connected')
    } catch {
        return $false
    }
}

function Wait-ForPort([int]$Port, [int]$Seconds, [string]$Name) {
    for ($i = 0; $i -lt $Seconds; $i++) {
        if (Test-PortListening $Port) {
            return $true
        }
        Start-Sleep -Seconds 1
    }

    Write-Warning "$Name did not start listening on port $Port within $Seconds seconds. Check its terminal window."
    return $false
}

Write-Host ''
Write-Host '========================================================' -ForegroundColor Cyan
Write-Host ' EACS CAPSTONE - ONE-CLICK DEMO STARTUP' -ForegroundColor Cyan
Write-Host '========================================================' -ForegroundColor Cyan
Write-Host "Project: $Root"

foreach ($path in @($Backend, $Driver, $Police, $AI, $Watcher, $BackendEnv)) {
    if (-not (Test-Path $path)) {
        throw "Required project path is missing: $path"
    }
}

if (-not (Select-String -Path $BackendEnv -Pattern '^\s*EACS_SIMULATION_KEY\s*=\s*\S+' -Quiet)) {
    throw 'EACS_SIMULATION_KEY is missing from eacs-backend\.env. Add it before starting the demo.'
}

if (-not $env:SUMO_HOME -or -not (Test-Path (Join-Path $env:SUMO_HOME 'bin\sumo-gui.exe'))) {
    throw 'SUMO_HOME or sumo-gui.exe is not available in this PowerShell session. Reopen PowerShell after installing SUMO and check SUMO_HOME.'
}

# Generate the synthetic corridor and signalized junctions from the XML source.
$Netconvert = Join-Path $env:SUMO_HOME 'bin\netconvert.exe'
$NetworkDir = Join-Path $Root 'eacs-simulation\network'

if (-not (Test-Path $Netconvert)) {
    throw "SUMO netconvert.exe was not found: $Netconvert"
}

& $Netconvert `
    --node-files (Join-Path $NetworkDir 'nodes.nod.xml') `
    --edge-files (Join-Path $NetworkDir 'edges.edg.xml') `
    --output-file (Join-Path $NetworkDir 'warangal.net.xml')

if ($LASTEXITCODE -ne 0) {
    throw "netconvert failed with exit code $LASTEXITCODE. Read the error above."
}

Write-Host '[OK] SUMO network generated with three signalized junctions.' -ForegroundColor Green

# Backend: do not start a duplicate server.
if (Test-BackendHealth) {
    Write-Host '[OK] Backend and PostgreSQL already healthy on port 5000.' -ForegroundColor Green
} elseif (Test-PortListening 5000) {
    throw 'Port 5000 is occupied, but /health is not healthy. Check the existing backend terminal; no duplicate server was started.'
} else {
    Start-ProjectTerminal 'EACS Backend' $Backend 'npm run dev'
    $ready = $false

    for ($i = 0; $i -lt 60; $i++) {
        if (Test-BackendHealth) {
            $ready = $true
            break
        }
        Start-Sleep -Seconds 1
    }

    if (-not $ready) {
        throw 'Backend did not become healthy in 60 seconds. Read the EACS Backend terminal.'
    }

    Write-Host '[OK] Backend and PostgreSQL are healthy.' -ForegroundColor Green
}

# Optional AI engine; the backend/SUMO workflow can still run if dependencies are unavailable.
if (-not (Test-PortListening 8000)) {
    $aiImports = $false
    try {
        Push-Location $AI
        python -c "import fastapi, uvicorn, psycopg2" 2>$null
        $aiImports = ($LASTEXITCODE -eq 0)
    } catch {
        $aiImports = $false
    } finally {
        Pop-Location
    }

    if ($aiImports) {
        Start-ProjectTerminal 'EACS AI Engine' $AI 'python -m uvicorn main:app --host 127.0.0.1 --port 8000'
        [void](Wait-ForPort 8000 20 'AI engine')
    } else {
        Write-Warning 'AI engine dependencies are unavailable in the active Python environment. Continuing with the backend/SUMO workflow.'
    }
} else {
    Write-Host '[OK] Port 8000 is already in use; leaving it untouched.' -ForegroundColor Green
}

if (Test-PortListening 8081) {
    Write-Host '[OK] Driver app port 8081 is already running.' -ForegroundColor Green
} else {
    if (-not (Test-Path (Join-Path $Driver 'node_modules'))) {
        throw 'Driver node_modules is missing. Run npm install inside eacs-driver-app first.'
    }

    Start-ProjectTerminal 'EACS Driver Console' $Driver 'npm run web -- --clear'
    [void](Wait-ForPort 8081 60 'Driver Console')
}

if (Test-PortListening 8082) {
    Write-Host '[OK] Police app port 8082 is already running.' -ForegroundColor Green
} else {
    if (-not (Test-Path (Join-Path $Police 'node_modules'))) {
        throw 'Police node_modules is missing. Run npm install inside eacs-police-app first.'
    }

    Start-ProjectTerminal 'EACS Police Dashboard' $Police 'npm run web -- --clear'
    [void](Wait-ForPort 8082 60 'Police Dashboard')
}

# Start one watcher. It starts SUMO-GUI automatically after a new driver SOS.
$watcherProcess = $null
try {
    $watcherProcess = Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {
        $_.Name -match '^python(w)?\.exe$' -and $_.CommandLine -like '*watch_simulation.py*'
    } | Select-Object -First 1
} catch {
    $watcherProcess = $null
}

if ($watcherProcess) {
    Write-Host '[OK] EACS auto-simulation watcher is already running.' -ForegroundColor Green
} else {
    Start-ProjectTerminal 'EACS Auto-Simulation Watcher' $Root 'python .\eacs-simulation\bridge\watch_simulation.py'
    Start-Sleep -Seconds 2
    Write-Host '[OK] Auto-simulation watcher started. Trigger SOS to launch SUMO.' -ForegroundColor Green
}

Start-Process 'http://localhost:8081' | Out-Null
Start-Process 'http://localhost:8082' | Out-Null

Write-Host ''
Write-Host 'EACS startup complete.' -ForegroundColor Green
Write-Host '1. Sign in to Driver Console; sign in to Police Dashboard as PC-RAVI.'
Write-Host '2. Trigger a fresh SOS and select MGM Government Hospital.'
Write-Host '3. SUMO-GUI should open automatically after SOS. Do not manually start run_simulation.py.'
Write-Host '4. Acknowledge and clear each police alert; simulation waits for clearance.'
Write-Host '5. Keep every opened terminal running during the demonstration.'
Write-Host ''
'''

AMBULANCE_MAP_CAMERA_OLD = '''function MapCameraController({ position, isLive, routeActive }) {
  const map = useMap();

  useEffect(() => {
    if (!map || routeActive) return;

    if (isLive && position) {
      map.setCenter(position);
      map.setZoom(14);
    } else {
      map.setCenter(WARANGAL_CENTER);
      map.setZoom(12);
    }
  }, [map, position?.lat, position?.lng, isLive, routeActive]);

  return null;
}'''

AMBULANCE_MAP_CAMERA_NEW = '''function MapCameraController({ position, isLive }) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;

    if (position) {
      // Keep the ambulance in view while its coordinates update.
      map.panTo(position);
      const targetZoom = isLive ? 16 : 14;
      if (map.getZoom() !== targetZoom) map.setZoom(targetZoom);
    } else {
      map.setCenter(WARANGAL_CENTER);
      map.setZoom(12);
    }
  }, [map, position?.lat, position?.lng, isLive]);

  return null;
}'''

FIT_BOUNDS_OLD = '''        // Fit the complete road route in view, including both ends.
        if (typeof window !== 'undefined' && window.google?.maps?.LatLngBounds) {
          const bounds = new window.google.maps.LatLngBounds();
          route.path.forEach((point) => bounds.extend(point));
          map.fitBounds(bounds, 70);
        }
'''

ACTIVE_ALERT_BLOCK_OLD = '''      const alertsResult = results[2];
      if (
        alertsResult.status === 'fulfilled' &&
        alertsResult.value?.data?.success &&
        Array.isArray(alertsResult.value.data.data)
      ) {
        const activeAlert = alertsResult.value.data.data.find((alert) =>
          ['sent', 'acknowledged'].includes(String(alert.status || '').toLowerCase()) &&
          alert.emergency_id &&
          (!alert.emergency_status || String(alert.emergency_status).toLowerCase() === 'active')
        );

        if (!activeAlert) {
          if (mountedRef.current) {
            setRouteDestination(null);
            publishRouteInfo(null);
          }
        } else {
          try {
            const response = await api.get(`/emergencies/${activeAlert.emergency_id}`, {
              params: { _ts: Date.now() },
              headers: { 'Cache-Control': 'no-cache' },
            });

            const emergency = response.data?.success ? response.data.data : null;
            const rawLat = emergency?.destination_lat;
            const rawLng = emergency?.destination_lng;
            const lat = Number(rawLat);
            const lng = Number(rawLng);
            const validDestination =
              rawLat != null && rawLat !== '' &&
              rawLng != null && rawLng !== '' &&
              Number.isFinite(lat) && Number.isFinite(lng) &&
              lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
              String(emergency?.status || '').toLowerCase() === 'active';

            if (mountedRef.current && validDestination) {
              setRouteDestination({
                lat,
                lng,
                label: emergency.destination_label || activeAlert.destination_label || 'Emergency hospital',
                emergencyId: activeAlert.emergency_id,
              });
            } else if (mountedRef.current) {
              setRouteDestination(null);
              publishRouteInfo(null);
              errors.push('The active emergency has no valid destination coordinates.');
            }
          } catch (destinationError) {
            errors.push(`Emergency destination: ${errorMessage(destinationError)}`);
          }
        }
      } else {
        const why = alertsResult.status === 'rejected'
          ? errorMessage(alertsResult.reason)
          : alertsResult.value?.data?.message || 'Unable to load active Police alerts.';
        errors.push(`Alerts: ${why}`);
      }
'''

ACTIVE_ALERT_BLOCK_NEW = '''      const activeEmergencyResult = results[2];
      if (
        activeEmergencyResult.status === 'fulfilled' &&
        activeEmergencyResult.value?.data?.success
      ) {
        // Keep the route visible between junction clearances until the SOS is completed.
        const emergency = activeEmergencyResult.value.data.data || null;
        const rawLat = emergency?.destination_lat;
        const rawLng = emergency?.destination_lng;
        const lat = Number(rawLat);
        const lng = Number(rawLng);
        const validDestination = Boolean(
          emergency &&
          String(emergency.status || '').toLowerCase() === 'active' &&
          rawLat != null && rawLat !== '' &&
          rawLng != null && rawLng !== '' &&
          Number.isFinite(lat) && Number.isFinite(lng) &&
          lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
        );

        if (mountedRef.current && validDestination) {
          setRouteDestination({
            lat,
            lng,
            label: emergency.destination_label || 'Emergency hospital',
            emergencyId: emergency.emergency_id,
          });
        } else if (mountedRef.current) {
          setRouteDestination(null);
          publishRouteInfo(null);
        }
      } else {
        const why = activeEmergencyResult.status === 'rejected'
          ? errorMessage(activeEmergencyResult.reason)
          : activeEmergencyResult.value?.data?.message || 'Unable to load active emergency.';
        errors.push(`Active emergency: ${why}`);
      }
'''

MAP_AMBULANCE_ICON_OLD = '''  const ambulanceIcon = {
    path: 0,
    scale: 10,
    fillColor: isLive ? COLORS.green : COLORS.gold,
    fillOpacity: 1,
    strokeColor: '#171109',
    strokeWeight: 3,
  };'''

MAP_AMBULANCE_ICON_NEW = '''  const ambulanceSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">
      <circle cx="28" cy="28" r="26" fill="#101820"
        stroke="${isLive ? COLORS.green : COLORS.gold}" stroke-width="2.5" />
      <rect x="7" y="20" width="25" height="17" rx="3" fill="#FFFFFF" />
      <path d="M32 24h8l7 7v6H32z" fill="#E8EDF1" />
      <rect x="35" y="26" width="5" height="4" rx="1" fill="#60A5FA" />
      <rect x="17" y="23" width="5" height="11" fill="#E53935" />
      <rect x="14" y="26" width="11" height="5" fill="#E53935" />
      <circle cx="15" cy="39" r="4" fill="#20252B" stroke="#FFFFFF" stroke-width="1.2" />
      <circle cx="39" cy="39" r="4" fill="#20252B" stroke="#FFFFFF" stroke-width="1.2" />
      <rect x="21" y="14" width="12" height="4" rx="2" fill="#3B82F6" />
    </svg>`;

  const ambulanceIcon = {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(ambulanceSvg)}`,
    ...(typeof window !== 'undefined' && window.google?.maps?.Size
      ? {
          scaledSize: new window.google.maps.Size(56, 56),
          anchor: new window.google.maps.Point(28, 28),
        }
      : {}),
  };'''


BACKUP_RELATIVE_FILES = [
    'eacs-backend/src/controllers/ambulanceController.js',
    'eacs-backend/src/routes/ambulances.js',
    'eacs-police-app/src/components/GoogleAmbulanceMap.web.js',
    'eacs-simulation/bridge/run_simulation.py',
    'eacs-simulation/bridge/watch_simulation.py',
    'eacs-simulation/network/nodes.nod.xml',
    'eacs-simulation/network/edges.edg.xml',
    'eacs-simulation/network/warangal.net.xml',
    'eacs-simulation/routes/ambulance.rou.xml',
    'eacs-simulation/sumo_config/ambulance.sumocfg',
    'eacs-simulation/sumo_config/ambulance.view.xml',
    'Start-EACS-Demo.ps1',
]


def replace_once(text, old, new, label):
    if new and new in text:
        print(f'[OK] Already patched: {label}')
        return text
    if not new and old not in text:
        print(f'[OK] Already applied: {label}')
        return text

    count = text.count(old)
    if count != 1:
        raise RuntimeError(
            f'Cannot safely patch {label}: expected one original block, found {count}.'
        )

    print(f'[PATCH] {label}')
    return text.replace(old, new, 1)


def require_files():
    required = [
        'eacs-backend/.env',
        'eacs-backend/index.js',
        'eacs-backend/src/controllers/ambulanceController.js',
        'eacs-backend/src/routes/ambulances.js',
        'eacs-backend/src/controllers/simulationController.js',
        'eacs-backend/src/routes/simulation.js',
        'eacs-backend/src/services/simulationState.js',
        'eacs-police-app/src/components/GoogleAmbulanceMap.web.js',
        'eacs-police-app/package.json',
        'eacs-driver-app/package.json',
        'eacs-simulation/bridge/run_simulation.py',
        'eacs-simulation/sumo_config/ambulance.sumocfg',
    ]

    missing = [p for p in required if not (ROOT / p).is_file()]
    if missing:
        raise FileNotFoundError(
            'Not the expected EACS project root or files missing:\n'
            + '\n'.join(missing)
        )

    env_text = (ROOT / 'eacs-backend/.env').read_text(
        encoding='utf-8', errors='replace'
    )

    has_key = any(
        line.strip().split('=', 1)[0].strip() == 'EACS_SIMULATION_KEY'
        and '=' in line
        and line.split('=', 1)[1].strip()
        for line in env_text.splitlines()
        if line.strip() and not line.lstrip().startswith('#')
    )

    if not has_key:
        raise RuntimeError(
            'EACS_SIMULATION_KEY is missing from eacs-backend/.env. '
            'Add it first; this patch does not edit secrets.'
        )

    index = (ROOT / 'eacs-backend/index.js').read_text(encoding='utf-8')
    if "app.use('/api/simulation', simulationRoutes);" not in index:
        raise RuntimeError(
            'The /api/simulation route is not registered in index.js. '
            'Stop here and inspect the project version.'
        )


def create_backup():
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    backup = ROOT / f'eacs-backup-before-final-patch-{stamp}'
    backup.mkdir(parents=True, exist_ok=False)

    for rel in BACKUP_RELATIVE_FILES:
        source = ROOT / rel
        if source.is_file():
            dest = backup / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, dest)

    print(f'\n[OK] Backup created: {backup}')
    return backup


def patch_backend():
    controller_path = ROOT / 'eacs-backend/src/controllers/ambulanceController.js'
    text = controller_path.read_text(encoding='utf-8')

    if 'async function getActiveEmergency(' not in text:
        anchor = 'async function getLocation(req, res, next) {'
        method = '''async function getActiveEmergency(req, res, next) {
  try {
    const { id } = req.params;
    const result = await query(
      `SELECT
         e.id AS emergency_id,
         e.ambulance_id,
         e.driver_id,
         e.origin_lat,
         e.origin_lng,
         e.origin_label,
         e.destination_lat,
         e.destination_lng,
         e.destination_label,
         e.status,
         e.started_at,
         a.unit_number
       FROM emergencies e
       JOIN ambulances a ON a.id = e.ambulance_id
       WHERE e.ambulance_id = $1
         AND e.status = 'active'
       ORDER BY e.started_at DESC
       LIMIT 1`,
      [id]
    );

    return res.json({
      success: true,
      data: result.rows[0] || null,
    });
  } catch (err) {
    return next(err);
  }
}

'''
        text = replace_once(
            text, anchor, method + anchor, 'add active-emergency controller'
        )

    if '  getActiveEmergency,' not in text:
        text = replace_once(
            text,
            '  getLocation,\n};',
            '  getLocation,\n  getActiveEmergency,\n};',
            'export active-emergency controller',
        )

    controller_path.write_text(text, encoding='utf-8')

    routes_path = ROOT / 'eacs-backend/src/routes/ambulances.js'
    text = routes_path.read_text(encoding='utf-8')

    route_new = (
        "router.get('/:id/active-emergency', "
        "authorize('police', 'admin'), ambulanceController.getActiveEmergency);"
    )

    if route_new not in text:
        text = replace_once(
            text,
            "router.get('/:id', ambulanceController.getById);",
            "router.get('/:id', ambulanceController.getById);\n" + route_new,
            'register active-emergency route',
        )

    routes_path.write_text(text, encoding='utf-8')


def patch_map():
    path = ROOT / 'eacs-police-app/src/components/GoogleAmbulanceMap.web.js'
    text = path.read_text(encoding='utf-8')

    text = replace_once(
        text,
        AMBULANCE_MAP_CAMERA_OLD,
        AMBULANCE_MAP_CAMERA_NEW,
        'make Police Map follow live ambulance',
    )
    text = replace_once(
        text, FIT_BOUNDS_OLD, '', 'stop route fitBounds overriding live follow'
    )

    call_old = """        api.get('/alerts/my', {
          params: { _ts: Date.now() },
          headers: { 'Cache-Control': 'no-cache' },
        }),"""

    call_new = """        api.get(`/ambulances/${AMBULANCE_ID}/active-emergency`, {
          params: { _ts: Date.now() },
          headers: { 'Cache-Control': 'no-cache' },
        }),"""

    text = replace_once(
        text, call_old, call_new,
        'query active emergency so route remains during clearances',
    )
    text = replace_once(
        text, ACTIVE_ALERT_BLOCK_OLD, ACTIVE_ALERT_BLOCK_NEW,
        'keep active route visible until emergency completes',
    )
    text = replace_once(
        text, MAP_AMBULANCE_ICON_OLD, MAP_AMBULANCE_ICON_NEW,
        'use a visible ambulance icon instead of a dot',
    )

    controller_old = (
        '<MapCameraController position={position} isLive={isLive} '
        'routeActive={Boolean(routeActive && routeInfo && !routeInfo.error)} />'
    )
    controller_new = '<MapCameraController position={position} isLive={isLive} />'

    text = replace_once(
        text, controller_old, controller_new,
        'connect map camera to live position',
    )

    label_old = (
        "              label={{ text: 'A', color: '#171109', "
        "fontWeight: '900', fontSize: '11px' }}\n"
    )

    if label_old in text:
        text = replace_once(text, label_old, '', 'remove A label from ambulance icon')
    elif "label={{ text: 'A'" in text:
        raise RuntimeError(
            'A marker label remains in an unexpected format; inspect the map component.'
        )

    path.write_text(text, encoding='utf-8')


def patch_bridge():
    path = ROOT / 'eacs-simulation/bridge/run_simulation.py'
    text = path.read_text(encoding='utf-8')

    text = replace_once(
        text,
        'SIM_ROUTE_LENGTH_M = 1500.0',
        'SIM_ROUTE_LENGTH_M = 7189.0  # Matches the synthetic node distance from start to hospital.',
        'align SUMO progress with GPS route distance',
    )

    if 'MAX_SIGNAL_WAIT_SECONDS = 180' in text:
        text = replace_once(
            text,
            'MAX_SIGNAL_WAIT_SECONDS = 180\n',
            '',
            'remove hard wait timeout that prematurely ends the demo',
        )

    old_func = '''    started = time.time()

    while time.time() - started < MAX_SIGNAL_WAIT_SECONDS:
        # Maintain a recent GPS position while waiting.
        send_location(
            emergency,
            point,
            signal,
            travelled_km,
            speed_mps,
        )

        query_string = urllib.parse.urlencode({
            "emergency_id": emergency["emergency_id"],
            "signal_name": signal_name,
        })

        result = api_request(
            f"/simulation/status?{query_string}"
        )

        status = (
            result.get("data") or {}
        ).get("status", "not_sent")

        if status == "cleared":
            print(
                f"[CLEARED] {signal_name}. Resuming ambulance simulation."
            )
            return

        print(
            f"[WAITING] {signal_name}: police alert status = {status}"
        )

        time.sleep(1.0)

    raise TimeoutError(
        f"Timed out waiting for police clearance at {signal_name}."
    )'''

    new_func = '''    last_print_at = 0.0
    last_status = None

    while True:
        # Maintain recent GPS while stopped at the signal.
        send_location(
            emergency,
            point,
            signal,
            travelled_km,
            speed_mps,
        )

        query_string = urllib.parse.urlencode({
            "emergency_id": emergency["emergency_id"],
            "signal_name": signal_name,
        })
        result = api_request(f"/simulation/status?{query_string}")
        status = (result.get("data") or {}).get("status", "not_sent")

        if status == "cleared":
            print(f"[CLEARED] {signal_name}. Resuming ambulance simulation.")
            return

        now = time.time()
        if status != last_status or now - last_print_at >= 5:
            print(f"[WAITING] {signal_name}: police alert status = {status}")
            last_status = status
            last_print_at = now

        time.sleep(1.0)'''

    text = replace_once(
        text, old_func, new_func,
        'wait for real police clearance without silently timing out',
    )

    path.write_text(text, encoding='utf-8')


def write_simulation_files():
    files = {
        'eacs-simulation/network/nodes.nod.xml': NODES_XML,
        'eacs-simulation/network/edges.edg.xml': EDGES_XML,
        'eacs-simulation/routes/ambulance.rou.xml': ROUTES_XML,
        'eacs-simulation/sumo_config/ambulance.sumocfg': CONFIG_XML,
        'eacs-simulation/sumo_config/ambulance.view.xml': VIEW_XML,
        'eacs-simulation/bridge/watch_simulation.py': WATCHER_PY,
        'Start-EACS-Demo.ps1': LAUNCHER_PS1,
    }

    for rel, content in files.items():
        path = ROOT / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8', newline='\n')
        print(f'[WRITE] {rel}')


def validate_static():
    xml_paths = [
        ROOT / 'eacs-simulation/network/nodes.nod.xml',
        ROOT / 'eacs-simulation/network/edges.edg.xml',
        ROOT / 'eacs-simulation/routes/ambulance.rou.xml',
        ROOT / 'eacs-simulation/sumo_config/ambulance.sumocfg',
        ROOT / 'eacs-simulation/sumo_config/ambulance.view.xml',
    ]

    for path in xml_paths:
        ET.parse(path)
        print(f'[CHECK] XML syntax OK: {path.relative_to(ROOT)}')

    nodes = {
        n.get('id'): n
        for n in ET.parse(ROOT / 'eacs-simulation/network/nodes.nod.xml')
        .getroot().findall('node')
    }

    edges = {
        e.get('id'): (e.get('from'), e.get('to'))
        for e in ET.parse(ROOT / 'eacs-simulation/network/edges.edg.xml')
        .getroot().findall('edge')
    }

    routes_root = ET.parse(ROOT / 'eacs-simulation/routes/ambulance.rou.xml').getroot()

    for route in routes_root.findall('route'):
        ids = route.get('edges', '').split()

        if not ids or any(edge not in edges for edge in ids):
            raise RuntimeError(f"Route {route.get('id')} references a missing edge.")

        for left, right in zip(ids, ids[1:]):
            if edges[left][1] != edges[right][0]:
                raise RuntimeError(
                    f"Route {route.get('id')} is disconnected between {left} and {right}."
                )

        print(f"[CHECK] Route connectivity OK: {route.get('id')}")

    ambulance_edges = routes_root.find(
        "route[@id='ambulanceRoute']"
    ).get('edges').split()

    start_node = edges[ambulance_edges[0]][0]
    end_node = edges[ambulance_edges[-1]][1]

    corridor_length = (
        float(nodes[end_node].get('x')) - float(nodes[start_node].get('x'))
    )

    if corridor_length != 7189.0:
        raise RuntimeError(
            f'Expected 7189m synthetic route, found {corridor_length}m.'
        )

    end_time = float(
        ET.parse(ROOT / 'eacs-simulation/sumo_config/ambulance.sumocfg')
        .getroot().find('./time/end').get('value')
    )

    if end_time < corridor_length / 16.67:
        raise RuntimeError('SUMO end time is too short to finish the corridor.')


def main():
    print('EACS integration patch - safe mode')
    print(f'Project root: {ROOT}')

    require_files()
    backup = create_backup()

    try:
        patch_backend()
        patch_map()
        patch_bridge()
        write_simulation_files()
        validate_static()

        print('\n[PASS] EACS completion patch applied and static validation passed.')
        print(f'Backup: {backup}')
        print('Next: run Start-EACS-Demo.ps1 from PowerShell opened in the project root.')
        print('No .env files, database records, or node_modules were changed.')

    except Exception as exc:
        print('\n[STOP] Patch could not finish safely:', exc)
        print(
            'A backup was created before the patch. Use it to restore affected files if required.'
        )
        raise


if __name__ == '__main__':
    main()