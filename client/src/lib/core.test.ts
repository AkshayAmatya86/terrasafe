import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEvacuationRoute, selectSafeShelters } from './evacuation';
import { computeHazardMaps, evaluateHazardAlerts, getOverallSeverity } from './hazards';
import { PRESET_LOCATIONS } from './regions';
import {
  buildSynthesizedTerrain,
  computeSlopeGrid,
  decodeTerrariumElevation,
  finalizeTerrainGrid,
  latLonToTile,
  metersPerTile,
  sampleGridValue,
} from './terrainMath';
import { buildRegionalWeatherFallback, decodeWmoCode } from './weatherApi';

test('decodeTerrariumElevation decodes sea level and alpine elevation accurately', () => {
  // 128 * 256 + 0 + 0 - 32768 = 0m
  assert.equal(decodeTerrariumElevation(128, 0, 0), 0);
  // 135 * 256 + 100 + 128/256 - 32768 = 34560 + 100.5 - 32768 = 1892.5m
  assert.equal(decodeTerrariumElevation(135, 100, 128), 1892.5);
  // Below sea level: 127 * 256 + 156 - 32768 = -100m
  assert.equal(decodeTerrariumElevation(127, 156, 0), -100);
});

test('Web Mercator tile coordinate conversion stays inside valid bounds', () => {
  const ktm = latLonToTile(27.7172, 85.324, 11);
  assert.equal(ktm.z, 11);
  assert.ok(ktm.x >= 0 && ktm.x < Math.pow(2, 11));
  assert.ok(ktm.y >= 0 && ktm.y < Math.pow(2, 11));
  assert.ok(metersPerTile(27.7172, 11) > 10000);
  assert.ok(metersPerTile(46.8523, 11) < metersPerTile(0, 11));
});

test('computeSlopeGrid identifies flat plane vs 45-degree incline', () => {
  const size = 5;
  const flat = new Float32Array(size * size).fill(500);
  const flatSlopes = computeSlopeGrid(flat, size, 100);
  assert.equal(flatSlopes[12], 0);

  const ramp = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      ramp[z * size + x] = x * 100; // rises 100m per 100m cell -> 45 degrees
    }
  }
  const rampSlopes = computeSlopeGrid(ramp, size, 100);
  assert.ok(Math.abs(rampSlopes[12] - 45) < 0.01, `expected ~45 deg, got ${rampSlopes[12]}`);
});

test('sampleGridValue performs bilinear interpolation accurately', () => {
  const grid = new Float32Array([0, 10, 20, 30]);
  assert.equal(sampleGridValue(grid, 2, 0, 0), 0);
  assert.equal(sampleGridValue(grid, 2, 1, 1), 30);
  assert.equal(sampleGridValue(grid, 2, 0.5, 0.5), 15);
});

test('hazards and alerts escalate under severe storm simulation', () => {
  const loc = PRESET_LOCATIONS[0];
  const terrain = buildSynthesizedTerrain(loc, 49);
  const weather = buildRegionalWeatherFallback(loc);

  const calmHazards = computeHazardMaps(terrain, 2, 5, false);
  const stormHazards = computeHazardMaps(terrain, 120, 68, true);

  assert.ok(stormHazards.waterLevelM > calmHazards.waterLevelM);
  assert.ok(stormHazards.floodedPct > calmHazards.floodedPct);
  assert.ok(stormHazards.soilSaturation > calmHazards.soilSaturation);
  assert.ok(stormHazards.landslideHighPct >= calmHazards.landslideHighPct);

  const stormAlerts = evaluateHazardAlerts(weather.current, weather.daily, stormHazards, {
    rainfallMmHr: 120,
    floodSurgePct: 68,
    exaggeration: 1.2,
    stormDrillActive: true,
    overlay: 'landslide',
  });

  assert.equal(stormAlerts.length, 3);
  assert.equal(getOverallSeverity(stormAlerts), 'emergency');
  assert.ok(stormAlerts.some((a) => a.type === 'storm'));
  assert.ok(stormAlerts.some((a) => a.type === 'landslide'));
  assert.ok(stormAlerts.some((a) => a.type === 'flood'));
});

test('A* evacuation route navigates around a central flooded basin to dry high ground', () => {
  const size = 25;
  const elev = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      // Create a deep flooded pit in the exact center between (3,12) and (21,12)
      const dx = x - 12;
      const dz = z - 12;
      const dist = Math.hypot(dx, dz);
      const pit = dist < 4.5 ? -80 : 0;
      elev[z * size + x] = 200 + x * 4 + (z === 0 || z === size - 1 ? 120 : 0) + pit;
    }
  }

  const terrain = finalizeTerrainGrid(elev, size, 2400, 'synthesized-dem', 'synthesized-aerial');
  const hazards = computeHazardMaps(terrain, 20, 42, false);
  const shelters = selectSafeShelters(terrain, hazards);
  assert.ok(shelters.length >= 1);

  const target = {
    id: 'goal',
    name: 'East Ridge',
    kind: 'Ridge Shelter' as const,
    gx: 21,
    gz: 12,
    u: 21 / (size - 1),
    v: 12 / (size - 1),
    elevationM: Math.round(elev[12 * size + 21]),
    slopeDeg: 4,
    capacity: 200,
    isSafe: true,
  };

  const route = computeEvacuationRoute(terrain, hazards, 3 / (size - 1), 12 / (size - 1), target);
  assert.ok(route.points.length > 10);
  assert.ok(route.totalDistanceKm > 0);
  assert.ok(route.etaMinutes >= 4);
  assert.ok(route.profile.length >= 2);
  assert.ok(route.steps.length >= 1);

  // Verify the route successfully detours around the flooded center cell (12, 12)
  const enteredPit = route.points.some((p) => Math.hypot(p.gx - 12, p.gz - 12) < 3.5);
  assert.equal(enteredPit, false, 'evacuation route must route around flooded central basin');
});

test('decodeWmoCode and regional fallback produce valid 7-day forecast', () => {
  assert.equal(decodeWmoCode(0).kind, 'clear');
  assert.equal(decodeWmoCode(95).kind, 'thunderstorm');
  const bundle = buildRegionalWeatherFallback(PRESET_LOCATIONS[1]);
  assert.equal(bundle.daily.length, 7);
  assert.ok(Number.isFinite(bundle.current.temperatureC));
});

test('satellite landscape classifier, flood path predictor, and GPS projection work accurately', async () => {
  const {
    classifySatellitePixel,
    computeBearingDeg,
    predictFloodPaths,
    uvToLatLon,
  } = await import('./floodPath');

  assert.equal(classifySatellitePixel(30, 80, 35).kind, 'forest');
  assert.equal(classifySatellitePixel(20, 55, 110).kind, 'water');
  assert.equal(classifySatellitePixel(230, 234, 240).kind, 'snow');
  assert.equal(classifySatellitePixel(155, 152, 150).kind, 'urban');

  const ktm = PRESET_LOCATIONS.find((p) => p.id === 'ktm-lalitpur') ?? PRESET_LOCATIONS[0];
  const centerGps = uvToLatLon(0.5, 0.5, ktm);
  assert.ok(Math.abs(centerGps.lat - ktm.lat) < 0.05);
  assert.ok(Math.abs(centerGps.lon - ktm.lon) < 0.05);

  const bearingNorth = computeBearingDeg(27.7, 85.3, 27.8, 85.3);
  assert.ok(bearingNorth >= 358 || bearingNorth <= 2);

  const terrain = buildSynthesizedTerrain(ktm, 65);
  const paths = predictFloodPaths(terrain, 6);
  assert.ok(paths.length >= 2, 'should trace multiple downhill flood channels');
  paths.forEach((fp) => {
    assert.ok(fp.points.length >= 6);
    // Streamline flows downhill from start to finish
    assert.ok(fp.points[fp.points.length - 1].elevationM <= fp.points[0].elevationM);
  });
});

test('whole Nepal map covers 4x3 mosaic with real hubs and best route advice', async () => {
  const { NEPAL_WHOLE_MAP } = await import('./regions');
  const { latLonToUv, uvToLatLon } = await import('./floodPath');
  const { recommendBestRoute } = await import('./evacuation');

  assert.equal(NEPAL_WHOLE_MAP.tileWindow?.cols, 4);
  assert.equal(NEPAL_WHOLE_MAP.tileWindow?.rows, 3);
  assert.ok((NEPAL_WHOLE_MAP.presetShelters?.length ?? 0) >= 5);

  // Round-trip projection check for Kathmandu
  const ktmUv = latLonToUv(27.7172, 85.324, NEPAL_WHOLE_MAP);
  assert.ok(ktmUv.u > 0.3 && ktmUv.u < 0.8);
  assert.ok(ktmUv.v > 0.3 && ktmUv.v < 0.8);
  const ktmBack = uvToLatLon(ktmUv.u, ktmUv.v, NEPAL_WHOLE_MAP);
  assert.ok(Math.abs(ktmBack.lat - 27.7172) < 0.05);
  assert.ok(Math.abs(ktmBack.lon - 85.324) < 0.05);

  const nepalTerrain = buildSynthesizedTerrain(NEPAL_WHOLE_MAP, 65);
  assert.ok(Math.abs((nepalTerrain.aspectRatio ?? 1) - 4 / 3) < 0.01);

  const hazards = computeHazardMaps(nepalTerrain, 55, 25, false);
  const hubs = selectSafeShelters(nepalTerrain, hazards, NEPAL_WHOLE_MAP);
  assert.equal(hubs.length, NEPAL_WHOLE_MAP.presetShelters?.length);

  // Starting near Pokhara should advise Pokhara Rescue Base as the best route
  const pokharaUv = latLonToUv(28.2096, 83.9856, NEPAL_WHOLE_MAP);
  const rec = recommendBestRoute(nepalTerrain, hazards, pokharaUv.u, pokharaUv.v, hubs);
  assert.ok(rec !== null);
  assert.equal(rec.bestRoute.shelter.id, 'pokhara-hub');
  assert.ok(rec.reason.length > 20);
});

test('Kathmandu flat road map preserves attached image aspect ratio and exact landmark hubs', async () => {
  const { KATHMANDU_LALITPUR } = await import('./regions');
  const { latLonToUv, uvToLatLon } = await import('./floodPath');

  assert.equal(KATHMANDU_LALITPUR.mapImageSrc, '/assets/aistudio/Screenshot_2026-12-20_143513_13cce82d.png');
  assert.ok(Math.abs((KATHMANDU_LALITPUR.mapImageAspect ?? 0) - 1270 / 507) < 0.001);
  assert.ok(KATHMANDU_LALITPUR.bounds !== undefined);
  assert.equal(KATHMANDU_LALITPUR.presetShelters?.length, 6);

  // Verify linear bounds round-trip inside the attached Kathmandu map frame
  const mid = uvToLatLon(0.5, 0.5, KATHMANDU_LALITPUR);
  const back = latLonToUv(mid.lat, mid.lon, KATHMANDU_LALITPUR);
  assert.ok(Math.abs(back.u - 0.5) < 0.001);
  assert.ok(Math.abs(back.v - 0.5) < 0.001);

  // All preset shelters provide exact pixel-aligned u/v coordinates
  const valley = buildSynthesizedTerrain(KATHMANDU_LALITPUR, 65);
  const stormHazards = computeHazardMaps(valley, 110, 62, true);
  const hubs = selectSafeShelters(valley, stormHazards, KATHMANDU_LALITPUR);
  assert.equal(hubs.length, 6);
  hubs.forEach((h, i) => {
    const def = KATHMANDU_LALITPUR.presetShelters![i];
    assert.ok(Math.abs(h.u - (def.u ?? -1)) < 0.001);
    assert.ok(Math.abs(h.v - (def.v ?? -1)) < 0.001);
  });
});

test('dayNight cycle transitions cleanly across dawn, daylight, sunset, and night', async () => {
  const { formatClockTime, getDayNightState } = await import('./dayNight');

  assert.equal(formatClockTime(0), '00:00');
  assert.equal(formatClockTime(14.5), '14:30');
  assert.equal(formatClockTime(23.75), '23:45');

  const dawn = getDayNightState(6.2);
  const day = getDayNightState(12.5);
  const dusk = getDayNightState(18.2);
  const night = getDayNightState(22.5);

  assert.equal(dawn.phase, 'dawn');
  assert.equal(day.phase, 'day');
  assert.equal(day.isNight, false);
  assert.equal(day.showStars, false);
  assert.equal(dusk.phase, 'dusk');
  assert.equal(night.phase, 'night');
  assert.equal(night.isNight, true);
  assert.equal(night.showStars, true);
  assert.ok(night.mapFilter.includes('invert('));
});
