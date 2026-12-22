import { HazardMaps, OverlayMode, TerrainGrid } from '../lib/types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number,
): [number, number, number] {
  const c = clamp(t, 0, 1);
  return [Math.round(lerp(r1, r2, c)), Math.round(lerp(g1, g2, c)), Math.round(lerp(b1, b2, c))];
}

/**
 * Generates a tileable grayscale micro-relief canvas for subtle PBR bump/roughness variation.
 */
export function createTerrainMicroReliefCanvas(res = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(res, res);
  const data = img.data;
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      // Pseudo-periodic rock/soil grain
      const n1 = Math.sin((x / res) * Math.PI * 16 + Math.cos((y / res) * Math.PI * 12)) * 0.5 + 0.5;
      const n2 = Math.cos((y / res) * Math.PI * 24 - Math.sin((x / res) * Math.PI * 18)) * 0.5 + 0.5;
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const grain = hash - Math.floor(hash);
      const val = Math.round(clamp(105 + n1 * 48 + n2 * 38 + grain * 55, 0, 255));
      const idx = (y * res + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates a layered geological strata cross-section texture for the sides of the 3D terrain slab.
 */
export function createStrataCanvas(w = 512, h = 128): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#3e4752');
  grad.addColorStop(0.18, '#303741');
  grad.addColorStop(0.42, '#242b34');
  grad.addColorStop(0.68, '#1a2028');
  grad.addColorStop(1, '#11161d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal sedimentary bands
  for (let y = 6; y < h; y += 9) {
    const alpha = 0.04 + ((y * 17) % 10) * 0.008;
    ctx.strokeStyle = y % 18 === 0 ? `rgba(180, 195, 212, ${alpha})` : `rgba(8, 12, 18, ${alpha + 0.05})`;
    ctx.lineWidth = y % 27 === 0 ? 2.5 : 1.2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const wave = Math.sin((x / w) * Math.PI * 4 + y * 0.17) * 2.2;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  return canvas;
}

/**
 * Generates a clean 2D aerial/satellite terrain canvas composited with the active overlay layer:
 * - satellite: real satellite imagery (if available) or realistic alpine/valley biome colors
 * - landslide: blends amber/orange/crimson steep-slope susceptibility zones + contours
 * - flood: blends cerulean inundation hazard zones + drainage channels + contours
 * - elevation: Swiss-topo inspired hypsometric relief shading + crisp contour intervals
 */
export function buildTerrainOverlayCanvas(
  terrain: TerrainGrid,
  hazards: HazardMaps,
  overlay: OverlayMode,
  existingCanvas?: HTMLCanvasElement,
): HTMLCanvasElement {
  const res = 512;
  const canvas = existingCanvas ?? document.createElement('canvas');
  if (canvas.width !== res || canvas.height !== res) {
    canvas.width = res;
    canvas.height = res;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  const { size, elevations, slopes, flow, minElevM, maxElevM, satelliteCanvas } = terrain;
  const { landslideRisk, floodDepthM } = hazards;
  const elevSpan = Math.max(10, maxElevM - minElevM);

  // If we have live Esri World Imagery tiles, draw them as the base canvas first
  let satPixels: Uint8ClampedArray | null = null;
  if (satelliteCanvas) {
    try {
      ctx.drawImage(satelliteCanvas, 0, 0, res, res);
      satPixels = ctx.getImageData(0, 0, res, res).data;
    } catch {
      satPixels = null;
    }
  }

  const out = ctx.createImageData(res, res);
  const px = out.data;

  // Contour interval tuned so ~10-14 crisp contour lines cross the terrain
  const contourStep = Math.max(25, Math.round(elevSpan / 12 / 25) * 25);

  for (let y = 0; y < res; y++) {
    const v = y / (res - 1);
    const fy = v * (size - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(size - 1, y0 + 1);
    const ty = fy - y0;

    for (let x = 0; x < res; x++) {
      const u = x / (res - 1);
      const fx = u * (size - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(size - 1, x0 + 1);
      const tx = fx - x0;

      const i00 = y0 * size + x0;
      const i10 = y0 * size + x1;
      const i01 = y1 * size + x0;
      const i11 = y1 * size + x1;

      const bilerp = (arr: Float32Array) => {
        const a = arr[i00] + (arr[i10] - arr[i00]) * tx;
        const b = arr[i01] + (arr[i11] - arr[i01]) * tx;
        return a + (b - a) * ty;
      };

      const elev = bilerp(elevations);
      const slope = bilerp(slopes);
      const wet = bilerp(flow);
      const lRisk = bilerp(landslideRisk);
      const fDepth = bilerp(floodDepthM);
      const eNorm = clamp((elev - minElevM) / elevSpan, 0, 1);

      let r = 0;
      let g = 0;
      let b = 0;

      const pIdx = (y * res + x) * 4;

      if (satPixels && overlay !== 'elevation') {
        r = satPixels[pIdx];
        g = satPixels[pIdx + 1];
        b = satPixels[pIdx + 2];
        // Slight crisp atmospheric desaturation on hazard views so overlays read clearly
        if (overlay === 'landslide' || overlay === 'flood') {
          const lum = r * 0.299 + g * 0.587 + b * 0.114;
          r = lerp(r, lum * 0.86, 0.42);
          g = lerp(g, lum * 0.88, 0.42);
          b = lerp(b, lum * 0.94, 0.42);
        }
      } else {
        // High-craft satellite aerial biome synthesizer with crisp depth & contrast
        if (eNorm < 0.16) {
          [r, g, b] = mixRgb(44, 78, 42, 56, 98, 52, eNorm / 0.16);
        } else if (eNorm < 0.46) {
          [r, g, b] = mixRgb(52, 92, 48, 34, 68, 42, (eNorm - 0.16) / 0.3);
        } else if (eNorm < 0.7) {
          [r, g, b] = mixRgb(44, 72, 46, 108, 96, 82, (eNorm - 0.46) / 0.24);
        } else if (eNorm < 0.87) {
          [r, g, b] = mixRgb(108, 96, 82, 134, 130, 128, (eNorm - 0.7) / 0.17);
        } else {
          [r, g, b] = mixRgb(176, 186, 200, 238, 244, 250, (eNorm - 0.87) / 0.13);
        }

        // Steep cliff rock exposure
        const rockMask = clamp((slope - 18) / 18, 0, 1);
        if (rockMask > 0.05) {
          [r, g, b] = mixRgb(r, g, b, 104, 92, 82, rockMask * 0.78);
        }

        // Subtle sunlit scree / valley texture variation
        const tex =
          Math.sin(u * 74 + Math.cos(v * 58) * 1.6) * 7 +
          Math.cos(u * 142 - v * 118) * 4.5;
        r = clamp(r + tex, 0, 255);
        g = clamp(g + tex * 0.95, 0, 255);
        b = clamp(b + tex * 0.85, 0, 255);

        // Drainage rivers in deepest converged channels
        if (wet > 0.74 && eNorm < 0.46) {
          const riverT = clamp((wet - 0.74) / 0.2, 0, 1);
          [r, g, b] = mixRgb(r, g, b, 24, 92, 136, riverT * 0.86);
        }

        // Mute base colors slightly on hazard overlays so safety zones remain clear
        if (overlay === 'landslide' || overlay === 'flood') {
          const lum = r * 0.299 + g * 0.587 + b * 0.114;
          r = lerp(r, lum * 0.76, 0.52);
          g = lerp(g, lum * 0.79, 0.52);
          b = lerp(b, lum * 0.86, 0.52);
        }
      }

      // Layer-specific coloring
      if (overlay === 'elevation') {
        // Refined Swiss/USGS hypsometric tint
        if (eNorm < 0.2) {
          [r, g, b] = mixRgb(34, 88, 72, 68, 132, 86, eNorm / 0.2);
        } else if (eNorm < 0.45) {
          [r, g, b] = mixRgb(68, 132, 86, 162, 174, 104, (eNorm - 0.2) / 0.25);
        } else if (eNorm < 0.7) {
          [r, g, b] = mixRgb(162, 174, 104, 182, 126, 84, (eNorm - 0.45) / 0.25);
        } else if (eNorm < 0.88) {
          [r, g, b] = mixRgb(182, 126, 84, 140, 130, 130, (eNorm - 0.7) / 0.18);
        } else {
          [r, g, b] = mixRgb(194, 200, 210, 242, 246, 250, (eNorm - 0.88) / 0.12);
        }
      } else if (overlay === 'landslide') {
        if (lRisk > 0.26) {
          if (lRisk < 0.48) {
            const t = (lRisk - 0.26) / 0.22;
            [r, g, b] = mixRgb(r, g, b, 245, 182, 42, t * 0.72);
          } else if (lRisk < 0.68) {
            const t = (lRisk - 0.48) / 0.2;
            [r, g, b] = mixRgb(245, 158, 11, 234, 88, 12, t * 0.9);
          } else {
            const t = clamp((lRisk - 0.68) / 0.26, 0, 1);
            [r, g, b] = mixRgb(234, 88, 12, 220, 38, 38, t);
          }
        }
      } else if (overlay === 'flood') {
        if (fDepth > 0.08) {
          const dT = clamp(fDepth / Math.max(8, elevSpan * 0.18), 0, 1);
          [r, g, b] = mixRgb(56, 189, 248, 14, 72, 168, dT);
          // Warn severely flooded pockets in crimson-violet tint
          if (fDepth > 2.5) {
            const dangerT = clamp((fDepth - 2.5) / 36, 0, 1);
            [r, g, b] = mixRgb(r, g, b, 220, 38, 62, dangerT * 0.58);
          }
        } else if (wet > 0.64 && eNorm < 0.46) {
          const wT = clamp((wet - 0.64) / 0.36, 0, 1);
          [r, g, b] = mixRgb(r, g, b, 56, 189, 248, wT * 0.62);
        }
      } else if (overlay === 'satellite') {
        // Subtle crimson alert tint only on heavily flooded or unsafe high-risk slopes
        if (fDepth > 2.5) {
          const dangerT = clamp((fDepth - 2.5) / 40, 0, 1);
          [r, g, b] = mixRgb(r, g, b, 225, 32, 54, dangerT * 0.42);
        } else if (lRisk >= 0.6) {
          const dangerT = clamp((lRisk - 0.6) / 0.35, 0, 1);
          [r, g, b] = mixRgb(r, g, b, 230, 42, 42, dangerT * 0.36);
        }
      }

      // Crisp subtle contour lines on analytical overlays (and faint reference on satellite)
      const mod = elev % contourStep;
      const distContour = Math.min(mod, contourStep - mod);
      const contourThreshold = overlay === 'elevation' ? contourStep * 0.085 : contourStep * 0.055;
      if (distContour < contourThreshold) {
        const major = Math.abs((elev % (contourStep * 4))) < contourStep * 0.12;
        if (overlay === 'elevation') {
          const strength = major ? 0.58 : 0.28;
          [r, g, b] = mixRgb(r, g, b, 24, 30, 38, strength);
        } else if (overlay === 'landslide' || overlay === 'flood') {
          const strength = major ? 0.32 : 0.14;
          [r, g, b] = mixRgb(r, g, b, 235, 242, 250, strength);
        }
      }

      px[pIdx] = Math.round(r);
      px[pIdx + 1] = Math.round(g);
      px[pIdx + 2] = Math.round(b);
      px[pIdx + 3] = 255;
    }
  }

  ctx.putImageData(out, 0, 0);

  // Drape real-world place names & boundaries directly onto the satellite 3D terrain
  if (terrain.labelsCanvas && overlay !== 'elevation') {
    try {
      ctx.save();
      ctx.globalAlpha = overlay === 'satellite' ? 0.88 : 0.62;
      ctx.drawImage(terrain.labelsCanvas, 0, 0, res, res);
      ctx.restore();
    } catch {
      // Ignore label compositing error
    }
  }

  return canvas;
}
