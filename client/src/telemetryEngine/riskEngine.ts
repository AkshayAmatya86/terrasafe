import { NEPAL_DISTRICTS } from '../data/nepalDistricts';
import {
  AlertLevel,
  AlertLogEntry,
  DataMode,
  DistrictRisk,
  GaugeStationSeed,
  HazardKind,
  ManualOverrides,
  StationTelemetry,
  StayIndoorsAdvisory,
  ThresholdConfig,
} from './types';

export const DEFAULT_THRESHOLDS: ThresholdConfig = {
  watchPct: 72,
  warningPct: 86,
  dangerPct: 100,
};

export const DEFAULT_MANUAL_OVERRIDES: ManualOverrides = {
  stormProvinceId: 'all',
  rainfallMmHr: 12,
  temperatureC: 24,
  windKph: 14,
  waterLevelOffsetM: 0,
  dischargeOffsetM3s: 0,
};

export const SEVERITY_RANK: Record<AlertLevel, number> = {
  normal: 0,
  watch: 1,
  warning: 2,
  danger: 3,
};

/** Evaluates a station's alert severity against configurable Watch / Warning / Danger % thresholds. */
export function evaluateAlertLevel(
  currentLevelM: number,
  dangerLevelM: number,
  thresholds: ThresholdConfig = DEFAULT_THRESHOLDS,
): AlertLevel {
  if (dangerLevelM <= 0) return 'normal';
  const pct = (currentLevelM / dangerLevelM) * 100;
  if (pct >= thresholds.dangerPct) return 'danger';
  if (pct >= thresholds.warningPct) return 'warning';
  if (pct >= thresholds.watchPct) return 'watch';
  return 'normal';
}

/**
 * Evaluates landslide susceptibility from rainfall intensity, Himalayan elevation/slope proxy,
 * humidity saturation, and river discharge stress.
 */
export function evaluateLandslideRisk(
  rainfallMmHr: number,
  elevationM: number,
  humidityPct: number,
  levelRatio: number,
): { level: AlertLevel; score: number } {
  const rainFactor = Math.min(1, Math.max(0, rainfallMmHr) / 70);
  // Hill & mountain zones (350m - 2200m) face higher steep-slope slip risk than flat Terai plains
  const slopeFactor =
    elevationM >= 400 ? 1.0 : elevationM >= 220 ? 0.68 : 0.25;
  const satFactor = Math.min(1, Math.max(0, (humidityPct - 55) / 45));
  const toeErosion = Math.min(1, Math.max(0, (levelRatio - 0.65) / 0.55));

  const score = Math.round(
    Math.min(100, (rainFactor * 60 + satFactor * 16 + toeErosion * 14 + (rainFactor > 0.3 ? slopeFactor * 18 : 0)) * (0.45 + 0.55 * slopeFactor)),
  );
  const level: AlertLevel =
    score >= 76 ? 'danger' : score >= 56 ? 'warning' : score >= 36 ? 'watch' : 'normal';
  return { level, score };
}

/**
 * Evaluates cyclone / severe windstorm risk (including Bay of Bengal cyclonic inflows reaching Nepal)
 * using sustained wind speed, atmospheric pressure drop, and intense rainbands.
 */
export function evaluateCycloneRisk(
  windKph: number,
  pressureHpa: number = 1010,
  rainfallMmHr: number = 0,
): { level: AlertLevel; score: number } {
  const windFactor = Math.min(1, Math.max(0, windKph - 12) / 88);
  const pressureDrop = Math.min(1, Math.max(0, 1008 - pressureHpa) / 28);
  const rainband = Math.min(1, Math.max(0, rainfallMmHr - 15) / 75);

  const score = Math.round(
    Math.min(100, windFactor * 68 + pressureDrop * 22 + rainband * 18),
  );
  const level: AlertLevel =
    score >= 75 || windKph >= 88
      ? 'danger'
      : score >= 54 || windKph >= 62
        ? 'warning'
        : score >= 34 || windKph >= 42
          ? 'watch'
          : 'normal';
  return { level, score };
}

/**
 * Evaluates extreme cold health risk based on ambient temperature, apparent/wind-chill temp,
 * and wind speed. Warns residents before hypothermia/respiratory cold stress conditions hit.
 */
export function evaluateExtremeColdRisk(
  tempC: number,
  feelsLikeC: number = tempC,
  windKph: number = 0,
): { level: AlertLevel; score: number } {
  const effectiveTemp = Math.min(tempC, feelsLikeC) - (windKph >= 25 ? 1.5 : 0);
  const rawScore = Math.max(0, Math.min(100, Math.round(((12 - effectiveTemp) / 16) * 100)));
  if (effectiveTemp <= -2 || tempC <= 0) return { level: 'danger', score: Math.max(80, rawScore) };
  if (effectiveTemp <= 2 || tempC <= 4) return { level: 'warning', score: Math.max(58, rawScore) };
  if (effectiveTemp <= 6 || tempC <= 8) return { level: 'watch', score: Math.max(36, rawScore) };
  return { level: 'normal', score: rawScore };
}

/**
 * Computes rainy-season / severe-weather stay-indoors advisory so residents stay off
 * flooded roads, riverbanks, and unstable slopes during monsoon or approaching disasters.
 */
export function evaluateStayIndoorsAdvisory(
  stations: StationTelemetry[],
  currentRainMmHr: number,
  currentWindKph: number,
  nowDate: Date = new Date(),
): StayIndoorsAdvisory {
  const month = nowDate.getMonth(); // 5=June, 6=July, 7=Aug, 8=Sept
  const isRainySeason = month >= 5 && month <= 8;

  const hasDanger = stations.some(
    (s) =>
      s.status === 'danger' ||
      s.landslideRisk === 'danger' ||
      s.cycloneRisk === 'danger' ||
      s.coldRisk === 'danger',
  );
  const hasWarning = stations.some(
    (s) =>
      s.status === 'warning' ||
      s.landslideRisk === 'warning' ||
      s.cycloneRisk === 'warning' ||
      s.coldRisk === 'warning',
  );
  const hasWatch = stations.some(
    (s) =>
      s.status === 'watch' ||
      s.landslideRisk === 'watch' ||
      s.cycloneRisk === 'watch' ||
      s.coldRisk === 'watch',
  );
  const hasExtremeCold = stations.some((s) => s.coldRisk === 'danger' || s.coldRisk === 'warning');

  if (hasDanger || currentRainMmHr >= 35 || currentWindKph >= 85) {
    return {
      active: true,
      isRainySeason,
      level: 'danger',
      headline: hasExtremeCold
        ? 'Do Not Go Out — Severe Weather & Extreme Cold Danger'
        : 'Do Not Go Out — Stay Indoors & Prepare Evacuation',
      guidance: hasExtremeCold
        ? 'Dangerous cold, flood, landslide, or cyclone conditions detected. Stay indoors in warm shelter and avoid exposed hills, rivers, and unheated outdoor travel.'
        : 'Severe flood, landslide, or cyclone conditions detected. Stay away from rivers, steep slopes, and power lines. Follow your nearest safe-point route immediately if advised.',
    };
  }
  if (hasWarning || currentRainMmHr >= 15 || currentWindKph >= 60) {
    return {
      active: true,
      isRainySeason,
      level: 'warning',
      headline: hasExtremeCold
        ? 'Stay Indoors — Extreme Cold & Hazard Warning'
        : 'Stay Indoors — Heavy Rain & Hazard Warning',
      guidance: hasExtremeCold
        ? 'Cold exposure and weather hazards are elevated. Dress in warm layers, keep elders and children indoors, and avoid steep or wet roads.'
        : 'Avoid unnecessary travel, low-lying bridges, and hillside roads. Keep emergency kit ready and check the nearest elevated safe point.',
    };
  }
  if (isRainySeason || hasWatch || currentRainMmHr >= 4) {
    return {
      active: true,
      isRainySeason,
      level: 'watch',
      headline: isRainySeason
        ? 'Rainy Season Advisory — Limit Going Out'
        : 'Active Weather Advisory — Limit Outdoor Exposure',
      guidance: isRainySeason
        ? 'Active monsoon season: avoid riverbanks and steep mountain highways during rainfall. Enable push notifications for approaching hazards.'
        : 'Active rainfall or cold watch detected: stay indoors if travel is not essential and monitor nearby hazard updates.',
    };
  }

  return {
    active: false,
    isRainySeason: false,
    level: 'normal',
    headline: 'Conditions Clear for Normal Travel',
    guidance: 'Push notifications are watching for approaching floods, landslides, cyclones, and extreme cold.',
  };
}

/** Deterministic pseudo-noise helper so live mock streams look organic without random jumps on re-render. */
function waveNoise(seed: string, phase: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const s = ((h >>> 0) % 1000) / 1000;
  return Math.sin(phase + s * Math.PI * 2) * 0.5 + Math.cos(phase * 0.5 + s * 9.1) * 0.3;
}

/**
 * Estimates river stage (m) from live GloFAS discharge (m³/s) using a smooth Manning-style
 * power rating curve calibrated to each station's monsoon baseline and danger level.
 * Dry winter baseflow stays safely below Watch; extreme monsoon surge rises smoothly to Danger.
 */
export function estimateLevelFromDischarge(
  dischargeM3s: number,
  baselineDischargeM3s: number,
  baselineLevelM: number,
  dangerLevelM: number,
): number {
  const safeBaseQ = Math.max(10, baselineDischargeM3s);
  const safeQ = Math.max(0.1, dischargeM3s);
  const ratio = safeQ / safeBaseQ;
  const scaled = baselineLevelM * Math.pow(Math.max(0.08, ratio), 0.42);
  return Number(Math.max(0.25, Math.min(dangerLevelM * 1.45, scaled)).toFixed(2));
}

/** Raw baseline stream snapshot for a station (used by live GloFAS / Open-Meteo or fallback adapter). */
export interface RawRiverReading {
  stationId: string;
  levelM: number;
  dischargeM3s: number;
  rainfallMmHr: number;
  temperatureC: number;
  feelsLikeC?: number;
  precipProbPct?: number;
  windKph: number;
  humidityPct: number;
  pressureHpa?: number;
  trend: number[];
  dischargeTrend?: number[];
  isSimulated: boolean;
  health: 'online' | 'degraded' | 'simulated';
  updatedIso: string;
  riverSource?: 'glofas' | 'custom' | 'fallback';
  rainSource?: 'open-meteo' | 'fallback';
}

export function generateFallbackRiverReadings(
  seeds: GaugeStationSeed[],
  tickMs: number = Date.now(),
): Record<string, RawRiverReading> {
  const phase = tickMs / 90_000;
  const iso = new Date(tickMs).toISOString();
  const out: Record<string, RawRiverReading> = {};

  for (const s of seeds) {
    const n = waveNoise(s.id, phase);
    const levelJitter = n * 0.28;
    const levelM = Number(Math.max(0.4, s.baselineLevelM + levelJitter).toFixed(2));
    const dischargeM3s = Math.max(
      20,
      Math.round(s.baselineDischargeM3s * (1 + n * 0.14)),
    );
    const trend: number[] = [];
    for (let i = 11; i >= 0; i--) {
      const tn = waveNoise(s.id, phase - i * 0.42);
      trend.push(Number(Math.max(0.3, s.baselineLevelM + tn * 0.32).toFixed(2)));
    }
    trend[11] = levelM;

    out[s.id] = {
      stationId: s.id,
      levelM,
      dischargeM3s,
      rainfallMmHr: Number(Math.max(0, s.baseRainMmHr + n * 2.2).toFixed(1)),
      temperatureC: Number((s.baseTempC + waveNoise(s.id + 't', phase * 0.4) * 1.6).toFixed(1)),
      windKph: Math.max(2, Math.round(s.baseWindKph + n * 4)),
      humidityPct: Math.min(99, Math.max(32, Math.round(s.baseHumidityPct + n * 6))),
      pressureHpa: Math.round(1010 + n * 3),
      trend,
      isSimulated: true,
      health: 'simulated',
      updatedIso: iso,
      riverSource: 'fallback',
      rainSource: 'fallback',
    };
  }
  return out;
}

function pickDominantHazard(
  flood: AlertLevel,
  landslide: AlertLevel,
  cyclone: AlertLevel,
  cold: AlertLevel = 'normal',
): HazardKind {
  const f = SEVERITY_RANK[flood];
  const l = SEVERITY_RANK[landslide];
  const c = SEVERITY_RANK[cyclone];
  const k = SEVERITY_RANK[cold];
  if (c > f && c >= l && c >= k) return 'cyclone';
  if (l > f && l >= k && l > c) return 'landslide';
  if (k > f && k > l && k > c) return 'cold';
  return 'flood';
}

/** Combines live/fallback readings with manual simulation overrides and computes flood, landslide, cyclone risk, trend, and lead time. */
export function computeStationsTelemetry(
  seeds: GaugeStationSeed[],
  rawReadings: Record<string, RawRiverReading>,
  mode: DataMode,
  overrides: ManualOverrides,
  thresholds: ThresholdConfig,
): StationTelemetry[] {
  return seeds.map((seed) => {
    const raw = rawReadings[seed.id] ?? generateFallbackRiverReadings([seed])[seed.id];

    let rainfallMmHr = raw.rainfallMmHr;
    let temperatureC = raw.temperatureC;
    let windKph = raw.windKph;
    let humidityPct = raw.humidityPct;
    let pressureHpa = raw.pressureHpa ?? 1010;
    let currentLevelM = raw.levelM;
    let dischargeM3s = raw.dischargeM3s;
    let trend = [...raw.trend];

    if (mode === 'manual') {
      const isTargeted =
        overrides.stormProvinceId === 'all' || overrides.stormProvinceId === seed.provinceId;
      const distFactor = isTargeted
        ? 1.0
        : Math.abs((overrides.stormProvinceId as number) - seed.provinceId) === 1
          ? 0.48
          : 0.18;

      const rainDelta = (overrides.rainfallMmHr - seed.baseRainMmHr) * distFactor;
      rainfallMmHr = Number(Math.max(0, raw.rainfallMmHr + rainDelta).toFixed(1));
      if (isTargeted) {
        temperatureC = Number(
          Math.max(-8, Math.min(46, overrides.temperatureC + (seed.elevationM > 600 ? -4 : 0))).toFixed(1),
        );
        windKph = Math.max(0, Math.round(overrides.windKph));
      } else {
        temperatureC = Number(
          (raw.temperatureC + (overrides.temperatureC - 24) * 0.3).toFixed(1),
        );
        windKph = Math.max(0, Math.round(raw.windKph + (overrides.windKph - 14) * 0.35));
      }

      humidityPct = Math.min(99, Math.max(25, Math.round(52 + rainfallMmHr * 0.65)));
      // Cyclonic pressure drop correlates with high wind speeds in manual simulation
      pressureHpa = Math.max(965, Math.round(1012 - Math.max(0, windKph - 18) * 0.42));

      const rainRiseM = Math.max(0, rainfallMmHr - 10) * 0.024 * (seed.dangerLevelM / 6.5);
      const effectiveOffsetM = overrides.waterLevelOffsetM * (isTargeted ? 1.0 : 0.35);
      currentLevelM = Number(
        Math.max(0.25, raw.levelM + effectiveOffsetM + rainRiseM).toFixed(2),
      );

      const qScale = Math.max(0.2, seed.baselineDischargeM3s / 1000);
      const rainQ = Math.max(0, rainfallMmHr - 10) * 14 * qScale;
      dischargeM3s = Math.max(
        15,
        Math.round(raw.dischargeM3s + overrides.dischargeOffsetM3s * (isTargeted ? 1 : 0.3) + rainQ),
      );

      const delta = currentLevelM - raw.levelM;
      trend = raw.trend.map((val, idx) => {
        const w = Math.pow(idx / Math.max(1, raw.trend.length - 1), 1.6);
        return Number(Math.max(0.2, val + delta * w).toFixed(2));
      });
    }

    const feelsLikeC = raw.feelsLikeC ?? temperatureC;
    const levelRatio = Number((currentLevelM / Math.max(0.5, seed.dangerLevelM)).toFixed(3));
    const status = evaluateAlertLevel(currentLevelM, seed.dangerLevelM, thresholds);
    const landslide = evaluateLandslideRisk(rainfallMmHr, seed.elevationM, humidityPct, levelRatio);
    const cyclone = evaluateCycloneRisk(windKph, pressureHpa, rainfallMmHr);
    const cold = evaluateExtremeColdRisk(temperatureC, feelsLikeC, windKph);
    const dominantHazard = pickDominantHazard(status, landslide.level, cyclone.level, cold.level);

    const prev = trend.length >= 4 ? trend[trend.length - 4] : trend[0];
    const rateMPerHr = Number(((currentLevelM - prev) / 3).toFixed(2));

    let leadTimeMinutes: number | null = null;
    if (status === 'danger') {
      leadTimeMinutes = 0;
    } else if (rateMPerHr > 0.04) {
      const targetDangerM = seed.dangerLevelM * (thresholds.dangerPct / 100);
      const hrs = (targetDangerM - currentLevelM) / rateMPerHr;
      if (hrs > 0 && hrs <= 24) {
        leadTimeMinutes = Math.max(5, Math.round(hrs * 60));
      }
    } else if (status === 'warning') {
      leadTimeMinutes = Math.round(seed.downstreamLeadHours * 60);
    }

    return {
      ...seed,
      currentLevelM,
      dischargeM3s,
      rainfallMmHr,
      temperatureC,
      feelsLikeC,
      precipProbPct: raw.precipProbPct,
      windKph,
      humidityPct,
      pressureHpa,
      levelRatio,
      status,
      landslideRisk: landslide.level,
      landslideScore: landslide.score,
      cycloneRisk: cyclone.level,
      cycloneScore: cyclone.score,
      coldRisk: cold.level,
      coldScore: cold.score,
      dominantHazard,
      trend,
      dischargeTrend: raw.dischargeTrend,
      rateMPerHr,
      leadTimeMinutes,
      lastUpdatedIso: raw.updatedIso,
      stationHealth: mode === 'manual' ? 'simulated' : raw.health,
      isSimulated: mode === 'manual' || raw.isSimulated,
      riverSource: mode === 'manual' ? 'manual' : raw.riverSource ?? 'fallback',
      rainSource: mode === 'manual' ? 'manual' : raw.rainSource ?? 'fallback',
    };
  });
}

/** Projects station hydrology, landslide, cyclone & storm-cell risk onto all 77 real Nepali districts. */
export function computeDistrictRisks(
  stations: StationTelemetry[],
  thresholds: ThresholdConfig = DEFAULT_THRESHOLDS,
): Record<string, DistrictRisk> {
  const out: Record<string, DistrictRisk> = {};

  for (const dist of NEPAL_DISTRICTS) {
    let nearest = stations[0];
    let bestDist = Infinity;

    for (const st of stations) {
      const d = Math.hypot(dist.lat - st.lat, (dist.lon - st.lon) * 0.88);
      const basinPenalty = st.basin === dist.basin ? 0 : 0.35;
      const eff = d + basinPenalty;
      if (eff < bestDist) {
        bestDist = eff;
        nearest = st;
      }
    }

    const distanceFade = Math.max(0.55, 1 - bestDist * 0.14);
    const localRatioPct = Math.min(130, nearest.levelRatio * 100 * distanceFade + (nearest.districtId === dist.id ? 8 : 0));
    const estRainfallMmHr = Number(Math.max(0, nearest.rainfallMmHr * (nearest.districtId === dist.id ? 1 : 0.82)).toFixed(1));

    let status: AlertLevel = 'normal';
    if (localRatioPct >= thresholds.dangerPct) status = 'danger';
    else if (localRatioPct >= thresholds.warningPct) status = 'warning';
    else if (localRatioPct >= thresholds.watchPct) status = 'watch';

    if (nearest.districtId === dist.id && SEVERITY_RANK[nearest.status] > SEVERITY_RANK[status]) {
      status = nearest.status;
    }

    const landslideStatus = nearest.landslideRisk;
    const cycloneStatus = nearest.cycloneRisk;
    const coldStatus = nearest.coldRisk;
    const dominantHazard = pickDominantHazard(status, landslideStatus, cycloneStatus, coldStatus);

    out[dist.id] = {
      districtId: dist.id,
      districtName: dist.name,
      provinceId: dist.provinceId,
      provinceName: dist.provinceName,
      basin: dist.basin,
      status,
      landslideStatus,
      cycloneStatus,
      coldStatus,
      dominantHazard,
      riskScore: Math.min(100, Math.round(Math.max(localRatioPct, nearest.landslideScore, nearest.cycloneScore, nearest.coldScore))),
      estRainfallMmHr,
      nearestStationId: nearest.id,
      nearestStationName: nearest.name,
    };
  }

  return out;
}

/**
 * Generates deduplicated alert log entries when stations enter Watch/Warning/Danger
 * for floods, landslides, or cyclones, respecting per-station-hazard cooldown so sliders never spam logs.
 */
export function evaluateAlertTransitions(
  stations: StationTelemetry[],
  previousSeverity: Record<string, AlertLevel>,
  lastAlertTimestampMs: Record<string, number>,
  sourceMode: DataMode,
  nowMs: number = Date.now(),
  cooldownMs: number = 45_000,
): {
  newAlerts: AlertLogEntry[];
  nextSeverity: Record<string, AlertLevel>;
  nextTimestamps: Record<string, number>;
} {
  const newAlerts: AlertLogEntry[] = [];
  const nextSeverity: Record<string, AlertLevel> = { ...previousSeverity };
  const nextTimestamps: Record<string, number> = { ...lastAlertTimestampMs };

  const checks: {
    keySuffix: string;
    kind: HazardKind;
    getLevel: (s: StationTelemetry) => AlertLevel;
    getMessage: (s: StationTelemetry, label: string) => string;
  }[] = [
    {
      keySuffix: '',
      kind: 'flood',
      getLevel: (s) => s.status,
      getMessage: (s, label) =>
        s.status === 'danger'
          ? `${label}: Water level ${s.currentLevelM.toFixed(2)} m exceeded danger mark (${s.dangerLevelM.toFixed(2)} m). Evacuate ${s.downstreamTarget}. Stay indoors away from rivers.`
          : s.status === 'warning'
            ? `${label}: Water level ${s.currentLevelM.toFixed(2)} m crossed warning threshold. Downstream alert for ${s.downstreamTarget}.`
            : `${label}: Elevated river flow (${s.currentLevelM.toFixed(2)} m) detected on ${s.river}. Monitor rainfall trend.`,
    },
    {
      keySuffix: ':landslide',
      kind: 'landslide',
      getLevel: (s) => s.landslideRisk,
      getMessage: (s, label) =>
        `${label} (Landslide): Heavy rain (${s.rainfallMmHr.toFixed(1)} mm/h) saturating slopes near ${s.districtName} (risk ${s.landslideScore}%). Do not travel on hill roads — move to open safe ground.`,
    },
    {
      keySuffix: ':cyclone',
      kind: 'cyclone',
      getLevel: (s) => s.cycloneRisk,
      getMessage: (s, label) =>
        `${label} (Cyclone/Storm): High winds (${s.windKph} km/h, ${s.pressureHpa ?? 1010} hPa) affecting ${s.districtName} (risk ${s.cycloneScore}%). Stay indoors away from trees & roofs.`,
    },
    {
      keySuffix: ':cold',
      kind: 'cold',
      getLevel: (s) => s.coldRisk,
      getMessage: (s, label) =>
        `${label} (Extreme Cold): ${s.temperatureC.toFixed(1)}°C (feels ${(s.feelsLikeC ?? s.temperatureC).toFixed(1)}°C) in ${s.districtName}. Health hazard — stay indoors in warm shelter.`,
    },
  ];

  for (const st of stations) {
    for (const check of checks) {
      const stateKey = `${st.id}${check.keySuffix}`;
      const prev = previousSeverity[stateKey] ?? 'normal';
      const curr = check.getLevel(st);
      const prevRank = SEVERITY_RANK[prev];
      const currRank = SEVERITY_RANK[curr];

      nextSeverity[stateKey] = curr;
      if (curr === 'normal') continue;

      const lastMs = lastAlertTimestampMs[stateKey] ?? 0;
      const escalated = currRank > prevRank;
      const cooldownElapsed = nowMs - lastMs >= cooldownMs;

      if (escalated || (currRank >= 2 && cooldownElapsed && prev === 'normal')) {
        const label =
          curr === 'danger' ? 'DANGER' : curr === 'warning' ? 'WARNING' : 'WATCH';
        newAlerts.push({
          id: `${stateKey}-${curr}-${nowMs}`,
          stationId: st.id,
          stationName: st.name,
          basin: st.basin,
          districtName: st.districtName,
          provinceName: st.provinceName,
          severity: curr,
          hazardKind: check.kind,
          message: check.getMessage(st, label),
          waterLevelM: st.currentLevelM,
          dangerLevelM: st.dangerLevelM,
          stayIndoors: currRank >= 2,
          timestampIso: new Date(nowMs).toISOString(),
          sourceMode,
          acknowledged: false,
          dismissed: false,
        });
        nextTimestamps[stateKey] = nowMs;
      }
    }
  }

  return { newAlerts, nextSeverity, nextTimestamps };
}
