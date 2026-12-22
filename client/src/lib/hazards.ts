import {
  AlertSeverity,
  CurrentWeather,
  DailyForecast,
  HazardAlert,
  HazardMaps,
  SimulationParams,
  TerrainGrid,
} from './types';

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * Evaluates landslide susceptibility and flood inundation across the entire terrain grid.
 */
export function computeHazardMaps(
  terrain: TerrainGrid,
  rainfallMmHr: number,
  floodSurgePct: number,
  stormDrillActive: boolean,
): HazardMaps {
  const { size, elevations, slopes, flow, minElevM, maxElevM } = terrain;
  const count = size * size;
  const elevSpan = Math.max(10, maxElevM - minElevM);

  const effectiveRain = stormDrillActive ? Math.max(rainfallMmHr, 92) : rainfallMmHr;
  const effectiveSurge = stormDrillActive ? Math.max(floodSurgePct, 52) : floodSurgePct;

  // Soil saturation scales non-linearly with rainfall intensity
  const rainFactor = clamp01(effectiveRain / 110);
  const soilSaturation = clamp01(0.18 + Math.pow(rainFactor, 0.72) * 0.82);

  // Water level sits near the lowest valley/basin elevation plus storm/surge rise.
  // Cap floodBand on wide basins/country maps so normal dry weather does not flood whole valleys.
  const isCountryScale = terrain.spanMeters > 160000;
  const isWideBasin = terrain.spanMeters > 30000;
  const floodBand = isWideBasin ? Math.min(elevSpan, 1400) : elevSpan;
  const surgeFraction =
    0.008 + Math.pow(effectiveSurge / 100, 1.4) * 0.28 + rainFactor * 0.09;
  const waterLevelM = minElevM + floodBand * surgeFraction;

  const landslideRisk = new Float32Array(count);
  const floodDepthM = new Float32Array(count);

  let floodedCount = 0;
  let landslideHighCount = 0;

  // Compute 90th-percentile slope so susceptibility works on local gorges and country-scale DEMs
  const sampleStep = Math.max(1, Math.floor(count / 256));
  const sampledSlopes: number[] = [];
  for (let i = 0; i < count; i += sampleStep) sampledSlopes.push(slopes[i]);
  sampledSlopes.sort((a, b) => a - b);
  const p90Slope = sampledSlopes[Math.floor(sampledSlopes.length * 0.9)] ?? 24;
  const refSlope = isCountryScale ? Math.max(2.5, p90Slope) : Math.max(18, p90Slope);

  for (let i = 0; i < count; i++) {
    const elev = elevations[i];
    const slope = slopes[i];
    const wetness = flow[i];

    // Flood depth: below water level OR extreme drainage convergence during heavy rain
    let depth = Math.max(0, waterLevelM - elev);
    if (effectiveRain > 18 && wetness > 0.62) {
      const runoffLift = ((wetness - 0.62) / 0.38) * rainFactor * (floodBand * 0.08);
      const localWater = elev + runoffLift;
      if (localWater > elev && elev < minElevM + elevSpan * 0.42) {
        depth = Math.max(depth, runoffLift * 1.4);
      }
    }
    floodDepthM[i] = depth;
    if (depth > 0.15) floodedCount++;

    // Landslide susceptibility: steep slopes (absolute + relative to basin) + drainage convergence + soil saturation
    const absSlopeNorm = clamp01((slope - 11) / 24);
    const relSlopeNorm = clamp01((slope - refSlope * 0.48) / (refSlope * 0.52));
    const rawSlopeRisk = isCountryScale
      ? Math.max(0.03, relSlopeNorm * 0.85 + absSlopeNorm * 0.15)
      : Math.max(0.03, absSlopeNorm * 0.6 + relSlopeNorm * 0.4);
    const hydroLoad = 0.28 + wetness * 0.42 + soilSaturation * 0.68;
    const risk = clamp01(rawSlopeRisk * hydroLoad * (0.45 + rainFactor * 0.95));
    landslideRisk[i] = risk;
    if (risk >= 0.58) landslideHighCount++;
  }

  return {
    landslideRisk,
    floodDepthM,
    waterLevelM,
    floodedPct: Number(((floodedCount / count) * 100).toFixed(1)),
    landslideHighPct: Number(((landslideHighCount / count) * 100).toFixed(1)),
    soilSaturation: Number(soilSaturation.toFixed(2)),
  };
}

function maxSeverity(a: AlertSeverity, b: AlertSeverity): AlertSeverity {
  const rank: Record<AlertSeverity, number> = {
    advisory: 1,
    watch: 2,
    warning: 3,
    emergency: 4,
  };
  return rank[a] >= rank[b] ? a : b;
}

/**
 * Generates actionable weather and terrain alerts for Severe Storms, Landslides, and Floods
 * based on live forecast data combined with current hazard simulation inputs.
 */
export function evaluateHazardAlerts(
  current: CurrentWeather,
  daily: DailyForecast[],
  hazards: HazardMaps,
  params: SimulationParams,
): HazardAlert[] {
  const alerts: HazardAlert[] = [];
  const effectiveRain = params.stormDrillActive
    ? Math.max(params.rainfallMmHr, 92)
    : Math.max(current.precipitationMmHr, params.rainfallMmHr);
  const effectiveGust = params.stormDrillActive
    ? Math.max(current.windGustKph, 108)
    : current.windGustKph;
  const peakDayPrecip = daily.reduce((m, d) => Math.max(m, d.precipitationMm), 0);
  const peakDayGust = daily.reduce((m, d) => Math.max(m, d.gustMaxKph), 0);
  const isSimulated = params.stormDrillActive || params.rainfallMmHr > current.precipitationMmHr + 6 || params.floodSurgePct > 22;

  // 1. Severe Storm Alert
  let stormSev: AlertSeverity = 'advisory';
  if (effectiveGust >= 95 || effectiveRain >= 65 || current.weatherCode >= 95) {
    stormSev = 'emergency';
  } else if (effectiveGust >= 70 || effectiveRain >= 35 || peakDayGust >= 75) {
    stormSev = 'warning';
  } else if (effectiveGust >= 48 || peakDayPrecip >= 25 || effectiveRain >= 12) {
    stormSev = 'watch';
  }

  alerts.push({
    id: 'alert-storm',
    type: 'storm',
    severity: stormSev,
    title: 'Severe Storm',
    headline:
      stormSev === 'emergency'
        ? 'Damaging convective squalls and torrential rainfall active'
        : stormSev === 'warning'
          ? 'Strong wind gusts and heavy rain bands approaching'
          : stormSev === 'watch'
            ? 'Unsettled atmospheric front with gusty showers'
            : 'Conditions currently below severe storm threshold',
    detail:
      stormSev === 'emergency'
        ? 'Sustained downpour and high-altitude gusts exceed safe travel thresholds. Avoid exposed ridges and unsecured structures until the cell clears.'
        : 'Track 7-day peak rainfall and wind gusts carefully before crossing high passes or river bridges.',
    metrics: [
      { label: 'Rain Rate', value: `${Math.round(effectiveRain)} mm/hr` },
      { label: 'Wind Gusts', value: `${Math.round(effectiveGust)} km/h` },
      { label: '7-Day Peak', value: `${Math.round(peakDayPrecip)} mm` },
    ],
    actions:
      stormSev === 'emergency' || stormSev === 'warning'
        ? [
            'Move indoors to a reinforced shelter away from glass and steep cliffs.',
            'Expect localized power outages and reduced visibility on mountain roads.',
            'Verify your safest evacuation route before darkness or debris blockages.',
          ]
        : [
            'Monitor approaching rain bands in the 7-day forecast.',
            'Keep emergency lighting, charged radio, and water kit ready.',
          ],
    affectedAreaPct: stormSev === 'emergency' ? 100 : stormSev === 'warning' ? 68 : 28,
    source: isSimulated ? (current.isLive ? 'combined' : 'simulated') : 'live',
  });

  // 2. Landslide Alert
  let slideSev: AlertSeverity = 'advisory';
  if (hazards.landslideHighPct >= 18 || (hazards.soilSaturation >= 0.8 && hazards.landslideHighPct >= 10)) {
    slideSev = 'emergency';
  } else if (hazards.landslideHighPct >= 11 || hazards.soilSaturation >= 0.65) {
    slideSev = 'warning';
  } else if (hazards.landslideHighPct >= 5 || hazards.soilSaturation >= 0.45) {
    slideSev = 'watch';
  }

  alerts.push({
    id: 'alert-landslide',
    type: 'landslide',
    severity: slideSev,
    title: 'Landslide Risk',
    headline:
      slideSev === 'emergency'
        ? 'Critical slope saturation — debris flows likely on steep cuts'
        : slideSev === 'warning'
          ? 'Elevated slope instability detected across drainage gullies'
          : slideSev === 'watch'
            ? 'Localized rockfall possible on steeper highway embankments'
            : 'Slopes stable under current moisture load',
    detail: `Terrain model identifies ${hazards.landslideHighPct.toFixed(1)}% of surveyed slopes above the critical shear threshold with ${Math.round(hazards.soilSaturation * 100)}% estimated soil saturation.`,
    metrics: [
      { label: 'Soil Saturation', value: `${Math.round(hazards.soilSaturation * 100)}%` },
      { label: 'Critical Slopes', value: `${hazards.landslideHighPct.toFixed(1)}%` },
      { label: 'Trigger Rain', value: `${Math.round(effectiveRain)} mm/hr` },
    ],
    actions:
      slideSev === 'emergency' || slideSev === 'warning'
        ? [
            'Evacuate dwellings beneath steep slopes, cliff edges, or ravine mouths.',
            'Listen for cracking timber or rumbling boulders — move laterally out of the path.',
            'Follow the emerald safe route which avoids gradients above 22°.',
          ]
        : [
            'Inspect slope drainage channels for standing runoff or tension cracks.',
            'Avoid parking below steep rock faces after heavy overnight rain.',
          ],
    affectedAreaPct: hazards.landslideHighPct,
    source: isSimulated ? 'simulated' : 'live',
  });

  // 3. Flood Alert
  let floodSev: AlertSeverity = 'advisory';
  if (hazards.floodedPct >= 14 || params.floodSurgePct >= 65) {
    floodSev = 'emergency';
  } else if (hazards.floodedPct >= 8 || params.floodSurgePct >= 40) {
    floodSev = 'warning';
  } else if (hazards.floodedPct >= 3.5 || effectiveRain >= 22) {
    floodSev = 'watch';
  }

  alerts.push({
    id: 'alert-flood',
    type: 'flood',
    severity: floodSev,
    title: 'Flood Inundation',
    headline:
      floodSev === 'emergency'
        ? 'Rapid valley inundation — low-lying crossings submerged'
        : floodSev === 'warning'
          ? 'Rising channel runoff approaching floodplain margins'
          : floodSev === 'watch'
            ? 'Ponding expected along river bends and basin floors'
            : 'Water levels remain within normal channel capacity',
    detail: `Simulated floodwater elevation at ${Math.round(hazards.waterLevelM)} m places ${hazards.floodedPct.toFixed(1)}% of the basin under standing or fast-moving water.`,
    metrics: [
      { label: 'Flooded Area', value: `${hazards.floodedPct.toFixed(1)}%` },
      { label: 'Water Stage', value: `${Math.round(hazards.waterLevelM)} m` },
      { label: 'Surge Input', value: `${Math.round(params.floodSurgePct)}%` },
    ],
    actions:
      floodSev === 'emergency' || floodSev === 'warning'
        ? [
            'Move immediately to designated ridge or plateau shelters above flood stage.',
            'Never walk or drive through submerged roads or fast drainage channels.',
            'Shut off main utilities if water approaches your ground floor.',
          ]
        : [
            'Keep clear of dry creek beds during distant mountain thunderstorms.',
            'Switch terrain overlay to Flood Zones to preview inundation expansion.',
          ],
    affectedAreaPct: hazards.floodedPct,
    source: isSimulated ? 'simulated' : 'live',
  });

  // Sort highest severity first
  const order: Record<AlertSeverity, number> = {
    emergency: 4,
    warning: 3,
    watch: 2,
    advisory: 1,
  };
  return alerts.sort((a, b) => order[b.severity] - order[a.severity]);
}

export function getOverallSeverity(alerts: HazardAlert[]): AlertSeverity {
  return alerts.reduce<AlertSeverity>((acc, a) => maxSeverity(acc, a.severity), 'advisory');
}

export interface HazardHotspot {
  u: number;
  v: number;
  kind: 'flood' | 'landslide';
  intensity: number; // 0..1
  elevationM: number;
}

/**
 * Selects well-separated heavily flooded or high-risk landslide hotspot centers
 * to drive expanding 3D red warning ripple rings on the terrain surface.
 */
export function findHazardHotspots(
  terrain: TerrainGrid,
  hazards: HazardMaps,
  maxCount = 12,
): HazardHotspot[] {
  const { size, elevations } = terrain;
  const { floodDepthM, landslideRisk } = hazards;
  const step = Math.max(2, Math.floor(size / 36));
  const margin = Math.max(3, Math.floor(size * 0.05));

  const candidates: { gx: number; gz: number; kind: 'flood' | 'landslide'; intensity: number; elev: number }[] = [];

  for (let gz = margin; gz < size - margin; gz += step) {
    for (let gx = margin; gx < size - margin; gx += step) {
      const idx = gz * size + gx;
      const depth = floodDepthM[idx];
      const slide = landslideRisk[idx];

      // Flag deeply flooded areas (>= 12 m on huge basins or >= 2.5 m) or high landslide risk (>= 0.56)
      const floodScore = depth > 1.5 ? Math.min(1, depth / 48) : 0;
      const slideScore = slide >= 0.54 ? Math.min(1, (slide - 0.35) / 0.65) : 0;

      if (floodScore >= 0.25 && floodScore >= slideScore) {
        candidates.push({ gx, gz, kind: 'flood', intensity: floodScore, elev: elevations[idx] });
      } else if (slideScore >= 0.3) {
        candidates.push({ gx, gz, kind: 'landslide', intensity: slideScore, elev: elevations[idx] });
      }
    }
  }

  candidates.sort((a, b) => b.intensity - a.intensity);

  const minSep = size * 0.11;
  const chosen: HazardHotspot[] = [];
  for (const c of candidates) {
    if (chosen.length >= maxCount) break;
    const u = c.gx / (size - 1);
    const v = c.gz / (size - 1);
    const farEnough = chosen.every(
      (k) => Math.hypot((k.u - u) * (size - 1), (k.v - v) * (size - 1)) >= minSep,
    );
    if (farEnough) {
      chosen.push({
        u,
        v,
        kind: c.kind,
        intensity: Number(c.intensity.toFixed(2)),
        elevationM: Math.round(c.elev),
      });
    }
  }

  return chosen;
}

