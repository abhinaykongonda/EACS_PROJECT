-- EACS Database Schema (PostgreSQL 16+)
-- Idempotent: Running this script multiple times will not error.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  badge_id VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(20) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('driver', 'police', 'admin')),
  fcm_token TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. Ambulances Table
CREATE TABLE IF NOT EXISTS ambulances (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  unit_number VARCHAR(50) UNIQUE NOT NULL,
  driver_id UUID REFERENCES users(id) ON DELETE SET NULL,
  vehicle_number VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'standby' CHECK (status IN ('standby', 'en_route', 'emergency', 'arrived', 'offline')),
  current_lat DECIMAL(10,8),
  current_lng DECIMAL(11,8),
  last_seen TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ambulances_updated_at ON ambulances;
CREATE TRIGGER trg_ambulances_updated_at
BEFORE UPDATE ON ambulances
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. Traffic Signals Table
CREATE TABLE IF NOT EXISTS traffic_signals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  junction_name VARCHAR(200) UNIQUE NOT NULL,
  area VARCHAR(150),
  city VARCHAR(100) NOT NULL DEFAULT 'Hyderabad',
  lat DECIMAL(10,8) NOT NULL,
  lng DECIMAL(11,8) NOT NULL,
  assigned_cop_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_traffic_signals_updated_at ON traffic_signals;
CREATE TRIGGER trg_traffic_signals_updated_at
BEFORE UPDATE ON traffic_signals
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. Emergencies Table
CREATE TABLE IF NOT EXISTS emergencies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ambulance_id UUID NOT NULL REFERENCES ambulances(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin_lat DECIMAL(10,8) NOT NULL,
  origin_lng DECIMAL(11,8) NOT NULL,
  origin_label VARCHAR(255),
  destination_lat DECIMAL(10,8) NOT NULL,
  destination_lng DECIMAL(11,8) NOT NULL,
  destination_label VARCHAR(255),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  selected_route JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  total_time_mins DECIMAL(8,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_emergencies_updated_at ON emergencies;
CREATE TRIGGER trg_emergencies_updated_at
BEFORE UPDATE ON emergencies
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. Alerts Table
CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  emergency_id UUID NOT NULL REFERENCES emergencies(id) ON DELETE CASCADE,
  signal_id UUID NOT NULL REFERENCES traffic_signals(id) ON DELETE CASCADE,
  cop_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ambulance_id UUID NOT NULL REFERENCES ambulances(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'acknowledged', 'cleared', 'missed')),
  eta_minutes DECIMAL(8,2),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  cleared_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_alerts_updated_at ON alerts;
CREATE TRIGGER trg_alerts_updated_at
BEFORE UPDATE ON alerts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. Location History Table
CREATE TABLE IF NOT EXISTS location_history (
  id BIGSERIAL PRIMARY KEY,
  ambulance_id UUID NOT NULL REFERENCES ambulances(id) ON DELETE CASCADE,
  emergency_id UUID REFERENCES emergencies(id) ON DELETE SET NULL,
  lat DECIMAL(10,8) NOT NULL,
  lng DECIMAL(11,8) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Routes Table
CREATE TABLE IF NOT EXISTS routes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  emergency_id UUID NOT NULL REFERENCES emergencies(id) ON DELETE CASCADE,
  route_label VARCHAR(150) NOT NULL,
  via_label VARCHAR(255),
  distance_km DECIMAL(8,2),
  eta_minutes DECIMAL(8,2),
  ai_confidence DECIMAL(5,2),
  signals_total INTEGER,
  signals_cleared INTEGER DEFAULT 0,
  polyline TEXT,
  is_selected BOOLEAN NOT NULL DEFAULT FALSE,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Refresh Tokens Table
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_users_badge_id ON users(badge_id);
CREATE INDEX IF NOT EXISTS idx_ambulances_driver ON ambulances(driver_id);
CREATE INDEX IF NOT EXISTS idx_emergencies_status ON emergencies(status);
CREATE INDEX IF NOT EXISTS idx_alerts_cop ON alerts(cop_id);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_alerts_emergency ON alerts(emergency_id);
CREATE INDEX IF NOT EXISTS idx_location_history_amb ON location_history(ambulance_id);
CREATE INDEX IF NOT EXISTS idx_signals_lat_lng ON traffic_signals(lat, lng);

-- Seed 10 Default Traffic Signals in Hyderabad
INSERT INTO traffic_signals (junction_name, area, city, lat, lng, is_active)
VALUES
  ('Begumpet Junction', 'Begumpet', 'Hyderabad', 17.4441, 78.4567, TRUE),
  ('Ameerpet Junction', 'Ameerpet', 'Hyderabad', 17.4374, 78.4487, TRUE),
  ('Punjagutta Junction', 'Punjagutta', 'Hyderabad', 17.4326, 78.4482, TRUE),
  ('Somajiguda Junction', 'Somajiguda', 'Hyderabad', 17.4290, 78.4554, TRUE),
  ('KPHB Junction', 'Kukatpally', 'Hyderabad', 17.4947, 78.3996, TRUE),
  ('Jubilee Hills Checkpost', 'Jubilee Hills', 'Hyderabad', 17.4317, 78.4072, TRUE),
  ('Banjara Hills Road No 1', 'Banjara Hills', 'Hyderabad', 17.4156, 78.4483, TRUE),
  ('Tank Bund Junction', 'Tank Bund', 'Hyderabad', 17.4239, 78.4738, TRUE),
  ('Secunderabad Clock Tower', 'Secunderabad', 'Hyderabad', 17.4399, 78.4983, TRUE),
  ('Gachibowli Junction', 'Gachibowli', 'Hyderabad', 17.4401, 78.3489, TRUE)
ON CONFLICT (junction_name) DO NOTHING;
