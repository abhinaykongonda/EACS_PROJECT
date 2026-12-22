import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const api = axios.create({
  baseURL: 'http://localhost:5000/api',
  timeout: 10000,
});

api.interceptors.request.use(async (config) => {
  try {
    const token = await AsyncStorage.getItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch (err) {
    console.error('Error attaching token in police api interceptor:', err);
  }
  return config;
});

export function errorMessage(err) {
  if (!err) return 'An unexpected error occurred';
  if (!err.response && (err.message === 'Network Error' || err.code === 'ECONNABORTED' || err.code === 'ERR_NETWORK')) {
    return 'Cannot reach the server. Is the backend running on port 5000?';
  }
  return err.response?.data?.message || err.message || 'Operation failed';
}

export async function login(badge_id, password) {
  const res = await api.post('/auth/login', { badge_id, password });
  return res.data;
}

export async function getMyAlerts() {
  const res = await api.get('/alerts/my');
  return res.data;
}

export async function getMyHistory() {
  const res = await api.get('/alerts/history');
  return res.data;
}

export async function acknowledgeAlert(alertId) {
  const res = await api.put(`/alerts/${alertId}/acknowledge`);
  return res.data;
}

export async function clearAlert(alertId) {
  const res = await api.put(`/alerts/${alertId}/clear`);
  return res.data;
}

export default api;
