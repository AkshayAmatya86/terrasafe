import { NEPAL_DISTRICTS } from '../data/nepalDistricts';
import {
  AlertLevel,
  AlertLogEntry,
  DataMode,
  DistrictRisk,
  GaugeStationSeed,
  ManualOverrides,
  StationTelemetry,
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
  // Stage scales roughly as Q^0.42 in wide Himalayan gravel-bed rivers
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
  windKph: number;
  humidityPct: number;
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

/** Combines live/fallback readings with manual simulation overrides and computes risk, trend, and lead time. */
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
    let currentLevelM = raw.levelM;
    let dischargeM3s = raw.dischargeM3s;
    let trend = [...raw.trend];

    if (mode === 'manual') {
      // Storm cell spatial weight: targeted province gets 100%, neighboring provinces get gradual spillover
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

      // Combine direct river offset with hydrologic rainfall response scaled to river danger headroom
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

      // Smoothly ramp the sparkline into the simulated current level
      const delta = currentLevelM - raw.levelM;
      trend = raw.trend.map((val, idx) => {
        const w = Math.pow(idx / Math.max(1, raw.trend.length - 1), 1.6);
        return Number(Math.max(0.2, val + delta * w).toFixed(2));
      });
    }

    const levelRatio = Number((currentLevelM / Math.max(0.5, seed.dangerLevelM)).toFixed(3));
    const status = evaluateAlertLevel(currentLevelM, seed.dangerLevelM, thresholds);

    // Rate of rise over the latest 3 intervals (m/hr)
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
      windKph,
      humidityPct,
      levelRatio,
      status,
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

/** Projects station hydrology & storm-cell rainfall risk onto all 77 real Nepali districts. */
export function computeDistrictRisks(
  stations: StationTelemetry[],
  thresholds: ThresholdConfig = DEFAULT_THRESHOLDS,
): Record<string, DistrictRisk> {
  const out: Record<string, DistrictRisk> = {};

  for (const dist of NEPAL_DISTRICTS) {
    // Prefer station in exact same district, else nearest geographically within Nepal
    let nearest = stations[0];
    let bestDist = Infinity;

    for (const st of stations) {
      const d = Math.hypot(dist.lat - st.lat, (dist.lon - st.lon) * 0.88);
      // Slight basin affinity bonus so stations govern their own watershed cleanly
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

    // Exact district housing a Danger/Warning station inherits at least that station's severity
    if (nearest.districtId === dist.id && SEVERITY_RANK[nearest.status] > SEVERITY_RANK[status]) {
      status = nearest.status;
    }

    out[dist.id] = {
      districtId: dist.id,
      districtName: dist.name,
      provinceId: dist.provinceId,
      provinceName: dist.provinceName,
      basin: dist.basin,
      status,
      riskScore: Math.min(100, Math.round(localRatioPct)),
      estRainfallMmHr,
      nearestStationId: nearest.id,
      nearestStationName: nearest.name,
    };
  }

  return out;
}

/**
 * Generates deduplicated alert log entries when stations enter Watch/Warning/Danger
 * or escalate severity, respecting per-station cooldown so sliders never spam logs.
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

  for (const st of stations) {
    const prev = previousSeverity[st.id] ?? 'normal';
    const curr = st.status;
    const prevRank = SEVERITY_RANK[prev];
    const currRank = SEVERITY_RANK[curr];

    nextSeverity[st.id] = curr;

    if (curr === 'normal') continue;

    const lastMs = lastAlertTimestampMs[st.id] ?? 0;
    const escalated = currRank > prevRank;
    const cooldownElapsed = nowMs - lastMs >= cooldownMs;

    if (escalated || (currRank >= 2 && cooldownElapsed && prev === 'normal')) {
      const label =
        curr === 'danger' ? 'DANGER' : curr === 'warning' ? 'WARNING' : 'WATCH';
      const msg =
        curr === 'danger'
          ? `Water level ${st.currentLevelM.toFixed(2)} m exceeded danger mark (${st.dangerLevelM.toFixed(2)} m). Evacuate ${st.downstreamTarget}.`
          : curr === 'warning'
            ? `Water level ${st.currentLevelM.toFixed(2)} m crossed warning threshold. Downstream alert for ${st.downstreamTarget}.`
            : `Elevated river flow (${st.currentLevelM.toFixed(2)} m) detected on ${st.river}. Monitor rainfall trend.`;

      newAlerts.push({
        id: `${st.id}-${curr}-${nowMs}`,
        stationId: st.id,
        stationName: st.name,
        basin: st.basin,
        districtName: st.districtName,
        provinceName: st.provinceName,
        severity: curr,
        message: `${label}: ${msg}`,
        waterLevelM: st.currentLevelM,
        dangerLevelM: st.dangerLevelM,
        timestampIso: new Date(nowMs).toISOString(),
        sourceMode,
        acknowledged: false,
        dismissed: false,
      });
      nextTimestamps[st.id] = nowMs;
    }
  }

  return { newAlerts, nextSeverity, nextTimestamps };
}
