const jwt = require('jsonwebtoken');

function initSocket(io) {
  // Authentication middleware using JWT from handshake.auth.token
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
    if (!token) {
      return next(new Error('Authentication token required'));
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'eacs_saikumar_secret_2024');
      socket.user = decoded;
      return next();
    } catch (err) {
      return next(new Error('Invalid or expired authentication token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    console.log(`[Socket.IO] Connected: ${user.name} (${user.badge_id}, role: ${user.role}) [socket ${socket.id}]`);

    // Automatic room joins based on user role
    if (user.role === 'admin') {
      socket.join('admin');
      console.log(`[Socket.IO] User ${user.badge_id} joined room 'admin'`);
    } else if (user.role === 'police') {
      socket.join(`police:${user.id}`);
      console.log(`[Socket.IO] Police officer ${user.badge_id} joined room 'police:${user.id}'`);
    }

    // Emergency corridor room management
    socket.on('join:emergency', (emergencyId) => {
      if (emergencyId) {
        socket.join(`emergency:${emergencyId}`);
        console.log(`[Socket.IO] Socket ${socket.id} joined room 'emergency:${emergencyId}'`);
      }
    });

    socket.on('leave:emergency', (emergencyId) => {
      if (emergencyId) {
        socket.leave(`emergency:${emergencyId}`);
        console.log(`[Socket.IO] Socket ${socket.id} left room 'emergency:${emergencyId}'`);
      }
    });

    // Driver location telemetry
    socket.on('driver:location', (data) => {
      if (data?.emergency_id) {
        io.to(`emergency:${data.emergency_id}`).emit('ambulance:location', data);
      }
      io.to('admin').emit('ambulance:location', data);
    });

    // Alert acknowledgement relay
    socket.on('alert:ack', (data) => {
      if (data?.emergency_id) {
        io.to(`emergency:${data.emergency_id}`).emit('alert:acknowledged', data);
      }
      io.to('admin').emit('alert:acknowledged', data);
    });

    // Signal clearance relay
    socket.on('signal:clear', (data) => {
      if (data?.emergency_id) {
        io.to(`emergency:${data.emergency_id}`).emit('signal:cleared', data);
      }
      io.to('admin').emit('signal:cleared', data);
    });

    socket.on('disconnect', () => {
      console.log(`[Socket.IO] Disconnected: ${user.badge_id} [socket ${socket.id}]`);
    });
  });
}

module.exports = initSocket;
