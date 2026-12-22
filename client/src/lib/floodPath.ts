import { GeoLocation, TerrainGrid } from './types';
import { latLonToTileFloat } from './terrainMath';

export type LandCoverClass = 'water' | 'forest' | 'farmland' | 'urban' | 'rock' | 'snow';

export interface LandscapeAnalysis {
  /** Fraction [0..1] of terrain covered by each satellite-inferred land cover class */
  breakdown: Record<LandCoverClass, number>;
  /** Mean surface runoff coefficient [0.2..0.95] inferred from satellite land cover */
  meanRunoffCoeff: number;
  /** Concise summary label of the dominant landscape */
  dominantLabel: string;
  /** Plain-language flood behavior note based on satellite landscape */
  hydrologyNote: string;
  /** Grid of per-cell runoff multipliers matching width*height (or terrain.size) */
  runoffGrid?: Float32Array;
}

export interface FloodPathLine {
  id: string;
  /** Normalized terrain coordinates along the predicted downhill flood channel */
  points: { u: number; v: number; elevationM: number; intensity: number }[];
  /** Peak downstream flow accumulation along this channel [0..1] */
  strength: number;
}

/**
 * Returns the exact Web Mercator tile window for a location.
 */
export function getLocationTileWindow(location: GeoLocation): {
  zoom: number;
  xMin: number;
  yMin: number;
  cols: number;
  rows: number;
} {
  if (location.tileWindow) return location.tileWindow;
  const zoom = location.zoom;
  const centerFloat = latLonToTileFloat(location.lat, location.lon, zoom);
  return {
    zoom,
    xMin: Math.floor(centerFloat.x - 0.5),
    yMin: Math.floor(centerFloat.y - 0.5),
    cols: 2,
    rows: 2,
  };
}

/**
 * Converts a normalized terrain coordinate (u, v) in [0..1] back to real-world lat/lon
 * matching the exact Web Mercator tile window used by loadSatelliteTerrain().
 */
export function uvToLatLon(
  u: number,
  v: number,
  location: GeoLocation,
): { lat: number; lon: number } {
  if (location.bounds) {
    const { north, south, west, east } = location.bounds;
    const lon = west + u * (east - west);
    const lat = north - v * (north - south);
    return {
      lat: Number(lat.toFixed(5)),
      lon: Number(lon.toFixed(5)),
    };
  }
  const win = getLocationTileWindow(location);
  const n = Math.pow(2, win.zoom);

  const tx = win.xMin + u * win.cols;
  const ty = win.yMin + v * win.rows;

  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return {
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
  };
}

/**
 * Converts real-world lat/lon into normalized terrain UV [0..1] within the location's bounds or tile window.
 */
export function latLonToUv(
  lat: number,
  lon: number,
  location: GeoLocation,
): { u: number; v: number } {
  if (location.bounds) {
    const { north, south, west, east } = location.bounds;
    return {
      u: Math.max(0.02, Math.min(0.98, (lon - west) / (east - west))),
      v: Math.max(0.02, Math.min(0.98, (north - lat) / (north - south))),
    };
  }
  const win = getLocationTileWindow(location);
  const tf = latLonToTileFloat(lat, lon, win.zoom);
  return {
    u: Math.max(0.02, Math.min(0.98, (tf.x - win.xMin) / win.cols)),
    v: Math.max(0.02, Math.min(0.98, (tf.y - win.yMin) / win.rows)),
  };
}

export function formatCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
}

/**
 * Initial compass bearing in degrees [0..360) from one lat/lon point to another.
 */
export function computeBearingDeg(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
): number {
  const toRad = Math.PI / 180;
  const phi1 = fromLat * toRad;
  const phi2 = toLat * toRad;
  const dLam = (toLon - fromLon) * toRad;
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  return (Math.atan2(y, x) * 180) / Math.PI >= 0
    ? Math.round((Math.atan2(y, x) * 180) / Math.PI)
    : Math.round((Math.atan2(y, x) * 180) / Math.PI + 360);
}

export function degToCompass(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

/**
 * Classifies a single satellite RGB pixel into a land cover category and runoff coefficient.
 */
export function classifySatellitePixel(
  r: number,
  g: number,
  b: number,
): { kind: LandCoverClass; runoff: number } {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  // Snow / glacier
  if (lum > 196 && sat < 0.22) {
    return { kind: 'snow', runoff: 0.72 };
  }
  // Open water / river
  if (b > r + 14 && b >= g - 4 && lum < 135) {
    return { kind: 'water', runoff: 0.96 };
  }
  // Dense dark vegetation / forest
  if (g > r + 6 && g > b + 4 && lum < 118) {
    return { kind: 'forest', runoff: 0.3 };
  }
  // Meadow / farmland / light vegetation
  if (g > b + 10 && g >= r - 6 && lum >= 92 && lum < 178) {
    return { kind: 'farmland', runoff: 0.48 };
  }
  // Bright low-saturation built-up / urban impervious surface
  if (sat < 0.16 && lum >= 115 && lum <= 196) {
    return { kind: 'urban', runoff: 0.88 };
  }
  // Exposed rock / barren soil / landslide scar
  return { kind: 'rock', runoff: 0.76 };
}

/**
 * Analyzes real satellite imagery pixels (RGBA Uint8ClampedArray) to infer terrain land cover
 * and estimate surface runoff sensitivity for flood prediction.
 */
export function analyzeSatellitePixels(
  pixels: Uint8ClampedArray,
  gridSize = 0,
  width = 0,
  height = 0,
): LandscapeAnalysis {
  const counts: Record<LandCoverClass, number> = {
    water: 0,
    forest: 0,
    farmland: 0,
    urban: 0,
    rock: 0,
    snow: 0,
  };

  let runoffSum = 0;
  let total = 0;
  const stride = Math.max(1, Math.floor(pixels.length / 4 / 8000)) * 4;
  for (let i = 0; i < pixels.length; i += stride) {
    const res = classifySatellitePixel(pixels[i], pixels[i + 1], pixels[i + 2]);
    counts[res.kind]++;
    runoffSum += res.runoff;
    total++;
  }

  let runoffGrid: Float32Array | undefined;
  if (gridSize > 0 && width > 0 && height > 0) {
    runoffGrid = new Float32Array(gridSize * gridSize);
    for (let gz = 0; gz < gridSize; gz++) {
      const py = Math.min(height - 1, Math.round((gz / (gridSize - 1)) * (height - 1)));
      for (let gx = 0; gx < gridSize; gx++) {
        const px = Math.min(width - 1, Math.round((gx / (gridSize - 1)) * (width - 1)));
        const idx = (py * width + px) * 4;
        runoffGrid[gz * gridSize + gx] = classifySatellitePixel(
          pixels[idx],
          pixels[idx + 1],
          pixels[idx + 2],
        ).runoff;
      }
    }
  }

  const safeTotal = Math.max(1, total);
  const breakdown: Record<LandCoverClass, number> = {
    water: Number((counts.water / safeTotal).toFixed(3)),
    forest: Number((counts.forest / safeTotal).toFixed(3)),
    farmland: Number((counts.farmland / safeTotal).toFixed(3)),
    urban: Number((counts.urban / safeTotal).toFixed(3)),
    rock: Number((counts.rock / safeTotal).toFixed(3)),
    snow: Number((counts.snow / safeTotal).toFixed(3)),
  };

  const meanRunoffCoeff = Number((runoffSum / safeTotal).toFixed(2));
  const sorted = (Object.entries(breakdown) as [LandCoverClass, number][]).sort((a, b) => b[1] - a[1]);
  const top = sorted[0][0];

  const labels: Record<LandCoverClass, string> = {
    water: 'River & Water Basin',
    forest: 'Forested Mountain Basin',
    farmland: 'Terraced Valley & Meadow',
    urban: 'Dense Urban Basin',
    rock: 'Exposed Rock & Escarpment',
    snow: 'High-Alpine Glacial Ridge',
  };

  const hydrologyNote =
    breakdown.urban > 0.22
      ? 'High impervious urban cover accelerates flash-flood pooling along valley streets.'
      : breakdown.forest > 0.38
        ? 'Forested slopes buffer light rain but channel debris flows in steep ravines during cloudbursts.'
        : breakdown.rock > 0.35 || breakdown.snow > 0.25
          ? 'Exposed rock and high ridges shed runoff rapidly into narrow drainage gorges.'
          : 'Mixed valley cover directs surge runoff swiftly into the main river channel.';

  return {
    breakdown,
    meanRunoffCoeff,
    dominantLabel: labels[top],
    hydrologyNote,
    runoffGrid,
  };
}

/**
 * Predicts landscape land cover from a live satellite canvas (or elevation fallback if unavailable).
 */
export function inferLandscapeFromTerrain(terrain: TerrainGrid): LandscapeAnalysis {
  if (terrain.satelliteCanvas) {
    try {
      const ctx = terrain.satelliteCanvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const w = terrain.satelliteCanvas.width;
        const h = terrain.satelliteCanvas.height;
        const data = ctx.getImageData(0, 0, w, h).data;
        return analyzeSatellitePixels(data, terrain.size, w, h);
      }
    } catch {
      // Fall through to DEM inference
    }
  }

  // Fallback derived from elevation & slope distributions
  const count = terrain.size * terrain.size;
  const span = Math.max(10, terrain.maxElevM - terrain.minElevM);
  const counts: Record<LandCoverClass, number> = {
    water: 0,
    forest: 0,
    farmland: 0,
    urban: 0,
    rock: 0,
    snow: 0,
  };
  const runoffGrid = new Float32Array(count);
  let runoffSum = 0;

  for (let i = 0; i < count; i++) {
    const eNorm = (terrain.elevations[i] - terrain.minElevM) / span;
    const slope = terrain.slopes[i];
    let kind: LandCoverClass = 'forest';
    let r = 0.36;
    if (terrain.flow[i] > 0.78 && eNorm < 0.35) {
      kind = 'water';
      r = 0.96;
    } else if (eNorm > 0.85) {
      kind = 'snow';
      r = 0.72;
    } else if (slope > 22 || eNorm > 0.65) {
      kind = 'rock';
      r = 0.76;
    } else if (eNorm < 0.24) {
      kind = 'farmland';
      r = 0.48;
    }
    counts[kind]++;
    runoffGrid[i] = r;
    runoffSum += r;
  }

  return {
    breakdown: {
      water: Number((counts.water / count).toFixed(3)),
      forest: Number((counts.forest / count).toFixed(3)),
      farmland: Number((counts.farmland / count).toFixed(3)),
      urban: Number((counts.urban / count).toFixed(3)),
      rock: Number((counts.rock / count).toFixed(3)),
      snow: Number((counts.snow / count).toFixed(3)),
    },
    meanRunoffCoeff: Number((runoffSum / count).toFixed(2)),
    dominantLabel: 'Montane Valley Terrain',
    hydrologyNote: 'Drainage pathways converge from upper ridges into the primary valley floor.',
    runoffGrid,
  };
}

/**
 * Predicts the dominant downhill flood and flash-runoff flow paths across the 3D DEM
 * using D8 steepest-descent tracing from high-convergence upper valley headwaters.
 */
export function predictFloodPaths(terrain: TerrainGrid, maxPaths = 8): FloodPathLine[] {
  const { size, elevations, flow, minElevM, maxElevM } = terrain;
  const elevSpan = Math.max(10, maxElevM - minElevM);

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  // Collect headwater seeds in upper slopes so downhill channels trace all the way to valley floors
  const seeds: { gx: number; gz: number; score: number }[] = [];
  const step = Math.max(3, Math.floor(size / 22));
  for (let gz = step; gz < size - step; gz += step) {
    for (let gx = step; gx < size - step; gx += step) {
      const idx = gz * size + gx;
      const eNorm = (elevations[idx] - minElevM) / elevSpan;
      if (eNorm >= 0.36 && eNorm <= 0.92 && flow[idx] >= 0.05) {
        seeds.push({ gx, gz, score: eNorm * 0.65 + flow[idx] * 0.35 });
      }
    }
  }
  seeds.sort((a, b) => b.score - a.score);

  const chosenSeeds: typeof seeds = [];
  const minSeedDist = Math.max(10, Math.floor(size * 0.14));
  for (const s of seeds) {
    if (chosenSeeds.length >= maxPaths) break;
    if (chosenSeeds.every((c) => Math.hypot(c.gx - s.gx, c.gz - s.gz) >= minSeedDist)) {
      chosenSeeds.push(s);
    }
  }

  const paths: FloodPathLine[] = [];
  chosenSeeds.forEach((seed, pIdx) => {
    const visited = new Uint8Array(size * size);
    const pts: FloodPathLine['points'] = [];
    let cx = seed.gx;
    let cz = seed.gz;
    let peakFlow = 0;

    for (let stepIdx = 0; stepIdx < size * 1.4; stepIdx++) {
      const idx = cz * size + cx;
      if (visited[idx]) break;
      visited[idx] = 1;
      const f = flow[idx];
      if (f > peakFlow) peakFlow = f;
      pts.push({
        u: cx / (size - 1),
        v: cz / (size - 1),
        elevationM: elevations[idx],
        intensity: f,
      });

      let bestNx = -1;
      let bestNz = -1;
      let bestDrop = 0;
      const curElev = elevations[idx];
      for (let d = 0; d < 8; d++) {
        const nx = cx + dirs[d][0];
        const nz = cz + dirs[d][1];
        if (nx < 1 || nz < 1 || nx >= size - 1 || nz >= size - 1) continue;
        const nIdx = nz * size + nx;
        const dist = d < 4 ? 1 : Math.SQRT2;
        const drop = (curElev - elevations[nIdx]) / dist;
        if (drop > bestDrop) {
          bestDrop = drop;
          bestNx = nx;
          bestNz = nz;
        }
      }
      if (bestNx < 0) break;
      cx = bestNx;
      cz = bestNz;
    }

    if (pts.length >= 6) {
      paths.push({
        id: `flood-path-${pIdx + 1}`,
        points: pts,
        strength: Number(peakFlow.toFixed(2)),
      });
    }
  });

  return paths;
}
