import { BasinId } from '../data/nepalDistricts';

export type AlertLevel = 'normal' | 'watch' | 'warning' | 'danger';
export type DataMode = 'live' | 'manual';
export type MapLayerMode = 'risk' | 'basins' | 'provinces';
export type FeedStatus = 'live' | 'fallback' | 'loading' | 'error';

export interface GaugeStationSeed {
  id: string;
  name: string;
  river: string;
  basin: BasinId;
  provinceId: number;
  provinceName: string;
  districtId: string;
  districtName: string;
  lat: number;
  lon: number;
  elevationM: number;
  baselineLevelM: number;
  warningLevelM: number;
  dangerLevelM: number;
  baselineDischargeM3s: number;
  drainageAreaKm2: number;
  baseTempC: number;
  baseRainMmHr: number;
  baseWindKph: number;
  baseHumidityPct: number;
  /** Optional snapped river-channel coordinates for GloFAS Global Flood API */
  floodLat?: number;
  floodLon?: number;
  /** Average flood wave travel time (hours) from station to nearest major downstream community */
  downstreamLeadHours: number;
  downstreamTarget: string;
}

export interface StationTelemetry extends GaugeStationSeed {
  currentLevelM: number;
  dischargeM3s: number;
  rainfallMmHr: number;
  temperatureC: number;
  windKph: number;
  humidityPct: number;
  levelRatio: number; // currentLevelM / dangerLevelM
  status: AlertLevel;
  trend: number[]; // last 12 hourly/daily readings (meters)
  dischargeTrend?: number[]; // raw river discharge history (m³/s) when available from live GloFAS
  rateMPerHr: number; // positive = rising
  leadTimeMinutes: number | null; // estimated min to reach danger if rising below danger; 0 if already at danger
  lastUpdatedIso: string;
  stationHealth: 'online' | 'degraded' | 'simulated';
  isSimulated: boolean;
  riverSource?: 'glofas' | 'custom' | 'fallback' | 'manual';
  rainSource?: 'open-meteo' | 'fallback' | 'manual';
}

export interface DistrictRisk {
  districtId: string;
  districtName: string;
  provinceId: number;
  provinceName: string;
  basin: BasinId;
  status: AlertLevel;
  riskScore: number; // 0..100
  estRainfallMmHr: number;
  nearestStationId: string;
  nearestStationName: string;
}

export interface HourlyWeatherPoint {
  hourLabel: string;
  tempC: number;
  precipMmHr: number;
  windKph: number;
}

export interface DailyForecastPoint {
  dayLabel: string;
  date: string;
  tempMaxC: number;
  tempMinC: number;
  precipMm: number;
  windMaxKph: number;
  conditionLabel: string;
  conditionKind: 'clear' | 'cloudy' | 'rain' | 'storm';
  riskLevel: AlertLevel;
}

export interface WeatherTelemetry {
  locationName: string;
  provinceName: string;
  temperatureC: number;
  feelsLikeC: number;
  rainfallMmHr: number;
  windKph: number;
  humidityPct: number;
  pressureHpa: number;
  conditionLabel: string;
  conditionKind: 'clear' | 'cloudy' | 'rain' | 'storm';
  hourly: HourlyWeatherPoint[];
  daily: DailyForecastPoint[];
  source: FeedStatus;
  lastUpdatedIso: string;
}

export interface ThresholdConfig {
  watchPct: number; // % of station danger level (default 72)
  warningPct: number; // % of station danger level (default 86)
  dangerPct: number; // % of station danger level (default 100)
}

export interface ManualOverrides {
  stormProvinceId: number | 'all';
  rainfallMmHr: number;
  temperatureC: number;
  windKph: number;
  waterLevelOffsetM: number;
  dischargeOffsetM3s: number;
}

export interface NotificationPrefs {
  soundEnabled: boolean;
  toastEnabled: boolean;
  browserEnabled: boolean;
  muted: boolean;
}

export interface AlertLogEntry {
  id: string;
  stationId: string;
  stationName: string;
  basin: BasinId;
  districtName: string;
  provinceName: string;
  severity: AlertLevel;
  message: string;
  waterLevelM: number;
  dangerLevelM: number;
  timestampIso: string;
  sourceMode: DataMode;
  acknowledged: boolean;
  dismissed: boolean;
}

export interface ScenarioPreset {
  id: string;
  name: string;
  summary: string;
  overrides: ManualOverrides;
}

export interface AlertToastItem {
  id: string;
  alertId: string;
  title: string;
  detail: string;
  severity: AlertLevel;
  timestampIso: string;
}
