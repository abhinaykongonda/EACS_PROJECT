# EACS Police App (eacs-police-app)

Expo SDK 54 React Native Web application for traffic police officers at junction signal posts.

## Features
- Real-time preemption alerts via Socket.IO push and fallback HTTP polling (5s)
- Audible multi-tone alert siren using Web Audio API on web and Vibration on native
- Immediate signal acknowledgement ("Acknowledge") and green lane clearance ("Mark Lane Cleared")
- Today's preemption logs and duty activity statistics

## Prerequisites
- Node.js 22 LTS
- Backend running on `http://localhost:5000`

## Quick Start
```bash
# 1. Install dependencies
npm install
npx expo install --fix

# 2. Start web client on port 8082
npm run web
# or: npx expo start --web --clear --port 8082
```

Access at `http://localhost:8082`. Demo login: `PC-RAVI` / `test1234`.
