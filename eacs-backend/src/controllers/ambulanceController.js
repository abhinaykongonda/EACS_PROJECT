const { query } = require('../config/db');
const { client: redisClient } = require('../config/redis');
const {
  isSimulationActive,
} = require('../services/simulationState');

async function getAll(req, res, next) {
  try {
    const result = await query(
      `SELECT a.*, u.name AS driver_name, u.badge_id AS driver_badge, u.phone AS driver_phone
       FROM ambulances a
       LEFT JOIN users u ON u.id = a.driver_id
       ORDER BY a.created_at DESC`
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const { unit_number, vehicle_number, driver_id, status } = req.body;
    if (!unit_number || !vehicle_number) {
      return res.status(400).json({
        success: false,
        message: 'unit_number and vehicle_number are required',
      });
    }

    const result = await query(
      `INSERT INTO ambulances (unit_number, vehicle_number, driver_id, status)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [
        unit_number.trim(),
        vehicle_number.trim(),
        driver_id || null,
        status || 'standby',
      ]
    );

    return res.status(201).json({
      success: true,
      message: 'Ambulance created successfully',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

async function getById(req, res, next) {
  try {
    const { id } = req.params;
    const result = await query(
      `SELECT a.*, u.name AS driver_name, u.badge_id AS driver_badge, u.phone AS driver_phone
       FROM ambulances a
       LEFT JOIN users u ON u.id = a.driver_id
       WHERE a.id = $1`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ambulance not found' });
    }

    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowed = ['standby', 'en_route', 'emergency', 'arrived', 'offline'];
    if (!status || !allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${allowed.join(', ')}`,
      });
    }

    const result = await query(
      `UPDATE ambulances SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ambulance not found' });
    }

    return res.json({
      success: true,
      message: 'Ambulance status updated',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

async function updateLocation(req, res, next) {
  try {
    const { id } = req.params;
    const { lat, lng, emergency_id } = req.body;

    if (lat == null || lng == null) {
      return res.status(400).json({
        success: false,
        message: 'lat and lng are required coordinates',
      });
    }
    // Prevent physical browser GPS from overwriting SUMO coordinates.
if (isSimulationActive(id)) {
  return res.json({
    success: true,
    message:
      'Physical GPS ignored while SUMO controls this ambulance.',
    data: {
      ambulance_id: id,
      emergency_id: emergency_id || null,
      simulated: true,
    },
  });
}

    const numLat = parseFloat(lat);
    const numLng = parseFloat(lng);

    // 1. Update ambulance in DB
    const updateRes = await query(
      `UPDATE ambulances
       SET current_lat = $1, current_lng = $2, last_seen = NOW(), updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [numLat, numLng, id]
    );

    if (updateRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ambulance not found' });
    }

    // 2. Redis stub update
    await redisClient.setEx(
      `ambulance:${id}:location`,
      60,
      JSON.stringify({ lat: numLat, lng: numLng, emergency_id, timestamp: new Date().toISOString() })
    );

    // 3. Location history record
    if (emergency_id) {
      await query(
        `INSERT INTO location_history (ambulance_id, emergency_id, lat, lng, recorded_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [id, emergency_id, numLat, numLng]
      );
    }

    // 4. Emit WebSocket events
    const io = req.app.get('io');
    if (io) {
      const payload = {
        ambulance_id: id,
        emergency_id: emergency_id || null,
        lat: numLat,
        lng: numLng,
        timestamp: new Date().toISOString(),
      };
      if (emergency_id) {
        io.to(`emergency:${emergency_id}`).emit('ambulance:location', payload);
      }
      io.to('admin').emit('ambulance:location', payload);
    }

    return res.json({
      success: true,
      message: 'Location updated successfully',
      data: {
        ambulance_id: id,
        lat: numLat,
        lng: numLng,
        emergency_id: emergency_id || null,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getActiveEmergency(req, res, next) {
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
    next(err);
  }
}

async function getLocation(req, res, next) {
  try {
    const { id } = req.params;
    const result = await query(
      `SELECT id, unit_number, vehicle_number, status, current_lat, current_lng, last_seen
       FROM ambulances WHERE id = $1`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ambulance not found' });
    }

    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getAll,
  create,
  getById,
  updateStatus,
  updateLocation,
  getLocation,
  getActiveEmergency,
};
