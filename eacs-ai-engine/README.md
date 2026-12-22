# EACS AI Engine (eacs-ai-engine)

FastAPI-powered Python AI microservice for dynamic ambulance corridor optimization, ETA calculation, and traffic signal preemption scoring.

## Features
- Dynamic time-of-day traffic modeling with non-linear congestion factors
- Multi-route generation (Direct Corridor, Bypass Route, Outer Ring)
- Subquery-based geospatial signal search avoiding SQL aggregation bugs
- Route scoring and confidence metrics clamped between 45% and 99%

## Prerequisites
- Python 3.12+ (or 3.14)
- PostgreSQL database `eacs_db` running on localhost:5432

## Quick Start
```bash
# 1. Create and activate virtual environment
python -m venv venv
.\venv\Scripts\activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Start development server
uvicorn main:app --reload --port 8000
```

Engine runs on `http://localhost:8000`. Health check at `http://localhost:8000/health`.
