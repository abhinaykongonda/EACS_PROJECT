require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { Server } = require('socket.io');

const { pool } = require('./src/config/db');
const { connectRedis } = require('./src/config/redis');
const { notFound, errorHandler } = require('./src/middleware/errorHandler');
const initSocket = require('./src/socket');

const authRoutes = require('./src/routes/auth');
const ambulanceRoutes = require('./src/routes/ambulances');
const emergencyRoutes = require('./src/routes/emergencies');
const alertRoutes = require('./src/routes/alerts');
const signalRoutes = require('./src/routes/signals');
const simulationRoutes = require('./src/routes/simulation');

const app = express();
const server = http.createServer(app);

// Socket.IO configuration with CORS enabled for all origins
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

app.set('io', io);
initSocket(io);

// Security & utility middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(cors({ origin: '*' }));
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health Check endpoint
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({
      status: 'ok',
      db: 'connected',
    });
  } catch (err) {
    return res.status(500).json({
      status: 'error',
      db: 'disconnected',
      error: err.message,
    });
  }
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/ambulances', ambulanceRoutes);
app.use('/api/emergencies', emergencyRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/signals', signalRoutes);
app.use('/api/simulation', simulationRoutes);

// 404 and Error handling middleware
app.use(notFound);
app.use(errorHandler);

// Global unhandled promise rejection handler
process.on('unhandledRejection', (reason, promise) => {
  console.error('[Unhandled Rejection at]:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]:', err);
});

const PORT = parseInt(process.env.PORT || '5000', 10);

async function startServer() {
  try {
    await connectRedis();

    server.listen(PORT, () => {
      console.log('================================================================');
      console.log('  EACS - Emergency Traffic Signal Preemption Backend Server     ');
      console.log(`  Listening on port ${PORT} -> http://localhost:${PORT}        `);
      console.log('  Socket.IO: Enabled (transports: websocket, polling)           ');
      console.log('  Database: PostgreSQL configured                               ');
      console.log('================================================================');
    });
  } catch (err) {
    console.error('Failed to start EACS backend server:', err);
    process.exit(1);
  }
}

startServer();
