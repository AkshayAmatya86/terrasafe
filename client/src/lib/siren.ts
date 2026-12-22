/**
 * Zero-dependency Web Audio API dual-tone emergency civil-defense siren synthesizer,
 * plus browser OS Notification and Document Picture-in-Picture always-on-top safe point helper.
 */

let audioCtx: AudioContext | null = null;
let oscA: OscillatorNode | null = null;
let oscB: OscillatorNode | null = null;
let masterGain: GainNode | null = null;
let sweepTimer: number | null = null;
let active = false;

function ensureAudioContext(): AudioContext | null {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio on the user's first pointer or key interaction so automatic
 * heavy-rainfall sirens can sound immediately without autoplay silence.
 */
export function unlockSirenAudio(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore unlock race
  }
}

export function isSirenActive(): boolean {
  return active;
}

export function startEmergencySiren(): boolean {
  if (active) {
    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return true;
  }
  const ctx = ensureAudioContext();
  if (!ctx) return false;

  try {
    oscA = ctx.createOscillator();
    oscB = ctx.createOscillator();
    masterGain = ctx.createGain();

    // Dual-layer civil-defense emergency wail (sawtooth body + detuned triangle harmonic)
    oscA.type = 'sawtooth';
    oscB.type = 'triangle';
    const now = ctx.currentTime;
    oscA.frequency.setValueAtTime(580, now);
    oscB.frequency.setValueAtTime(1162, now);

    const mixA = ctx.createGain();
    const mixB = ctx.createGain();
    mixA.gain.setValueAtTime(0.65, now);
    mixB.gain.setValueAtTime(0.35, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(2.2, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.ratio.setValueAtTime(4, now);

    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.exponentialRampToValueAtTime(0.34, now + 0.08);

    oscA.connect(mixA);
    oscB.connect(mixB);
    mixA.connect(filter);
    mixB.connect(filter);
    filter.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    oscA.start(now);
    oscB.start(now);

    let rising = true;
    // Schedule first sweep right away so user hears the wail immediately
    oscA.frequency.linearRampToValueAtTime(1080, now + 0.56);
    oscB.frequency.linearRampToValueAtTime(1620, now + 0.56);

    sweepTimer = window.setInterval(() => {
      if (!audioCtx || !oscA || !oscB) return;
      rising = !rising;
      const t = audioCtx.currentTime;
      const targetA = rising ? 1080 : 580;
      const targetB = rising ? 1620 : 870;
      oscA.frequency.cancelScheduledValues(t);
      oscB.frequency.cancelScheduledValues(t);
      oscA.frequency.linearRampToValueAtTime(targetA, t + 0.56);
      oscB.frequency.linearRampToValueAtTime(targetB, t + 0.56);
    }, 600);

    active = true;
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([450, 160, 450, 160, 650]);
      } catch {
        // Ignore blocked vibration
      }
    }
    return true;
  } catch {
    active = false;
    return false;
  }
}

export function stopEmergencySiren(): void {
  active = false;
  if (sweepTimer !== null) {
    window.clearInterval(sweepTimer);
    sweepTimer = null;
  }
  const prevA = oscA;
  const prevB = oscB;
  const prevGain = masterGain;
  oscA = null;
  oscB = null;
  masterGain = null;

  try {
    if (prevGain && audioCtx) {
      prevGain.gain.cancelScheduledValues(audioCtx.currentTime);
      prevGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.04);
    }
    window.setTimeout(() => {
      try {
        prevA?.stop();
        prevA?.disconnect();
        prevB?.stop();
        prevB?.disconnect();
        prevGain?.disconnect();
      } catch {
        // Ignore teardown races
      }
    }, 100);
  } catch {
    // Ignore teardown errors
  }
}

export function canUseNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestAlertNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!canUseNotifications()) return 'unsupported';
  try {
    if (Notification.permission === 'granted') return 'granted';
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function sendOsSafePointNotification(title: string, body: string): boolean {
  if (!canUseNotifications() || Notification.permission !== 'granted') return false;
  try {
    const n = new Notification(title, {
      body,
      requireInteraction: true,
      tag: 'terrasafe-emergency',
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export interface FloatingSafePointData {
  shelterName: string;
  coords: string;
  elevationM: number;
  distanceKm: number;
  etaMinutes: number;
  bearing: string;
  hazardTitle: string;
  nextStep: string;
}

/**
 * Opens an OS-level Always-on-Top Document Picture-in-Picture floating Safe Point card
 * (supported in Chromium browsers) so the safe point floats over other apps and tabs.
 * Returns true if PiP window opened, false if unsupported/blocked.
 */
export async function openFloatingSafePointWindow(data: FloatingSafePointData): Promise<boolean> {
  const win = window as unknown as {
    documentPictureInPicture?: {
      requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
    };
  };
  if (!win.documentPictureInPicture) return false;

  try {
    const pipWin = await win.documentPictureInPicture.requestWindow({
      width: 340,
      height: 220,
    });
    const doc = pipWin.document;
    doc.title = 'Terrasafe — Safe Point';
    doc.body.style.margin = '0';
    doc.body.style.padding = '16px';
    doc.body.style.background = '#0b1018';
    doc.body.style.color = '#f8fafc';
    doc.body.style.fontFamily = 'system-ui, -apple-system, sans-serif';

    const container = doc.createElement('div');
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '8px';

    const header = doc.createElement('div');
    header.textContent = `EMERGENCY: ${data.hazardTitle.toUpperCase()}`;
    header.style.fontSize = '11px';
    header.style.fontWeight = '700';
    header.style.color = '#f87171';
    header.style.letterSpacing = '0.04em';

    const title = doc.createElement('div');
    title.textContent = data.shelterName;
    title.style.fontSize = '20px';
    title.style.fontWeight = '700';
    title.style.color = '#34d399';

    const coords = doc.createElement('div');
    coords.textContent = `${data.coords} · ${data.elevationM} m`;
    coords.style.fontSize = '13px';
    coords.style.fontFamily = 'ui-monospace, monospace';
    coords.style.color = '#e2e8f0';

    const stats = doc.createElement('div');
    stats.textContent = `${data.bearing} · ${data.distanceKm} km · ${data.etaMinutes} min walk`;
    stats.style.fontSize = '14px';
    stats.style.fontWeight = '600';
    stats.style.color = '#fbbf24';

    const step = doc.createElement('div');
    step.textContent = data.nextStep;
    step.style.fontSize = '12px';
    step.style.color = '#cbd5e1';
    step.style.borderTop = '1px solid rgba(255,255,255,0.12)';
    step.style.paddingTop = '8px';

    container.append(header, title, coords, stats, step);
    doc.body.appendChild(container);
    return true;
  } catch {
    return false;
  }
}
