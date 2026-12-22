// Prevent physical browser GPS updates from overwriting SUMO GPS.
// The simulation must send a heartbeat at least every 15 seconds.

const activeUntil = new Map();
const HEARTBEAT_TTL_MS = 15000;

function markSimulationActive(ambulanceId) {
  if (!ambulanceId) return;

  activeUntil.set(
    String(ambulanceId),
    Date.now() + HEARTBEAT_TTL_MS
  );
}

function isSimulationActive(ambulanceId) {
  const key = String(ambulanceId || '');
  const expiry = activeUntil.get(key);

  if (!expiry) return false;

  if (expiry <= Date.now()) {
    activeUntil.delete(key);
    return false;
  }

  return true;
}

function clearSimulationActive(ambulanceId) {
  if (!ambulanceId) return;

  activeUntil.delete(String(ambulanceId));
}

module.exports = {
  markSimulationActive,
  isSimulationActive,
  clearSimulationActive,
};