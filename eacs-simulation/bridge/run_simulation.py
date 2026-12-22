import json
import math
import os
import sys
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# --------------------------------------------------
# EACS + SUMO CONFIGURATION
# --------------------------------------------------

SUMO_HOME = os.environ.get("SUMO_HOME")

API_BASE = os.environ.get(
    "EACS_BASE_URL",
    "http://localhost:5000/api"
).rstrip("/")

SIM_KEY = os.environ.get("EACS_SIMULATION_KEY", "")

AMBULANCE_ID = "59ba72c1-4544-4bc2-a132-73e64c8b213a"

# This is the length of our existing synthetic SUMO road.
SIM_ROUTE_LENGTH_M = 7189.0  # Synthetic road length: start -> KUC -> Mulugu -> MGM -> hospital

STEP_DELAY_SECONDS = 0.25
SIGNAL_STOP_DISTANCE_KM = 0.15

if not SUMO_HOME:
    raise RuntimeError(
        "SUMO_HOME is missing. Reopen PowerShell or fix SUMO settings."
    )

if not SIM_KEY:
    raise RuntimeError(
        "EACS_SIMULATION_KEY is missing. Set it in PowerShell first."
    )

sys.path.append(os.path.join(SUMO_HOME, "tools"))

import traci


SIMULATION_DIR = Path(__file__).resolve().parents[1]

SUMO_CONFIG = (
    SIMULATION_DIR / "sumo_config" / "ambulance.sumocfg"
)

SUMO_GUI = Path(SUMO_HOME) / "bin" / "sumo-gui.exe"


# --------------------------------------------------
# BACKEND API HELPER
# --------------------------------------------------

def api_request(path, method="GET", payload=None):
    body = None

    if payload is not None:
        body = json.dumps(payload).encode("utf-8")

    headers = {
        "X-EACS-Simulation-Key": SIM_KEY,
        "Accept": "application/json",
    }

    if body is not None:
        headers["Content-Type"] = "application/json"

    request = urllib.request.Request(
        f"{API_BASE}{path}",
        data=body,
        headers=headers,
        method=method,
    )

    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.loads(response.read().decode("utf-8"))

    except urllib.error.HTTPError as exc:
        response_text = exc.read().decode(
            "utf-8", errors="replace"
        )

        try:
            message = json.loads(response_text).get(
                "message", response_text
            )
        except Exception:
            message = response_text

        raise RuntimeError(
            f"EACS API returned HTTP {exc.code}: {message}"
        ) from exc

    except urllib.error.URLError as exc:
        raise RuntimeError(
            f"Cannot reach EACS backend at {API_BASE}: {exc.reason}"
        ) from exc


# --------------------------------------------------
# GEOGRAPHIC DISTANCE HELPERS
# --------------------------------------------------

def distance_km(a, b):
    lat1 = math.radians(float(a["lat"]))
    lon1 = math.radians(float(a["lng"]))
    lat2 = math.radians(float(b["lat"]))
    lon2 = math.radians(float(b["lng"]))

    dlat = lat2 - lat1
    dlon = lon2 - lon1

    h = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1)
        * math.cos(lat2)
        * math.sin(dlon / 2) ** 2
    )

    h = min(1.0, max(0.0, h))

    return 6371.0 * 2 * math.atan2(
        math.sqrt(h),
        math.sqrt(1.0 - h),
    )


def bearing_radians(a, b):
    lat1 = math.radians(a["lat"])
    lat2 = math.radians(b["lat"])
    dlon = math.radians(b["lng"] - a["lng"])

    y = math.sin(dlon) * math.cos(lat2)

    x = (
        math.cos(lat1) * math.sin(lat2)
        - math.sin(lat1)
        * math.cos(lat2)
        * math.cos(dlon)
    )

    return math.atan2(y, x)


def destination_point(origin, bearing, distance):
    earth_radius_km = 6371.0

    lat1 = math.radians(origin["lat"])
    lon1 = math.radians(origin["lng"])
    angular_distance = distance / earth_radius_km

    lat2 = math.asin(
        math.sin(lat1) * math.cos(angular_distance)
        + math.cos(lat1)
        * math.sin(angular_distance)
        * math.cos(bearing)
    )

    lon2 = lon1 + math.atan2(
        math.sin(bearing)
        * math.sin(angular_distance)
        * math.cos(lat1),
        math.cos(angular_distance)
        - math.sin(lat1) * math.sin(lat2),
    )

    return {
        "lat": math.degrees(lat2),
        "lng": math.degrees(lon2),
    }


# --------------------------------------------------
# BUILD GEOGRAPHIC DEMO PATH
# --------------------------------------------------

def build_geographic_path(signals, destination):
    if not signals:
        raise RuntimeError(
            "No configured traffic signals were returned by EACS."
        )

    # These geographic waypoints are used to display simulation progress.
    # They do not represent a verified road-by-road route.
    first_signal = signals[0]

    if len(signals) >= 2:
        next_point = signals[1]
    else:
        next_point = destination

    heading = bearing_radians(first_signal, next_point)

    start_point = destination_point(
        first_signal,
        heading + math.pi,
        1.5,
    )

    points = [
        start_point,
        *[
            {
                "lat": float(signal["lat"]),
                "lng": float(signal["lng"]),
                "label": signal["junction_name"],
            }
            for signal in signals
        ],
        {
            "lat": float(destination["lat"]),
            "lng": float(destination["lng"]),
            "label": destination.get("label", "Hospital"),
        },
    ]

    cumulative_distances = [0.0]

    for index in range(1, len(points)):
        segment = distance_km(
            points[index - 1],
            points[index],
        )

        cumulative_distances.append(
            cumulative_distances[-1] + segment
        )

    signal_distances = cumulative_distances[
        1:1 + len(signals)
    ]

    return points, cumulative_distances, signal_distances


def point_at_distance(points, cumulative, travelled_km):
    total = cumulative[-1]

    target = min(
        max(0.0, travelled_km),
        total,
    )

    for index in range(1, len(points)):
        if target <= cumulative[index] or index == len(points) - 1:
            segment_length = (
                cumulative[index] - cumulative[index - 1]
            )

            if segment_length <= 0:
                ratio = 0.0
            else:
                ratio = (
                    target - cumulative[index - 1]
                ) / segment_length

            ratio = min(1.0, max(0.0, ratio))

            return {
                "lat": (
                    points[index - 1]["lat"]
                    + (
                        points[index]["lat"]
                        - points[index - 1]["lat"]
                    ) * ratio
                ),
                "lng": (
                    points[index - 1]["lng"]
                    + (
                        points[index]["lng"]
                        - points[index - 1]["lng"]
                    ) * ratio
                ),
            }

    return {
        "lat": points[-1]["lat"],
        "lng": points[-1]["lng"],
    }


def find_next_signal(signals, signal_distances, travelled_km):
    for signal, signal_distance in zip(
        signals,
        signal_distances,
    ):
        if travelled_km < signal_distance:
            return signal, signal_distance

    return None, None


# --------------------------------------------------
# SEND SIMULATED LOCATION TO EACS
# --------------------------------------------------

def send_location(
    emergency,
    point,
    signal,
    travelled_km,
    speed_mps,
):
    payload = {
        "ambulance_id": emergency["ambulance_id"],
        "emergency_id": emergency["emergency_id"],
        "lat": round(point["lat"], 8),
        "lng": round(point["lng"], 8),
        "next_signal_name": (
            signal["junction_name"] if signal else None
        ),
        "simulation_progress_km": round(travelled_km, 3),
        "speed_mps": round(float(speed_mps or 0.0), 2),
    }

    return api_request(
        "/simulation/location",
        method="POST",
        payload=payload,
    )


# --------------------------------------------------
# WAIT FOR POLICE CLEARANCE
# --------------------------------------------------

def wait_for_signal_clearance(
    emergency,
    point,
    signal,
    travelled_km,
    speed_mps,
):
    signal_name = signal["junction_name"]
    print(f"\n[HOLD] Waiting for police clearance at {signal_name}.")
    last_status = None
    last_print = 0.0

    while True:
        # Keep the ambulance GPS fresh while stopped. No time-based timeout:
        # do not silently end a demonstration before police clearance.
        send_location(emergency, point, signal, travelled_km, speed_mps)
        query_string = urllib.parse.urlencode({
            "emergency_id": emergency["emergency_id"],
            "signal_name": signal_name,
        })
        result = api_request(f"/simulation/status?{query_string}")
        status = (result.get("data") or {}).get("status", "not_sent")

        if status == "cleared":
            print(f"[CLEARED] {signal_name}. Resuming ambulance simulation.\n")
            return

        now = time.time()
        if status != last_status or now - last_print >= 5:
            print(f"[WAITING] {signal_name}: police alert status = {status}")
            last_status = status
            last_print = now
        time.sleep(1.0)


# --------------------------------------------------
# BUILD THE LOCAL SYNTHETIC SIGNALIZED ROAD NETWORK
# --------------------------------------------------

def build_sumo_network():
    network_dir = SIMULATION_DIR / "network"
    nodes_file = network_dir / "nodes.nod.xml"
    edges_file = network_dir / "edges.edg.xml"
    net_file = network_dir / "warangal.net.xml"
    netconvert = Path(SUMO_HOME) / "bin" / "netconvert.exe"
    if not netconvert.exists():
        netconvert = Path(SUMO_HOME) / "bin" / "netconvert"
    if not netconvert.exists():
        raise FileNotFoundError(f"SUMO netconvert executable not found under {SUMO_HOME}/bin")
    for source in (nodes_file, edges_file):
        if not source.exists():
            raise FileNotFoundError(f"SUMO road input missing: {source}")
    command = [
        str(netconvert),
        "--node-files", str(nodes_file),
        "--edge-files", str(edges_file),
        "--output-file", str(net_file),
        "--tls.default-type", "static",
        "--tls.green.time", "22",
        "--tls.yellow.time", "3",
        "--geometry.remove", "true",
    ]
    completed = subprocess.run(command, capture_output=True, text=True, check=False)
    if completed.returncode != 0:
        details = (completed.stderr or completed.stdout or "No netconvert details returned.").strip()
        raise RuntimeError(f"SUMO netconvert failed (exit {completed.returncode}): {details}")
    print(f"[SUMO] Built synthetic road with 3 traffic-light junctions: {net_file}")


# --------------------------------------------------
# MAIN SIMULATION
# --------------------------------------------------

def main():
    if not SUMO_CONFIG.exists():
        raise FileNotFoundError(
            f"SUMO configuration not found: {SUMO_CONFIG}"
        )

    if not SUMO_GUI.exists():
        raise FileNotFoundError(
            f"SUMO-GUI executable not found: {SUMO_GUI}"
        )

    build_sumo_network()
    print("Connecting to the active EACS emergency...")

    bootstrap = api_request(
        f"/simulation/bootstrap?ambulance_id={AMBULANCE_ID}"
    )

    data = bootstrap["data"]
    emergency = data["emergency"]
    signals = data["signals"]

    destination = {
        "lat": float(emergency["destination_lat"]),
        "lng": float(emergency["destination_lng"]),
        "label": (
            emergency.get("destination_label") or "Hospital"
        ),
    }

    points, cumulative, signal_distances = build_geographic_path(
        signals,
        destination,
    )

    total_geographic_km = cumulative[-1]

    print(f"Emergency ID: {emergency['emergency_id']}")

    print(
        "Signal sequence: "
        + " -> ".join(
            signal["junction_name"] for signal in signals
        )
    )

    print(
        f"Geographic demo path: {total_geographic_km:.2f} km"
    )

    print("Starting SUMO-GUI...")

    traci_started = False
    last_waited_signal = None

    try:
        traci.start([
            str(SUMO_GUI),
            "-c", str(SUMO_CONFIG),
            "--start",
            "--delay", "100",
        ])

        traci_started = True
        camera_tracking = False

        while traci.simulation.getMinExpectedNumber() > 0:
            traci.simulationStep()

            vehicle_ids = traci.vehicle.getIDList()

            if "AMB-01" not in vehicle_ids:
                time.sleep(STEP_DELAY_SECONDS)
                continue

            if not camera_tracking:
                try:
                    views = traci.gui.getIDList()
                    if views:
                        traci.gui.trackVehicle(views[0], "AMB-01")
                        traci.gui.setZoom(views[0], 240.0)
                        camera_tracking = True
                        print("[SUMO GUI] Following AMB-01; zoom set for a clear vehicle view.")
                except Exception as camera_error:
                    print(f"[SUMO GUI] Follow mode could not be enabled: {camera_error}")

            distance_m = traci.vehicle.getDistance("AMB-01")

            if distance_m is None or distance_m < 0:
                distance_m = traci.vehicle.getPosition(
                    "AMB-01"
                )[0]

            fraction = min(
                1.0,
                max(
                    0.0,
                    float(distance_m) / SIM_ROUTE_LENGTH_M,
                ),
            )

            travelled_km = fraction * total_geographic_km

            point = point_at_distance(
                points,
                cumulative,
                travelled_km,
            )

            next_signal, signal_distance_km = find_next_signal(
                signals,
                signal_distances,
                travelled_km,
            )

            speed_mps = traci.vehicle.getSpeed("AMB-01")

            response = send_location(
                emergency,
                point,
                next_signal,
                travelled_km,
                speed_mps,
            )

            response_data = response.get("data") or {}
            dispatch = response_data.get("dispatch") or {}

            distance_to_signal = dispatch.get("distance_km")

            if distance_to_signal is None and next_signal:
                distance_to_signal = round(
                    distance_km(
                        point,
                        next_signal,
                    ),
                    3,
                )

            print(
                f"AMB-01 | "
                f"GPS=({point['lat']:.6f}, {point['lng']:.6f}) | "
                f"Progress={travelled_km:.2f}/{total_geographic_km:.2f} km | "
                f"Next={next_signal['junction_name'] if next_signal else 'Destination'} | "
                f"Distance={distance_to_signal if distance_to_signal is not None else '—'} km | "
                f"Alert created={dispatch.get('created', False)}"
            )

            if next_signal and signal_distance_km is not None:
                distance_remaining = (
                    signal_distance_km - travelled_km
                )

                if (
                    0 <= distance_remaining <= SIGNAL_STOP_DISTANCE_KM
                    and last_waited_signal != next_signal["junction_name"]
                ):
                    wait_for_signal_clearance(
                        emergency,
                        point,
                        next_signal,
                        travelled_km,
                        speed_mps,
                    )

                    last_waited_signal = next_signal["junction_name"]

                elif distance_remaining > SIGNAL_STOP_DISTANCE_KM:
                    last_waited_signal = None

            time.sleep(STEP_DELAY_SECONDS)

        print("SUMO route completed.")

    finally:
        if traci_started:
            try:
                traci.close()
            except Exception:
                pass

        try:
            api_request(
                "/simulation/finish",
                method="POST",
                payload={
                    "ambulance_id": AMBULANCE_ID,
                },
            )
        except Exception as error:
            print(
                "[Warning] Could not release simulation state:",
                error,
            )


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("Simulation stopped by user.")
        sys.exit(130)
    except Exception as error:
        print(f"[EACS SUMO Bridge Error] {error}")
        sys.exit(1)