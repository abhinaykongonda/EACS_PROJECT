const { query } = require('../config/db');

function httpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return 6371 * 2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Create one alert for the signal the driver selected.
 * Another alert is blocked until the active alert is cleared.
 */
async function sendAlertForSignal(emergency, junctionName, io = null) {
  if (!junctionName || !String(junctionName).trim()) {
    throw httpError('junction_name is required', 400);
  }

  const signalResult = await query(
    `SELECT
       ts.id AS signal_id,
       ts.junction_name,
       ts.area,
       ts.city,
       ts.lat,
       ts.lng,
       ts.assigned_cop_id,
       u.id AS cop_id,
       u.name AS cop_name,
       u.badge_id AS cop_badge,
       u.role AS cop_role,
       u.is_active AS cop_is_active
     FROM traffic_signals ts
     LEFT JOIN users u ON u.id = ts.assigned_cop_id
     WHERE LOWER(TRIM(ts.junction_name)) = LOWER(TRIM($1))
       AND ts.is_active = TRUE
     LIMIT 1`,
    [String(junctionName).trim()]
  );

  if (signalResult.rowCount === 0) {
    throw httpError(
      `Signal '${junctionName}' is not configured or is inactive. Check the Warangal signal seed.`,
      404
    );
  }

  const signal = signalResult.rows[0];

  if (
    !signal.cop_id ||
    signal.cop_role !== 'police' ||
    signal.cop_is_active !== true
  ) {
    throw httpError(
      `No active police officer is assigned to ${signal.junction_name}. Run 'npm run seed' in eacs-backend, then retry.`,
      409
    );
  }

  const activeResult = await query(
    `SELECT id, status
     FROM alerts
     WHERE emergency_id = $1
       AND status IN ('sent', 'acknowledged')
     ORDER BY sent_at DESC
     LIMIT 1`,
    [emergency.id]
  );

  if (activeResult.rowCount > 0) {
    throw httpError(
      'Wait until the current signal officer clears the lane before notifying the next signal.',
      409
    );
  }

  const duplicateResult = await query(
    `SELECT id, status
     FROM alerts
     WHERE emergency_id = $1 AND signal_id = $2
     LIMIT 1`,
    [emergency.id, signal.signal_id]
  );

  if (duplicateResult.rowCount > 0) {
    throw httpError(
      `${signal.junction_name} has already been notified for this emergency. Choose the next signal in the route.`,
      409
    );
  }

  const locationResult = await query(
    `SELECT current_lat, current_lng
     FROM ambulances
     WHERE id = $1`,
    [emergency.ambulance_id]
  );

  const ambulance = locationResult.rows[0] || {};

  const currentLat =
    ambulance.current_lat != null
      ? Number(ambulance.current_lat)
      : Number(emergency.origin_lat);

  const currentLng =
    ambulance.current_lng != null
      ? Number(ambulance.current_lng)
      : Number(emergency.origin_lng);

  const km = distanceKm(
    currentLat,
    currentLng,
    Number(signal.lat),
    Number(signal.lng)
  );

  const etaMinutes = Math.max(
    0.1,
    Math.round((km / 30) * 60 * 10) / 10
  );

  const insertResult = await query(
    `INSERT INTO alerts
       (emergency_id, signal_id, cop_id, ambulance_id, status, eta_minutes)
     VALUES ($1, $2, $3, $4, 'sent', $5)
     RETURNING *`,
    [
      emergency.id,
      signal.signal_id,
      signal.cop_id,
      emergency.ambulance_id,
      etaMinutes,
    ]
  );

  const alert = {
    ...insertResult.rows[0],
    signal_name: signal.junction_name,
    cop_name: signal.cop_name,
    cop_badge: signal.cop_badge,
  };

  console.log(
    `[ManualDispatch] ${signal.junction_name} -> ${signal.cop_badge} | Emergency ${emergency.id} | ETA ${etaMinutes}m`
  );

  if (io) {
    const payload = {
      alert_id: alert.id,
      emergency_id: emergency.id,
      signal_id: signal.signal_id,
      signal_name: signal.junction_name,
      eta_minutes: etaMinutes,
      sent_at: alert.sent_at,
    };

    io.to(`police:${signal.cop_id}`).emit('alert:new', payload);
    io.to('admin').emit('alert:new', payload);
  }

  return alert;
}

module.exports = { sendAlertForSignal };