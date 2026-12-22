# EACS Driver App (eacs-driver-app)

Expo SDK 54 React Native Web application for ambulance drivers.

## Features
- Real-time GPS location streaming to backend
- Instant SOS trigger with destination hospital selection
- Live display of AI-optimized signal preemption corridor
- Real-time corridor dot updates reflecting police lane clearance
- Designed with dark high-contrast emergency UI theme

## Prerequisites
- Node.js 22 LTS
- Backend running on `http://localhost:5000`
- AI Engine running on `http://localhost:8000`

## Quick Start
```bash
# 1. Install dependencies
npm install
npx expo install --fix

# 2. Start web client on port 8081
npm run web
# or: npx expo start --web --clear --port 8081
```

Access at `http://localhost:8081`. Demo login: `AMB-01` / `test1234`.
