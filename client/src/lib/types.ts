export type OverlayMode = 'satellite' | 'landslide' | 'flood' | 'elevation';

export type HazardType = 'storm' | 'landslide' | 'flood';

export type AlertSeverity = 'advisory' | 'watch' | 'warning' | 'emergency';

export type WeatherConditionKind =
  | 'clear'
  | 'partly-cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'heavy-rain'
  | 'snow'
  | 'thunderstorm';

export interface TileWindow {
  zoom: number;
  xMin: number;
  yMin: number;
  cols: number;
  rows: number;
}

export interface PresetShelterDef {
  id: string;
  name: string;
  kind: 'Ridge Shelter' | 'Medical Station' | 'Assembly Plateau' | 'Helipad Zone';
  lat: number;
  lon: number;
  capacity: number;
  /** Optional exact UV coordinate override for static road-map image mode */
  u?: number;
  v?: number;
}

export interface GeoBounds {
  north: number;
  south: number;
  west: number;
  east: number;
}

export interface GeoLocation {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  /** Slippy-map zoom level for DEM/satellite tile sampling */
  zoom: number;
  /** Optional explicit multi-tile mosaic (e.g. Whole of Nepal 4x3 at zoom 7) */
  tileWindow?: TileWindow;
  /** Optional attached flat road-map image used instead of 3D terrain */
  mapImageSrc?: string;
  /** Aspect ratio (width / height) of mapImageSrc */
  mapImageAspect?: number;
  /** Optional exact geographic bounds of mapImageSrc */
  bounds?: GeoBounds;
  /** Optional real-world named safe hubs mapped by exact lat/lon */
  presetShelters?: PresetShelterDef[];
  /** Optional description for presets */
  summary?: string;
  /** Terrain archetype used when synthesizing fallback DEM */
  archetype: 'nepal' | 'valley' | 'alpine' | 'volcano' | 'coastal' | 'highland';
  /** Base approximate elevation range in meters for fallback DEM */
  baseElevationM: number;
  reliefM: number;
  /** Default start coordinate in normalized UV [0..1] */
  defaultStartUv: { u: number; v: number };
}

export interface DailyForecast {
  date: string;
  dayLabel: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationMm: number;
  precipitationProb: number;
  windMaxKph: number;
  gustMaxKph: number;
  weatherCode: number;
  conditionLabel: string;
  conditionKind: WeatherConditionKind;
  riskTag: 'Low' | 'Moderate' | 'High' | 'Severe';
}

export interface CurrentWeather {
  temperatureC: number;
  apparentC: number;
  humidityPct: number;
  precipitationMmHr: number;
  windSpeedKph: number;
  windGustKph: number;
  windDirectionDeg: number;
  pressureHpa: number;
  cloudCoverPct: number;
  weatherCode: number;
  conditionLabel: string;
  conditionKind: WeatherConditionKind;
  isLive: boolean;
  updatedAt: string;
}

export interface WeatherBundle {
  location: GeoLocation;
  current: CurrentWeather;
  daily: DailyForecast[];
  source: 'open-meteo' | 'regional-baseline';
}

export interface HazardAlert {
  id: string;
  type: HazardType;
  severity: AlertSeverity;
  title: string;
  headline: string;
  detail: string;
  metrics: { label: string; value: string }[];
  actions: string[];
  affectedAreaPct: number;
  source: 'live' | 'simulated' | 'combined';
}

export interface TerrainGrid {
  /** Number of samples along X and Z */
  size: number;
  /** Elevations in meters (size * size, row-major [iz * size + ix]) */
  elevations: Float32Array;
  /** Slope magnitude in degrees */
  slopes: Float32Array;
  /** Flow accumulation / topographic wetness proxy normalized [0..1] */
  flow: Float32Array;
  /** Min elevation in meters */
  minElevM: number;
  /** Max elevation in meters */
  maxElevM: number;
  /** Horizontal world span represented by the grid in meters */
  spanMeters: number;
  /** Spacing between adjacent grid cells in meters */
  cellMeters: number;
  /** Optional horizontal aspect ratio (width / depth); defaults to 1 */
  aspectRatio?: number;
  /** Whether real DEM satellite elevation tiles were loaded */
  source: 'satellite-dem' | 'synthesized-dem';
  /** Whether real satellite imagery texture loaded */
  imagerySource: 'satellite-imagery' | 'synthesized-aerial';
  /** Optional stitched satellite canvas (browser only) */
  satelliteCanvas?: HTMLCanvasElement | null;
  /** Optional stitched transparent road/place-name labels canvas */
  labelsCanvas?: HTMLCanvasElement | null;
}

export interface HazardMaps {
  /** Landslide susceptibility [0..1] */
  landslideRisk: Float32Array;
  /** Flood inundation depth in meters (0 = dry) */
  floodDepthM: Float32Array;
  /** Water level elevation in meters (valley datum + surge) */
  waterLevelM: number;
  /** Percent of grid under active flood water */
  floodedPct: number;
  /** Percent of grid at high/extreme landslide risk (>= 0.62) */
  landslideHighPct: number;
  /** Mean soil saturation proxy [0..1] */
  soilSaturation: number;
}

export interface ShelterPoint {
  id: string;
  name: string;
  kind: 'Ridge Shelter' | 'Medical Station' | 'Assembly Plateau' | 'Helipad Zone';
  gx: number;
  gz: number;
  u: number;
  v: number;
  elevationM: number;
  slopeDeg: number;
  capacity: number;
  isSafe: boolean;
}

export interface RouteStep {
  direction: string;
  distanceM: number;
  elevationDeltaM: number;
  note: string;
}

export interface RouteProfileSample {
  distanceKm: number;
  elevationM: number;
  slopeDeg: number;
  risk: number;
}

export interface EvacuationRoute {
  shelter: ShelterPoint;
  startGx: number;
  startGz: number;
  startU: number;
  startV: number;
  startElevM: number;
  points: { gx: number; gz: number; u: number; v: number; elevationM: number; slopeDeg: number }[];
  totalDistanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
  maxSlopeDeg: number;
  etaMinutes: number;
  avoidedHazardCells: number;
  riskSummary: 'Safe' | 'Caution' | 'Compromised';
  notes: string;
  profile: RouteProfileSample[];
  steps: RouteStep[];
}

export interface SimulationParams {
  rainfallMmHr: number;
  floodSurgePct: number;
  exaggeration: number;
  stormDrillActive: boolean;
  overlay: OverlayMode;
}
