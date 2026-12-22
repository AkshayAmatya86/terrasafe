export type HazardKind = 'flood' | 'landslide' | 'cyclone' | 'cold';
export type AlertLevel = 'normal' | 'watch' | 'warning' | 'danger';

export interface SafePoint {
  id: string;
  name: string;
  district: string;
  provinceId: number;
  lat: number;
  lon: number;
  elevationM: number;
  type: 'Highland Shelter' | 'Hospital' | 'Relief Camp' | 'Open Ground' | 'Helipad';
  capacity: number;
}

export interface HazardPoint {
  id: string;
  title: string;
  kind: HazardKind;
  severity: AlertLevel;
  lat: number;
  lon: number;
  elevationM?: number;
  rainfallMmHr?: number;
  windKph?: number;
  tempC?: number;
  source: 'eonet' | 'open-meteo' | 'glofas' | 'station' | 'manual';
  timestampIso: string;
  detail: string;
}

/** Curated elevated shelters, hospitals, and open safe assembly points across Nepal (including Lalitpur & Valley hubs) */
export const NEPAL_SAFE_POINTS: SafePoint[] = [
  // Lalitpur (Bagmati Province — accurate local safe points!)
  { id: 'sp-lalitpur-lagankhel', name: 'Lagankhel Army Ground Safe Zone', district: 'Lalitpur', provinceId: 3, lat: 27.6672, lon: 85.3238, elevationM: 1322, type: 'Open Ground', capacity: 6500 },
  { id: 'sp-lalitpur-patan-hosp', name: 'Patan Hospital Emergency Hub', district: 'Lalitpur', provinceId: 3, lat: 27.6685, lon: 85.3194, elevationM: 1324, type: 'Hospital', capacity: 2200 },
  { id: 'sp-lalitpur-jawalakhel', name: 'Jawalakhel Open Ground Shelter', district: 'Lalitpur', provinceId: 3, lat: 27.6736, lon: 85.3137, elevationM: 1320, type: 'Open Ground', capacity: 3800 },
  { id: 'sp-lalitpur-bhaisepati', name: 'Sainbu Bhaisepati Ridge Ground', district: 'Lalitpur', provinceId: 3, lat: 27.6488, lon: 85.3025, elevationM: 1385, type: 'Highland Shelter', capacity: 2400 },
  { id: 'sp-lalitpur-godawari', name: 'Godawari Highland Assembly Point', district: 'Lalitpur', provinceId: 3, lat: 27.5965, lon: 85.3831, elevationM: 1525, type: 'Highland Shelter', capacity: 1800 },
  { id: 'sp-lalitpur-pulchowk', name: 'Pulchowk Engineering Campus Ground', district: 'Lalitpur', provinceId: 3, lat: 27.6820, lon: 85.3188, elevationM: 1326, type: 'Relief Camp', capacity: 4500 },
  // Kathmandu & Bhaktapur (Bagmati)
  { id: 'sp-ktm-tundikhel', name: 'Tundikhel Open Assembly Ground', district: 'Kathmandu', provinceId: 3, lat: 27.703, lon: 85.314, elevationM: 1318, type: 'Open Ground', capacity: 12000 },
  { id: 'sp-kirtipur-ridge', name: 'Kirtipur TU Ridge Ground', district: 'Kathmandu', provinceId: 3, lat: 27.680, lon: 85.284, elevationM: 1390, type: 'Highland Shelter', capacity: 5500 },
  { id: 'sp-bhaktapur-sainik', name: 'Bhaktapur Sallaghari Open Ground', district: 'Bhaktapur', provinceId: 3, lat: 27.673, lon: 85.409, elevationM: 1338, type: 'Open Ground', capacity: 4200 },
  { id: 'sp-dhulikhel-hosp', name: 'Dhulikhel Hospital & Ridge', district: 'Kavrepalanchok', provinceId: 3, lat: 27.619, lon: 85.552, elevationM: 1550, type: 'Hospital', capacity: 2600 },
  { id: 'sp-hetauda-hub', name: 'Hetauda Huprachaur Ground', district: 'Makwanpur', provinceId: 3, lat: 27.429, lon: 85.033, elevationM: 492, type: 'Open Ground', capacity: 3000 },
  { id: 'sp-sindhuli-gadhi', name: 'Sindhuli Gadhi Highland Shelter', district: 'Sindhuli', provinceId: 3, lat: 27.283, lon: 85.963, elevationM: 1380, type: 'Highland Shelter', capacity: 1400 },
  { id: 'sp-dhunche-camp', name: 'Dhunche District Relief Point', district: 'Rasuwa', provinceId: 3, lat: 28.111, lon: 85.297, elevationM: 1960, type: 'Highland Shelter', capacity: 800 },
  // Province 1 (Koshi)
  { id: 'sp-dharan-bpkh', name: 'BP Koirala Institute High Ground', district: 'Sunsari', provinceId: 1, lat: 26.812, lon: 87.269, elevationM: 390, type: 'Hospital', capacity: 3500 },
  { id: 'sp-bhedetar-ridge', name: 'Bhedetar Ridge Shelter', district: 'Dhankuta', provinceId: 1, lat: 26.866, lon: 87.319, elevationM: 1420, type: 'Highland Shelter', capacity: 1200 },
  { id: 'sp-tumlingtar-helipad', name: 'Tumlingtar Plateau Helipad', district: 'Sankhuwasabha', provinceId: 1, lat: 27.315, lon: 87.194, elevationM: 520, type: 'Helipad', capacity: 900 },
  { id: 'sp-ilam-chowk', name: 'Ilam Bazaar Hill Ground', district: 'Ilam', provinceId: 1, lat: 26.909, lon: 87.926, elevationM: 1210, type: 'Open Ground', capacity: 1800 },
  { id: 'sp-biratnagar-camp', name: 'Biratnagar Shahid Maidan Shelter', district: 'Morang', provinceId: 1, lat: 26.455, lon: 87.272, elevationM: 88, type: 'Relief Camp', capacity: 4000 },
  // Province 2 (Madhesh)
  { id: 'sp-bardibas-ridge', name: 'Bardibas Elevated Relief Hub', district: 'Mahottari', provinceId: 2, lat: 26.993, lon: 85.894, elevationM: 210, type: 'Relief Camp', capacity: 2500 },
  { id: 'sp-janakpur-ground', name: 'Janakpur Tirhutiya Gachhi Ground', district: 'Dhanusha', provinceId: 2, lat: 26.735, lon: 85.925, elevationM: 92, type: 'Open Ground', capacity: 3200 },
  { id: 'sp-nijgadh-hub', name: 'Nijgadh Highway Assembly Point', district: 'Bara', provinceId: 2, lat: 27.185, lon: 85.188, elevationM: 176, type: 'Relief Camp', capacity: 2200 },
  { id: 'sp-lahaan-campus', name: 'Lahan Elevated School Camp', district: 'Siraha', provinceId: 2, lat: 26.718, lon: 86.494, elevationM: 132, type: 'Relief Camp', capacity: 1900 },
  // Province 4 (Gandaki)
  { id: 'sp-pokhara-stadium', name: 'Pokhara Rangasala Open Ground', district: 'Kaski', provinceId: 4, lat: 28.199, lon: 83.991, elevationM: 842, type: 'Open Ground', capacity: 8000 },
  { id: 'sp-bandipur-ridge', name: 'Bandipur Ridge Safe Zone', district: 'Tanahu', provinceId: 4, lat: 27.937, lon: 84.405, elevationM: 1030, type: 'Highland Shelter', capacity: 1600 },
  { id: 'sp-gorkha-helipad', name: 'Gorkha Bazaar Ridge Helipad', district: 'Gorkha', provinceId: 4, lat: 28.001, lon: 84.633, elevationM: 1120, type: 'Helipad', capacity: 1100 },
  // Province 5 (Lumbini)
  { id: 'sp-tansen-ridge', name: 'Tansen Tundikhel Highland', district: 'Palpa', provinceId: 5, lat: 27.868, lon: 83.547, elevationM: 1370, type: 'Highland Shelter', capacity: 2200 },
  { id: 'sp-butwal-campus', name: 'Butwal Traffic Chowk Relief Hub', district: 'Rupandehi', provinceId: 5, lat: 27.698, lon: 83.465, elevationM: 198, type: 'Relief Camp', capacity: 3800 },
  { id: 'sp-kohalpur-hosp', name: 'Kohalpur Medical High Ground', district: 'Banke', provinceId: 5, lat: 28.198, lon: 81.686, elevationM: 215, type: 'Hospital', capacity: 2800 },
  { id: 'sp-ghorahi-camp', name: 'Ghorahi Valley Relief Ground', district: 'Dang', provinceId: 5, lat: 28.039, lon: 82.487, elevationM: 710, type: 'Open Ground', capacity: 2600 },
  // Province 6 (Karnali)
  { id: 'sp-birendranagar-hub', name: 'Birendranagar Stadium Shelter', district: 'Surkhet', provinceId: 6, lat: 28.594, lon: 81.622, elevationM: 720, type: 'Open Ground', capacity: 3400 },
  { id: 'sp-jumla-helipad', name: 'Jumla Khalanga High Ground', district: 'Jumla', provinceId: 6, lat: 29.275, lon: 82.184, elevationM: 2390, type: 'Helipad', capacity: 900 },
  // Province 7 (Sudurpashchim)
  { id: 'sp-dhangadhi-ground', name: 'Dhangadhi Open Relief Camp', district: 'Kailali', provinceId: 7, lat: 28.702, lon: 80.589, elevationM: 185, type: 'Relief Camp', capacity: 3500 },
  { id: 'sp-attariya-ridge', name: 'Attariya Elevated Hub', district: 'Kailali', provinceId: 7, lat: 28.812, lon: 80.556, elevationM: 224, type: 'Relief Camp', capacity: 2200 },
  { id: 'sp-dadeldhura-hosp', name: 'Dadeldhura Ridge Hospital', district: 'Dadeldhura', provinceId: 7, lat: 29.299, lon: 80.586, elevationM: 1840, type: 'Hospital', capacity: 1400 },
  { id: 'sp-darchula-khalanga', name: 'Darchula Khalanga Upper Terrace', district: 'Darchula', provinceId: 7, lat: 29.852, lon: 80.531, elevationM: 1095, type: 'Highland Shelter', capacity: 950 },
];

export const HAZARD_EARLY_WARNING_RADIUS_KM: Record<HazardKind, number> = {
  flood: 120,
  landslide: 75,
  cyclone: 500,
  cold: 90,
};

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingCompass(lat1: number, lon1: number, lat2: number, lon2: number): string {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  const brng = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(brng / 45) % 8];
}

export interface RankedSafePoint extends SafePoint {
  distanceKm: number;
  elevationGainM: number;
  bearing: string;
  safetyScore: number;
}

/**
 * Selects the nearest safe point avoiding active danger/warning zones, favoring
 * elevated grounds for floods, hospitals/heated shelters for extreme cold/cyclones,
 * and open grounds away from steep slopes for landslides.
 */
export function rankSafePoints(
  lat: number,
  lon: number,
  originElevationM: number,
  hazard: HazardKind,
  activeHazards: HazardPoint[] = [],
): RankedSafePoint[] {
  const urgent = activeHazards.filter((h) => h.severity === 'danger' || h.severity === 'warning');

  const ranked = NEPAL_SAFE_POINTS.map((sp) => {
    const distanceKm = haversineKm(lat, lon, sp.lat, sp.lon);
    const elevationGainM = Math.round(sp.elevationM - originElevationM);
    const bearing = bearingCompass(lat, lon, sp.lat, sp.lon);

    let hazardPenaltyKm = 0;
    for (const h of urgent) {
      const d = haversineKm(sp.lat, sp.lon, h.lat, h.lon);
      if (d < 4) hazardPenaltyKm += 35;
      else if (d < 12) hazardPenaltyKm += 12;
      if (h.kind === 'flood' && typeof h.elevationM === 'number' && sp.elevationM < h.elevationM + 8) {
        hazardPenaltyKm += 25;
      }
    }

    let bonusKm = 0;
    if (hazard === 'flood' && elevationGainM > 40) bonusKm = 4;
    if ((hazard === 'cyclone' || hazard === 'cold') && (sp.type === 'Hospital' || sp.type === 'Highland Shelter')) bonusKm = 3;
    if (hazard === 'landslide' && sp.type === 'Open Ground') bonusKm = 3;

    const safetyScore = distanceKm + hazardPenaltyKm - bonusKm;
    return {
      ...sp,
      distanceKm: Number(distanceKm.toFixed(2)),
      elevationGainM,
      bearing,
      safetyScore: Number(safetyScore.toFixed(2)),
    };
  });

  ranked.sort((a, b) => a.safetyScore - b.safetyScore);
  return ranked;
}

export function buildFallbackRouteCoords(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): [number, number][] {
  const steps = 12;
  const coords: [number, number][] = [];
  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;
  const len = Math.hypot(dLat, dLon) || 1;
  const perpLat = (-dLon / len) * Math.min(0.012, len * 0.08);
  const perpLon = (dLat / len) * Math.min(0.012, len * 0.08);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arc = Math.sin(t * Math.PI);
    coords.push([
      Number((lat1 + dLat * t + perpLat * arc).toFixed(5)),
      Number((lon1 + dLon * t + perpLon * arc).toFixed(5)),
    ]);
  }
  return coords;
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
  source: HazardPoint['source'];
  timestampIso: string;
}

export function evaluateProximityHazards(
  userLat: number,
  userLon: number,
  userElevationM: number,
  hazards: HazardPoint[],
  nowMs: number = Date.now(),
): ApproachingHazardAlert[] {
  const month = new Date(nowMs).getMonth();
  const isMonsoonSeason = month >= 5 && month <= 8;
  const alerts: ApproachingHazardAlert[] = [];

  for (const h of hazards) {
    if (h.severity === 'normal') continue;
    const radiusKm = HAZARD_EARLY_WARNING_RADIUS_KM[h.kind];
    const distKm = haversineKm(userLat, userLon, h.lat, h.lon);
    if (distKm > radiusKm) continue;

    const lowerElevation = typeof h.elevationM === 'number' && userElevationM < h.elevationM + 40;
    const downstreamSouth = h.kind === 'flood' && userLat <= h.lat + 0.08;
    const downstreamOrLower = lowerElevation || downstreamSouth;

    const speedKph = h.kind === 'cyclone' ? 22 : h.kind === 'flood' ? 14 : h.kind === 'cold' ? 18 : 30;
    const etaMin = distKm < 3 ? 0 : Math.max(5, Math.round((distKm / speedKph) * 60));
    const bearing = bearingCompass(userLat, userLon, h.lat, h.lon);

    const kindLabel =
      h.kind === 'cyclone'
        ? 'Cyclone / Severe Storm'
        : h.kind === 'landslide'
          ? 'Landslide'
          : h.kind === 'cold'
            ? 'Extreme Cold'
            : 'Flood';
    const zoneTag =
      h.kind === 'cold'
        ? 'Unsafe cold exposure zone'
        : downstreamOrLower
          ? 'Lower/downstream zone'
          : 'Nearby early-warning corridor';
    const stayIndoors = isMonsoonSeason || h.kind === 'cyclone' || h.kind === 'cold' || h.severity === 'warning' || h.severity === 'danger';
    const stayText = stayIndoors
      ? h.kind === 'cold'
        ? ' Stay indoors in warm shelter and avoid prolonged outdoor exposure.'
        : ' Stay indoors and avoid unnecessary travel.'
      : '';

    alerts.push({
      hazardId: h.id,
      title: `${kindLabel} ${h.severity.toUpperCase()} · ${distKm.toFixed(1)} km ${bearing}`,
      kind: h.kind,
      severity: h.severity,
      distanceKm: Number(distKm.toFixed(1)),
      bearing,
      downstreamOrLower,
      estimatedEtaMinutes: etaMin,
      stayIndoors,
      message: `${h.title} (${distKm.toFixed(1)} km ${bearing}). ${zoneTag}. ${etaMin === 0 ? 'Active nearby.' : `Est. arrival ~${etaMin} min.`}${stayText}`,
      source: h.source,
      timestampIso: h.timestampIso,
    });
  }

  const rank: Record<AlertLevel, number> = { normal: 0, watch: 1, warning: 2, danger: 3 };
  alerts.sort((a, b) => rank[b.severity] - rank[a.severity] || a.distanceKm - b.distanceKm);
  return alerts;
}

export function isValidLatLon(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}
