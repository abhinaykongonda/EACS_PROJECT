import { Platform, Vibration } from 'react-native';

let sharedAudioContext = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }

  return sharedAudioContext;
}

// Call this after the user interacts with the Police Dashboard.
export async function unlockAlertSound() {
  if (Platform.OS !== 'web') return true;

  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    return ctx.state === 'running';
  } catch (err) {
    console.warn('[Audio] Could not unlock alert sound:', err);
    return false;
  }
}

// Play the alert siren when a new police alert arrives.
export async function playAlertSiren() {
  if (Platform.OS !== 'web') {
    Vibration.vibrate([0, 250, 100, 250, 100, 250]);
    return;
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (ctx.state !== 'running') {
      console.warn(
        '[Audio] Sound is blocked. Click the Police Dashboard once to enable it.'
      );
      return;
    }

    const now = ctx.currentTime;
    const frequencies = [880, 660, 880];

    frequencies.forEach((frequency, index) => {
      const start = now + index * 0.22;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(frequency, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);

      oscillator.connect(gain);
      gain.connect(ctx.destination);

      oscillator.start(start);
      oscillator.stop(start + 0.20);
    });
  } catch (err) {
    console.warn('[Audio] Could not play alert siren:', err);
  }
}