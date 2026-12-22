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
    console.error('Error fetching token for request interceptor:', err);
  }
  return config;
});

export function errorMessage(err) {
  if (!err) return 'An unexpected error occurred';

  if (
    !err.response &&
    (
      err.message === 'Network Error' ||
      err.code === 'ECONNABORTED' ||
      err.code === 'ERR_NETWORK'
    )
  ) {
    return 'Cannot reach the server. Is the backend running on port 5000?';
  }

  return err.response?.data?.message || err.message || 'Operation failed';
}

export async function login(badge_id, password) {
  const res = await api.post('/auth/login', { badge_id, password });
  return res.data;
}

export async function triggerSOS(data) {
  const res = await api.post('/emergencies/sos', data);
  return res.data;
}

export async function notifyNextSignal(emergencyId, junction_name) {
  const res = await api.post(
    `/emergencies/${emergencyId}/notify-signal`,
    { junction_name }
  );
  return res.data;
}

export async function completeEmergency(id) {
  const res = await api.put(`/emergencies/${id}/complete`);
  return res.data;
}

export async function getEmergency(id) {
  const res = await api.get(`/emergencies/${id}`);
  return res.data;
}

export async function updateLocation(ambulanceId, data) {
  const res = await api.post(`/ambulances/${ambulanceId}/location`, data);
  return res.data;
}

export default api;