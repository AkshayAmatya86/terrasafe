import {
  CurrentWeather,
  DailyForecast,
  GeoLocation,
  WeatherBundle,
  WeatherConditionKind,
} from './types';
import { apiFetch } from './api';

export function decodeWmoCode(code: number): { label: string; kind: WeatherConditionKind } {
  if (code === 0) return { label: 'Clear Sky', kind: 'clear' };
  if (code === 1) return { label: 'Mainly Clear', kind: 'clear' };
  if (code === 2) return { label: 'Partly Cloudy', kind: 'partly-cloudy' };
  if (code === 3) return { label: 'Overcast', kind: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Valley Fog', kind: 'fog' };
  if (code >= 51 && code <= 57) return { label: 'Light Drizzle', kind: 'drizzle' };
  if (code === 61 || code === 63 || code === 80 || code === 81)
    return { label: 'Rain Showers', kind: 'rain' };
  if (code === 65 || code === 66 || code === 67 || code === 82)
    return { label: 'Heavy Rain', kind: 'heavy-rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
    return { label: 'Mountain Snow', kind: 'snow' };
  if (code >= 95) return { label: 'Thunderstorm', kind: 'thunderstorm' };
  return { label: 'Variable Clouds', kind: 'partly-cloudy' };
}

function classifyDayRisk(
  precipMm: number,
  gustKph: number,
  code: number,
): DailyForecast['riskTag'] {
  if (code >= 95 || precipMm >= 50 || gustKph >= 80) return 'Severe';
  if (precipMm >= 25 || gustKph >= 55) return 'High';
  if (precipMm >= 10 || gustKph >= 38) return 'Moderate';
  return 'Low';
}

function formatDayLabel(isoDate: string, idx: number): string {
  if (idx === 0) return 'Today';
  const d = new Date(`${isoDate}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

/**
 * Deterministic regional baseline weather used when the Open-Meteo API is unreachable.
 */
export function buildRegionalWeatherFallback(location: GeoLocation): WeatherBundle {
  const seed = Math.abs(Math.round(location.lat * 13 + location.lon * 7)) % 100;
  const presetsByArchetype: Record<
    GeoLocation['archetype'],
    { temp: number; rain: number; wind: number; gust: number; humidity: number; code: number }
  > = {
    valley: { temp: 22, rain: 14.5, wind: 19, gust: 46, humidity: 82, code: 63 },
    volcano: { temp: 8, rain: 6.2, wind: 34, gust: 68, humidity: 78, code: 80 },
    alpine: { temp: 4, rain: 4.8, wind: 28, gust: 62, humidity: 71, code: 71 },
    coastal: { temp: 15, rain: 19.4, wind: 38, gust: 76, humidity: 89, code: 65 },
    highland: { temp: 18, rain: 11.2, wind: 24, gust: 54, humidity: 84, code: 61 },
    nepal: { temp: 19, rain: 9.8, wind: 22, gust: 52, humidity: 78, code: 61 },
  };
  const base = presetsByArchetype[location.archetype];
  const decoded = decodeWmoCode(base.code);

  const today = new Date();
  const daily: DailyForecast[] = Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(today.getTime() + i * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const wave = Math.sin((i + seed * 0.1) * 1.15);
    const precip = Math.max(0, Number((base.rain * (1.4 + wave * 1.25)).toFixed(1)));
    const gust = Math.round(base.gust + wave * 18);
    const code =
      precip > 34 ? 95 : precip > 18 ? 65 : precip > 6 ? 63 : precip > 1.5 ? 80 : i % 2 === 0 ? 2 : 1;
    const info = decodeWmoCode(code);
    const maxT = Math.round(base.temp + 4 + wave * 2);
    const minT = Math.round(base.temp - 4 + wave * 1.5);
    return {
      date: iso,
      dayLabel: formatDayLabel(iso, i),
      tempMaxC: maxT,
      tempMinC: minT,
      precipitationMm: precip,
      precipitationProb: Math.min(98, Math.max(10, Math.round(precip * 2.8 + 14))),
      windMaxKph: Math.round(gust * 0.62),
      gustMaxKph: gust,
      weatherCode: code,
      conditionLabel: info.label,
      conditionKind: info.kind,
      riskTag: classifyDayRisk(precip, gust, code),
    };
  });

  const current: CurrentWeather = {
    temperatureC: base.temp,
    apparentC: base.temp - 2,
    humidityPct: base.humidity,
    precipitationMmHr: base.rain,
    windSpeedKph: base.wind,
    windGustKph: base.gust,
    windDirectionDeg: (seed * 3.6) % 360,
    pressureHpa: 1004 - Math.round(base.rain * 0.4),
    cloudCoverPct: Math.min(100, 62 + Math.round(base.rain)),
    weatherCode: base.code,
    conditionLabel: decoded.label,
    conditionKind: decoded.kind,
    isLive: false,
    updatedAt: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
  };

  return { location, current, daily, source: 'regional-baseline' };
}

/**
 * Fetches live current weather + 7-day forecast from Open-Meteo (no API key required).
 */
export async function fetchWeatherBundle(location: GeoLocation): Promise<WeatherBundle> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${location.lat.toFixed(4)}` +
    `&longitude=${location.lon.toFixed(4)}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max` +
    `&timezone=auto&forecast_days=7`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await apiFetch(url, controller.signal);
    window.clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const cur = data.current;
    const dly = data.daily;
    if (!cur || !dly || !Array.isArray(dly.time)) {
      throw new Error('Malformed Open-Meteo response');
    }

    const curInfo = decodeWmoCode(Number(cur.weather_code ?? 0));
    const current: CurrentWeather = {
      temperatureC: Math.round(Number(cur.temperature_2m ?? 18)),
      apparentC: Math.round(Number(cur.apparent_temperature ?? cur.temperature_2m ?? 18)),
      humidityPct: Math.round(Number(cur.relative_humidity_2m ?? 60)),
      precipitationMmHr: Number(Number(cur.precipitation ?? 0).toFixed(1)),
      windSpeedKph: Math.round(Number(cur.wind_speed_10m ?? 10)),
      windGustKph: Math.round(Number(cur.wind_gusts_10m ?? cur.wind_speed_10m ?? 16)),
      windDirectionDeg: Math.round(Number(cur.wind_direction_10m ?? 0)),
      pressureHpa: Math.round(Number(cur.surface_pressure ?? 1013)),
      cloudCoverPct: Math.round(Number(cur.cloud_cover ?? 30)),
      weatherCode: Number(cur.weather_code ?? 0),
      conditionLabel: curInfo.label,
      conditionKind: curInfo.kind,
      isLive: true,
      updatedAt: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    };

    const daily: DailyForecast[] = dly.time.slice(0, 7).map((dateStr: string, idx: number) => {
      const code = Number(dly.weather_code?.[idx] ?? 0);
      const info = decodeWmoCode(code);
      const precip = Number(Number(dly.precipitation_sum?.[idx] ?? 0).toFixed(1));
      const gust = Math.round(Number(dly.wind_gusts_10m_max?.[idx] ?? 20));
      return {
        date: dateStr,
        dayLabel: formatDayLabel(dateStr, idx),
        tempMaxC: Math.round(Number(dly.temperature_2m_max?.[idx] ?? 20)),
        tempMinC: Math.round(Number(dly.temperature_2m_min?.[idx] ?? 10)),
        precipitationMm: precip,
        precipitationProb: Math.round(Number(dly.precipitation_probability_max?.[idx] ?? 0)),
        windMaxKph: Math.round(Number(dly.wind_speed_10m_max?.[idx] ?? 15)),
        gustMaxKph: gust,
        weatherCode: code,
        conditionLabel: info.label,
        conditionKind: info.kind,
        riskTag: classifyDayRisk(precip, gust, code),
      };
    });

    return { location, current, daily, source: 'open-meteo' };
  } catch {
    window.clearTimeout(timer);
    return buildRegionalWeatherFallback(location);
  }
}

/**
 * Searches real places using Open-Meteo Geocoding API (CORS-enabled, no key).
 */
export async function searchLocations(query: string): Promise<GeoLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=5&language=en&format=json`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await apiFetch(url, controller.signal);
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const json = await res.json();
    const results = Array.isArray(json.results) ? json.results : [];
    return results.map((r: any) => {
      const elev = Number(r.elevation ?? 300);
      const archetype: GeoLocation['archetype'] =
        elev > 1500 ? 'alpine' : elev > 800 ? 'valley' : elev < 80 ? 'coastal' : 'highland';
      return {
        id: `geo-${r.id ?? `${r.latitude}-${r.longitude}`}`,
        name: String(r.name),
        region: [r.admin1, r.country].filter(Boolean).join(', '),
        lat: Number(r.latitude),
        lon: Number(r.longitude),
        zoom: 11,
        archetype,
        baseElevationM: Math.max(0, Math.round(elev * 0.7)),
        reliefM: elev > 1200 ? 1600 : 880,
        defaultStartUv: { u: 0.48, v: 0.56 },
      };
    });
  } catch {
    window.clearTimeout(timer);
    return [];
  }
}
