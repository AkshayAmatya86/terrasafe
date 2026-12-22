import { latLonToUv } from './floodPath';
import {
  EvacuationRoute,
  GeoLocation,
  HazardMaps,
  RouteProfileSample,
  RouteStep,
  ShelterPoint,
  TerrainGrid,
} from './types';

class MinHeap {
  private keys: number[] = [];
  private scores: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, score: number): void {
    const keys = this.keys;
    const scores = this.scores;
    keys.push(key);
    scores.push(score);
    let i = keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent] <= scores[i]) break;
      [scores[parent], scores[i]] = [scores[i], scores[parent]];
      [keys[parent], keys[i]] = [keys[i], keys[parent]];
      i = parent;
    }
  }

  pop(): number {
    const keys = this.keys;
    const scores = this.scores;
    const top = keys[0];
    const lastK = keys.pop()!;
    const lastS = scores.pop()!;
    if (keys.length > 0) {
      keys[0] = lastK;
      scores[0] = lastS;
      let i = 0;
      const len = keys.length;
      while (true) {
        let best = i;
        const left = i * 2 + 1;
        const right = left + 1;
        if (left < len && scores[left] < scores[best]) best = left;
        if (right < len && scores[right] < scores[best]) best = right;
        if (best === i) break;
        [scores[i], scores[best]] = [scores[best], scores[i]];
        [keys[i], keys[best]] = [keys[best], keys[i]];
        i = best;
      }
    }
    return top;
  }
}

/**
 * Identifies safe shelter sites: uses real-world named rescue hubs when provided on the location
 * (e.g. Whole Nepal map), otherwise picks 3 well-separated high-ground dry ridge plateaus.
 */
export function selectSafeShelters(
  terrain: TerrainGrid,
  hazards: HazardMaps,
  location?: GeoLocation,
): ShelterPoint[] {
  const { size, elevations, slopes, minElevM, maxElevM } = terrain;
  const { landslideRisk, floodDepthM, waterLevelM } = hazards;

  if (location?.presetShelters && location.presetShelters.length > 0) {
    return location.presetShelters.map((def) => {
      const projected =
        typeof def.u === 'number' && typeof def.v === 'number'
          ? { u: def.u, v: def.v }
          : latLonToUv(def.lat, def.lon, location);
      const gx = Math.max(1, Math.min(size - 2, Math.round(projected.u * (size - 1))));
      const gz = Math.max(1, Math.min(size - 2, Math.round(projected.v * (size - 1))));
      const idx = gz * size + gx;
      const elev = elevations[idx];
      const slope = slopes[idx];
      const safe = floodDepthM[idx] < 0.15 && landslideRisk[idx] < 0.62;
      return {
        id: def.id,
        name: def.name,
        kind: def.kind,
        gx,
        gz,
        u: typeof def.u === 'number' ? projected.u : gx / (size - 1),
        v: typeof def.v === 'number' ? projected.v : gz / (size - 1),
        elevationM: Math.round(elev),
        slopeDeg: Number(slope.toFixed(1)),
        capacity: def.capacity,
        isSafe: safe,
      };
    });
  }

  const elevSpan = Math.max(10, maxElevM - minElevM);
  const margin = Math.max(6, Math.floor(size * 0.08));
  const minSep = Math.floor(size * 0.28);

  const candidates: {
    gx: number;
    gz: number;
    score: number;
    elev: number;
    slope: number;
    safe: boolean;
  }[] = [];

  // Sample every 3 cells for speed & broad coverage
  for (let gz = margin; gz < size - margin; gz += 3) {
    for (let gx = margin; gx < size - margin; gx += 3) {
      const idx = gz * size + gx;
      const elev = elevations[idx];
      const slope = slopes[idx];
      const flood = floodDepthM[idx];
      const lRisk = landslideRisk[idx];

      // Favor elevated flat plateaus clearly above flood stage and free of landslide risk
      const elevRatio = (elev - minElevM) / elevSpan;
      const safe = flood < 0.05 && elev > waterLevelM + 8 && lRisk < 0.48 && slope < 26;
      const idealElevScore = 1 - Math.abs(elevRatio - 0.68) * 1.4;
      const flatnessScore = Math.max(0, 1 - slope / 28);
      const safetyPenalty = (flood > 0.05 ? 4 : 0) + lRisk * 2.8 + (slope > 24 ? 1.8 : 0);

      const score = idealElevScore * 1.6 + flatnessScore * 1.45 - safetyPenalty;
      candidates.push({ gx, gz, score, elev, slope, safe });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const chosen: typeof candidates = [];
  for (const c of candidates) {
    if (chosen.length >= 3) break;
    const farEnough = chosen.every((k) => Math.hypot(k.gx - c.gx, k.gz - c.gz) >= minSep);
    if (farEnough) chosen.push(c);
  }

  // Fallback if terrain is unusually small or constrained
  if (chosen.length === 0 && candidates.length > 0) {
    chosen.push(candidates[0]);
  }

  const names: { name: string; kind: ShelterPoint['kind']; capacity: number }[] = [
    { name: 'North Ridge Shelter', kind: 'Ridge Shelter', capacity: 320 },
    { name: 'Highland Medical Post', kind: 'Medical Station', capacity: 180 },
    { name: 'Plateau Helipad Zone', kind: 'Helipad Zone', capacity: 240 },
  ];

  return chosen.map((c, idx) => ({
    id: `shelter-${idx + 1}`,
    name: names[idx]?.name ?? `Safe Zone ${idx + 1}`,
    kind: names[idx]?.kind ?? 'Assembly Plateau',
    gx: c.gx,
    gz: c.gz,
    u: c.gx / (size - 1),
    v: c.gz / (size - 1),
    elevationM: Math.round(c.elev),
    slopeDeg: Number(c.slope.toFixed(1)),
    capacity: names[idx]?.capacity ?? 200,
    isSafe: c.safe,
  }));
}

function bearingLabel(dx: number, dz: number): string {
  // +X is East, -Z is North in world space
  const deg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return 'North';
  if (deg < 67.5) return 'Northeast';
  if (deg < 112.5) return 'East';
  if (deg < 157.5) return 'Southeast';
  if (deg < 202.5) return 'South';
  if (deg < 247.5) return 'Southwest';
  if (deg < 292.5) return 'West';
  return 'Northwest';
}

/**
 * Runs a terrain-aware A* evacuation pathfinder from normalized (startU, startV)
 * to a target Safe Shelter, minimizing travel distance while strongly avoiding
 * floodwater, landslide zones, and steep grades.
 */
export function computeEvacuationRoute(
  terrain: TerrainGrid,
  hazards: HazardMaps,
  startU: number,
  startV: number,
  targetShelter: ShelterPoint,
): EvacuationRoute {
  const { size, elevations, slopes, cellMeters } = terrain;
  const { landslideRisk, floodDepthM } = hazards;
  const count = size * size;

  const sGx = Math.max(0, Math.min(size - 1, Math.round(startU * (size - 1))));
  const sGz = Math.max(0, Math.min(size - 1, Math.round(startV * (size - 1))));
  const tGx = targetShelter.gx;
  const tGz = targetShelter.gz;

  const startIdx = sGz * size + sGx;
  const goalIdx = tGz * size + tGx;

  const gScore = new Float32Array(count);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(count);
  cameFrom.fill(-1);
  const closed = new Uint8Array(count);

  const open = new MinHeap();
  gScore[startIdx] = 0;
  open.push(startIdx, Math.hypot(tGx - sGx, tGz - sGz));

  const dirs = [
    [-1, 0, 1],
    [1, 0, 1],
    [0, -1, 1],
    [0, 1, 1],
    [-1, -1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, 1, Math.SQRT2],
  ];

  let avoidedHazardCells = 0;
  let reached = false;
  let iterations = 0;
  const maxIterations = count * 4;

  while (open.size > 0 && iterations++ < maxIterations) {
    const current = open.pop();
    if (closed[current]) continue;
    if (current === goalIdx) {
      reached = true;
      break;
    }
    closed[current] = 1;

    const cx = current % size;
    const cz = (current - cx) / size;
    const cElev = elevations[current];

    for (let d = 0; d < 8; d++) {
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (closed[nIdx]) continue;

      const stepDist = dirs[d][2];
      const nElev = elevations[nIdx];
      const elevDiff = nElev - cElev;
      const stepSlopeDeg =
        (Math.atan(Math.abs(elevDiff) / (stepDist * Math.max(1, cellMeters))) * 180) / Math.PI;
      const localSlope = Math.max(slopes[nIdx], stepSlopeDeg);
      const lRisk = landslideRisk[nIdx];
      const depth = floodDepthM[nIdx];

      // Strongly penalize flooded cells, steep landslide terrain, and extreme grades
      let penalty = 1.0;
      if (depth > 0.15) {
        penalty += depth > 1.2 ? 32 : 12 + depth * 12;
        avoidedHazardCells++;
      }
      if (lRisk > 0.42) {
        penalty += Math.pow((lRisk - 0.35) / 0.65, 2) * 18;
        if (lRisk > 0.62) avoidedHazardCells++;
      }
      if (localSlope > 18) {
        penalty += Math.pow((localSlope - 18) / 14, 2) * 6.5;
      }
      if (localSlope > 36) {
        penalty += 22;
      }
      // Mild preference for climbing gently out of low valleys rather than dipping back in
      if (elevDiff < -2) {
        penalty += 0.35;
      }

      const tentativeG = gScore[current] + stepDist * penalty;
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        const h = Math.hypot(tGx - nx, tGz - nz);
        open.push(nIdx, tentativeG + h);
      }
    }
  }

  // Reconstruct grid path
  const rawIndices: number[] = [];
  if (reached) {
    let cur = goalIdx;
    while (cur !== -1) {
      rawIndices.push(cur);
      if (cur === startIdx) break;
      cur = cameFrom[cur];
    }
    rawIndices.reverse();
  } else {
    // Graceful direct fallback line sampled on grid if completely surrounded
    const steps = Math.max(12, Math.round(Math.hypot(tGx - sGx, tGz - sGz)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const gx = Math.round(sGx + (tGx - sGx) * t);
      const gz = Math.round(sGz + (tGz - sGz) * t);
      rawIndices.push(gz * size + gx);
    }
  }

  const points = rawIndices.map((idx) => {
    const gx = idx % size;
    const gz = (idx - gx) / size;
    return {
      gx,
      gz,
      u: gx / (size - 1),
      v: gz / (size - 1),
      elevationM: elevations[idx],
      slopeDeg: slopes[idx],
    };
  });

  // Compute route metrics
  let totalDistM = 0;
  let elevGainM = 0;
  let elevLossM = 0;
  let maxSlopeDeg = 0;
  let floodedSteps = 0;
  let slideSteps = 0;
  const profile: RouteProfileSample[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const idx = p.gz * size + p.gx;
    if (floodDepthM[idx] > 0.2) floodedSteps++;
    if (landslideRisk[idx] >= 0.65) slideSteps++;
    if (p.slopeDeg > maxSlopeDeg) maxSlopeDeg = p.slopeDeg;

    if (i > 0) {
      const prev = points[i - 1];
      const segM = Math.hypot(p.gx - prev.gx, p.gz - prev.gz) * cellMeters;
      totalDistM += segM;
      const dE = p.elevationM - prev.elevationM;
      if (dE > 0) elevGainM += dE;
      else elevLossM += Math.abs(dE);
    }

    if (i === 0 || i === points.length - 1 || i % Math.max(1, Math.floor(points.length / 28)) === 0) {
      profile.push({
        distanceKm: Number((totalDistM / 1000).toFixed(2)),
        elevationM: Math.round(p.elevationM),
        slopeDeg: Number(p.slopeDeg.toFixed(1)),
        risk: Number(
          Math.min(1, Math.max(landslideRisk[idx], floodDepthM[idx] > 0.2 ? 0.9 : 0)).toFixed(2),
        ),
      });
    }
  }

  // Build concise compass turn-by-turn segments (max 4 legs)
  const steps: RouteStep[] = [];
  const legCount = Math.min(4, Math.max(1, Math.floor(points.length / 8)));
  const chunk = Math.max(1, Math.floor((points.length - 1) / legCount));
  for (let l = 0; l < legCount; l++) {
    const i0 = l * chunk;
    const i1 = l === legCount - 1 ? points.length - 1 : Math.min(points.length - 1, (l + 1) * chunk);
    if (i1 <= i0) continue;
    const a = points[i0];
    const b = points[i1];
    const segM = Math.round(Math.hypot(b.gx - a.gx, b.gz - a.gz) * cellMeters);
    const dE = Math.round(b.elevationM - a.elevationM);
    const dir = bearingLabel(b.gx - a.gx, b.gz - a.gz);
    steps.push({
      direction: l === legCount - 1 ? `Head ${dir} to shelter` : `Proceed ${dir}`,
      distanceM: segM,
      elevationDeltaM: dE,
      note:
        dE > 30
          ? 'Steady uphill climb away from drainage basin'
          : dE < -30
            ? 'Controlled descent across stable ridge'
            : 'Traversing level high ground',
    });
  }

  // Naismith's rule: 4.5 km/h base pace + 1 minute per 10m climb
  const etaMinutes = Math.max(
    4,
    Math.round((totalDistM / 1000 / 4.5) * 60 + elevGainM / 10),
  );

  let riskSummary: EvacuationRoute['riskSummary'] = 'Safe';
  let notes = 'Clear upland path avoiding active floodwater and critical landslide slopes.';
  if (floodedSteps > 2 || slideSteps > 4) {
    riskSummary = 'Compromised';
    notes = 'Origin is surrounded by hazards; traverse with extreme caution toward ridge.';
  } else if (floodedSteps > 0 || slideSteps > 0 || maxSlopeDeg > 28) {
    riskSummary = 'Caution';
    notes = 'Short exposed segment unavoidable near origin — move briskly to higher ground.';
  }

  return {
    shelter: targetShelter,
    startGx: sGx,
    startGz: sGz,
    startU: sGx / (size - 1),
    startV: sGz / (size - 1),
    startElevM: Math.round(elevations[startIdx]),
    points,
    totalDistanceKm: Number((totalDistM / 1000).toFixed(2)),
    elevationGainM: Math.round(elevGainM),
    elevationLossM: Math.round(elevLossM),
    maxSlopeDeg: Number(maxSlopeDeg.toFixed(1)),
    etaMinutes,
    avoidedHazardCells,
    riskSummary,
    notes,
    profile,
    steps,
  };
}

export interface RouteRecommendation {
  bestRoute: EvacuationRoute;
  reason: string;
}

/**
 * Evaluates every candidate shelter hub from the user's start position and recommends
 * the single best route balancing hazard avoidance, safety status, slope, and distance.
 */
export function recommendBestRoute(
  terrain: TerrainGrid,
  hazards: HazardMaps,
  startU: number,
  startV: number,
  shelters: ShelterPoint[],
): RouteRecommendation | null {
  if (shelters.length === 0) return null;

  let best: EvacuationRoute | null = null;
  let bestScore = Infinity;

  for (const s of shelters) {
    const r = computeEvacuationRoute(terrain, hazards, startU, startV, s);
    const statusPenalty =
      r.riskSummary === 'Safe' ? 0 : r.riskSummary === 'Caution' ? 45 : 140;
    const hubSafetyPenalty = s.isSafe ? 0 : 80;
    const slopePenalty = Math.max(0, r.maxSlopeDeg - 18) * 1.4;
    const distWeight = r.totalDistanceKm * 0.65;
    const score = statusPenalty + hubSafetyPenalty + slopePenalty + distWeight;
    if (score < bestScore) {
      bestScore = score;
      best = r;
    }
  }

  if (!best) return null;

  const reason =
    best.riskSummary === 'Safe'
      ? `Recommended: ${best.shelter.name} offers the safest low-slope corridor (${best.maxSlopeDeg}° max), avoiding ${best.avoidedHazardCells} flood/slide cells.`
      : best.riskSummary === 'Caution'
        ? `Recommended: ${best.shelter.name} is the best viable option (${best.totalDistanceKm} km) with shortest exposure to rising water and steep terrain.`
        : `Urgent advisory: ${best.shelter.name} is the closest elevated hub — evacuate uphill immediately and avoid valley rivers.`;

  return { bestRoute: best, reason };
}
