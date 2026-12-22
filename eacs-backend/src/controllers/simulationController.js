const crypto = require('crypto');
const { pool, query } = require('../config/db');
const {
  markSimulationActive,
  clearSimulationActive,
} = require('../services/simulationState');

const DEFAULT_AMBULANCE_ID = '59ba72c1-4544-4bc2-a132-73e64c8b213a';
const ALERT_DISTANCE_KM = 1.0;

const CORRIDORS = {
  'MGM Government Hospital': [
    'KUC Cross Junction',
    'Mulugu Road X Road',
    'MGM Circle',
  ],
  'Medicover Hospitals': [
    'MGM Circle',
    'Mulugu Road X Road',
    'Alankar Junction',
    'Adalath Junction',
  ],
  'Apollo Reach NSR Hospital': [
    'KUC Cross Junction',
    'Ambedkar Statue Junction',
    'Pochamma Maidan Junction',
  ],
  'Ajara Hospitals': [
    'MGM Circle',
    'Mulugu Road X Road',
    'Alankar Junction',
  ],
  'Rohini Super Speciality Hospital': [
    'MGM Circle',
    'Alankar Junction',
    'Hanamkonda Chowrastha',
    'KUC Cross Junction',
  ],
  'CKM Hospital': [
    'Pochamma Maidan Junction',
    'MGM Circle',
    'Warangal Chowrastha',
  ],
};

const DEFAULT_CORRIDOR = [
  'KUC Cross Junction',
  'Mulugu Road X Road',
  'MGM Circle',
];

function getCorridor(destination) {
  return CORRIDORS[destination] || DEFAULT_CORRIDOR;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = (value) => Number(value) * Math.PI / 180;

  const dLat = rad(lat2) - rad(lat1);
  const dLng = rad(lng2) - rad(lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) *
      Math.cos(rad(lat2)) *
      Math.sin(dLng / 2) ** 2;

  return 6371 * 2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function requireSimulationKey(req, res) {
  const expected = process.env.EACS_SIMULATION_KEY || '';
  const supplied = req.get('x-eacs-simulation-key') || '';

  if (!expected) {
    res.status(503).json({
      success: false,
      message:
        'Simulation API disabled. Set EACS_SIMULATION_KEY in eacs-backend/.env and restart the backend.',
    });
    return false;
  }

  const expectedBuffer = Buffer.from(expected, 'utf8');
  const suppliedBuffer = Buffer.from(supplied, 'utf8');

  if (
    expectedBuffer.length !== suppliedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    res.status(401).json({
      success: false,
      message: 'Invalid simulation API key.',
    });
    return false;
  }

  return true;
}

// GET /api/simulation/bootstrap?ambulance_id=...
async function bootstrap(req, res, next) {
  if (!requireSimulationKey(req, res)) return;

  try {
    const ambulanceId =
      req.query.ambulance_id || DEFAULT_AMBULANCE_ID;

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
      [ambulanceId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message:
          'No active emergency found. Trigger SOS and select a hospital in the Driver Console first.',
      });
    }

    const emergency = result.rows[0];
    const signalNames = getCorridor(emergency.destination_label);

    const signalResult = await query(
      `SELECT
         ts.id,
         ts.junction_name,
         ts.area,
         ts.city,
         ts.lat,
         ts.lng,
         ts.assigned_cop_id,
         u.name AS cop_name,
         u.badge_id AS cop_badge,
         u.role AS cop_role,
         u.is_active AS cop_is_active
       FROM traffic_signals ts
       LEFT JOIN users u ON u.id = ts.assigned_cop_id
       WHERE ts.junction_name = ANY($1::text[])
         AND ts.is_active = TRUE`,
      [signalNames]
    );

    const signalsByName = new Map(
      signalResult.rows.map((signal) => [
        signal.junction_name,
        signal,
      ])
    );

    const missing = signalNames.filter(
      (name) => !signalsByName.has(name)
    );

    if (missing.length) {
      return res.status(409).json({
        success: false,
        message:
          `Required signals are missing or inactive: ${missing.join(', ')}. ` +
          'Check the existing signal records. Do not reset the database.',
      });
    }

    const unassigned = signalNames.filter((name) => {
      const signal = signalsByName.get(name);

      return (
        !signal.assigned_cop_id ||
        signal.cop_role !== 'police' ||
        signal.cop_is_active !== true
      );
    });

    if (unassigned.length) {
      return res.status(409).json({
        success: false,
        message:
          `No active police officer is assigned to: ${unassigned.join(', ')}.`,
      });
    }

    return res.json({
      success: true,
      data: {
        emergency,
        signals: signalNames.map((name) => {
          const signal = signalsByName.get(name);

          return {
            id: signal.id,
            junction_name: signal.junction_name,
            area: signal.area,
            city: signal.city,
            lat: Number(signal.lat),
            lng: Number(signal.lng),
            assigned_cop_id: signal.assigned_cop_id,
          };
        }),
      },
    });
  } catch (error) {
    return next(error);
  }
}

// POST /api/simulation/location
async function updateLocation(req, res, next) {
  if (!requireSimulationKey(req, res)) return;

  const {
    ambulance_id: ambulanceId,
    emergency_id: emergencyId,
    lat,
    lng,
    next_signal_name: nextSignalName,
    simulation_progress_km: progressKm,
    speed_mps: speedMps,
  } = req.body || {};

  if (
    !ambulanceId ||
    !emergencyId ||
    lat == null ||
    lng == null
  ) {
    return res.status(400).json({
      success: false,
      message:
        'ambulance_id, emergency_id, lat and lng are required.',
    });
  }

  const latitude = Number(lat);
  const longitude = Number(lng);

  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return res.status(400).json({
      success: false,
      message: 'Invalid latitude or longitude.',
    });
  }

  let client;
  let transactionOpen = false;
  let alertPayload = null;
  let locationPayload = null;

  let dispatch = {
    created: false,
    reason: 'No next signal provided.',
  };

  let distanceToSignalKm = null;

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    // Serialize simulation location updates for this emergency.
    const emergencyResult = await client.query(
      `SELECT e.*, a.unit_number
       FROM emergencies e
       JOIN ambulances a ON a.id = e.ambulance_id
       WHERE e.id = $1
         AND e.ambulance_id = $2
         AND e.status = 'active'
       FOR UPDATE OF e`,
      [emergencyId, ambulanceId]
    );

    if (emergencyResult.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(404).json({
        success: false,
        message:
          'Active emergency and ambulance were not found. Trigger SOS first.',
      });
    }

    const emergency = emergencyResult.rows[0];
    const signalNames = getCorridor(emergency.destination_label);

    if (
      nextSignalName &&
      !signalNames.includes(nextSignalName)
    ) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(400).json({
        success: false,
        message:
          `${nextSignalName} is not in the configured route for this hospital.`,
      });
    }

    const ambulanceUpdate = await client.query(
      `UPDATE ambulances
       SET current_lat = $1,
           current_lng = $2,
           last_seen = NOW(),
           updated_at = NOW()
       WHERE id = $3
       RETURNING unit_number`,
      [latitude, longitude, ambulanceId]
    );

    if (ambulanceUpdate.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(404).json({
        success: false,
        message: 'Ambulance not found.',
      });
    }

    await client.query(
      `INSERT INTO location_history
         (ambulance_id, emergency_id, lat, lng, recorded_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [ambulanceId, emergencyId, latitude, longitude]
    );

    if (nextSignalName) {
      const signalResult = await client.query(
        `SELECT
           ts.id AS signal_id,
           ts.junction_name,
           ts.lat,
           ts.lng,
           ts.assigned_cop_id,
           u.name AS cop_name,
           u.badge_id AS cop_badge,
           u.role AS cop_role,
           u.is_active AS cop_is_active
         FROM traffic_signals ts
         LEFT JOIN users u ON u.id = ts.assigned_cop_id
         WHERE ts.junction_name = $1
           AND ts.is_active = TRUE
         LIMIT 1`,
        [nextSignalName]
      );

      if (signalResult.rowCount === 0) {
        await client.query('ROLLBACK');
        transactionOpen = false;

        return res.status(404).json({
          success: false,
          message:
            `Signal ${nextSignalName} is missing or inactive.`,
        });
      }

      const signal = signalResult.rows[0];

      distanceToSignalKm = distanceKm(
        latitude,
        longitude,
        signal.lat,
        signal.lng
      );

      if (distanceToSignalKm <= ALERT_DISTANCE_KM) {
        const activeAlert = await client.query(
          `SELECT id, signal_id, status
           FROM alerts
           WHERE emergency_id = $1
             AND status IN ('sent', 'acknowledged')
           ORDER BY sent_at DESC
           LIMIT 1`,
          [emergencyId]
        );

        if (activeAlert.rowCount > 0) {
          dispatch = {
            created: false,
            reason: 'Another signal alert is awaiting police clearance.',
            distance_km: Number(distanceToSignalKm.toFixed(3)),
            status: activeAlert.rows[0].status,
          };
        } else {
          const previousAlert = await client.query(
            `SELECT id, status
             FROM alerts
             WHERE emergency_id = $1
               AND signal_id = $2
             LIMIT 1`,
            [emergencyId, signal.signal_id]
          );

          if (previousAlert.rowCount > 0) {
            dispatch = {
              created: false,
              reason: 'This signal was already notified during this emergency.',
              status: previousAlert.rows[0].status,
              distance_km: Number(distanceToSignalKm.toFixed(3)),
            };
          } else if (
            !signal.assigned_cop_id ||
            signal.cop_role !== 'police' ||
            signal.cop_is_active !== true
          ) {
            await client.query('ROLLBACK');
            transactionOpen = false;

            return res.status(409).json({
              success: false,
              message:
                `No active police officer is assigned to ${signal.junction_name}.`,
            });
          } else {
            const etaMinutes = Math.max(
              0.1,
              Math.round((distanceToSignalKm / 0.5) * 10) / 10
            );

            const inserted = await client.query(
              `INSERT INTO alerts
                 (emergency_id, signal_id, cop_id, ambulance_id, status, eta_minutes)
               VALUES ($1, $2, $3, $4, 'sent', $5)
               ON CONFLICT DO NOTHING
               RETURNING *`,
              [
                emergencyId,
                signal.signal_id,
                signal.assigned_cop_id,
                ambulanceId,
                etaMinutes,
              ]
            );

            if (inserted.rowCount > 0) {
              const alert = inserted.rows[0];

              alertPayload = {
                alert_id: alert.id,
                id: alert.id,
                emergency_id: emergencyId,
                signal_id: signal.signal_id,
                signal_name: signal.junction_name,
                cop_id: signal.assigned_cop_id,
                cop_name: signal.cop_name,
                cop_badge: signal.cop_badge,
                ambulance_id: ambulanceId,
                unit_number: emergency.unit_number,
                status: 'sent',
                eta_minutes: etaMinutes,
                distance_km: Number(distanceToSignalKm.toFixed(3)),
                sent_at: alert.sent_at,
              };

              dispatch = {
                created: true,
                signal_name: signal.junction_name,
                cop_badge: signal.cop_badge,
                distance_km: Number(distanceToSignalKm.toFixed(3)),
              };
            } else {
              dispatch = {
                created: false,
                reason: 'An alert already exists or another alert was created concurrently.',
                distance_km: Number(distanceToSignalKm.toFixed(3)),
              };
            }
          }
        }
      } else {
        dispatch = {
          created: false,
          reason: 'Waiting for the 1 km threshold.',
          distance_km: Number(distanceToSignalKm.toFixed(3)),
        };
      }
    }

    locationPayload = {
      ambulance_id: ambulanceId,
      emergency_id: emergencyId,
      unit_number: emergency.unit_number,
      lat: latitude,
      lng: longitude,
      speed_mps: Number.isFinite(Number(speedMps))
        ? Number(speedMps)
        : null,
      simulation_progress_km: Number.isFinite(Number(progressKm))
        ? Number(progressKm)
        : null,
      next_signal_name: nextSignalName || null,
      distance_to_signal_km:
        distanceToSignalKm == null
          ? null
          : Number(distanceToSignalKm.toFixed(3)),
      timestamp: new Date().toISOString(),
    };

    await client.query('COMMIT');
    transactionOpen = false;

    // Keep physical GPS from overriding simulated GPS.
    markSimulationActive(ambulanceId);

    const io = req.app.get('io');

    if (io) {
      io.to(`emergency:${emergencyId}`).emit(
        'ambulance:location',
        locationPayload
      );

      io.to('admin').emit(
        'ambulance:location',
        locationPayload
      );

      if (alertPayload) {
        io.to(`police:${alertPayload.cop_id}`).emit(
          'alert:new',
          alertPayload
        );

        io.to('admin').emit('alert:new', alertPayload);

        io.to(`emergency:${emergencyId}`).emit(
          'alert:new',
          alertPayload
        );
      }
    }

    return res.json({
      success: true,
      message: alertPayload
        ? `Automatic alert sent to ${alertPayload.signal_name}.`
        : 'Simulated location accepted.',
      data: {
        location: locationPayload,
        dispatch,
        alert_created: Boolean(alertPayload),
      },
    });
  } catch (error) {
    if (client && transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // Preserve the original error.
      }
    }

    return next(error);
  } finally {
    if (client) client.release();
  }
}

// GET /api/simulation/status?emergency_id=...&signal_name=...
async function status(req, res, next) {
  if (!requireSimulationKey(req, res)) return;

  try {
    const {
      emergency_id: emergencyId,
      signal_name: signalName,
    } = req.query;

    if (!emergencyId || !signalName) {
      return res.status(400).json({
        success: false,
        message: 'emergency_id and signal_name are required.',
      });
    }

    const result = await query(
      `SELECT
         al.id,
         al.status,
         al.sent_at,
         al.acknowledged_at,
         al.cleared_at,
         s.junction_name
       FROM alerts al
       JOIN traffic_signals s ON s.id = al.signal_id
       WHERE al.emergency_id = $1
         AND s.junction_name = $2
       ORDER BY al.sent_at DESC
       LIMIT 1`,
      [emergencyId, signalName]
    );

    const alert = result.rows[0] || null;

    return res.json({
      success: true,
      data: {
        signal_name: signalName,
        alert,
        status: alert ? alert.status : 'not_sent',
        is_cleared: Boolean(alert && alert.status === 'cleared'),
      },
    });
  } catch (error) {
    return next(error);
  }
}

// POST /api/simulation/finish
async function finish(req, res, next) {
  if (!requireSimulationKey(req, res)) return;

  try {
    const ambulanceId =
      req.body?.ambulance_id || DEFAULT_AMBULANCE_ID;

    clearSimulationActive(ambulanceId);

    return res.json({
      success: true,
      message: 'SUMO simulation heartbeat released.',
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  bootstrap,
  updateLocation,
  status,
  finish,
};