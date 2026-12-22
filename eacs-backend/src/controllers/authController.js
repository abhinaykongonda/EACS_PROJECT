const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET || 'eacs_saikumar_secret_2024';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

function generateAccessToken(user) {
  return jwt.sign(
    {
      id: user.id,
      badge_id: user.badge_id,
      role: user.role,
      name: user.name,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

async function createRefreshToken(userId) {
  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
  await query(
    `INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, $3)`,
    [userId, token, expiresAt]
  );
  return token;
}

async function register(req, res, next) {
  try {
    const { badge_id, name, phone, password, role } = req.body;

    if (!badge_id || !name || !phone || !password || !role) {
      return res.status(400).json({
        success: false,
        message: 'badge_id, name, phone, password, and role are required',
      });
    }

    const cleanBadgeId = badge_id.trim().toUpperCase();
    const cleanRole = role.trim().toLowerCase();

    if (!['driver', 'police', 'admin'].includes(cleanRole)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Allowed roles are: driver, police, admin',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long',
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = await query(
      `INSERT INTO users (badge_id, name, phone, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, badge_id, name, phone, role, created_at`,
      [cleanBadgeId, name.trim(), phone.trim(), passwordHash, cleanRole]
    );

    const user = result.rows[0];
    const accessToken = generateAccessToken(user);
    const refreshToken = await createRefreshToken(user.id);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        user,
        accessToken,
        refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { badge_id, password } = req.body;

    if (!badge_id || !password) {
      return res.status(400).json({
        success: false,
        message: 'badge_id and password are required',
      });
    }

    const cleanBadgeId = badge_id.trim().toUpperCase();

    const result = await query(
      `SELECT id, badge_id, name, phone, password_hash, role, is_active
       FROM users WHERE badge_id = $1`,
      [cleanBadgeId]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid badge ID or password',
      });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Account has been deactivated. Please contact an administrator.',
      });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid badge ID or password',
      });
    }

    const safeUser = {
      id: user.id,
      badge_id: user.badge_id,
      name: user.name,
      phone: user.phone,
      role: user.role,
    };

    const accessToken = generateAccessToken(safeUser);
    const refreshToken = await createRefreshToken(user.id);

    return res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: safeUser,
        accessToken,
        refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function refresh(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'refreshToken is required in request body',
      });
    }

    const result = await query(
      `SELECT rt.token, rt.expires_at, u.id, u.badge_id, u.name, u.role, u.is_active
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token = $1`,
      [refreshToken]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token',
      });
    }

    const row = result.rows[0];
    if (new Date(row.expires_at) < new Date()) {
      await query(`DELETE FROM refresh_tokens WHERE token = $1`, [refreshToken]);
      return res.status(401).json({
        success: false,
        message: 'Refresh token expired. Please log in again.',
      });
    }

    if (!row.is_active) {
      return res.status(403).json({
        success: false,
        message: 'User account deactivated',
      });
    }

    const safeUser = {
      id: row.id,
      badge_id: row.badge_id,
      name: row.name,
      role: row.role,
    };

    const newAccessToken = generateAccessToken(safeUser);
    return res.json({
      success: true,
      message: 'Access token refreshed',
      data: {
        accessToken: newAccessToken,
        refreshToken: row.token,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function logout(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await query(`DELETE FROM refresh_tokens WHERE token = $1`, [refreshToken]);
    } else if (req.user?.id) {
      await query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [req.user.id]);
    }
    return res.json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (err) {
    next(err);
  }
}

async function updateFcmToken(req, res, next) {
  try {
    const { fcm_token } = req.body;
    await query(
      `UPDATE users SET fcm_token = $1, updated_at = NOW() WHERE id = $2`,
      [fcm_token || null, req.user.id]
    );
    return res.json({
      success: true,
      message: 'FCM token updated successfully',
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  updateFcmToken,
};
