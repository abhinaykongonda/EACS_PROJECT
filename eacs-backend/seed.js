require('dotenv').config();

const bcrypt = require('bcryptjs');
const { pool, query } = require('./src/config/db');

const FIXED_AMBULANCE_ID = '59ba72c1-4544-4bc2-a132-73e64c8b213a';

async function seed() {
  console.log('[Seed] Starting database seed process...');

  try {
    const passwordHash = await bcrypt.hash('test1234', 12);

    // 1. Ensure demo users exist.
    const usersToSeed = [
      {
        badge_id: 'ADMIN-01',
        name: 'Sai Kumar',
        phone: '9876543210',
        role: 'admin',
      },
      {
        badge_id: 'PC-RAVI',
        name: 'PC Ravi Kumar',
        phone: '9876543211',
        role: 'police',
      },
      {
        badge_id: 'AMB-01',
        name: 'Driver Raju',
        phone: '9876543212',
        role: 'driver',
      },
    ];

    for (const user of usersToSeed) {
      await query(
        `INSERT INTO users
          (badge_id, name, phone, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (badge_id) DO NOTHING`,
        [
          user.badge_id,
          user.name,
          user.phone,
          passwordHash,
          user.role,
        ]
      );

      console.log(
        `[Seed] User ensured: ${user.badge_id} (${user.role})`
      );
    }

    // 2. Get the existing driver and police officer IDs.
    const userResult = await query(
      `SELECT id, badge_id
       FROM users
       WHERE badge_id IN ('AMB-01', 'PC-RAVI')`
    );

    const userMap = {};

    for (const user of userResult.rows) {
      userMap[user.badge_id] = user.id;
    }

    const driverId = userMap['AMB-01'];
    const policeId = userMap['PC-RAVI'];

    if (!driverId || !policeId) {
      throw new Error(
        'Could not find AMB-01 or PC-RAVI. Check the users table.'
      );
    }

    // 3. Ensure the demo ambulance exists.
    const ambulanceResult = await query(
      `SELECT id
       FROM ambulances
       WHERE unit_number = 'AMB-01'`
    );

    if (
      ambulanceResult.rowCount > 0 &&
      ambulanceResult.rows[0].id !== FIXED_AMBULANCE_ID
    ) {
      console.warn(
        '[Seed Warning] AMB-01 already exists with a different ID. ' +
        'The existing ambulance will not be replaced automatically.'
      );
    }

    await query(
      `INSERT INTO ambulances
        (id, unit_number, vehicle_number, driver_id, status)
       VALUES ($1, 'AMB-01', 'TS09EA1234', $2, 'standby')
       ON CONFLICT (unit_number) DO NOTHING`,
      [FIXED_AMBULANCE_ID, driverId]
    );

    console.log('[Seed] Demo ambulance checked.');

    // 4. Ensure PC-RAVI is active.
    await query(
      `UPDATE users
       SET is_active = TRUE,
           updated_at = NOW()
       WHERE badge_id = 'PC-RAVI'
         AND role = 'police'`
    );

    // 5. Deactivate known legacy Hyderabad demo signals.
    // This does not delete records or reset the database.
    const legacySignals = [
      'Begumpet Junction',
      'Ameerpet Junction',
      'Punjagutta Junction',
      'Somajiguda Junction',
      'KPHB Junction',
      'Jubilee Hills Checkpost',
      'Banjara Hills Road No 1',
      'Tank Bund Junction',
      'Secunderabad Clock Tower',
      'Gachibowli Junction',
    ];

    await query(
      `UPDATE traffic_signals
       SET is_active = FALSE,
           assigned_cop_id = NULL,
           updated_at = NOW()
       WHERE junction_name = ANY($1::text[])`,
      [legacySignals]
    );

    // 6. Configure Warangal demonstration signals.
    // These are demo coordinates, not verified emergency-navigation routes.
    const warangalSignals = [
      {
        junction_name: 'KUC Cross Junction',
        area: 'Nayeem Nagar, Hanamkonda',
        lat: 18.01990,
        lng: 79.55061,
      },
      {
        junction_name: 'Hanamkonda Chowrastha',
        area: 'Hanamkonda',
        lat: 18.00535,
        lng: 79.57077,
      },
      {
        junction_name: 'Alankar Junction',
        area: 'Alankar, Hanamkonda',
        lat: 18.0033658,
        lng: 79.5791247,
      },
      {
        junction_name: 'Mulugu Road X Road',
        area: 'Vidya Nagar, Hanamkonda',
        lat: 18.0000104,
        lng: 79.5847115,
      },
      {
        junction_name: 'Kazipet Junction',
        area: 'Kazipet',
        lat: 17.97430,
        lng: 79.51150,
      },
      {
        junction_name: 'Fatima Nagar Circle',
        area: 'Fatima Nagar, Hanamkonda',
        lat: 17.98591,
        lng: 79.52529,
      },
      {
        junction_name: 'Adalath Junction',
        area: 'Subedari, Hanamkonda',
        lat: 17.9977731,
        lng: 79.5543688,
      },
      {
        junction_name: 'Ambedkar Statue Junction',
        area: 'Ambedkar Statue, Hanamkonda',
        lat: 18.00736,
        lng: 79.55835,
      },
      {
        junction_name: 'MGM Circle',
        area: 'Mattewada, Warangal',
        lat: 17.9929337,
        lng: 79.5919035,
      },
      {
        junction_name: 'Pochamma Maidan Junction',
        area: 'Sherpura, Warangal',
        lat: 17.9880892,
        lng: 79.6008215,
      },
      {
        junction_name: 'Warangal Chowrastha',
        area: 'Girmajipet, Warangal',
        lat: 17.9778571,
        lng: 79.5961264,
      },
    ];

    for (const signal of warangalSignals) {
      await query(
        `INSERT INTO traffic_signals
          (junction_name, area, city, lat, lng, assigned_cop_id, is_active)
         VALUES ($1, $2, 'Warangal', $3, $4, $5, TRUE)
         ON CONFLICT (junction_name) DO UPDATE SET
           area = EXCLUDED.area,
           city = EXCLUDED.city,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           assigned_cop_id = EXCLUDED.assigned_cop_id,
           is_active = TRUE,
           updated_at = NOW()`,
        [
          signal.junction_name,
          signal.area,
          signal.lat,
          signal.lng,
          policeId,
        ]
      );
    }

    // 7. Keep Test Junction for compatibility with the existing demo.
    await query(
      `INSERT INTO traffic_signals
        (junction_name, area, city, lat, lng, assigned_cop_id, is_active)
       VALUES (
         'Test Junction',
         'Warangal Chowrastha',
         'Warangal',
         17.98333,
         79.57366,
         $1,
         TRUE
       )
       ON CONFLICT (junction_name) DO UPDATE SET
         area = EXCLUDED.area,
         city = EXCLUDED.city,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         assigned_cop_id = EXCLUDED.assigned_cop_id,
         is_active = TRUE,
         updated_at = NOW()`,
      [policeId]
    );

    console.log(
      `[Seed] ${warangalSignals.length + 1} Warangal demo signals ` +
      'assigned to PC-RAVI.'
    );

    console.log('[Seed] Database seed completed successfully!');
  } catch (error) {
    console.error('[Seed Error]:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});