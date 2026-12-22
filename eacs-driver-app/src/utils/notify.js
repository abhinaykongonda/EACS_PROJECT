import { Alert, Platform } from 'react-native';

export function notify(title, message) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title ? `${title}\n\n` : ''}${message || ''}`);
  } else {
    Alert.alert(title || 'Notice', message || '');
  }
}

export function confirmAction(title, message, onConfirm) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const ok = window.confirm(`${title ? `${title}\n\n` : ''}${message || ''}`);
    if (ok && typeof onConfirm === 'function') {
      onConfirm();
    }
  } else {
    Alert.alert(
      title || 'Confirm',
      message || '',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'OK', onPress: onConfirm },
      ],
      { cancelable: true }
    );
  }
}
