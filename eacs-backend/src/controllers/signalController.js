const { query } = require('../config/db');
const { haversineSQL } = require('../utils/geo');

async function getNearby(req, res, next) {
  try {
    const { lat, lng, radius_km } = req.query;

    if (lat == null || lng == null) {
      return res.status(400).json({
        success: false,
        message: 'lat and lng query parameters are required',
      });
    }

    const numLat = parseFloat(lat);
    const numLng = parseFloat(lng);
    const radius = parseFloat(radius_km || '10');

    // BUG FIX #1: Use a subquery with WHERE on distance_km. NEVER HAVING without GROUP BY.
    const distExpr = haversineSQL('$1', '$2', 'ts.lat', 'ts.lng');
    const sql = `
      SELECT * FROM (
        SELECT
          ts.id,
          ts.junction_name,
          ts.area,
          ts.city,
          ts.lat,
          ts.lng,
          ts.assigned_cop_id,
          ts.is_active,
          u.name AS cop_name,
          u.badge_id AS cop_badge,
          ${distExpr} AS distance_km
        FROM traffic_signals ts
        LEFT JOIN users u ON u.id = ts.assigned_cop_id
        WHERE ts.is_active = TRUE
      ) sub
      WHERE distance_km <= $3
      ORDER BY distance_km ASC
    `;

    const result = await query(sql, [numLat, numLng, radius]);
    return res.json({ success: true, count: result.rowCount, data: result.rows });
  } catch (err) {
    next(err);
  }
}

async function getAll(req, res, next) {
  try {
    const result = await query(
      `SELECT
        ts.*,
        u.name AS cop_name,
        u.badge_id AS cop_badge,
        u.phone AS cop_phone
       FROM traffic_signals ts
       LEFT JOIN users u ON u.id = ts.assigned_cop_id
       ORDER BY ts.city, ts.junction_name`
    );
    return res.json({ success: true, count: result.rowCount, data: result.rows });
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const { junction_name, area, city, lat, lng, assigned_cop_id, is_active } = req.body;

    if (!junction_name || lat == null || lng == null) {
      return res.status(400).json({
        success: false,
        message: 'junction_name, lat, and lng are required',
      });
    }

    const result = await query(
      `INSERT INTO traffic_signals (junction_name, area, city, lat, lng, assigned_cop_id, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        junction_name.trim(),
        area ? area.trim() : null,
        city ? city.trim() : 'Hyderabad',
        parseFloat(lat),
        parseFloat(lng),
        assigned_cop_id || null,
        is_active !== false,
      ]
    );

    return res.status(201).json({
      success: true,
      message: 'Traffic signal created successfully',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

async function assignCop(req, res, next) {
  try {
    const { id } = req.params;
    const { cop_id } = req.body;

    if (cop_id) {
      const copCheck = await query(
        `SELECT id, role FROM users WHERE id = $1 AND role = 'police'`,
        [cop_id]
      );
      if (copCheck.rowCount === 0) {
        return res.status(400).json({
          success: false,
          message: 'Invalid police officer ID',
        });
      }
    }

    const result = await query(
      `UPDATE traffic_signals
       SET assigned_cop_id = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [cop_id || null, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Traffic signal not found' });
    }

    return res.json({
      success: true,
      message: 'Police officer assigned to signal successfully',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getNearby,
  getAll,
  create,
  assignCop,
};
