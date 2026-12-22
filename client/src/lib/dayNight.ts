/**
 * Pure astronomical day-and-night cycle helper synced to the computer's local clock.
 * Computes smooth sky backdrops, map light/dark color grading, and atmospheric tints.
 */

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface DayNightState {
  hours: number; // 0..24 decimal local time
  timeLabel: string; // e.g. "14:35"
  phase: DayPhase;
  label: string; // "Dawn" | "Daylight" | "Sunset" | "Night"
  isNight: boolean;
  darkness: number; // 0 (bright noon) .. 1 (midnight)
  sunElevation: number; // -1..1
  skyBackground: string;
  mapFilter: string;
  tintGradient: string;
  showStars: boolean;
  starOpacity: number;
  uiSurfaceMode: 'light-map' | 'dark-map';
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const c = clamp01(t);
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, c));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, c));
  const bl = Math.round(lerp(a & 255, b & 255, c));
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

/** Returns decimal local hour [0..24) from the computer's clock. */
export function getLocalClockHours(date: Date = new Date()): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/** Formats decimal hour [0..24) as 24-hour "HH:MM" string. */
export function formatClockTime(hours: number): string {
  const wrapped = ((hours % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Evaluates smooth day/night lighting, phase label, and flat-map color grading
 * for any hour of the day [0..24).
 */
export function getDayNightState(rawHours: number): DayNightState {
  const hours = ((rawHours % 24) + 24) % 24;
  const sunElevation = Math.sin(((hours - 6.25) / 24) * Math.PI * 2);

  let phase: DayPhase = 'day';
  let label = 'Daylight';
  let darkness = 0;
  let skyBackground = '#dfe8f1';
  let mapFilter = 'brightness(1) saturate(1.04) contrast(1.02)';
  let tintGradient = 'linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0) 100%)';

  if (hours >= 5 && hours < 7.5) {
    // Dawn transition: night dark -> warm sunrise -> crisp daylight
    const t = (hours - 5) / 2.5;
    phase = 'dawn';
    label = 'Dawn';
    darkness = clamp01(1 - t);
    skyBackground = t < 0.5 ? mixHex('#0d1526', '#4a354d', t * 2) : mixHex('#4a354d', '#dbe6f2', (t - 0.5) * 2);
    const inv = Number(Math.max(0, (1 - t * 1.45) * 0.92).toFixed(2));
    const bright = (0.86 + t * 0.14).toFixed(2);
    const sepia = (Math.sin(t * Math.PI) * 0.28).toFixed(2);
    mapFilter =
      inv > 0.08
        ? `invert(${inv}) hue-rotate(185deg) brightness(${bright}) sepia(${sepia}) saturate(1.05)`
        : `brightness(${bright}) sepia(${sepia}) saturate(1.12) contrast(1.02)`;
    const warmAlpha = (Math.sin(t * Math.PI) * 0.22).toFixed(3);
    tintGradient = `radial-gradient(circle at 82% 24%, rgba(251, 146, 60, ${warmAlpha}), rgba(15, 23, 42, ${(darkness * 0.18).toFixed(3)}) 70%)`;
  } else if (hours >= 7.5 && hours < 17) {
    // Bright crisp daylight faithful to the attached road map
    phase = 'day';
    label = 'Daylight';
    darkness = 0;
    const noonBoost = Math.max(0, Math.sin(((hours - 7.5) / 9.5) * Math.PI));
    skyBackground = mixHex('#dbe6f2', '#e9f1f8', noonBoost);
    mapFilter = `brightness(${(0.98 + noonBoost * 0.03).toFixed(2)}) saturate(1.04) contrast(1.02)`;
    tintGradient = `radial-gradient(circle at ${Math.round(80 - ((hours - 7.5) / 9.5) * 60)}% 18%, rgba(255, 250, 235, 0.12), rgba(255,255,255,0) 60%)`;
  } else if (hours >= 17 && hours < 19.5) {
    // Sunset / dusk transition: crisp daylight -> golden hour -> dark night map
    const t = (hours - 17) / 2.5;
    phase = 'dusk';
    label = 'Sunset';
    darkness = clamp01(t);
    skyBackground = t < 0.5 ? mixHex('#dbe6f2', '#4c2c44', t * 2) : mixHex('#4c2c44', '#0b1220', (t - 0.5) * 2);
    const inv = Number(Math.max(0, ((t - 0.32) / 0.68) * 0.92).toFixed(2));
    const sepia = (Math.sin(t * Math.PI) * 0.34).toFixed(2);
    const bright = (0.98 - t * 0.14).toFixed(2);
    mapFilter =
      inv > 0.08
        ? `invert(${inv}) hue-rotate(185deg) brightness(${bright}) sepia(${sepia}) saturate(1.02)`
        : `brightness(${bright}) sepia(${sepia}) saturate(1.18) contrast(1.04)`;
    const warmAlpha = (Math.sin(t * Math.PI) * 0.28).toFixed(3);
    tintGradient = `radial-gradient(circle at 18% 28%, rgba(249, 115, 22, ${warmAlpha}), rgba(10, 16, 32, ${(darkness * 0.34).toFixed(3)}) 72%)`;
  } else {
    // Night: authentic dark-mode map with cool indigo night sky
    phase = 'night';
    label = 'Night';
    darkness = 1;
    skyBackground = '#090f1b';
    mapFilter = 'invert(0.92) hue-rotate(185deg) brightness(0.84) saturate(0.86) contrast(1.08)';
    tintGradient = 'radial-gradient(circle at 50% 18%, rgba(56, 189, 248, 0.08), rgba(4, 8, 20, 0.42) 76%)';
  }

  const showStars = darkness > 0.35;
  const starOpacity = showStars ? Number(clamp01((darkness - 0.35) / 0.55).toFixed(2)) : 0;

  return {
    hours,
    timeLabel: formatClockTime(hours),
    phase,
    label,
    isNight: darkness >= 0.55,
    darkness: Number(darkness.toFixed(2)),
    sunElevation: Number(sunElevation.toFixed(2)),
    skyBackground,
    mapFilter,
    tintGradient,
    showStars,
    starOpacity,
    uiSurfaceMode: darkness >= 0.5 ? 'dark-map' : 'light-map',
  };
}
