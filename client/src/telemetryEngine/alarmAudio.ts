/**
 * Web Audio alert chime & flood alarm tone engine with safe autoplay unlock and mute control.
 */

let audioCtx: AudioContext | null = null;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {
      // Autoplay blocked until first user gesture
    });
  }
  return audioCtx;
}

export function unlockAlarmAudio(): void {
  ensureContext();
}

/**
 * Plays a short, crisp non-harsh tone for Watch/Warning or a double urgent tone for Danger.
 */
export function playAlarmTone(severity: 'watch' | 'warning' | 'danger'): void {
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running') return;

  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, now);
  master.connect(ctx.destination);

  const playBeep = (freq: number, start: number, dur: number, peak: number, type: OscillatorType) => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    env.gain.setValueAtTime(0.001, start);
    env.gain.exponentialRampToValueAtTime(peak, start + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(env);
    env.connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  master.gain.setValueAtTime(1, now);
  if (severity === 'danger') {
    playBeep(880, now, 0.22, 0.14, 'triangle');
    playBeep(660, now + 0.24, 0.22, 0.14, 'triangle');
    playBeep(880, now + 0.50, 0.26, 0.15, 'triangle');
  } else if (severity === 'warning') {
    playBeep(640, now, 0.18, 0.1, 'sine');
    playBeep(820, now + 0.20, 0.20, 0.1, 'sine');
  } else {
    playBeep(520, now, 0.14, 0.06, 'sine');
  }
}

let swRegistration: ServiceWorkerRegistration | null = null;

export async function registerAlertServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (swRegistration) return swRegistration;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    return swRegistration;
  } catch {
    return null;
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  void registerAlertServiceWorker();
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendBrowserAlertNotification(title: string, body: string, tag = 'nepal-hydro-command'): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    if (swRegistration && 'showNotification' in swRegistration) {
      void swRegistration.showNotification(title, {
        body,
        tag,
        requireInteraction: true,
        data: { url: '/' },
      });
      return true;
    }
    new Notification(title, {
      body,
      tag,
      requireInteraction: false,
    });
    return true;
  } catch {
    return false;
  }
}
