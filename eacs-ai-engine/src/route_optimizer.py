import math
from datetime import datetime

class RouteOptimizer:
    def __init__(self, default_avg_speed_kmh: float = 35.0):
        self.default_avg_speed_kmh = default_avg_speed_kmh

    @staticmethod
    def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
        r = 6371.0
        d_lat = math.radians(lat2 - lat1)
        d_lng = math.radians(lng2 - lng1)
        a = (
            math.sin(d_lat / 2.0) ** 2
            + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lng / 2.0) ** 2
        )
        c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
        return r * c

    @staticmethod
    def traffic_factor(hour: int) -> float:
        if 8 <= hour <= 10:
            return 1.8
        elif 17 <= hour <= 20:
            return 1.9
        elif 12 <= hour <= 14:
            return 1.3
        elif 0 <= hour <= 5:
            return 0.6
        else:
            return 1.0

    @staticmethod
    def traffic_level(tf: float) -> str:
        if tf < 0.8:
            return "Very Light"
        elif tf < 1.0:
            return "Light"
        elif tf < 1.3:
            return "Moderate"
        elif tf < 1.6:
            return "Heavy"
        else:
            return "Very Heavy"

    @staticmethod
    def eta_minutes(dist: float, base: float, tf: float, pending: int) -> float:
        eta = (dist / 55.0) * 60.0 + base * (tf - 1.0) * 0.3 + pending * 0.5
        return round(max(1.0, eta), 1)

    @staticmethod
    def confidence(tf: float, pending: int, road_quality: float, dist: float) -> float:
        conf = (
            100.0
            - (tf - 1.0) * 20.0
            - pending * 5.0
            - (1.0 - road_quality) * 15.0
            - max(0.0, dist - 10.0) * 2.0
        )
        return round(max(45.0, min(99.0, conf)), 1)

    @staticmethod
    def score(dist: float, signals: int, tf: float, rq: float) -> float:
        return round(dist * 0.40 + signals * 0.5 * 0.30 + tf * 2.0 * 0.20 + (1.0 - rq) * 3.0 * 0.10, 4)

    @staticmethod
    def _polyline(origin_lat: float, origin_lng: float, dest_lat: float, dest_lng: float) -> str:
        pts = []
        for i in range(5):
            t = i / 4.0
            lat = round(origin_lat + (dest_lat - origin_lat) * t, 6)
            lng = round(origin_lng + (dest_lng - origin_lng) * t, 6)
            pts.append([lat, lng])
        return str(pts)

    def optimize(self, origin_lat: float, origin_lng: float, dest_lat: float, dest_lng: float, signals_count: int = 0):
        base = self.haversine_km(origin_lat, origin_lng, dest_lat, dest_lng)
        current_hour = datetime.now().hour
        tf = self.traffic_factor(current_hour)
        n = max(0, int(signals_count))

        # Route A: Direct Route (AI Recommended)
        dist_a = base * 1.10
        sig_a = max(1, n)
        pend_a = max(0, sig_a - 2)
        rq_a = 0.85
        tf_a = tf
        route_a = {
            "route_label": "Direct Route (AI Recommended)",
            "via_label": "Primary Arterial Corridor",
            "distance_km": round(dist_a, 2),
            "eta_minutes": self.eta_minutes(dist_a, base, tf_a, pend_a),
            "signals_total": sig_a,
            "signals_pending": pend_a,
            "traffic_factor": round(tf_a, 2),
            "road_quality": rq_a,
            "ai_score": self.score(dist_a, sig_a, tf_a, rq_a),
            "ai_confidence": self.confidence(tf_a, pend_a, rq_a, dist_a),
            "is_recommended": False,
            "traffic_level": self.traffic_level(tf_a),
            "polyline": self._polyline(origin_lat, origin_lng, dest_lat, dest_lng),
        }

        # Route B: Alternative Route (Fewer Signals)
        dist_b = base * 1.35
        sig_b = max(1, n - 1)
        pend_b = max(0, sig_b - 3)
        rq_b = 0.90
        tf_b = tf * 0.85
        route_b = {
            "route_label": "Alternative Route (Fewer Signals)",
            "via_label": "Bypass Expressway / Flyover Route",
            "distance_km": round(dist_b, 2),
            "eta_minutes": self.eta_minutes(dist_b, base, tf_b, pend_b),
            "signals_total": sig_b,
            "signals_pending": pend_b,
            "traffic_factor": round(tf_b, 2),
            "road_quality": rq_b,
            "ai_score": self.score(dist_b, sig_b, tf_b, rq_b),
            "ai_confidence": self.confidence(tf_b, pend_b, rq_b, dist_b),
            "is_recommended": False,
            "traffic_level": self.traffic_level(tf_b),
            "polyline": self._polyline(origin_lat, origin_lng, dest_lat, dest_lng),
        }

        # Route C: Long Route (Heavy Traffic)
        dist_c = base * 1.60
        sig_c = max(2, n + 1)
        pend_c = max(0, sig_c - 1)
        rq_c = 0.75
        tf_c = tf * 1.10
        route_c = {
            "route_label": "Long Route (Heavy Traffic)",
            "via_label": "Secondary Outer Ring Stretch",
            "distance_km": round(dist_c, 2),
            "eta_minutes": self.eta_minutes(dist_c, base, tf_c, pend_c),
            "signals_total": sig_c,
            "signals_pending": pend_c,
            "traffic_factor": round(tf_c, 2),
            "road_quality": rq_c,
            "ai_score": self.score(dist_c, sig_c, tf_c, rq_c),
            "ai_confidence": self.confidence(tf_c, pend_c, rq_c, dist_c),
            "is_recommended": False,
            "traffic_level": self.traffic_level(tf_c),
            "polyline": self._polyline(origin_lat, origin_lng, dest_lat, dest_lng),
        }

        routes = [route_a, route_b, route_c]
        # Sort by score ascending (lower is better)
        routes.sort(key=lambda r: r["ai_score"])
        routes[0]["is_recommended"] = True

        return routes
