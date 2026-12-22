const { query, pool } = require('../config/db');

async function getMyAlerts(req, res, next) {
  try {
    const copId = req.user.id;
    const result = await query(
      `SELECT
        al.id,
        al.emergency_id,
        al.signal_id,
        al.cop_id,
        al.ambulance_id,
        al.status,
        al.eta_minutes,
        al.sent_at,
        al.acknowledged_at,
        al.cleared_at,
        s.junction_name,
        s.area,
        s.city,
        amb.unit_number,
        amb.vehicle_number,
        em.origin_label,
        em.destination_label,
        em.status AS emergency_status
       FROM alerts al
       JOIN traffic_signals s ON s.id = al.signal_id
       JOIN ambulances amb ON amb.id = al.ambulance_id
       JOIN emergencies em ON em.id = al.emergency_id
       WHERE al.cop_id = $1 AND al.status IN ('sent', 'acknowledged')
       ORDER BY al.sent_at DESC`,
      [copId]
    );

    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
}

async function getMyHistory(req, res, next) {
  try {
    const copId = req.user.id;
    const result = await query(
      `SELECT
        al.id,
        al.emergency_id,
        al.signal_id,
        al.cop_id,
        al.ambulance_id,
        al.status,
        al.eta_minutes,
        al.sent_at,
        al.acknowledged_at,
        al.cleared_at,
        s.junction_name,
        s.area,
        s.city,
        amb.unit_number,
        amb.vehicle_number,
        em.origin_label,
        em.destination_label,
        em.status AS emergency_status
       FROM alerts al
       JOIN traffic_signals s ON s.id = al.signal_id
       JOIN ambulances amb ON amb.id = al.ambulance_id
       JOIN emergencies em ON em.id = al.emergency_id
       WHERE al.cop_id = $1
         AND al.status = 'cleared'
         AND (al.cleared_at >= NOW() - INTERVAL '24 hours' OR al.sent_at >= NOW() - INTERVAL '24 hours')
       ORDER BY al.cleared_at DESC NULLS LAST, al.sent_at DESC`,
      [copId]
    );

    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
}

async function getAll(req, res, next) {
  try {
    const result = await query(
      `SELECT
        al.*,
        s.junction_name,
        s.area,
        s.city,
        u.name AS cop_name,
        u.badge_id AS cop_badge,
        amb.unit_number,
        em.origin_label,
        em.destination_label
       FROM alerts al
       JOIN traffic_signals s ON s.id = al.signal_id
       LEFT JOIN users u ON u.id = al.cop_id
       JOIN ambulances amb ON amb.id = al.ambulance_id
       JOIN emergencies em ON em.id = al.emergency_id
       ORDER BY al.sent_at DESC
       LIMIT 200`
    );

    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
}

async function acknowledgeAlert(req, res, next) {
  const { id } = req.params;
  const copId = req.user.id;
  let client;
  let transactionOpen = false;

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    // Lock this alert row so concurrent or stale requests cannot race its state.
    const checkRes = await client.query(
      `SELECT al.*, s.junction_name
       FROM alerts al
       JOIN traffic_signals s ON s.id = al.signal_id
       WHERE al.id = $1
       FOR UPDATE OF al`,
      [id]
    );

    if (checkRes.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }

    const alert = checkRes.rows[0];
    if (alert.cop_id !== copId) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(403).json({
        success: false,
        message: 'You are not assigned to this alert',
      });
    }

    // Idempotent retry: do not rewrite timestamps or emit a duplicate transition.
    if (alert.status === 'acknowledged') {
      await client.query('COMMIT');
      transactionOpen = false;
      return res.json({
        success: true,
        message: 'Alert was already acknowledged',
        data: alert,
      });
    }

    if (alert.status !== 'sent') {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(409).json({
        success: false,
        message: `Cannot acknowledge an alert with status '${alert.status}'`,
      });
    }

    const updateRes = await client.query(
      `UPDATE alerts
       SET status = 'acknowledged', acknowledged_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'sent'
       RETURNING *`,
      [id]
    );

    if (updateRes.rowCount !== 1) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(409).json({
        success: false,
        message: 'Alert status changed. Refresh the dashboard and try again.',
      });
    }

    const updatedAlert = updateRes.rows[0];
    await client.query('COMMIT');
    transactionOpen = false;

    const io = req.app.get('io');
    if (io) {
      const payload = {
        alert_id: updatedAlert.id,
        emergency_id: updatedAlert.emergency_id,
        signal_id: updatedAlert.signal_id,
        signal_name: alert.junction_name,
        cop_id: copId,
        status: 'acknowledged',
        acknowledged_at: updatedAlert.acknowledged_at,
      };
      io.to(`emergency:${updatedAlert.emergency_id}`).emit('alert:acknowledged', payload);
      io.to('admin').emit('alert:acknowledged', payload);
    }

    return res.json({
      success: true,
      message: 'Alert acknowledged. Traffic lane being prioritized.',
      data: updatedAlert,
    });
  } catch (err) {
    if (client && transactionOpen) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve original error */ }
    }
    return next(err);
  } finally {
    if (client) client.release();
  }
}

async function clearAlert(req, res, next) {
  const { id } = req.params;
  const copId = req.user.id;
  let client;
  let transactionOpen = false;

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    // Lock this alert row for a safe state transition.
    const checkRes = await client.query(
      `SELECT al.*, s.junction_name
       FROM alerts al
       JOIN traffic_signals s ON s.id = al.signal_id
       WHERE al.id = $1
       FOR UPDATE OF al`,
      [id]
    );

    if (checkRes.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(404).json({ success: false, message: 'Alert not found' });
    }

    const alert = checkRes.rows[0];
    if (alert.cop_id !== copId) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(403).json({
        success: false,
        message: 'You are not assigned to this alert',
      });
    }

    // Idempotent retry: already-cleared alerts remain cleared.
    if (alert.status === 'cleared') {
      await client.query('COMMIT');
      transactionOpen = false;
      return res.json({
        success: true,
        message: 'Alert was already cleared',
        data: alert,
      });
    }

    // A lane may only be cleared after the officer acknowledges the alert.
    if (alert.status !== 'acknowledged') {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(409).json({
        success: false,
        message: alert.status === 'sent'
          ? 'Acknowledge the alert before clearing the lane'
          : `Cannot clear an alert with status '${alert.status}'`,
      });
    }

    const updateRes = await client.query(
      `UPDATE alerts
       SET status = 'cleared', cleared_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'acknowledged'
       RETURNING *`,
      [id]
    );

    if (updateRes.rowCount !== 1) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(409).json({
        success: false,
        message: 'Alert status changed. Refresh the dashboard and try again.',
      });
    }

    const updatedAlert = updateRes.rows[0];
    await client.query('COMMIT');
    transactionOpen = false;

    const io = req.app.get('io');
    if (io) {
      const payload = {
        alert_id: updatedAlert.id,
        emergency_id: updatedAlert.emergency_id,
        signal_id: updatedAlert.signal_id,
        signal_name: alert.junction_name,
        cop_id: copId,
        status: 'cleared',
        cleared_at: updatedAlert.cleared_at,
      };
      io.to(`emergency:${updatedAlert.emergency_id}`).emit('signal:cleared', payload);
      io.to('admin').emit('signal:cleared', payload);
    }

    return res.json({
      success: true,
      message: 'Signal lane marked as cleared. Green corridor confirmed.',
      data: updatedAlert,
    });
  } catch (err) {
    if (client && transactionOpen) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve original error */ }
    }
    return next(err);
  } finally {
    if (client) client.release();
  }
}

module.exports = {
  getMyAlerts,
  getMyHistory,
  getAll,
  acknowledgeAlert,
  clearAlert,
};
