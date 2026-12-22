import os
import psycopg2
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv

load_dotenv()

def get_conn():
    return psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        user=os.getenv("DB_USER", "postgres"),
        password=os.getenv("DB_PASSWORD", "postgres123"),
        dbname=os.getenv("DB_NAME", "eacs_db"),
        connect_timeout=5,
    )

def get_signals_near_route(origin_lat: float, origin_lng: float, dest_lat: float, dest_lng: float, radius_km: float = 50.0):
    """
    Subquery-based geospatial signal search.
    Clamps acos argument between -1.0 and 1.0 to prevent numeric domain exceptions.
    Uses named parameters, explicit ::float8 casts, and a subquery with WHERE.
    Never uses HAVING without GROUP BY.
    """
    try:
        conn = get_conn()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                query = """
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
                            (6371 * acos(LEAST(1.0, GREATEST(-1.0,
                                cos(radians(%(lat)s::float8)) * cos(radians(ts.lat::float8)) * cos(radians(ts.lng::float8) - radians(%(lng)s::float8))
                                + sin(radians(%(lat)s::float8)) * sin(radians(ts.lat::float8))
                            )))) AS distance_from_origin
                        FROM traffic_signals ts
                        LEFT JOIN users u ON u.id = ts.assigned_cop_id
                        WHERE ts.is_active = TRUE
                    ) s
                    WHERE s.distance_from_origin < %(radius)s
                    ORDER BY s.distance_from_origin ASC
                """
                cur.execute(query, {
                    "lat": float(origin_lat),
                    "lng": float(origin_lng),
                    "radius": float(radius_km),
                })
                rows = cur.fetchall()
                return [dict(r) for r in rows]
        finally:
            conn.close()
    except Exception as e:
        print(f"[Database] get_signals_near_route error: {e}")
        return []

def get_signal_by_id(signal_id: str):
    try:
        conn = get_conn()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute("""
                    SELECT ts.*, u.name AS cop_name, u.badge_id AS cop_badge, u.phone AS cop_phone
                    FROM traffic_signals ts
                    LEFT JOIN users u ON u.id = ts.assigned_cop_id
                    WHERE ts.id = %s
                """, (signal_id,))
                row = cur.fetchone()
                return dict(row) if row else None
        finally:
            conn.close()
    except Exception as e:
        print(f"[Database] get_signal_by_id error: {e}")
        return None

def save_route_to_db(emergency_id: str, routes: list):
    """
    Persists AI computed routes to the 'routes' table with is_selected = is_recommended.
    """
    if not emergency_id or not routes:
        return
    try:
        conn = get_conn()
        try:
            with conn.cursor() as cur:
                for r in routes:
                    is_rec = bool(r.get("is_recommended", False))
                    cur.execute("""
                        INSERT INTO routes (
                            emergency_id, route_label, via_label, distance_km,
                            eta_minutes, ai_confidence, signals_total, signals_cleared,
                            polyline, is_selected, computed_at
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                    """, (
                        emergency_id,
                        r.get("route_label"),
                        r.get("via_label"),
                        r.get("distance_km"),
                        r.get("eta_minutes"),
                        r.get("ai_confidence"),
                        r.get("signals_total", 0),
                        0,
                        str(r.get("polyline")),
                        is_rec,
                    ))
            conn.commit()
        finally:
            conn.close()
    except Exception as e:
        print(f"[Database] save_route_to_db error: {e}")
