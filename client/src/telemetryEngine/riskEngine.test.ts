import test from 'node:test';
import assert from 'node:assert/strict';
import { NEPAL_DISTRICTS, NEPAL_PROVINCES } from '../data/nepalDistricts';
import { NEPAL_GAUGE_STATIONS, SCENARIO_PRESETS } from '../data/nepalHydroData';
import {
  computeDistrictRisks,
  computeStationsTelemetry,
  DEFAULT_MANUAL_OVERRIDES,
  DEFAULT_THRESHOLDS,
  evaluateAlertLevel,
  evaluateAlertTransitions,
  generateFallbackRiverReadings,
} from './riskEngine';

test('Nepal vector dataset contains all 7 provinces and all 77 districts', () => {
  assert.equal(NEPAL_PROVINCES.length, 7);
  assert.equal(NEPAL_DISTRICTS.length, 77);
  const sumCounts = NEPAL_PROVINCES.reduce((s, p) => s + p.count, 0);
  assert.equal(sumCounts, 77);
  const basins = new Set(NEPAL_DISTRICTS.map((d) => d.basin));
  assert.ok(basins.has('koshi'));
  assert.ok(basins.has('gandaki'));
  assert.ok(basins.has('karnali'));
  assert.ok(basins.has('mahakali'));
});

test('evaluateAlertLevel respects default and custom thresholds', () => {
  assert.equal(evaluateAlertLevel(5.0, 10.0, DEFAULT_THRESHOLDS), 'normal');
  assert.equal(evaluateAlertLevel(7.5, 10.0, DEFAULT_THRESHOLDS), 'watch');
  assert.equal(evaluateAlertLevel(8.8, 10.0, DEFAULT_THRESHOLDS), 'warning');
  assert.equal(evaluateAlertLevel(10.2, 10.0, DEFAULT_THRESHOLDS), 'danger');

  const tight = { watchPct: 50, warningPct: 60, dangerPct: 75 };
  assert.equal(evaluateAlertLevel(7.6, 10.0, tight), 'danger');
});

test('Koshi Basin Surge manual preset escalates Koshi stations and district risks immediately', () => {
  const raw = generateFallbackRiverReadings(NEPAL_GAUGE_STATIONS, 1_700_000_000_000);
  const live = computeStationsTelemetry(NEPAL_GAUGE_STATIONS, raw, 'live', DEFAULT_MANUAL_OVERRIDES, DEFAULT_THRESHOLDS);
  const koshiPreset = SCENARIO_PRESETS.find((p) => p.id === 'koshi-basin-surge')!;
  const surged = computeStationsTelemetry(NEPAL_GAUGE_STATIONS, raw, 'manual', koshiPreset.overrides, DEFAULT_THRESHOLDS);

  const chataraLive = live.find((s) => s.id === 'koshi-chatara')!;
  const chataraSurge = surged.find((s) => s.id === 'koshi-chatara')!;
  assert.ok(chataraSurge.currentLevelM > chataraLive.currentLevelM);
  assert.ok(chataraSurge.dischargeM3s > chataraLive.dischargeM3s);
  assert.equal(chataraSurge.status, 'danger');
  assert.equal(chataraSurge.leadTimeMinutes, 0);

  const districtRisks = computeDistrictRisks(surged, DEFAULT_THRESHOLDS);
  assert.equal(Object.keys(districtRisks).length, 77);
  assert.equal(districtRisks.sunsari.status, 'danger');
});

test('alert transition engine escalates without spamming duplicate alerts during cooldown', () => {
  const raw = generateFallbackRiverReadings(NEPAL_GAUGE_STATIONS, 1_700_000_000_000);
  const cloudburst = SCENARIO_PRESETS.find((p) => p.id === 'monsoon-cloudburst')!;
  const surged = computeStationsTelemetry(NEPAL_GAUGE_STATIONS, raw, 'manual', cloudburst.overrides, DEFAULT_THRESHOLDS);

  const first = evaluateAlertTransitions(surged, {}, {}, 'manual', 1000, 45_000);
  assert.ok(first.newAlerts.length >= 2, 'cloudburst should raise multiple flood alerts');

  // Re-evaluating 2 seconds later at identical severity produces ZERO duplicate alerts
  const second = evaluateAlertTransitions(surged, first.nextSeverity, first.nextTimestamps, 'manual', 3000, 45_000);
  assert.equal(second.newAlerts.length, 0);
});

test('estimateLevelFromDischarge stays monotonic and reflects dry winter vs monsoon surge', async () => {
  const { estimateLevelFromDischarge } = await import('./riskEngine');
  const dry = estimateLevelFromDischarge(390, 1680, 4.9, 7.6);
  const base = estimateLevelFromDischarge(1680, 1680, 4.9, 7.6);
  const flood = estimateLevelFromDischarge(4800, 1680, 4.9, 7.6);
  assert.ok(dry < base && base < flood, `expected monotonic ${dry} < ${base} < ${flood}`);
  assert.ok(dry < 4.9 * 0.72, 'winter baseflow should remain well below watch threshold');
  assert.ok(flood >= 7.6, 'extreme monsoon discharge should reach danger level');
});

test('parseSvgPathToLatLngRings converts all 77 Nepal districts to valid lat/lon polygons', async () => {
  const { parseSvgPathToLatLngRings } = await import('../map/geoConvert');
  for (const dist of NEPAL_DISTRICTS) {
    const rings = parseSvgPathToLatLngRings(dist.d);
    assert.ok(rings.length >= 1, `${dist.name} should have at least one ring`);
    const [lat, lon] = rings[0][0];
    assert.ok(lat >= 26 && lat <= 31, `${dist.name} lat out of Nepal bounds: ${lat}`);
    assert.ok(lon >= 79.5 && lon <= 88.6, `${dist.name} lon out of Nepal bounds: ${lon}`);
  }
});

test('landslide, cyclone, and rainy-season stay-indoors advisories escalate accurately', async () => {
  const {
    evaluateLandslideRisk,
    evaluateCycloneRisk,
    evaluateStayIndoorsAdvisory,
  } = await import('./riskEngine');

  const dryPlain = evaluateLandslideRisk(2, 120, 45, 0.5);
  const soakedHill = evaluateLandslideRisk(95, 1300, 94, 1.05);
  assert.equal(dryPlain.level, 'normal');
  assert.equal(soakedHill.level, 'danger');

  const calm = evaluateCycloneRisk(14, 1012, 0);
  const cyclone = evaluateCycloneRisk(98, 982, 72);
  assert.equal(calm.level, 'normal');
  assert.equal(cyclone.level, 'danger');

  const raw = generateFallbackRiverReadings(NEPAL_GAUGE_STATIONS, 1_700_000_000_000);
  const normalStations = computeStationsTelemetry(NEPAL_GAUGE_STATIONS, raw, 'live', DEFAULT_MANUAL_OVERRIDES, DEFAULT_THRESHOLDS);
  const monsoonDate = new Date('2026-07-15T12:00:00Z');
  const monsoonAdv = evaluateStayIndoorsAdvisory(normalStations, 5, 12, monsoonDate);
  assert.equal(monsoonAdv.active, true);
  assert.equal(monsoonAdv.isRainySeason, true);

  const winterClearDate = new Date('2026-01-15T12:00:00Z');
  const cyPreset = SCENARIO_PRESETS.find((p) => p.id === 'cyclone-inflow')!;
  const cyStations = computeStationsTelemetry(NEPAL_GAUGE_STATIONS, raw, 'manual', cyPreset.overrides, DEFAULT_THRESHOLDS);
  const cyAdv = evaluateStayIndoorsAdvisory(cyStations, 78, 98, winterClearDate);
  assert.equal(cyAdv.active, true);
  assert.equal(cyAdv.level, 'danger');
});

test('evaluateExtremeColdRisk flags freezing and low wind-chill health danger', async () => {
  const { evaluateExtremeColdRisk } = await import('./riskEngine');
  assert.equal(evaluateExtremeColdRisk(20, 20, 8).level, 'normal');
  assert.equal(evaluateExtremeColdRisk(6, 5, 10).level, 'watch');
  assert.equal(evaluateExtremeColdRisk(3, 1, 15).level, 'warning');
  assert.equal(evaluateExtremeColdRisk(-1, -4, 28).level, 'danger');
});

