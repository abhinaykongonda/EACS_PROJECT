const { query, pool } = require('../config/db');

const AI_ENGINE_URL =
  process.env.AI_ENGINE_URL || 'http://localhost:8000';

// Calculate approximate distance between two GPS coordinates.
function distanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (value) => (value * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return (
    6371 *
    2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

// --------------------------------------------------
// 1. DRIVER TRIGGERS SOS
// SOS creates the emergency but does NOT alert every signal.
// --------------------------------------------------
async function triggerSOS(req, res, next) {
  try {
    const {
      ambulance_id,
      origin_lat,
      origin_lng,
      origin_label,
      destination_lat,
      dest_lat,
      destination_lng,
      dest_lng,
      destination_label,
    } = req.body;

    const finalDestLat =
      dest_lat != null ? dest_lat : destination_lat;

    const finalDestLng =
      dest_lng != null ? dest_lng : destination_lng;

    if (
      !ambulance_id ||
      origin_lat == null ||
      origin_lng == null ||
      finalDestLat == null ||
      finalDestLng == null
    ) {
      return res.status(400).json({
        success: false,
        message:
          'ambulance_id, origin_lat, origin_lng, destination_lat and destination_lng are required.',
      });
    }

    const ambulanceResult = await query(
      'SELECT * FROM ambulances WHERE id = $1',
      [ambulance_id]
    );

    if (ambulanceResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Ambulance not found.',
      });
    }

    const ambulance = ambulanceResult.rows[0];
    const driverId = req.user?.id || ambulance.driver_id;

    if (
      req.user?.id &&
      ambulance.driver_id &&
      req.user.id !== ambulance.driver_id
    ) {
      return res.status(403).json({
        success: false,
        message: 'This ambulance is not assigned to your account.',
      });
    }

    if (!driverId) {
      return res.status(400).json({
        success: false,
        message: 'Driver is not assigned to this ambulance.',
      });
    }

    // Close any previous active alerts for this ambulance.
    await query(
      `UPDATE alerts
       SET status = 'cleared',
           cleared_at = NOW(),
           updated_at = NOW()
       WHERE ambulance_id = $1
         AND status IN ('sent', 'acknowledged')`,
      [ambulance_id]
    );

    // Cancel any previous active emergency for this ambulance.
    await query(
      `UPDATE emergencies
       SET status = 'cancelled',
           updated_at = NOW()
       WHERE ambulance_id = $1
         AND status = 'active'`,
      [ambulance_id]
    );

    // Create a new emergency record.
    const emergencyResult = await query(
      `INSERT INTO emergencies (
         ambulance_id,
         driver_id,
         origin_lat,
         origin_lng,
         origin_label,
         destination_lat,
         destination_lng,
         destination_label,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
       RETURNING *`,
      [
        ambulance_id,
        driverId,
        Number(origin_lat),
        Number(origin_lng),
        origin_label || 'Current GPS Location',
        Number(finalDestLat),
        Number(finalDestLng),
        destination_label || 'Emergency Hospital',
      ]
    );

    const emergency = emergencyResult.rows[0];

    // Ask the AI engine for a recommended route.
    // An AI failure will not prevent SOS activation.
    let aiRoute = null;

    try {
      const aiResponse = await fetch(
        `${AI_ENGINE_URL}/api/optimize-route`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            origin_lat: Number(origin_lat),
            origin_lng: Number(origin_lng),
            dest_lat: Number(finalDestLat),
            dest_lng: Number(finalDestLng),
            emergency_id: emergency.id,
            urgency: 'critical',
          }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (aiResponse.ok) {
        const aiData = await aiResponse.json();

        if (aiData?.success && aiData?.data?.recommended) {
          aiRoute = aiData.data.recommended;

          await query(
            `UPDATE emergencies
             SET selected_route = $1,
                 updated_at = NOW()
             WHERE id = $2`,
            [JSON.stringify(aiRoute), emergency.id]
          );

          emergency.selected_route = aiRoute;

          console.log(
            `[AI] Recommended route: ${aiRoute.route_label || 'Route calculated'}`
          );
        }
      } else {
        console.warn(
          `[AI] Route request returned HTTP ${aiResponse.status}.`
        );
      }
    } catch (aiError) {
      console.warn(
        '[AI] Route optimization unavailable:',
        aiError.message
      );
    }

    // Mark the ambulance as responding to an emergency.
    await query(
      `UPDATE ambulances
       SET status = 'emergency',
           updated_at = NOW()
       WHERE id = $1`,
      [ambulance_id]
    );

    // IMPORTANT:
    // Do not call sendAlertsForEmergency() here.
    // The driver will notify one signal at a time.

    const io = req.app.get('io');

    if (io) {
      io.to('admin').emit('emergency:new', {
        emergency_id: emergency.id,
        ambulance_id,
        unit_number: ambulance.unit_number,
        origin_label: emergency.origin_label,
        destination_label: emergency.destination_label,
        status: emergency.status,
        started_at: emergency.started_at,
        ai_route: aiRoute,
      });
    }

    return res.status(201).json({
      success: true,
      message:
        'SOS activated. Notify the next signal manually when ready.',
      data: {
        emergency,
        ai_route: aiRoute,
      },
    });
  } catch (error) {
    next(error);
  }
}

// --------------------------------------------------
// 2. DRIVER NOTIFIES ONE SIGNAL AT A TIME
// The next alert is blocked until the current alert
// has been acknowledged and cleared by the officer.
// --------------------------------------------------
async function notifyNextSignal(req, res, next) {
  let client;
  let transactionOpen = false;

  try {
    const emergencyId = req.params.id;
    const junctionName = req.body?.junction_name;

    if (
      typeof junctionName !== 'string' ||
      !junctionName.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please provide junction_name.',
      });
    }

    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    // Lock the emergency to prevent simultaneous dispatch requests.
    const emergencyResult = await client.query(
      `SELECT
         e.*,
         a.current_lat,
         a.current_lng
       FROM emergencies e
       JOIN ambulances a ON a.id = e.ambulance_id
       WHERE e.id = $1
         AND e.driver_id = $2
         AND e.status = 'active'
       FOR UPDATE OF e`,
      [emergencyId, req.user.id]
    );

    if (emergencyResult.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(404).json({
        success: false,
        message:
          'Active emergency not found for this driver.',
      });
    }

    const emergency = emergencyResult.rows[0];

    // Only one alert can remain active for an emergency.
    const activeAlertResult = await client.query(
      `SELECT id, status
       FROM alerts
       WHERE emergency_id = $1
         AND status IN ('sent', 'acknowledged')
       LIMIT 1`,
      [emergencyId]
    );

    if (activeAlertResult.rowCount > 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(409).json({
        success: false,
        message:
          'Wait until the current signal officer acknowledges and clears the lane.',
      });
    }

    // Find the requested active signal and its assigned officer.
    const signalResult = await client.query(
      `SELECT
         ts.id AS signal_id,
         ts.junction_name,
         ts.lat,
         ts.lng,
         ts.assigned_cop_id,
         u.id AS cop_id,
         u.name AS cop_name,
         u.badge_id AS cop_badge,
         u.role AS cop_role,
         u.is_active AS cop_is_active
       FROM traffic_signals ts
       LEFT JOIN users u
         ON u.id = ts.assigned_cop_id
       WHERE LOWER(TRIM(ts.junction_name)) =
             LOWER(TRIM($1))
         AND ts.is_active = TRUE
       LIMIT 1`,
      [junctionName.trim()]
    );

    if (signalResult.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(404).json({
        success: false,
        message:
          `Signal "${junctionName}" does not exist or is inactive.`,
      });
    }

    const signal = signalResult.rows[0];

    if (
      !signal.cop_id ||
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
    }

    // Do not notify the same junction twice during this emergency.
    const duplicateResult = await client.query(
      `SELECT id
       FROM alerts
       WHERE emergency_id = $1
         AND signal_id = $2
       LIMIT 1`,
      [emergencyId, signal.signal_id]
    );

    if (duplicateResult.rowCount > 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;

      return res.status(409).json({
        success: false,
        message:
          `${signal.junction_name} has already been notified for this emergency.`,
      });
    }

    const originLat =
      emergency.current_lat != null
        ? Number(emergency.current_lat)
        : Number(emergency.origin_lat);

    const originLng =
      emergency.current_lng != null
        ? Number(emergency.current_lng)
        : Number(emergency.origin_lng);

    const distance = distanceKm(
      originLat,
      originLng,
      Number(signal.lat),
      Number(signal.lng)
    );

    // Demo ETA assumes an average speed of 30 km/h.
    const etaMinutes = Math.round((distance / 30) * 60 * 10) / 10;

    const insertResult = await client.query(
      `INSERT INTO alerts (
         emergency_id,
         signal_id,
         cop_id,
         ambulance_id,
         status,
         eta_minutes
       )
       VALUES ($1, $2, $3, $4, 'sent', $5)
       RETURNING *`,
      [
        emergencyId,
        signal.signal_id,
        signal.cop_id,
        emergency.ambulance_id,
        etaMinutes,
      ]
    );

    const alert = insertResult.rows[0];

    await client.query('COMMIT');
    transactionOpen = false;

    // Notify the assigned police officer in real time.
    const io = req.app.get('io');

    if (io) {
      const payload = {
        alert_id: alert.id,
        emergency_id: emergencyId,
        signal_id: signal.signal_id,
        signal_name: signal.junction_name,
        cop_id: signal.cop_id,
        eta_minutes: etaMinutes,
        sent_at: alert.sent_at,
      };

      io.to(`police:${signal.cop_id}`).emit(
        'alert:new',
        payload
      );

      io.to('admin').emit('alert:new', payload);

      io.to(`emergency:${emergencyId}`).emit(
        'alert:new',
        payload
      );
    }

    console.log(
      `[Manual Dispatch] ${signal.junction_name} -> ${signal.cop_badge || signal.cop_name}`
    );

    return res.status(201).json({
      success: true,
      message:
        `Alert sent to ${signal.junction_name}. Wait for police clearance before notifying the next signal.`,
      data: {
        ...alert,
        signal_name: signal.junction_name,
        cop_name: signal.cop_name,
        cop_badge: signal.cop_badge,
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

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// --------------------------------------------------
// 3. GET EMERGENCY DETAILS AND SIGNAL HISTORY
// --------------------------------------------------
async function getById(req, res, next) {
  try {
    const { id } = req.params;

    const result = await query(
      `SELECT
         e.*,
         a.unit_number,
         a.vehicle_number,
         u.name AS driver_name,
         u.badge_id AS driver_badge,
         COALESCE(
           json_agg(
             json_build_object(
               'alert_id', al.id,
               'signal_name', s.junction_name,
               'cop_name', cu.name,
               'cop_badge', cu.badge_id,
               'status', al.status,
               'eta_minutes', al.eta_minutes,
               'sent_at', al.sent_at,
               'acknowledged_at', al.acknowledged_at,
               'cleared_at', al.cleared_at
             ) ORDER BY al.sent_at
           ) FILTER (WHERE al.id IS NOT NULL),
           '[]'::json
         ) AS alerts
       FROM emergencies e
       JOIN ambulances a ON a.id = e.ambulance_id
       JOIN users u ON u.id = e.driver_id
       LEFT JOIN alerts al ON al.emergency_id = e.id
       LEFT JOIN traffic_signals s ON s.id = al.signal_id
       LEFT JOIN users cu ON cu.id = al.cop_id
       WHERE e.id = $1
       GROUP BY
         e.id,
         a.unit_number,
         a.vehicle_number,
         u.name,
         u.badge_id`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Emergency not found.',
      });
    }

    return res.json({
      success: true,
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
}

// --------------------------------------------------
// 4. COMPLETE EMERGENCY
// --------------------------------------------------
async function completeEmergency(req, res, next) {
  try {
    const { id } = req.params;

    const emergencyResult = await query(
      'SELECT * FROM emergencies WHERE id = $1',
      [id]
    );

    if (emergencyResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Emergency not found.',
      });
    }

    const emergency = emergencyResult.rows[0];

    if (
      req.user?.role === 'driver' &&
      req.user.id !== emergency.driver_id
    ) {
      return res.status(403).json({
        success: false,
        message: 'This emergency belongs to another driver.',
      });
    }

    if (emergency.status !== 'active') {
      return res.status(400).json({
        success: false,
        message: `Emergency is already ${emergency.status}.`,
      });
    }

    const completedAt = new Date();
    const startedAt = new Date(emergency.started_at);

    const totalTimeMins =
      Math.round(
        ((completedAt - startedAt) / 60000) * 100
      ) / 100;

    const updateResult = await query(
      `UPDATE emergencies
       SET status = 'completed',
           completed_at = $1,
           total_time_mins = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [completedAt, totalTimeMins, id]
    );

    // Release any remaining active alerts.
    await query(
      `UPDATE alerts
       SET status = 'cleared',
           cleared_at = NOW(),
           updated_at = NOW()
       WHERE emergency_id = $1
         AND status IN ('sent', 'acknowledged')`,
      [id]
    );

    await query(
      `UPDATE ambulances
       SET status = 'standby',
           updated_at = NOW()
       WHERE id = $1`,
      [emergency.ambulance_id]
    );

    const io = req.app.get('io');

    if (io) {
      const payload = {
        emergency_id: id,
        ambulance_id: emergency.ambulance_id,
        status: 'completed',
        total_time_mins: totalTimeMins,
        completed_at: completedAt,
      };

      io.to(`emergency:${id}`).emit(
        'emergency:completed',
        payload
      );

      io.to('admin').emit(
        'emergency:completed',
        payload
      );
    }

    return res.json({
      success: true,
      message: 'Emergency completed successfully.',
      data: updateResult.rows[0],
    });
  } catch (error) {
    next(error);
  }
}

// --------------------------------------------------
// 5. ADMIN: GET ALL EMERGENCIES
// --------------------------------------------------
async function getAll(req, res, next) {
  try {
    const result = await query(
      `SELECT
         e.*,
         a.unit_number,
         a.vehicle_number,
         u.name AS driver_name,
         u.badge_id AS driver_badge
       FROM emergencies e
       JOIN ambulances a ON a.id = e.ambulance_id
       JOIN users u ON u.id = e.driver_id
       ORDER BY e.started_at DESC
       LIMIT 100`
    );

    return res.json({
      success: true,
      data: result.rows,
    });
  } catch (error) {
    next(error);
  }
}

// --------------------------------------------------
// 6. ADMIN: DASHBOARD STATISTICS
// --------------------------------------------------
async function getStats(req, res, next) {
  try {
    const emergencyResult = await query(
      `SELECT
         COUNT(*) AS total_emergencies,
         COUNT(*) FILTER (
           WHERE status = 'active'
         ) AS active_count,
         COUNT(*) FILTER (
           WHERE status = 'completed'
         ) AS completed_count,
         COUNT(*) FILTER (
           WHERE status = 'cancelled'
         ) AS cancelled_count,
         ROUND(
           AVG(total_time_mins)::numeric,
           2
         ) AS avg_duration_mins
       FROM emergencies`
    );

    const alertResult = await query(
      `SELECT
         COUNT(*) AS total_alerts,
         COUNT(*) FILTER (
           WHERE status = 'cleared'
         ) AS cleared_alerts,
         COUNT(*) FILTER (
           WHERE status = 'acknowledged'
         ) AS ack_alerts,
         COUNT(*) FILTER (
           WHERE status = 'sent'
         ) AS pending_alerts
       FROM alerts`
    );

    return res.json({
      success: true,
      data: {
        emergencies: emergencyResult.rows[0],
        alerts: alertResult.rows[0],
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  triggerSOS,
  notifyNextSignal,
  getById,
  completeEmergency,
  getAll,
  getStats,
};