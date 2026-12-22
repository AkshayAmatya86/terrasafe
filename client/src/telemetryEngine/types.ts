import { BasinId } from '../data/nepalDistricts';

export type AlertLevel = 'normal' | 'watch' | 'warning' | 'danger';
export type HazardKind = 'flood' | 'landslide' | 'cyclone' | 'cold';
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
  feelsLikeC?: number;
  precipProbPct?: number;
  windKph: number;
  humidityPct: number;
  pressureHpa?: number;
  levelRatio: number; // currentLevelM / dangerLevelM
  status: AlertLevel;
  landslideRisk: AlertLevel;
  landslideScore: number; // 0..100
  cycloneRisk: AlertLevel;
  cycloneScore: number; // 0..100
  coldRisk: AlertLevel;
  coldScore: number; // 0..100
  dominantHazard: HazardKind;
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
  landslideStatus: AlertLevel;
  cycloneStatus: AlertLevel;
  coldStatus: AlertLevel;
  dominantHazard: HazardKind;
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
  hazardKind?: HazardKind;
  message: string;
  waterLevelM: number;
  dangerLevelM: number;
  distanceKm?: number;
  safePointName?: string;
  stayIndoors?: boolean;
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
  hazardKind?: HazardKind;
  safePointName?: string;
  timestampIso: string;
}

export interface LiveDisasterEvent {
  id: string;
  title: string;
  kind: HazardKind;
  severity: AlertLevel;
  lat: number;
  lon: number;
  elevationM?: number;
  source: 'eonet' | 'open-meteo' | 'glofas' | 'station' | 'manual';
  timestampIso: string;
  detail: string;
}

export interface SafePointInfo {
  id: string;
  name: string;
  district: string;
  provinceId: number;
  lat: number;
  lon: number;
  elevationM: number;
  type: 'Highland Shelter' | 'Hospital' | 'Relief Camp' | 'Open Ground' | 'Helipad';
  capacity: number;
  distanceKm: number;
  elevationGainM: number;
  bearing: string;
  safetyScore: number;
}

export interface AiSafePointGuidance {
  rationale: string;
  routeWarnings: string[];
  stayIndoorsOrEvacuate: 'stay_indoors' | 'evacuate_now' | 'prepare';
  travelAdvice: string;
  model: string;
}

export interface SafePointRouteResult {
  origin: { lat: number; lon: number; elevationM: number; label?: string };
  hazard: HazardKind;
  nearest: SafePointInfo;
  alternatives: SafePointInfo[];
  route: {
    coords: [number, number][];
    distanceKm: number;
    etaMin: number;
    source: 'osrm' | 'estimated';
  };
  approachingAlerts?: ApproachingHazardAlert[];
  aiGuidance?: AiSafePointGuidance;
  source: 'live' | 'fallback';
}

export interface PlaceToAvoid {
  place: string;
  hazard: HazardKind;
  reason: string;
  severity: 'watch' | 'warning' | 'danger';
}

export interface AiForecast5to10MinResult {
  focusSummary: string;
  horizonMinutes: number;
  mostProbableScenario: string;
  probabilityPct: number;
  stayIndoorsDecision: boolean;
  stayIndoorsReason: string;
  hazardOutlook: {
    flood: string;
    landslide: string;
    cyclone: string;
    cold: string;
  };
  placesToAvoid: PlaceToAvoid[];
  nearbySafetyActions: string[];
  model: string;
  generatedAtIso: string;
}

export interface ActiveHazardZone {
  id: string;
  name: string;
  district: string;
  provinceName: string;
  lat: number;
  lon: number;
  elevationM: number;
  tempC: number;
  feelsLikeC: number;
  rainfallMmHr: number;
  precipProbPct?: number;
  windKph: number;
  pressureHpa: number;
  humidityPct: number;
  dischargeM3s?: number;
  dangerLevelM?: number;
  estLevelM?: number;
  floodRisk: AlertLevel;
  landslideRisk: AlertLevel;
  cycloneRisk: AlertLevel;
  coldRisk: AlertLevel;
  isActiveHazard: boolean;
  isRaining: boolean;
  isColdHazard: boolean;
  isHighWind: boolean;
  activeReasons: string[];
  updatedAtIso: string;
}

export interface ServerAiLiveState {
  liveZones: ActiveHazardZone[];
  activeZones: ActiveHazardZone[];
  liveDisasters: LiveDisasterEvent[];
  aiForecast: AiForecast5to10MinResult | null;
  aiError: string | null;
  weatherSource: 'live' | 'fallback';
  floodSource: 'live' | 'fallback';
  updatedAtIso: string;
  nextAiRunIso: string;
}

export interface ApproachingHazardAlert {
  hazardId: string;
  title: string;
  kind: HazardKind;
  severity: AlertLevel;
  distanceKm: number;
  bearing: string;
  downstreamOrLower: boolean;
  estimatedEtaMinutes: number;
  stayIndoors: boolean;
  message: string;
  source: LiveDisasterEvent['source'];
  timestampIso: string;
}

export interface StayIndoorsAdvisory {
  active: boolean;
  isRainySeason: boolean;
  level: AlertLevel;
  headline: string;
  guidance: string;
}
