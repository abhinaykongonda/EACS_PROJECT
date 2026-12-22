import os
from datetime import datetime
from typing import Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

from src.route_optimizer import RouteOptimizer
from src.database import get_signals_near_route, save_route_to_db, get_signal_by_id

load_dotenv()

app = FastAPI(
    title="EACS AI Engine",
    description="Intelligent Ambulance Corridor Preemption and Dynamic Route Optimization",
    version="1.0.0",
)

# CORS middleware for cross-origin access from apps and backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ALERT_RADIUS_KM = float(os.getenv("ALERT_RADIUS_KM", "50"))
optimizer = RouteOptimizer()

class OptimizeRequest(BaseModel):
    origin_lat: float
    origin_lng: float
    dest_lat: float
    dest_lng: float
    emergency_id: Optional[str] = None
    urgency: Optional[str] = "critical"

class EtaRequest(BaseModel):
    origin_lat: float
    origin_lng: float
    dest_lat: float
    dest_lng: float
    avg_speed_kmh: Optional[float] = None
    traffic_factor: Optional[float] = None

@app.get("/")
def root():
    return {
        "success": True,
        "service": "eacs-ai-engine",
        "status": "running",
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }

@app.get("/health")
def health():
    db_ok = True
    db_error = None
    try:
        signals = get_signals_near_route(17.3850, 78.4867, 17.3850, 78.4867, 0.5)
    except Exception as e:
        db_ok = False
        db_error = str(e)

    return {
        "success": True,
        "service": "eacs-ai-engine",
        "status": "ok",
        "db": "connected" if db_ok else "disconnected",
        "db_error": db_error,
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }

@app.post("/api/optimize-route")
def optimize_route(req: OptimizeRequest):
    try:
        # 1. Fetch nearby traffic signals
        signals = []
        try:
            signals = get_signals_near_route(
                req.origin_lat, req.origin_lng, req.dest_lat, req.dest_lng, ALERT_RADIUS_KM
            )
        except Exception as e:
            print(f"[AI] Signal lookup failed: {e}")

        # 2. Compute 3 optimized candidate corridors
        routes = optimizer.optimize(
            req.origin_lat, req.origin_lng, req.dest_lat, req.dest_lng, signals_count=len(signals)
        )
        recommended = next((r for r in routes if r.get("is_recommended")), routes[0] if routes else None)

        # 3. Save routes to database if emergency_id provided
        if req.emergency_id and routes:
            try:
                save_route_to_db(req.emergency_id, routes)
            except Exception as e:
                print(f"[AI] save_route_to_db failed: {e}")

        hour = datetime.now().hour
        tf = RouteOptimizer.traffic_factor(hour)

        formatted_signals = [
            {
                "id": s.get("id"),
                "junction_name": s.get("junction_name"),
                "area": s.get("area"),
                "city": s.get("city"),
                "lat": s.get("lat"),
                "lng": s.get("lng"),
                "cop_name": s.get("cop_name"),
                "distance_km": round(float(s.get("distance_from_origin", 0)), 2) if s.get("distance_from_origin") is not None else None,
            }
            for s in signals[:15]
        ]

        return {
            "success": True,
            "data": {
                "routes": routes,
                "recommended": recommended,
                "signals_found": len(signals),
                "signals": formatted_signals,
                "traffic_info": {
                    "hour": hour,
                    "traffic_factor": tf,
                    "traffic_level": RouteOptimizer.traffic_level(tf),
                },
            },
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/calculate-eta")
def calculate_eta(req: EtaRequest):
    try:
        dist = RouteOptimizer.haversine_km(req.origin_lat, req.origin_lng, req.dest_lat, req.dest_lng)
        tf = req.traffic_factor if req.traffic_factor is not None else RouteOptimizer.traffic_factor(datetime.now().hour)
        speed = req.avg_speed_kmh or 35.0
        eta = (dist / max(speed, 1.0)) * 60.0 * max(tf, 0.1)

        return {
            "success": True,
            "data": {
                "distance_km": round(dist, 2),
                "eta_minutes": round(eta, 1),
                "traffic_factor": round(tf, 2),
                "traffic_level": RouteOptimizer.traffic_level(tf),
                "avg_speed_kmh": speed,
            },
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/traffic-analysis")
def traffic_analysis():
    current_hour = datetime.now().hour
    current_tf = RouteOptimizer.traffic_factor(current_hour)
    hourly_pattern = [
        {
            "hour": h,
            "traffic_factor": RouteOptimizer.traffic_factor(h),
            "traffic_level": RouteOptimizer.traffic_level(RouteOptimizer.traffic_factor(h)),
        }
        for h in range(24)
    ]

    return {
        "success": True,
        "data": {
            "current_hour": current_hour,
            "current": {
                "traffic_factor": current_tf,
                "traffic_level": RouteOptimizer.traffic_level(current_tf),
            },
            "hourly_pattern": hourly_pattern,
        },
    }

@app.get("/api/signal-priority/{signal_id}")
def signal_priority(signal_id: str):
    try:
        sig = get_signal_by_id(signal_id)
        if not sig:
            raise HTTPException(status_code=404, detail="Traffic signal not found")

        current_hour = datetime.now().hour
        tf = RouteOptimizer.traffic_factor(current_hour)
        has_cop_bonus = 15.0 if sig.get("assigned_cop_id") else 0.0
        priority_score = round(min(100.0, 40.0 + (tf * 25.0) + has_cop_bonus), 1)

        return {
            "success": True,
            "data": {
                "signal": sig,
                "priority_score": priority_score,
                "traffic_factor": tf,
                "traffic_level": RouteOptimizer.traffic_level(tf),
                "recommendation": "PREEMPT" if priority_score >= 70 else "MONITOR",
            },
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=True)
