import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { login, errorMessage } from '../services/api';
import { notify } from '../utils/notify';

const COLORS = {
  bg: '#06090F',
  card: '#0D1220',
  red: '#FF3B3B',
  blue: '#1A8FFF',
  green: '#00E096',
  amber: '#F5A623',
  purple: '#8B5CF6',
  muted: '#4A5568',
  text: '#E8EDF5',
};

export default function LoginScreen() {
  const [badgeId, setBadgeId] = useState('PC-RAVI');
  const [password, setPassword] = useState('test1234');
  const [loading, setLoading] = useState(false);
  const { saveSession } = useAuth();

  const handleLogin = async () => {
    if (!badgeId.trim() || !password) {
      notify('Validation Error', 'Officer badge ID and password are required.');
      return;
    }

    setLoading(true);
    try {
      const response = await login(badgeId.trim().toUpperCase(), password);
      if (response?.success) {
        const { user, accessToken, refreshToken } = response.data;

        // Rejects non-police accounts
        if (user.role !== 'police') {
          notify(
            'Authorization Failed',
            `Access restricted. Badge ${user.badge_id} has role '${user.role}'. Only verified traffic police officers may sign in to this terminal.`
          );
          return;
        }

        await saveSession(user, accessToken, refreshToken);
      } else {
        notify('Authentication Failed', response?.message || 'Invalid credentials');
      }
    } catch (err) {
      notify('Login Error', errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <View style={styles.card}>
        <View style={styles.badgeIconBox}>
          <Text style={styles.badgeIcon}>🛡️</Text>
        </View>

        <Text style={styles.title}>TRAFFIC POLICE DISPATCH</Text>
        <Text style={styles.subtitle}>
          Emergency Ambulance Signal Corridor Preemption System
        </Text>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>POLICE BADGE ID</Text>
          <TextInput
            style={styles.input}
            value={badgeId}
            onChangeText={setBadgeId}
            placeholder="e.g. PC-RAVI"
            placeholderTextColor={COLORS.muted}
            autoCapitalize="characters"
            autoCorrect={false}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>DEPARTMENT PASSWORD</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            placeholderTextColor={COLORS.muted}
            secureTextEntry
          />
        </View>

        <TouchableOpacity
          style={[styles.button, loading && styles.buttonDisabled]}
          onPress={handleLogin}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>SIGN IN TO DUTY</Text>
          )}
        </TouchableOpacity>

        <View style={styles.footerNote}>
          <Text style={styles.footerText}>
            Demo Police Terminal: <Text style={styles.highlight}>PC-RAVI</Text> /{' '}
            <Text style={styles.highlight}>test1234</Text>
          </Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 28,
    borderWidth: 1,
    borderColor: '#18243C',
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)' }
      : {}),
  },
  badgeIconBox: {
    alignSelf: 'center',
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(26, 143, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(26, 143, 255, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  badgeIcon: {
    fontSize: 30,
  },
  title: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: 1.1,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 24,
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    color: '#8EAFDC',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 6,
    letterSpacing: 0.8,
  },
  input: {
    backgroundColor: '#070C16',
    borderWidth: 1,
    borderColor: '#1B2944',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: COLORS.text,
    fontSize: 15,
  },
  button: {
    backgroundColor: COLORS.blue,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 4px 14px rgba(26, 143, 255, 0.35)' }
      : {}),
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1,
  },
  footerNote: {
    marginTop: 20,
    alignItems: 'center',
  },
  footerText: {
    color: COLORS.muted,
    fontSize: 12,
  },
  highlight: {
    color: COLORS.blue,
    fontWeight: '700',
  },
});
