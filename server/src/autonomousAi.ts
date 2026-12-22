import {
  AiServiceError,
  runAiLiveSimulationBrief,
  type ActiveWeatherZoneInput,
  type AiForecast5to10MinResult,
} from './aiEngine.ts';
import type { AlertLevel, HazardPoint } from './safePoints.ts';

export interface ServerMonitoredZone extends ActiveWeatherZoneInput {
  isActiveHazard: boolean;
  isRaining: boolean;
  isColdHazard: boolean;
  isHighWind: boolean;
  activeReasons: string[];
  updatedAtIso: string;
}

export interface ServerAiLiveState {
  liveZones: ServerMonitoredZone[];
  activeZones: ServerMonitoredZone[];
  liveDisasters: HazardPoint[];
  aiForecast: AiForecast5to10MinResult | null;
  aiError: string | null;
  weatherSource: 'live' | 'fallback';
  floodSource: 'live' | 'fallback';
  updatedAtIso: string;
  nextAiRunIso: string;
}

interface MonitoringPoint {
  id: string;
  name: string;
  district: string;
  provinceName: string;
  lat: number;
  lon: number;
  elevationM: number;
  baselineDischargeM3s: number;
  baselineLevelM: number;
  dangerLevelM: number;
}

const SERVER_MONITOR_POINTS: MonitoringPoint[] = [
  { id: 'bagmati-khokana', name: 'Lalitpur / Khokana', district: 'Lalitpur', provinceName: 'Bagmati', lat: 27.66, lon: 85.32, elevationM: 1320, baselineDischargeM3s: 115, baselineLevelM: 2.2, dangerLevelM: 4.0 },
  { id: 'ktm-valley', name: 'Kathmandu Valley', district: 'Kathmandu', provinceName: 'Bagmati', lat: 27.71, lon: 85.32, elevationM: 1318, baselineDischargeM3s: 140, baselineLevelM: 2.4, dangerLevelM: 4.4 },
  { id: 'trishuli-betrawati', name: 'Trishuli / Rasuwa', district: 'Rasuwa', provinceName: 'Bagmati', lat: 27.98, lon: 85.19, elevationM: 642, baselineDischargeM3s: 340, baselineLevelM: 2.7, dangerLevelM: 5.0 },
  { id: 'sunkoshi-khurkot', name: 'Sunkoshi / Khurkot', district: 'Sindhuli', provinceName: 'Bagmati', lat: 27.34, lon: 85.99, elevationM: 455, baselineDischargeM3s: 740, baselineLevelM: 3.4, dangerLevelM: 6.1 },
  { id: 'koshi-chatara', name: 'Koshi / Chatara', district: 'Sunsari', provinceName: 'Koshi', lat: 26.87, lon: 87.16, elevationM: 142, baselineDischargeM3s: 1680, baselineLevelM: 4.9, dangerLevelM: 7.6 },
  { id: 'arun-tumlingtar', name: 'Arun / Tumlingtar', district: 'Sankhuwasabha', provinceName: 'Koshi', lat: 27.32, lon: 87.21, elevationM: 312, baselineDischargeM3s: 610, baselineLevelM: 3.1, dangerLevelM: 5.8 },
  { id: 'kankai-mainachuli', name: 'Kankai / Jhapa', district: 'Jhapa', provinceName: 'Koshi', lat: 26.68, lon: 87.87, elevationM: 120, baselineDischargeM3s: 290, baselineLevelM: 2.3, dangerLevelM: 4.2 },
  { id: 'bagmati-pandra', name: 'Bagmati / Rautahat', district: 'Rautahat', provinceName: 'Madhesh', lat: 27.14, lon: 85.48, elevationM: 162, baselineDischargeM3s: 520, baselineLevelM: 3.8, dangerLevelM: 6.6 },
  { id: 'narayani-devghat', name: 'Narayani / Devghat', district: 'Tanahu', provinceName: 'Gandaki', lat: 27.75, lon: 84.42, elevationM: 196, baselineDischargeM3s: 1950, baselineLevelM: 5.2, dangerLevelM: 8.0 },
  { id: 'pokhara-kaski', name: 'Pokhara / Kaski', district: 'Kaski', provinceName: 'Gandaki', lat: 28.20, lon: 83.99, elevationM: 842, baselineDischargeM3s: 380, baselineLevelM: 2.6, dangerLevelM: 5.1 },
  { id: 'mustang-jomsom', name: 'Jomsom / Mustang', district: 'Mustang', provinceName: 'Gandaki', lat: 28.78, lon: 83.73, elevationM: 2740, baselineDischargeM3s: 95, baselineLevelM: 1.5, dangerLevelM: 3.4 },
  { id: 'jumla-khalanga', name: 'Jumla Khalanga', district: 'Jumla', provinceName: 'Karnali', lat: 29.27, lon: 82.18, elevationM: 2390, baselineDischargeM3s: 120, baselineLevelM: 1.8, dangerLevelM: 3.8 },
  { id: 'rapti-kusum', name: 'West Rapti / Banke', district: 'Banke', provinceName: 'Lumbini', lat: 28.01, lon: 82.12, elevationM: 184, baselineDischargeM3s: 365, baselineLevelM: 3.3, dangerLevelM: 5.4 },
  { id: 'mahakali-darchula', name: 'Mahakali / Darchula', district: 'Darchula', provinceName: 'Sudurpashchim', lat: 29.85, lon: 80.52, elevationM: 915, baselineDischargeM3s: 690, baselineLevelM: 3.9, dangerLevelM: 6.8 },
];

const SEVERITY_ORDER: Record<AlertLevel, number> = {
  normal: 0,
  watch: 1,
  warning: 2,
  danger: 3,
};

const WEATHER_TTL_MS = 180_000; // 3 min shared server weather refresh
const AI_TTL_MS = 300_000; // 5 min shared server AI forecast cycle
const UPSTREAM_TIMEOUT_MS = 8_000;

export function evaluateServerColdRisk(
  tempC: number,
  feelsLikeC: number,
  windKph: number,
): AlertLevel {
  const effective = Math.min(tempC, feelsLikeC) - (windKph >= 25 ? 1.5 : 0);
  if (effective <= -2 || tempC <= 0) return 'danger';
  if (effective <= 2 || tempC <= 4) return 'warning';
  if (effective <= 6 || tempC <= 8) return 'watch';
  return 'normal';
}

function evaluateServerLandslideRisk(
  rainMmHr: number,
  elevationM: number,
  humidityPct: number,
  levelRatio: number,
): AlertLevel {
  const rainFactor = Math.min(1, Math.max(0, rainMmHr) / 70);
  const slopeFactor = elevationM >= 400 ? 1.0 : elevationM >= 220 ? 0.68 : 0.25;
  const satFactor = Math.min(1, Math.max(0, (humidityPct - 55) / 45));
  const toeErosion = Math.min(1, Math.max(0, (levelRatio - 0.65) / 0.55));
  const score = Math.round(
    Math.min(100, (rainFactor * 60 + satFactor * 16 + toeErosion * 14 + (rainFactor > 0.3 ? slopeFactor * 18 : 0)) * (0.45 + 0.55 * slopeFactor)),
  );
  return score >= 76 ? 'danger' : score >= 56 ? 'warning' : score >= 36 ? 'watch' : 'normal';
}

function evaluateServerCycloneRisk(
  windKph: number,
  pressureHpa: number,
  rainMmHr: number,
): AlertLevel {
  const windFactor = Math.min(1, Math.max(0, windKph - 12) / 88);
  const pressureDrop = Math.min(1, Math.max(0, 1008 - pressureHpa) / 28);
  const rainband = Math.min(1, Math.max(0, rainMmHr - 15) / 75);
  const score = Math.round(Math.min(100, windFactor * 68 + pressureDrop * 22 + rainband * 18));
  if (score >= 75 || windKph >= 88) return 'danger';
  if (score >= 54 || windKph >= 62) return 'warning';
  if (score >= 34 || windKph >= 42) return 'watch';
  return 'normal';
}

function estimateLevelM(dischargeM3s: number, baselineQ: number, baselineLevelM: number, dangerLevelM: number): number {
  const ratio = Math.max(0.1, dischargeM3s) / Math.max(10, baselineQ);
  const scaled = baselineLevelM * Math.pow(Math.max(0.08, ratio), 0.42);
  return Number(Math.max(0.25, Math.min(dangerLevelM * 1.45, scaled)).toFixed(2));
}

export function zonesToHazardPoints(zones: ServerMonitoredZone[]): HazardPoint[] {
  const out: HazardPoint[] = [];
  for (const z of zones) {
    if (z.floodRisk !== 'normal') {
      out.push({
        id: `srv-flood-${z.id}`,
        title: `${z.name} Flood Surge`,
        kind: 'flood',
        severity: z.floodRisk as AlertLevel,
        lat: z.lat,
        lon: z.lon,
        elevationM: z.elevationM,
        rainfallMmHr: z.rainfallMmHr,
        source: 'glofas',
        timestampIso: z.updatedAtIso,
        detail: `Level ${z.estLevelM?.toFixed(2) ?? '?'} m / ${z.dangerLevelM?.toFixed(1) ?? '?'} m · Rain ${z.rainfallMmHr.toFixed(1)} mm/hr`,
      });
    }
    if (z.landslideRisk !== 'normal') {
      out.push({
        id: `srv-ls-${z.id}`,
        title: `${z.district} Landslide Risk`,
        kind: 'landslide',
        severity: z.landslideRisk as AlertLevel,
        lat: z.lat,
        lon: z.lon,
        elevationM: z.elevationM,
        rainfallMmHr: z.rainfallMmHr,
        source: 'open-meteo',
        timestampIso: z.updatedAtIso,
        detail: `Rain ${z.rainfallMmHr.toFixed(1)} mm/hr · Humidity ${z.humidityPct}% · Elev ${z.elevationM} m`,
      });
    }
    if (z.cycloneRisk !== 'normal') {
      out.push({
        id: `srv-cy-${z.id}`,
        title: `${z.district} Cyclone / Severe Wind`,
        kind: 'cyclone',
        severity: z.cycloneRisk as AlertLevel,
        lat: z.lat,
        lon: z.lon,
        elevationM: z.elevationM,
        windKph: z.windKph,
        rainfallMmHr: z.rainfallMmHr,
        source: 'open-meteo',
        timestampIso: z.updatedAtIso,
        detail: `Wind ${z.windKph} km/h · Pressure ${z.pressureHpa} hPa`,
      });
    }
    if (z.coldRisk !== 'normal') {
      out.push({
        id: `srv-cold-${z.id}`,
        title: `${z.name} Extreme Cold Warning`,
        kind: 'cold',
        severity: z.coldRisk as AlertLevel,
        lat: z.lat,
        lon: z.lon,
        elevationM: z.elevationM,
        tempC: z.tempC,
        windKph: z.windKph,
        source: 'open-meteo',
        timestampIso: z.updatedAtIso,
        detail: `Temp ${z.tempC.toFixed(1)}°C (feels ${z.feelsLikeC.toFixed(1)}°C) · Wind ${z.windKph} km/h`,
      });
    }
  }
  return out;
}

export class AutonomousAiCoordinator {
  private fetchImpl: typeof fetch;
  private aiClientOverride?: { interactions: { create: (args: Record<string, unknown>) => Promise<{ output_text?: string }> } };
  private weatherExpires = 0;
  private aiExpires = 0;
  private inFlight: Promise<ServerAiLiveState> | null = null;
  private state: ServerAiLiveState = {
    liveZones: [],
    activeZones: [],
    liveDisasters: [],
    aiForecast: null,
    aiError: null,
    weatherSource: 'fallback',
    floodSource: 'fallback',
    updatedAtIso: new Date(0).toISOString(),
    nextAiRunIso: new Date(0).toISOString(),
  };

  constructor(
    fetchImpl: typeof fetch,
    aiClientOverride?: { interactions: { create: (args: Record<string, unknown>) => Promise<{ output_text?: string }> } },
  ) {
    this.fetchImpl = fetchImpl;
    this.aiClientOverride = aiClientOverride;
  }

  getCachedState(): ServerAiLiveState {
    return this.state;
  }

  async refresh(liveDisasters: HazardPoint[], forceAi = false): Promise<ServerAiLiveState> {
    if (!forceAi && this.weatherExpires > Date.now() && this.aiExpires > Date.now() && this.state.liveZones.length > 0) {
      return { ...this.state, liveDisasters };
    }
    if (this.inFlight) return this.inFlight;

    this.inFlight = this._runRefresh(liveDisasters, forceAi).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async _runRefresh(liveDisasters: HazardPoint[], forceAi: boolean): Promise<ServerAiLiveState> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const month = new Date(nowMs).getMonth();
    const isRainySeason = month >= 5 && month <= 8;

    let liveZones = this.state.liveZones;
    let weatherSource = this.state.weatherSource;
    let floodSource = this.state.floodSource;

    if (forceAi || this.weatherExpires <= nowMs || liveZones.length === 0) {
      const lats = SERVER_MONITOR_POINTS.map((p) => p.lat).join(',');
      const lons = SERVER_MONITOR_POINTS.map((p) => p.lon).join(',');

      const wxUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
        `&current=temperature_2m,apparent_temperature,precipitation,rain,wind_speed_10m,relative_humidity_2m,pressure_msl` +
        `&hourly=precipitation_probability&forecast_hours=2&timezone=Asia%2FKathmandu`;
      const floodUrl =
        `https://flood-api.open-meteo.com/v1/flood?latitude=${lats}&longitude=${lons}` +
        `&daily=river_discharge&past_days=2&forecast_days=1`;

      let wxArr: { current?: Record<string, number>; hourly?: { precipitation_probability?: number[] } }[] = [];
      let floodArr: { daily?: { river_discharge?: (number | null)[] } }[] = [];

      const [wxResult, floodResult] = await Promise.allSettled([
        this.fetchImpl(wxUrl, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }).then(async (r) => {
          if (!r.ok) throw new Error(`WX ${r.status}`);
          const json = await r.json();
          return Array.isArray(json) ? json : [json];
        }),
        this.fetchImpl(floodUrl, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }).then(async (r) => {
          if (!r.ok) throw new Error(`Flood ${r.status}`);
          const json = await r.json();
          return Array.isArray(json) ? json : [json];
        }),
      ]);

      if (wxResult.status === 'fulfilled') {
        wxArr = wxResult.value;
        weatherSource = 'live';
      } else {
        weatherSource = 'fallback';
      }

      if (floodResult.status === 'fulfilled') {
        floodArr = floodResult.value;
        floodSource = 'live';
      } else {
        floodSource = 'fallback';
      }

      liveZones = SERVER_MONITOR_POINTS.map((pt, idx) => {
        const cur = wxArr[idx]?.current;
        const precipProb = wxArr[idx]?.hourly?.precipitation_probability?.[0];
        const qSeries = (floodArr[idx]?.daily?.river_discharge ?? []).filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v),
        );
        const dischargeM3s = qSeries.length > 0 ? Math.round(qSeries[qSeries.length - 1]) : pt.baselineDischargeM3s;
        const estLevelM = estimateLevelM(dischargeM3s, pt.baselineDischargeM3s, pt.baselineLevelM, pt.dangerLevelM);
        const levelRatio = estLevelM / Math.max(0.5, pt.dangerLevelM);

        const tempC = Number((cur?.temperature_2m ?? (pt.elevationM > 2000 ? 3.5 : 19)).toFixed(1));
        const feelsLikeC = Number((cur?.apparent_temperature ?? tempC).toFixed(1));
        const rainfallMmHr = Number((cur?.precipitation ?? cur?.rain ?? 0).toFixed(1));
        const windKph = Math.max(0, Math.round(cur?.wind_speed_10m ?? 10));
        const humidityPct = Math.min(100, Math.max(10, Math.round(cur?.relative_humidity_2m ?? 60)));
        const pressureHpa = Math.round(cur?.pressure_msl ?? 1012);

        const floodRisk: AlertLevel =
          levelRatio >= 1.0 ? 'danger' : levelRatio >= 0.86 ? 'warning' : levelRatio >= 0.72 ? 'watch' : 'normal';
        const landslideRisk = evaluateServerLandslideRisk(rainfallMmHr, pt.elevationM, humidityPct, levelRatio);
        const cycloneRisk = evaluateServerCycloneRisk(windKph, pressureHpa, rainfallMmHr);
        const coldRisk = evaluateServerColdRisk(tempC, feelsLikeC, windKph);

        const isRaining = rainfallMmHr > 0.2 || (typeof precipProb === 'number' && precipProb >= 55);
        const isColdHazard = coldRisk !== 'normal';
        const isHighWind = windKph >= 30 || cycloneRisk !== 'normal';

        const activeReasons: string[] = [];
        if (rainfallMmHr > 0.2) activeReasons.push(`Active rain ${rainfallMmHr.toFixed(1)} mm/hr`);
        else if (typeof precipProb === 'number' && precipProb >= 55) activeReasons.push(`Rain likely (${precipProb}%)`);
        if (floodRisk !== 'normal') activeReasons.push(`Flood ${floodRisk}`);
        if (landslideRisk !== 'normal') activeReasons.push(`Landslide ${landslideRisk}`);
        if (cycloneRisk !== 'normal') activeReasons.push(`Cyclone/storm ${cycloneRisk}`);
        else if (windKph >= 30) activeReasons.push(`Strong wind ${windKph} km/h`);
        if (coldRisk !== 'normal') activeReasons.push(`Extreme cold (${tempC.toFixed(1)}°C, feels ${feelsLikeC.toFixed(1)}°C)`);

        const isActiveHazard =
          activeReasons.length > 0 ||
          SEVERITY_ORDER[floodRisk] > 0 ||
          SEVERITY_ORDER[landslideRisk] > 0 ||
          SEVERITY_ORDER[cycloneRisk] > 0 ||
          SEVERITY_ORDER[coldRisk] > 0;

        return {
          id: pt.id,
          name: pt.name,
          district: pt.district,
          provinceName: pt.provinceName,
          lat: pt.lat,
          lon: pt.lon,
          elevationM: pt.elevationM,
          tempC,
          feelsLikeC,
          rainfallMmHr,
          precipProbPct: typeof precipProb === 'number' ? Math.round(precipProb) : undefined,
          windKph,
          pressureHpa,
          humidityPct,
          dischargeM3s,
          dangerLevelM: pt.dangerLevelM,
          estLevelM,
          floodRisk,
          landslideRisk,
          cycloneRisk,
          coldRisk,
          isActiveHazard,
          isRaining,
          isColdHazard,
          isHighWind,
          activeReasons,
          updatedAtIso: nowIso,
        };
      });

      this.weatherExpires = nowMs + WEATHER_TTL_MS;
    }

    const activeZones = liveZones
      .filter((z) => z.isActiveHazard)
      .sort((a, b) => {
        const score = (z: ServerMonitoredZone) =>
          Math.max(
            SEVERITY_ORDER[z.floodRisk as AlertLevel],
            SEVERITY_ORDER[z.landslideRisk as AlertLevel],
            SEVERITY_ORDER[z.cycloneRisk as AlertLevel],
            SEVERITY_ORDER[z.coldRisk as AlertLevel],
          ) * 10 + z.rainfallMmHr + (z.isHighWind ? 2 : 0);
        return score(b) - score(a);
      });

    let aiForecast = this.state.aiForecast;
    let aiError = this.state.aiError;

    // Run ONE shared server-side Gemini 5-10 min forecast cycle focused strictly on active real-world hazard zones
    if (forceAi || this.aiExpires <= nowMs) {
      const targetZones = activeZones.length > 0 ? activeZones : liveZones.filter((z) => z.tempC <= 10 || z.rainfallMmHr > 0).slice(0, 4);
      const focusList = targetZones.length > 0 ? targetZones : liveZones.slice(0, 1);

      try {
        aiForecast = await runAiLiveSimulationBrief(
          {
            activeZones: focusList,
            liveDisasters,
            isRainySeason,
            focusLabel:
              activeZones.length > 0
                ? activeZones.map((z) => z.district).slice(0, 5).join(', ')
                : 'No heavy rainfall currently active in Nepal (cold/calm watch only)',
          },
          this.aiClientOverride,
        );
        aiError = null;
      } catch (err) {
        aiError = err instanceof AiServiceError ? err.message : 'Server AI forecast temporarily unavailable.';
      }
      this.aiExpires = nowMs + AI_TTL_MS;
    }

    this.state = {
      liveZones,
      activeZones,
      liveDisasters,
      aiForecast,
      aiError,
      weatherSource,
      floodSource,
      updatedAtIso: nowIso,
      nextAiRunIso: new Date(this.aiExpires).toISOString(),
    };
    return this.state;
  }
}
