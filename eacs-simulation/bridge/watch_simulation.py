"""Start the SUMO bridge whenever a new active Driver SOS appears."""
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
ENV_FILE = ROOT / "eacs-backend" / ".env"
BRIDGE = Path(__file__).resolve().parent / "run_simulation.py"
AMBULANCE_ID = "59ba72c1-4544-4bc2-a132-73e64c8b213a"
POLL_SECONDS = 2.0


def read_env_file(path):
    values = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        values[key.strip()] = value
    return values


def request_bootstrap(api_base, key):
    query = urllib.parse.urlencode({"ambulance_id": AMBULANCE_ID})
    request = urllib.request.Request(
        f"{api_base}/simulation/bootstrap?{query}",
        headers={
            "X-EACS-Simulation-Key": key,
            "Accept": "application/json",
            "Cache-Control": "no-cache",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            result = json.loads(response.read().decode("utf-8"))
            emergency = (result.get("data") or {}).get("emergency") or {}
            return emergency.get("emergency_id"), None
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        # 404 is normal when the driver has not started an SOS.
        if exc.code == 404:
            return None, None
        try:
            message = json.loads(body).get("message", body)
        except Exception:
            message = body
        return None, f"HTTP {exc.code}: {message}"
    except urllib.error.URLError as exc:
        return None, f"Backend unavailable: {exc.reason}"
    except (OSError, ValueError) as exc:
        return None, f"Bootstrap request failed: {exc}"


def main():
    env_file = read_env_file(ENV_FILE)
    key = env_file.get("EACS_SIMULATION_KEY", "")
    if not key:
        print(f"[EACS watcher] EACS_SIMULATION_KEY is missing from {ENV_FILE}.")
        return 2
    if not BRIDGE.exists():
        print(f"[EACS watcher] Simulation bridge not found: {BRIDGE}")
        return 2

    port = env_file.get("PORT", "5000")
    api_base = os.environ.get("EACS_BASE_URL", f"http://localhost:{port}/api").rstrip("/")
    child_env = os.environ.copy()
    child_env["EACS_SIMULATION_KEY"] = key
    child_env["EACS_BASE_URL"] = api_base

    completed_ids = set()
    attempts = {}
    retry_after = {}
    last_error = None

    print("=" * 64)
    print("EACS AUTO-SIMULATION WATCHER")
    print("Waiting for a new active Driver SOS. Keep this window open.")
    print("When SOS becomes active, SUMO-GUI will start automatically.")
    print("=" * 64)

    while True:
        emergency_id, error = request_bootstrap(api_base, key)
        if error and error != last_error:
            print(f"[Watcher] {error}")
            last_error = error
        elif not error and last_error:
            print("[Watcher] Backend connection restored.")
            last_error = None

        if emergency_id and emergency_id not in completed_ids:
            if time.time() < retry_after.get(emergency_id, 0):
                time.sleep(POLL_SECONDS)
                continue
            attempt = attempts.get(emergency_id, 0) + 1
            attempts[emergency_id] = attempt
            print(f"\n[Watcher] New active SOS detected: {emergency_id}")
            print("[Watcher] Launching SUMO-GUI and GPS bridge...")
            try:
                result = subprocess.run(
                    [sys.executable, str(BRIDGE)],
                    cwd=str(ROOT),
                    env=child_env,
                    check=False,
                )
                code = result.returncode
            except KeyboardInterrupt:
                print("[Watcher] Stopped by user.")
                return 130
            except Exception as exc:
                print(f"[Watcher] Could not start bridge: {exc}")
                code = 1

            if code == 0:
                completed_ids.add(emergency_id)
                print(f"[Watcher] Simulation completed for emergency {emergency_id}. Waiting for next SOS.")
            elif code in (130, -2):
                completed_ids.add(emergency_id)
                print("[Watcher] Simulation stopped manually; waiting for next SOS.")
            elif attempt < 3:
                retry_after[emergency_id] = time.time() + 5
                print(f"[Watcher] Bridge exited with code {code}; retry {attempt + 1}/3 in 5 seconds.")
            else:
                completed_ids.add(emergency_id)
                print("[Watcher] Three attempts failed for this SOS. Read the bridge error, end the failed emergency, and create a new SOS after fixing it.")

        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("[Watcher] Stopped by user.")
        sys.exit(130)
