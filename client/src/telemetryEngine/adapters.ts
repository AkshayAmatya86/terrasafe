import { apiFetch } from '../lib/api';
import { decodeWmoCode } from '../lib/weatherApi';
import {
  DailyForecastPoint,
  GaugeStationSeed,
  HourlyWeatherPoint,
  StationTelemetry,
  WeatherTelemetry,
} from './types';
import {
  estimateLevelFromDischarge,
  generateFallbackRiverReadings,
  RawRiverReading,
} from './riskEngine';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function mapConditionKind(wmoKind: string): WeatherTelemetry['conditionKind'] {
  if (wmoKind === 'thunderstorm') return 'storm';
  if (wmoKind === 'rain' || wmoKind === 'drizzle' || wmoKind === 'snow') return 'rain';
  if (wmoKind === 'cloudy' || wmoKind === 'partly-cloudy' || wmoKind === 'fog') return 'cloudy';
  return 'clear';
}

/** Deterministic fallback weather panel matching the selected Nepali monitoring station */
export function buildFallbackWeather(station: GaugeStationSeed | StationTelemetry): WeatherTelemetry {
  const now = new Date();
  const hourly: HourlyWeatherPoint[] = [];
  for (let i = 0; i < 12; i++) {
    const dt = new Date(now.getTime() + (i - 6) * 3600 * 1000 * 2);
    const wave = Math.sin((i / 11) * Math.PI);
    hourly.push({
      hourLabel: `${String(dt.getHours()).padStart(2, '0')}:00`,
      tempC: Number((station.baseTempC - 3 + wave * 6.5).toFixed(1)),
      precipMmHr: Number(Math.max(0, station.baseRainMmHr * (0.45 + Math.sin(i * 0.7) * 0.65)).toFixed(1)),
      windKph: Math.max(4, Math.round(station.baseWindKph * (0.8 + wave * 0.4))),
    });
  }

  const daily: DailyForecastPoint[] = [];
  for (let d = 0; d < 7; d++) {
    const dt = new Date(now.getTime() + d * 86400 * 1000);
    const dayName = d === 0 ? 'Today' : DAY_NAMES[dt.getDay()];
    const precipMm = Number(Math.max(0, station.baseRainMmHr * 3.8 * (0.5 + ((d * 37) % 10) / 10)).toFixed(1));
    const kind: DailyForecastPoint['conditionKind'] =
      precipMm >= 28 ? 'storm' : precipMm >= 10 ? 'rain' : d % 3 === 0 ? 'clear' : 'cloudy';
    daily.push({
      dayLabel: dayName,
      date: dt.toISOString().slice(0, 10),
      tempMaxC: Math.round(station.baseTempC + 3 - (d % 3)),
      tempMinC: Math.round(station.baseTempC - 6 + (d % 2)),
      precipMm,
      windMaxKph: Math.round(station.baseWindKph + 6 + (d % 4) * 3),
      conditionLabel:
        kind === 'storm' ? 'Heavy Storm' : kind === 'rain' ? 'Rain Showers' : kind === 'cloudy' ? 'Partly Cloudy' : 'Clear Sky',
      conditionKind: kind,
      riskLevel: precipMm >= 35 ? 'danger' : precipMm >= 22 ? 'warning' : precipMm >= 12 ? 'watch' : 'normal',
    });
  }

  return {
    locationName: station.name,
    provinceName: station.provinceName,
    temperatureC: station.baseTempC,
    feelsLikeC: station.baseTempC,
    rainfallMmHr: station.baseRainMmHr,
    windKph: station.baseWindKph,
    humidityPct: station.baseHumidityPct,
    pressureHpa: 1009,
    conditionLabel: station.baseRainMmHr >= 6 ? 'Monsoon Showers' : station.baseRainMmHr >= 1 ? 'Light Rain' : 'Partly Cloudy',
    conditionKind: station.baseRainMmHr >= 15 ? 'storm' : station.baseRainMmHr >= 2 ? 'rain' : 'cloudy',
    hourly,
    daily,
    source: 'fallback',
    lastUpdatedIso: now.toISOString(),
  };
}

/** Open-Meteo live weather adapter for the selected station (with 7-day & 24h charts) */
export async function fetchOpenMeteoWeather(station: GaugeStationSeed): Promise<WeatherTelemetry> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${station.lat}&longitude=${station.lon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,pressure_msl` +
      `&hourly=temperature_2m,precipitation,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max` +
      `&timezone=Asia%2FKathmandu&forecast_days=7`;
    const res = await apiFetch(url, controller.signal);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const cur = data.current ?? {};
    const decoded = decodeWmoCode(Number(cur.weather_code ?? 0));
    const hourlyTimes: string[] = data.hourly?.time ?? [];
    const hourlyTemp: number[] = data.hourly?.temperature_2m ?? [];
    const hourlyPrecip: number[] = data.hourly?.precipitation ?? [];
    const hourlyWind: number[] = data.hourly?.wind_speed_10m ?? [];

    const hourly: HourlyWeatherPoint[] = [];
    for (let i = 0; i < Math.min(24, hourlyTimes.length); i += 2) {
      const label = (hourlyTimes[i] ?? '').slice(11, 16) || `${String(i).padStart(2, '0')}:00`;
      hourly.push({
        hourLabel: label,
        tempC: Number((hourlyTemp[i] ?? station.baseTempC).toFixed(1)),
        precipMmHr: Number((hourlyPrecip[i] ?? 0).toFixed(1)),
        windKph: Math.round(hourlyWind[i] ?? station.baseWindKph),
      });
    }

    const dailyDates: string[] = data.daily?.time ?? [];
    const daily: DailyForecastPoint[] = dailyDates.slice(0, 7).map((dateStr, idx) => {
      const dt = new Date(dateStr + 'T12:00:00');
      const dInfo = decodeWmoCode(Number(data.daily?.weather_code?.[idx] ?? 0));
      const precipMm = Number((data.daily?.precipitation_sum?.[idx] ?? 0).toFixed(1));
      return {
        dayLabel: idx === 0 ? 'Today' : DAY_NAMES[dt.getDay()],
        date: dateStr,
        tempMaxC: Math.round(data.daily?.temperature_2m_max?.[idx] ?? station.baseTempC + 2),
        tempMinC: Math.round(data.daily?.temperature_2m_min?.[idx] ?? station.baseTempC - 5),
        precipMm,
        windMaxKph: Math.round(data.daily?.wind_speed_10m_max?.[idx] ?? station.baseWindKph),
        conditionLabel: dInfo.label,
        conditionKind: mapConditionKind(dInfo.kind),
        riskLevel: precipMm >= 35 ? 'danger' : precipMm >= 20 ? 'warning' : precipMm >= 10 ? 'watch' : 'normal',
      };
    });

    return {
      locationName: station.name,
      provinceName: station.provinceName,
      temperatureC: Number((cur.temperature_2m ?? station.baseTempC).toFixed(1)),
      feelsLikeC: Number((cur.apparent_temperature ?? cur.temperature_2m ?? station.baseTempC).toFixed(1)),
      rainfallMmHr: Number((cur.precipitation ?? 0).toFixed(1)),
      windKph: Math.round(cur.wind_speed_10m ?? station.baseWindKph),
      humidityPct: Math.round(cur.relative_humidity_2m ?? station.baseHumidityPct),
      pressureHpa: Math.round(cur.pressure_msl ?? 1012),
      conditionLabel: decoded.label,
      conditionKind: mapConditionKind(decoded.kind),
      hourly,
      daily,
      source: 'live',
      lastUpdatedIso: new Date().toISOString(),
    };
  } catch {
    return buildFallbackWeather(station);
  } finally {
    clearTimeout(timer);
  }
}

export interface RiverGaugeFeedResult {
  readings: Record<string, RawRiverReading>;
  source: 'live' | 'fallback';
  riverOrigin: 'glofas' | 'custom' | 'fallback';
  rainOrigin: 'open-meteo' | 'fallback';
}

/**
 * Fetches actual real-time river discharge & rainfall across ALL Nepal gauge stations:
 * 1. If a custom JSON endpoint URL is configured, tries that first.
 * 2. Otherwise queries two free, CORS-friendly live APIs in parallel:
 *    - Open-Meteo Global Flood API (GloFAS) for actual daily river discharge (m³/s)
 *    - Open-Meteo Weather Batch API for actual live rainfall (mm/hr), temp, wind & humidity
 * 3. Falls back cleanly to deterministic basin streams if both are unreachable.
 */
export async function fetchRiverGaugeFeed(
  seeds: GaugeStationSeed[],
  endpointUrl?: string,
): Promise<RiverGaugeFeedResult> {
  const fallback = generateFallbackRiverReadings(seeds);
  const nowIso = new Date().toISOString();
  const cleanUrl = (endpointUrl ?? '').trim();

  // 1. Optional custom river-gauge API override
  if (cleanUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(cleanUrl, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      const list: Partial<RawRiverReading>[] = Array.isArray(payload) ? payload : payload.stations ?? [];
      if (list.length === 0) throw new Error('Empty station feed');

      const merged: Record<string, RawRiverReading> = { ...fallback };
      for (const item of list) {
        if (item.stationId && merged[item.stationId] && typeof item.levelM === 'number') {
          merged[item.stationId] = {
            ...merged[item.stationId],
            levelM: item.levelM,
            dischargeM3s: item.dischargeM3s ?? merged[item.stationId].dischargeM3s,
            rainfallMmHr: item.rainfallMmHr ?? merged[item.stationId].rainfallMmHr,
            isSimulated: false,
            health: 'online',
            riverSource: 'custom',
            updatedIso: item.updatedIso ?? nowIso,
          };
        }
      }
      return { readings: merged, source: 'live', riverOrigin: 'custom', rainOrigin: 'fallback' };
    } catch {
      // Fall through to public live APIs
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Parallel live fetches: GloFAS river discharge + Open-Meteo current rainfall for all 14 stations
  const merged: Record<string, RawRiverReading> = { ...fallback };
  let riverLiveOk = false;
  let rainLiveOk = false;

  const floodLats = seeds.map((s) => s.floodLat ?? s.lat).join(',');
  const floodLons = seeds.map((s) => s.floodLon ?? s.lon).join(',');
  const wxLats = seeds.map((s) => s.lat).join(',');
  const wxLons = seeds.map((s) => s.lon).join(',');

  const fetchFlood = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url =
        `https://flood-api.open-meteo.com/v1/flood?latitude=${floodLats}&longitude=${floodLons}` +
        `&daily=river_discharge&past_days=11&forecast_days=1`;
      const res = await apiFetch(url, controller.signal);
      if (!res.ok) throw new Error(`Flood HTTP ${res.status}`);
      const payload = await res.json();
      const arr = Array.isArray(payload) ? payload : [payload];
      let hits = 0;

      seeds.forEach((seed, idx) => {
        const seriesRaw: (number | null)[] = arr[idx]?.daily?.river_discharge ?? [];
        const series = seriesRaw.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (series.length === 0) return;
        hits++;

        const latestQ = Math.max(0.1, Number(series[series.length - 1].toFixed(1)));
        const dischargeTrend = series.slice(-12).map((q) => Number(Math.max(0.1, q).toFixed(1)));
        const levelTrend = dischargeTrend.map((q) =>
          estimateLevelFromDischarge(q, seed.baselineDischargeM3s, seed.baselineLevelM, seed.dangerLevelM),
        );
        const levelM = levelTrend[levelTrend.length - 1];

        merged[seed.id] = {
          ...merged[seed.id],
          levelM,
          dischargeM3s: Math.round(latestQ),
          trend: levelTrend.length >= 2 ? levelTrend : merged[seed.id].trend,
          dischargeTrend,
          isSimulated: false,
          health: 'online',
          riverSource: 'glofas',
          updatedIso: nowIso,
        };
      });

      if (hits > 0) riverLiveOk = true;
    } catch {
      // Keep fallback river data
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchBatchWeather = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${wxLats}&longitude=${wxLons}` +
        `&current=temperature_2m,precipitation,rain,wind_speed_10m,relative_humidity_2m` +
        `&timezone=Asia%2FKathmandu`;
      const res = await apiFetch(url, controller.signal);
      if (!res.ok) throw new Error(`WX HTTP ${res.status}`);
      const payload = await res.json();
      const arr = Array.isArray(payload) ? payload : [payload];
      let hits = 0;

      seeds.forEach((seed, idx) => {
        const cur = arr[idx]?.current;
        if (!cur) return;
        hits++;

        const rainVal = Number((cur.precipitation ?? cur.rain ?? 0).toFixed(1));
        merged[seed.id] = {
          ...merged[seed.id],
          rainfallMmHr: rainVal,
          temperatureC: Number((cur.temperature_2m ?? merged[seed.id].temperatureC).toFixed(1)),
          windKph: Math.max(0, Math.round(cur.wind_speed_10m ?? merged[seed.id].windKph)),
          humidityPct: Math.min(100, Math.max(10, Math.round(cur.relative_humidity_2m ?? merged[seed.id].humidityPct))),
          rainSource: 'open-meteo',
          updatedIso: nowIso,
        };
      });

      if (hits > 0) rainLiveOk = true;
    } catch {
      // Keep fallback weather data
    } finally {
      clearTimeout(timer);
    }
  };

  await Promise.all([fetchFlood(), fetchBatchWeather()]);

  return {
    readings: merged,
    source: riverLiveOk || rainLiveOk ? 'live' : 'fallback',
    riverOrigin: riverLiveOk ? 'glofas' : 'fallback',
    rainOrigin: rainLiveOk ? 'open-meteo' : 'fallback',
  };
}
