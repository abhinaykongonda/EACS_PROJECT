import { io } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';

let socketInstance = null;

export async function connectSocket() {
  if (socketInstance && socketInstance.connected) {
    return socketInstance;
  }

  const token = await AsyncStorage.getItem('accessToken');

  socketInstance = io('http://localhost:5000', {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 20,
    reconnectionDelay: 1500,
  });

  socketInstance.on('connect', () => {
    console.log('[Socket.IO] Police console connected. Socket ID:', socketInstance.id);
  });

  socketInstance.on('connect_error', (err) => {
    console.warn('[Socket.IO] Connection error:', err.message);
  });

  socketInstance.on('disconnect', (reason) => {
    console.log('[Socket.IO] Disconnected:', reason);
  });

  return socketInstance;
}

export function getSocket() {
  return socketInstance;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
