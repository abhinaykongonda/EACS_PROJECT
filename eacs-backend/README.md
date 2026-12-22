# EACS Backend (eacs-backend)

Node.js + Express 4 + CommonJS backend server for the Emergency Traffic Signal Preemption System.

## Features
- PostgreSQL 16+ integration (no PostGIS required)
- JWT-based authentication for drivers, police officers, and administrators
- Real-time WebSocket event streaming with Socket.IO
- Intelligent route preemption dispatching via AI engine integration
- In-memory stub for Redis (zero extra daemon dependencies)

## Prerequisites
- Node.js 22 LTS
- PostgreSQL 16-18 running on `localhost:5432` with user `postgres` and password `postgres123`

## Quick Start
```bash
# 1. Install dependencies
npm install

# 2. Setup database (ensure PostgreSQL is running)
# Run schema via psql or:
npm run db:init

# 3. Seed demo accounts and signals
npm run seed

# 4. Start development server
npm run dev
```

Server runs on `http://localhost:5000`. Health check at `http://localhost:5000/health`.
