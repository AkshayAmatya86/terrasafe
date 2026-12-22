import { GeoLocation, TerrainGrid } from './types';

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

/**
 * Converts geographic latitude/longitude to fractional Web Mercator tile coordinates.
 */
export function latLonToTileFloat(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

export function latLonToTile(lat: number, lon: number, zoom: number): TileCoord {
  const f = latLonToTileFloat(lat, lon, zoom);
  const n = Math.pow(2, zoom);
  return {
    z: zoom,
    x: ((Math.floor(f.x) % n) + n) % n,
    y: Math.max(0, Math.min(n - 1, Math.floor(f.y))),
  };
}

/**
 * Ground resolution in meters per pixel at a latitude and Web Mercator zoom level.
 */
export function metersPerTile(lat: number, zoom: number): number {
  const earthCircumference = 40075016.686;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  return (earthCircumference * Math.max(0.15, cosLat)) / Math.pow(2, zoom);
}

/**
 * Decodes AWS Terrarium elevation tile RGB pixels into meters above sea level.
 * Formula: (R * 256 + G + B / 256) - 32768
 */
export function decodeTerrariumElevation(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Bilinear height sampling on a row-major TerrainGrid for normalized coordinates u,v in [0..1].
 */
export function sampleGridValue(
  values: Float32Array,
  size: number,
  u: number,
  v: number,
): number {
  const cu = Math.max(0, Math.min(1, u));
  const cv = Math.max(0, Math.min(1, v));
  const x = cu * (size - 1);
  const y = cv * (size - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(size - 1, x0 + 1);
  const y1 = Math.min(size - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;

  const v00 = values[y0 * size + x0];
  const v10 = values[y0 * size + x1];
  const v01 = values[y1 * size + x0];
  const v11 = values[y1 * size + x1];

  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * ty;
}

/**
 * Computes slope (degrees) from elevations using central finite differences.
 */
export function computeSlopeGrid(
  elevations: Float32Array,
  size: number,
  cellMeters: number,
): Float32Array {
  const slopes = new Float32Array(size * size);
  const safeCell = Math.max(1, cellMeters);

  for (let z = 0; z < size; z++) {
    const z0 = Math.max(0, z - 1);
    const z1 = Math.min(size - 1, z + 1);
    const dzSpan = (z1 - z0) * safeCell;

    for (let x = 0; x < size; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(size - 1, x + 1);
      const dxSpan = (x1 - x0) * safeCell;

      const dzdx = (elevations[z * size + x1] - elevations[z * size + x0]) / dxSpan;
      const dzdz = (elevations[z1 * size + x] - elevations[z0 * size + x]) / dzSpan;
      const grad = Math.sqrt(dzdx * dzdx + dzdz * dzdz);
      slopes[z * size + x] = (Math.atan(grad) * 180) / Math.PI;
    }
  }
  return slopes;
}

/**
 * Computes a fast topographic wetness / drainage convergence proxy [0..1]
 * using downhill D8-style accumulation sorted from highest to lowest cell.
 */
export function computeFlowAccumulation(elevations: Float32Array, size: number): Float32Array {
  const count = size * size;
  const accum = new Float32Array(count);
  accum.fill(1);

  const indices = new Int32Array(count);
  for (let i = 0; i < count; i++) indices[i] = i;
  indices.sort((a, b) => elevations[b] - elevations[a]);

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

  for (let k = 0; k < count; k++) {
    const idx = indices[k];
    const x = idx % size;
    const z = (idx - x) / size;
    const e = elevations[idx];

    let bestIdx = -1;
    let bestDrop = 0;

    for (let d = 0; d < 8; d++) {
      const nx = x + dirs[d][0];
      const nz = z + dirs[d][1];
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const nIdx = nz * size + nx;
      const dist = d < 4 ? 1 : Math.SQRT2;
      const drop = (e - elevations[nIdx]) / dist;
      if (drop > bestDrop) {
        bestDrop = drop;
        bestIdx = nIdx;
      }
    }

    if (bestIdx >= 0) {
      accum[bestIdx] += accum[idx];
    }
  }

  // Log-normalize accumulation so valley channels and basins stand out clearly
  const flow = new Float32Array(count);
  let maxLog = 0.0001;
  for (let i = 0; i < count; i++) {
    const l = Math.log1p(accum[i]);
    flow[i] = l;
    if (l > maxLog) maxLog = l;
  }
  for (let i = 0; i < count; i++) {
    flow[i] = Math.min(1, flow[i] / maxLog);
  }
  return flow;
}

function hash2D(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function ridgedFbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq, seed + i * 31) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / norm;
}

/**
 * Generates a deterministic, geographically authentic TerrainGrid fallback when live
 * satellite DEM tiles cannot be fetched (offline, CORS, or timeout).
 */
export function buildSynthesizedTerrain(location: GeoLocation, size = 129): TerrainGrid {
  const elevations = new Float32Array(size * size);
  const seed = Math.abs(Math.round(location.lat * 1000 + location.lon * 100)) % 997;
  const cols = location.tileWindow?.cols ?? 2;
  const rows = location.tileWindow?.rows ?? 2;
  const aspectRatio = cols / rows;
  // Match real Web Mercator tile window dimensions exactly so proportions stay 1:1
  const spanMeters = location.tileWindow
    ? Math.round(metersPerTile(location.lat, location.tileWindow.zoom) * cols)
    : location.archetype === 'nepal'
      ? Math.round(metersPerTile(location.lat, location.zoom) * cols * 0.85)
      : Math.min(12500, Math.max(8500, metersPerTile(location.lat, location.zoom) * 0.65));
  const cellMeters = spanMeters / (size - 1);

  let minElevM = Infinity;
  let maxElevM = -Infinity;

  for (let gz = 0; gz < size; gz++) {
    const v = gz / (size - 1);
    const nz = v - 0.5;
    for (let gx = 0; gx < size; gx++) {
      const u = gx / (size - 1);
      const nx = u - 0.5;

      const r = Math.sqrt(nx * nx + nz * nz);
      const base = fbm(u * 3.8, v * 3.8, seed, 5);
      const ridge = ridgedFbm(u * 4.5, v * 4.5, seed + 11, 4);
      const detail = fbm(u * 12, v * 12, seed + 47, 3) * 0.14;

      let h = 0;
      if (location.archetype === 'nepal') {
        // North-to-south physiographic belt: flat southern Terai plains rising across mid-hills to NW-SE Himalayan spine
        const diag = Math.max(0, Math.min(1, 1 - v - (u - 0.48) * 0.34));
        const terai = Math.pow(diag, 2.3);
        const midHills = Math.exp(-Math.pow(diag - 0.42, 2) / 0.045) * (0.14 + ridge * 0.16);
        const himalSpine = Math.exp(-Math.pow(diag - 0.82, 2) / 0.032) * (0.34 + ridge * 0.42);
        const valleys = Math.abs(Math.sin(u * Math.PI * 5.6 + base * 1.4)) * 0.06;
        h = Math.max(0.004, terai * 0.42 + midHills + himalSpine - valleys * diag + detail * 0.12);
      } else if (location.archetype === 'valley') {
        // Rim mountains surrounding a meandering central river basin
        const bowl = Math.pow(Math.min(1, r * 1.95), 1.65);
        const meander = 0.08 * Math.sin(v * Math.PI * 2.4 + 0.5);
        const riverDist = Math.abs(u - 0.5 - meander);
        const channel = Math.exp(-(riverDist * riverDist) / 0.0085);
        h = (bowl * 0.72 + ridge * 0.42 + base * 0.25 + detail) * (1 - channel * 0.78);
        h = Math.max(0.02, h - channel * 0.14);
      } else if (location.archetype === 'volcano') {
        // Dramatic central stratovolcano cone with radial drainage canyons
        const angle = Math.atan2(nz, nx);
        const gullies = 0.5 + 0.5 * Math.sin(angle * 9 + fbm(u * 6, v * 6, seed, 2) * 3.2);
        const cone = Math.exp(-(r * r) / 0.085);
        const crater = Math.exp(-(r * r) / 0.0045) * 0.22;
        const skirt = (1 - cone) * (base * 0.28 + ridge * 0.24);
        h = Math.max(0, cone * (0.98 - gullies * 0.13) - crater + skirt + detail * 0.8);
      } else if (location.archetype === 'alpine') {
        // Steep glaciated U-shaped valley carved between sharp peaks
        const bend = 0.09 * Math.cos(v * Math.PI * 2.1);
        const valleyDist = Math.abs(u - 0.5 - bend);
        const trough = Math.pow(Math.min(1, valleyDist * 2.8), 1.45);
        h = trough * (0.48 + ridge * 0.62) + base * 0.16 + detail * 0.9;
      } else if (location.archetype === 'coastal') {
        // Western ocean shelf rising steeply into coastal ridge canyons
        const landMask = Math.max(0, Math.min(1, (u - 0.26) / 0.16));
        const smoothLand = landMask * landMask * (3 - 2 * landMask);
        const canyon = Math.sin(v * Math.PI * 5.2 + base * 2.5) * 0.09;
        h = smoothLand * (0.14 + Math.pow(Math.max(0, u - 0.26), 0.72) * (0.72 + ridge * 0.55) + canyon + detail);
      } else {
        // Highland caldera basin with volcanic rim & central lake depression
        const rim = Math.exp(-Math.pow(r - 0.34, 2) / 0.022);
        const lakeDip = Math.exp(-(r * r) / 0.032) * 0.36;
        const outer = fbm(u * 4.2, v * 4.2, seed + 5, 4);
        h = Math.max(0.02, 0.26 + rim * (0.55 + ridge * 0.38) - lakeDip + outer * 0.25 + detail);
      }

      const elev = location.baseElevationM + h * location.reliefM;
      elevations[gz * size + gx] = elev;
      if (elev < minElevM) minElevM = elev;
      if (elev > maxElevM) maxElevM = elev;
    }
  }

  const slopes = computeSlopeGrid(elevations, size, cellMeters);
  const flow = computeFlowAccumulation(elevations, size);

  return {
    size,
    elevations,
    slopes,
    flow,
    minElevM,
    maxElevM,
    spanMeters,
    cellMeters,
    aspectRatio,
    source: 'synthesized-dem',
    imagerySource: 'synthesized-aerial',
    satelliteCanvas: null,
  };
}

/**
 * Generates a TerrainGrid from a raw elevation Float32Array (e.g. decoded from Terrarium tiles).
 */
export function finalizeTerrainGrid(
  elevations: Float32Array,
  size: number,
  spanMeters: number,
  source: 'satellite-dem' | 'synthesized-dem',
  imagerySource: 'satellite-imagery' | 'synthesized-aerial',
  satelliteCanvas: HTMLCanvasElement | null = null,
  labelsCanvas: HTMLCanvasElement | null = null,
  aspectRatio = 1,
): TerrainGrid {
  let minElevM = Infinity;
  let maxElevM = -Infinity;
  for (let i = 0; i < elevations.length; i++) {
    const e = elevations[i];
    if (e < minElevM) minElevM = e;
    if (e > maxElevM) maxElevM = e;
  }
  // Ensure non-degenerate elevation span for flat coastal plains
  if (maxElevM - minElevM < 2) {
    maxElevM = minElevM + 2;
  }
  const cellMeters = spanMeters / (size - 1);
  const slopes = computeSlopeGrid(elevations, size, cellMeters);
  const flow = computeFlowAccumulation(elevations, size);
  return {
    size,
    elevations,
    slopes,
    flow,
    minElevM,
    maxElevM,
    spanMeters,
    cellMeters,
    aspectRatio,
    source,
    imagerySource,
    satelliteCanvas,
    labelsCanvas,
  };
}

/**
 * Loads an image with CORS and timeout so slow/blocked satellite tile hosts fail gracefully.
 */
function loadImageWithTimeout(url: string, timeoutMs = 7000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.src = '';
      reject(new Error(`Timeout loading ${url}`));
    }, timeoutMs);

    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error(`Failed loading ${url}`));
    };
    img.src = url;
  });
}

/**
 * Fetches real 2x2 satellite DEM (AWS Terrarium), satellite imagery (Esri World Imagery),
 * and transparent reference labels (Esri World Boundaries & Places) centered around `location`.
 */
export async function loadSatelliteTerrain(
  location: GeoLocation,
  gridSize = 129,
): Promise<TerrainGrid> {
  const win = location.tileWindow ?? (() => {
    const z = location.zoom;
    const cf = latLonToTileFloat(location.lat, location.lon, z);
    return {
      zoom: z,
      xMin: Math.floor(cf.x - 0.5),
      yMin: Math.floor(cf.y - 0.5),
      cols: 2,
      rows: 2,
    };
  })();

  const { zoom, xMin, yMin, cols, rows } = win;
  const maxTileIdx = Math.pow(2, zoom);
  const spanMeters = metersPerTile(location.lat, zoom) * cols;
  const aspectRatio = cols / rows;

  const tileOffsets: [number, number][] = [];
  for (let dy = 0; dy < rows; dy++) {
    for (let dx = 0; dx < cols; dx++) {
      tileOffsets.push([dx, dy]);
    }
  }

  // Fetch DEM, Satellite imagery, and real place-name reference labels in parallel
  const demPromises = tileOffsets.map(([dx, dy]) => {
    const tx = (((xMin + dx) % maxTileIdx) + maxTileIdx) % maxTileIdx;
    const ty = Math.max(0, Math.min(maxTileIdx - 1, yMin + dy));
    return loadImageWithTimeout(
      `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tx}/${ty}.png`,
      14000,
    );
  });

  const imgPromises = tileOffsets.map(([dx, dy]) => {
    const tx = (((xMin + dx) % maxTileIdx) + maxTileIdx) % maxTileIdx;
    const ty = Math.max(0, Math.min(maxTileIdx - 1, yMin + dy));
    return loadImageWithTimeout(
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`,
      14000,
    );
  });

  const lblPromises = tileOffsets.map(([dx, dy]) => {
    const tx = (((xMin + dx) % maxTileIdx) + maxTileIdx) % maxTileIdx;
    const ty = Math.max(0, Math.min(maxTileIdx - 1, yMin + dy));
    return loadImageWithTimeout(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${zoom}/${ty}/${tx}`,
      14000,
    );
  });

  const [demResults, imgResults, lblResults] = await Promise.all([
    Promise.allSettled(demPromises),
    Promise.allSettled(imgPromises),
    Promise.allSettled(lblPromises),
  ]);

  const anyImgOk = imgResults.some((r) => r.status === 'fulfilled');
  const okDemCount = demResults.filter((r) => r.status === 'fulfilled').length;
  const enoughDemOk = okDemCount >= Math.max(1, Math.ceil(demResults.length * 0.75));
  const anyLblOk = lblResults.some((r) => r.status === 'fulfilled');

  const canvasW = cols * 256;
  const canvasH = rows * 256;

  let satelliteCanvas: HTMLCanvasElement | null = null;
  if (anyImgOk) {
    try {
      const c = document.createElement('canvas');
      c.width = canvasW;
      c.height = canvasH;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#18242e';
        ctx.fillRect(0, 0, canvasW, canvasH);
        tileOffsets.forEach(([dx, dy], i) => {
          const res = imgResults[i];
          if (res.status === 'fulfilled') {
            ctx.drawImage(res.value, dx * 256, dy * 256, 256, 256);
          }
        });
        satelliteCanvas = c;
      }
    } catch {
      satelliteCanvas = null;
    }
  }

  let labelsCanvas: HTMLCanvasElement | null = null;
  if (anyLblOk) {
    try {
      const lc = document.createElement('canvas');
      lc.width = canvasW;
      lc.height = canvasH;
      const lctx = lc.getContext('2d');
      if (lctx) {
        tileOffsets.forEach(([dx, dy], i) => {
          const res = lblResults[i];
          if (res.status === 'fulfilled') {
            lctx.drawImage(res.value, dx * 256, dy * 256, 256, 256);
          }
        });
        labelsCanvas = lc;
      }
    } catch {
      labelsCanvas = null;
    }
  }

  if (enoughDemOk) {
    try {
      const demCanvas = document.createElement('canvas');
      demCanvas.width = canvasW;
      demCanvas.height = canvasH;
      const ctx = demCanvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const fulfilledIdx = demResults
          .map((r, i) => (r.status === 'fulfilled' ? i : -1))
          .filter((i) => i >= 0);
        tileOffsets.forEach(([dx, dy], i) => {
          const res = demResults[i];
          if (res.status === 'fulfilled') {
            ctx.drawImage(res.value, dx * 256, dy * 256, 256, 256);
          } else if (fulfilledIdx.length > 0) {
            // Fill any single slow edge tile from the nearest fulfilled neighbor
            let bestI = fulfilledIdx[0];
            let bestD = Infinity;
            for (const j of fulfilledIdx) {
              const d = Math.hypot(tileOffsets[j][0] - dx, tileOffsets[j][1] - dy);
              if (d < bestD) {
                bestD = d;
                bestI = j;
              }
            }
            const neighbor = demResults[bestI];
            if (neighbor.status === 'fulfilled') {
              ctx.drawImage(neighbor.value, dx * 256, dy * 256, 256, 256);
            }
          }
        });
        const pixels = ctx.getImageData(0, 0, canvasW, canvasH).data;
        const elevations = new Float32Array(gridSize * gridSize);

        for (let gz = 0; gz < gridSize; gz++) {
          const py = Math.min(canvasH - 1, Math.round((gz / (gridSize - 1)) * (canvasH - 1)));
          for (let gx = 0; gx < gridSize; gx++) {
            const px = Math.min(canvasW - 1, Math.round((gx / (gridSize - 1)) * (canvasW - 1)));
            const pIdx = (py * canvasW + px) * 4;
            elevations[gz * gridSize + gx] = decodeTerrariumElevation(
              pixels[pIdx],
              pixels[pIdx + 1],
              pixels[pIdx + 2],
            );
          }
        }

        // Smooth single-pixel noise lightly while preserving Himalayan peaks and ridges
        const smoothed = new Float32Array(elevations.length);
        for (let gz = 0; gz < gridSize; gz++) {
          for (let gx = 0; gx < gridSize; gx++) {
            let sum = 0;
            let w = 0;
            for (let dz = -1; dz <= 1; dz++) {
              const nz = gz + dz;
              if (nz < 0 || nz >= gridSize) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const nx = gx + dx;
                if (nx < 0 || nx >= gridSize) continue;
                const weight = dx === 0 && dz === 0 ? 4 : dx === 0 || dz === 0 ? 2 : 1;
                sum += elevations[nz * gridSize + nx] * weight;
                w += weight;
              }
            }
            smoothed[gz * gridSize + gx] = sum / w;
          }
        }

        return finalizeTerrainGrid(
          smoothed,
          gridSize,
          spanMeters,
          'satellite-dem',
          satelliteCanvas ? 'satellite-imagery' : 'synthesized-aerial',
          satelliteCanvas,
          labelsCanvas,
          aspectRatio,
        );
      }
    } catch {
      // Fall through to synthesized DEM if canvas read is tainted or blocked
    }
  }

  // Fallback synthesized terrain preserving optional satellite/label canvases if loaded
  const synth = buildSynthesizedTerrain(location, gridSize);
  if (satelliteCanvas) {
    synth.satelliteCanvas = satelliteCanvas;
    synth.imagerySource = 'satellite-imagery';
  }
  if (labelsCanvas) {
    synth.labelsCanvas = labelsCanvas;
  }
  return synth;
}
