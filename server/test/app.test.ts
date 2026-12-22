import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.ts';

test('health, proxy, cache and errors', async () => {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    if (url.includes('flood')) throw new Error('offline');
    return new Response('{"ok":true}');
  }) as typeof fetch;

  const server = createApp({ fetchImpl }).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${base}/weather/forecast?latitude=27.7,28.2&longitude=85.3,83.9`);
      assert.deepEqual(await res.json(), { ok: true });
    }
    assert.deepEqual(calls, ['https://api.open-meteo.com/v1/forecast?latitude=27.7,28.2&longitude=85.3,83.9']);
    assert.equal((await fetch(`${base}/weather/flood?latitude=1`)).status, 502);
    assert.equal((await fetch(`${base}/weather/forecast`)).status, 400);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  } finally {
    server.close();
  }
});

test('disasters/live, safepoints, alerts/evaluate, and alerts/subscribe work safely', async () => {
  const fetchImpl = (async (url: string) => {
    if (url.includes('eonet.gsfc.nasa.gov')) {
      return new Response(JSON.stringify({
        events: [
          {
            id: 'EONET_TEST_1',
            title: 'Cyclone Bay of Bengal Test',
            categories: [{ id: 'severeStorms', title: 'Severe Storms' }],
            geometry: [{ date: '2026-07-10T00:00:00Z', type: 'Point', coordinates: [86.5, 24.5] }],
          },
          {
            id: 'EONET_OUTSIDE',
            title: 'Atlantic Storm',
            categories: [{ id: 'severeStorms', title: 'Severe Storms' }],
            geometry: [{ date: '2026-07-10T00:00:00Z', type: 'Point', coordinates: [-40.0, 22.0] }],
          },
        ],
      }));
    }
    if (url.includes('router.project-osrm.org')) {
      return new Response(JSON.stringify({
        routes: [{
          distance: 4200,
          duration: 3100,
          geometry: { coordinates: [[85.31, 27.68], [85.314, 27.703]] },
        }],
      }));
    }
    return new Response('{}');
  }) as typeof fetch;

  const server = createApp({ fetchImpl }).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  try {
    const liveRes = await fetch(`${base}/disasters/live`);
    assert.equal(liveRes.status, 200);
    const live = await liveRes.json() as { events: { id: string; kind: string }[]; source: string };
    assert.equal(live.source, 'live');
    assert.equal(live.events.length, 1);
    assert.equal(live.events[0].kind, 'cyclone');

    // Invalid coordinates rejected cleanly
    assert.equal((await fetch(`${base}/safepoints?lat=999&lon=85`)).status, 400);

    // Valid safe-point route near Kathmandu returns nearest elevated shelter & OSRM route
    const spRes = await fetch(`${base}/safepoints?lat=27.68&lon=85.31&elevationM=1280&hazard=flood`);
    assert.equal(spRes.status, 200);
    const spData = await spRes.json() as { nearest: { name: string }; route: { source: string; coords: [number, number][] } };
    assert.ok(spData.nearest.name.length > 0);
    assert.equal(spData.route.source, 'osrm');
    assert.ok(spData.route.coords.length >= 2);

    // Proximity evaluation merges live cyclone + client landslide alert
    const evalRes = await fetch(`${base}/alerts/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: 26.87,
        lon: 87.16,
        elevationM: 142,
        hazards: [
          { id: 'ls-1', title: 'Sunsari Slope Landslide', kind: 'landslide', severity: 'danger', lat: 26.95, lon: 87.18, elevationM: 520, source: 'manual' },
        ],
      }),
    });
    assert.equal(evalRes.status, 200);
    const evalData = await evalRes.json() as { alerts: { kind: string; downstreamOrLower: boolean }[]; nearestSafePoint: { name: string } };
    assert.ok(evalData.alerts.some((a) => a.kind === 'landslide' && a.downstreamOrLower));
    assert.ok(evalData.alerts.some((a) => a.kind === 'cyclone'));
    assert.ok(evalData.nearestSafePoint.name.length > 0);

    // Subscribe and unsubscribe
    const subRes = await fetch(`${base}/alerts/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 26.87, lon: 87.16, elevationM: 142, radiusKm: 180 }),
    });
    assert.equal(subRes.status, 200);
    const sub = await subRes.json() as { clientId: string };
    assert.ok(sub.clientId);
    assert.equal((await fetch(`${base}/alerts/subscribe?clientId=${sub.clientId}`, { method: 'DELETE' })).status, 200);
  } finally {
    server.close();
  }
});

test('autonomous server AI live-state, cold hazard, and Lalitpur local safe-point routing', async () => {
  const aiClientOverride = {
    interactions: {
      create: async (args: Record<string, unknown>) => {
        const sys = String(args.system_instruction ?? '');
        if (sys.includes('civil-defense and weather-safety AI')) {
          return {
            output_text: JSON.stringify({
              focusSummary: 'Active heavy rainfall in Lalitpur and freezing cold in Mustang/Jumla.',
              horizonMinutes: 8,
              mostProbableScenario: 'Continued light-to-moderate rain in Lalitpur; sub-zero cold risk persists in high hills.',
              probabilityPct: 82,
              stayIndoorsDecision: true,
              stayIndoorsReason: 'Active rain raises slip and cold exposure hazards.',
              floodOutlook: 'Bagmati steady below warning mark.',
              landslideOutlook: 'Watch steep hill slopes around Godawari.',
              cycloneOutlook: 'Low cyclone wind inflow.',
              coldOutlook: 'Dangerously cold in Mustang and Jumla (<= 0°C).',
              placesToAvoid: [
                { place: 'Godawari steep slope trail', hazard: 'landslide', reason: 'Wet soil slope instability', severity: 'watch' },
                { place: 'Jomsom open riverside', hazard: 'cold', reason: 'Sub-zero wind chill health risk', severity: 'danger' },
              ],
              nearbySafetyActions: ['Stay indoors in warm shelter', 'Avoid flooded valley roads'],
            }),
          };
        }
        return {
          output_text: JSON.stringify({
            selectedSafePointId: 'sp-lalitpur-lagankhel',
            alternateSafePointIds: ['sp-lalitpur-patan-hosp'],
            rationale: 'Lagankhel Army Ground Safe Zone is the closest open safe ground inside Lalitpur.',
            routeWarnings: ['Avoid Bagmati bank roads during heavy rain'],
            stayIndoorsOrEvacuate: 'prepare',
            travelAdvice: 'Walk via Patan main road.',
          }),
        };
      },
    },
  };

  const fetchImpl = (async (url: string) => {
    if (url.includes('eonet.gsfc.nasa.gov')) {
      return new Response(JSON.stringify({ events: [] }));
    }
    if (url.includes('api.open-meteo.com/v1/forecast')) {
      return new Response(JSON.stringify(
        Array.from({ length: 14 }, (_, idx) => ({
          current: {
            temperature_2m: idx === 10 || idx === 11 ? -3.5 : 14.5,
            apparent_temperature: idx === 10 || idx === 11 ? -6.2 : 13.0,
            precipitation: idx === 0 ? 4.8 : 0,
            rain: idx === 0 ? 4.8 : 0,
            wind_speed_10m: idx === 10 ? 32 : 12,
            relative_humidity_2m: idx === 0 ? 88 : 52,
            pressure_msl: 1011,
          },
          hourly: { precipitation_probability: [idx === 0 ? 85 : 10, 10] },
        })),
      ));
    }
    if (url.includes('flood-api.open-meteo.com')) {
      return new Response(JSON.stringify(
        Array.from({ length: 14 }, () => ({ daily: { river_discharge: [120, 125, 130] } })),
      ));
    }
    if (url.includes('router.project-osrm.org')) {
      return new Response(JSON.stringify({
        routes: [{ distance: 1100, duration: 900, geometry: { coordinates: [[85.32, 27.66], [85.3238, 27.6672]] } }],
      }));
    }
    return new Response('{}');
  }) as typeof fetch;

  const server = createApp({ fetchImpl, aiClientOverride }).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  try {
    // Lalitpur safe-point lookup MUST return a Lalitpur safe point, never Dharan
    const lalitpurRes = await fetch(`${base}/safepoints?lat=27.66&lon=85.32&elevationM=1320&hazard=flood`);
    assert.equal(lalitpurRes.status, 200);
    const lalitpur = await lalitpurRes.json() as { nearest: { district: string; name: string } };
    assert.equal(lalitpur.nearest.district, 'Lalitpur');

    // Autonomous server AI live-state returns active zones only + 5-10 min forecast
    const stateRes = await fetch(`${base}/ai/live-state`);
    assert.equal(stateRes.status, 200);
    const state = await stateRes.json() as {
      activeZones: { id: string; coldRisk: string; isRaining: boolean }[];
      aiForecast: { horizonMinutes: number; probabilityPct: number; placesToAvoid: unknown[] } | null;
      aiError: string | null;
    };
    assert.equal(state.aiError, null);
    assert.ok(state.activeZones.some((z) => z.isRaining && z.id === 'bagmati-khokana'));
    assert.ok(state.activeZones.some((z) => z.coldRisk === 'danger'));
    assert.ok(state.aiForecast);
    assert.equal(state.aiForecast.horizonMinutes, 8);
    assert.equal(state.aiForecast.probabilityPct, 82);
    assert.ok(state.aiForecast.placesToAvoid.length >= 2);

    // Cold hazard evaluation works cleanly
    const coldEval = await fetch(`${base}/alerts/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: 28.78,
        lon: 83.73,
        elevationM: 2740,
        hazards: [
          { id: 'cold-1', title: 'Freezing wind chill', kind: 'cold', severity: 'danger', lat: 28.78, lon: 83.73, source: 'station' },
        ],
      }),
    });
    assert.equal(coldEval.status, 200);
    const coldData = await coldEval.json() as { alerts: { kind: string; stayIndoors: boolean }[] };
    assert.ok(coldData.alerts.some((a) => a.kind === 'cold' && a.stayIndoors));

    const spRes = await fetch(`${base}/ai/safepoint-search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'safest shelter near Lalitpur', lat: 27.66, lon: 85.32, elevationM: 1320, hazard: 'flood' }),
    });
    assert.equal(spRes.status, 200);
    const sp = await spRes.json() as { nearest: { id: string; district: string }; aiGuidance: { model: string }; route: { source: string } };
    assert.equal(sp.nearest.district, 'Lalitpur');
    assert.equal(sp.aiGuidance.model, 'gemini-helium');
    assert.equal(sp.route.source, 'osrm');
  } finally {
    server.close();
  }
});
