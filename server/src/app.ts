import express, { type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildFallbackRouteCoords,
  evaluateProximityHazards,
  isValidLatLon,
  rankSafePoints,
  type AlertLevel,
  type HazardKind,
  type HazardPoint,
  type RankedSafePoint,
} from './safePoints.ts';
import {
  AiServiceError,
  runAiLiveSimulationBrief,
  runAiSafePointSearch,
} from './aiEngine.ts';
import {
  AutonomousAiCoordinator,
  zonesToHazardPoints,
} from './autonomousAi.ts';

// Strict upstream allowlist: client never supplies a host.
const ROUTES = {
  forecast: { url: 'https://api.open-meteo.com/v1/forecast', ttlMs: 60_000 },
  flood: { url: 'https://flood-api.open-meteo.com/v1/flood', ttlMs: 600_000 },
  geocoding: { url: 'https://geocoding-api.open-meteo.com/v1/search', ttlMs: 3_600_000 },
};

const EONET_EVENTS_URL = 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50';
const OSRM_FOOT_ROUTE_BASE = 'https://router.project-osrm.org/route/v1/foot/';
const MAX_CACHE_ENTRIES = 500;
const MAX_SUBSCRIBERS = 1000;
const UPSTREAM_TIMEOUT_MS = 8000;
const DISASTER_CACHE_TTL_MS = 300_000;

const VALID_HAZARD_KINDS = new Set<HazardKind>(['flood', 'landslide', 'cyclone', 'cold']);
const VALID_SEVERITIES = new Set<AlertLevel>(['normal', 'watch', 'warning', 'danger']);

interface Options {
  fetchImpl?: typeof fetch;
  staticDir?: string;
  corsOrigin?: string;
  enableBackgroundPoll?: boolean;
  aiClientOverride?: { interactions: { create: (args: Record<string, unknown>) => Promise<{ output_text?: string }> } };
}

interface Subscriber {
  clientId: string;
  lat: number;
  lon: number;
  elevationM: number;
  radiusKm: number;
  updatedAtMs: number;
  res?: Response;
}

interface EonetEventRaw {
  id?: string;
  title?: string;
  categories?: { id?: string; title?: string }[];
  geometry?: { date?: string; type?: string; coordinates?: unknown }[];
}

function parseEonetKind(event: EonetEventRaw): HazardKind | null {
  const ids = (event.categories ?? []).map((c) => (c.id ?? '').toLowerCase());
  const title = (event.title ?? '').toLowerCase();
  if (ids.includes('severestorms') || title.includes('cyclone') || title.includes('storm') || title.includes('typhoon') || title.includes('depression')) {
    return 'cyclone';
  }
  if (ids.includes('landslides') || title.includes('landslide') || title.includes('mudslide')) {
    return 'landslide';
  }
  if (ids.includes('floods') || title.includes('flood')) {
    return 'flood';
  }
  return null;
}

function extractEonetCoords(event: EonetEventRaw): { lat: number; lon: number; dateIso: string } | null {
  const geom = event.geometry ?? [];
  if (geom.length === 0) return null;
  const latest = geom[geom.length - 1];
  const raw = latest.coordinates;
  if (!Array.isArray(raw) || raw.length < 2) return null;
  // GeoJSON Point is [lon, lat]
  const lon = typeof raw[0] === 'number' ? raw[0] : Array.isArray(raw[0]) && typeof raw[0][0] === 'number' ? raw[0][0] : NaN;
  const lat = typeof raw[1] === 'number' ? raw[1] : Array.isArray(raw[0]) && typeof raw[0][1] === 'number' ? raw[0][1] : NaN;
  if (!isValidLatLon(lat, lon)) return null;
  return { lat, lon, dateIso: typeof latest.date === 'string' ? latest.date : new Date().toISOString() };
}

function sanitizeClientHazards(raw: unknown): HazardPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: HazardPoint[] = [];
  for (const item of raw.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const lat = Number(obj.lat);
    const lon = Number(obj.lon);
    const kind = String(obj.kind ?? '') as HazardKind;
    const severity = String(obj.severity ?? '') as AlertLevel;
    if (!isValidLatLon(lat, lon)) continue;
    if (!VALID_HAZARD_KINDS.has(kind)) continue;
    if (!VALID_SEVERITIES.has(severity) || severity === 'normal') continue;
    const title = String(obj.title ?? `${kind} alert`).slice(0, 120);
    const detail = String(obj.detail ?? '').slice(0, 220);
    const elev = typeof obj.elevationM === 'number' && Number.isFinite(obj.elevationM) ? obj.elevationM : undefined;
    out.push({
      id: String(obj.id ?? `h-${out.length}`).slice(0, 80),
      title,
      kind,
      severity,
      lat,
      lon,
      elevationM: elev,
      source: obj.source === 'manual' ? 'manual' : 'station',
      timestampIso: typeof obj.timestampIso === 'string' ? obj.timestampIso.slice(0, 40) : new Date().toISOString(),
      detail,
    });
  }
  return out;
}

export function createApp({ fetchImpl = fetch, staticDir, corsOrigin, enableBackgroundPoll = false, aiClientOverride }: Options = {}) {
  const app = express();
  const cache = new Map<string, { expires: number; body: string }>();
  const subscribers = new Map<string, Subscriber>();
  let liveDisastersCache: { expires: number; events: HazardPoint[]; source: 'live' | 'fallback'; fetchedAtIso: string } = {
    expires: 0,
    events: [],
    source: 'fallback',
    fetchedAtIso: new Date(0).toISOString(),
  };
  const aiCoordinator = new AutonomousAiCoordinator(fetchImpl, aiClientOverride);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.use('/api', (_req, res, next) => {
    if (corsOrigin) res.set('Access-Control-Allow-Origin', corsOrigin);
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      activeSubscribers: subscribers.size,
      liveEventsCount: liveDisastersCache.events.length,
    });
  });

  async function fetchLiveDisasters(): Promise<{ events: HazardPoint[]; source: 'live' | 'fallback'; fetchedAtIso: string }> {
    if (liveDisastersCache.expires > Date.now()) {
      return {
        events: liveDisastersCache.events,
        source: liveDisastersCache.source,
        fetchedAtIso: liveDisastersCache.fetchedAtIso,
      };
    }

    try {
      const upstream = await fetchImpl(EONET_EVENTS_URL, {
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (!upstream.ok) throw new Error(`EONET HTTP ${upstream.status}`);
      const payload = (await upstream.json()) as { events?: EonetEventRaw[] };
      const rawEvents = Array.isArray(payload.events) ? payload.events : [];
      const regional: HazardPoint[] = [];

      for (const ev of rawEvents) {
        const kind = parseEonetKind(ev);
        if (!kind) continue;
        const pt = extractEonetCoords(ev);
        if (!pt) continue;
        // Filter to South Asia / Nepal extended warning corridor (covers Bay of Bengal cyclones!)
        if (pt.lat < 8 || pt.lat > 36 || pt.lon < 66 || pt.lon > 98) continue;

        regional.push({
          id: `eonet-${String(ev.id ?? regional.length).replace(/[^a-zA-Z0-9_-]/g, '')}`,
          title: String(ev.title ?? 'Active Weather Event').slice(0, 140),
          kind,
          severity: kind === 'cyclone' ? 'warning' : 'watch',
          lat: pt.lat,
          lon: pt.lon,
          source: 'eonet',
          timestampIso: pt.dateIso,
          detail: `Live regional ${kind} tracked via NASA EONET.`,
        });
      }

      liveDisastersCache = {
        expires: Date.now() + DISASTER_CACHE_TTL_MS,
        events: regional,
        source: 'live',
        fetchedAtIso: new Date().toISOString(),
      };
      return {
        events: regional,
        source: 'live',
        fetchedAtIso: liveDisastersCache.fetchedAtIso,
      };
    } catch {
      return {
        events: liveDisastersCache.events,
        source: 'fallback',
        fetchedAtIso: new Date().toISOString(),
      };
    }
  }

  async function buildRouteToSafePoint(
    originLat: number,
    originLon: number,
    safePoint: RankedSafePoint,
  ): Promise<{ coords: [number, number][]; distanceKm: number; etaMin: number; source: 'osrm' | 'estimated' }> {
    const fallbackCoords = buildFallbackRouteCoords(originLat, originLon, safePoint.lat, safePoint.lon);
    const estDistanceKm = Number((safePoint.distanceKm * 1.24).toFixed(2));
    const estEtaMin = Math.max(4, Math.round((estDistanceKm / 4.2) * 60));

    // Skip OSRM call for very long cross-province routes to stay fast and responsive
    if (safePoint.distanceKm > 120) {
      return { coords: fallbackCoords, distanceKm: estDistanceKm, etaMin: estEtaMin, source: 'estimated' };
    }

    try {
      const osrmUrl = `${OSRM_FOOT_ROUTE_BASE}${originLon.toFixed(5)},${originLat.toFixed(5)};${safePoint.lon.toFixed(5)},${safePoint.lat.toFixed(5)}?overview=full&geometries=geojson`;
      const res = await fetchImpl(osrmUrl, {
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error('OSRM failed');
      const data = (await res.json()) as {
        routes?: { distance?: number; duration?: number; geometry?: { coordinates?: [number, number][] } }[];
      };
      const first = data.routes?.[0];
      const rawCoords = first?.geometry?.coordinates;
      if (!Array.isArray(rawCoords) || rawCoords.length < 2) throw new Error('No route geometry');

      // Convert GeoJSON [lon, lat] -> Leaflet [lat, lon] and downsample if very dense
      const stride = Math.max(1, Math.floor(rawCoords.length / 80));
      const coords: [number, number][] = rawCoords
        .filter((_, idx) => idx % stride === 0 || idx === rawCoords.length - 1)
        .map(([lon, lat]) => [Number(lat.toFixed(5)), Number(lon.toFixed(5))]);

      const distKm = Number(((first?.distance ?? estDistanceKm * 1000) / 1000).toFixed(2));
      const etaMin = Math.max(3, Math.round((first?.duration ?? estEtaMin * 60) / 60));
      return { coords, distanceKm: distKm, etaMin, source: 'osrm' };
    } catch {
      return { coords: fallbackCoords, distanceKm: estDistanceKm, etaMin: estEtaMin, source: 'estimated' };
    }
  }

  function broadcastToSubscriber(sub: Subscriber, hazards: HazardPoint[]) {
    if (!sub.res || sub.res.writableEnded) return;
    const alerts = evaluateProximityHazards(sub.lat, sub.lon, sub.elevationM, hazards);
    const inRadius = alerts.filter((a) => a.distanceKm <= Math.max(sub.radiusKm, a.kind === 'cyclone' ? 500 : 120));
    if (inRadius.length === 0) return;

    const top = inRadius[0];
    const ranked = rankSafePoints(sub.lat, sub.lon, sub.elevationM, top.kind, hazards);
    const nearest = ranked[0] ?? null;

    const state = aiCoordinator.getCachedState();
    const payload = JSON.stringify({
      type: 'proximity-alert',
      alerts: inRadius.slice(0, 5),
      nearestSafePoint: nearest,
      aiForecastSummary: state.aiForecast
        ? `${state.aiForecast.mostProbableScenario} (${state.aiForecast.probabilityPct}% likely in ${state.aiForecast.horizonMinutes} min)`
        : undefined,
      sentAtIso: new Date().toISOString(),
    });
    sub.res.write(`event: alert\ndata: ${payload}\n\n`);
  }

  // Existing Open-Meteo proxy routes (preserved identically)
  for (const [name, { url, ttlMs }] of Object.entries(ROUTES)) {
    app.get(`/api/weather/${name}`, async (req, res) => {
      const start = req.originalUrl.indexOf('?');
      const query = start === -1 ? '' : req.originalUrl.slice(start);
      if (!query) return void res.status(400).json({ error: 'Missing query parameters' });

      const key = name + query;
      const hit = cache.get(key);
      if (hit && hit.expires > Date.now()) return void res.type('json').send(hit.body);

      try {
        const upstream = await fetchImpl(url + query, {
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        const body = await upstream.text();
        if (!upstream.ok) {
          return void res.status(upstream.status).json({ error: 'Upstream request failed' });
        }
        JSON.parse(body); // never cache a non-JSON reply
        if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
        cache.set(key, { expires: Date.now() + ttlMs, body });
        res.type('json').send(body);
      } catch {
        res.status(502).json({ error: 'Upstream unavailable' });
      }
    });
  }

  // Live regional disasters feed (NASA EONET: floods, landslides, cyclones/severe storms)
  app.get('/api/disasters/live', async (_req, res) => {
    const result = await fetchLiveDisasters();
    res.json(result);
  });

  // Nearest safe point + real road/foot route (OSRM with curved-ridge fallback)
  app.get('/api/safepoints', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const elevationM = req.query.elevationM !== undefined ? Number(req.query.elevationM) : 300;
    const rawHazard = String(req.query.hazard ?? 'flood') as HazardKind;
    const hazard: HazardKind = VALID_HAZARD_KINDS.has(rawHazard) ? rawHazard : 'flood';

    if (!isValidLatLon(lat, lon) || !Number.isFinite(elevationM)) {
      return void res.status(400).json({ error: 'Valid lat and lon query parameters are required' });
    }

    const live = await fetchLiveDisasters();
    const serverState = aiCoordinator.getCachedState();
    const combined = [...live.events, ...zonesToHazardPoints(serverState.activeZones)];
    const ranked = rankSafePoints(lat, lon, elevationM, hazard, combined);
    const nearest = ranked[0];
    const route = await buildRouteToSafePoint(lat, lon, nearest);
    const alerts = evaluateProximityHazards(lat, lon, elevationM, combined);

    res.json({
      origin: { lat, lon, elevationM },
      hazard,
      nearest,
      alternatives: ranked.slice(1, 5),
      route,
      approachingAlerts: alerts.slice(0, 5),
      source: live.source,
    });
  });

  // Server-side proximity alert evaluation (merges live NASA EONET + client active/simulated hazards)
  app.post('/api/alerts/evaluate', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const lat = Number(body.lat);
    const lon = Number(body.lon);
    const elevationM = body.elevationM !== undefined ? Number(body.elevationM) : 300;
    if (!isValidLatLon(lat, lon) || !Number.isFinite(elevationM)) {
      return void res.status(400).json({ error: 'Valid lat and lon are required' });
    }

    const live = await fetchLiveDisasters();
    const clientHazards = sanitizeClientHazards(body.hazards);
    const serverHazards = zonesToHazardPoints(aiCoordinator.getCachedState().activeZones);
    const combined = [...live.events, ...serverHazards, ...clientHazards];
    const alerts = evaluateProximityHazards(lat, lon, elevationM, combined);
    const topKind: HazardKind = alerts[0]?.kind ?? 'flood';
    const ranked = rankSafePoints(lat, lon, elevationM, topKind, combined);
    const nearest = ranked[0];
    const route = alerts.length > 0 ? await buildRouteToSafePoint(lat, lon, nearest) : null;

    res.json({
      origin: { lat, lon, elevationM },
      alerts: alerts.slice(0, 8),
      nearestSafePoint: nearest,
      alternatives: ranked.slice(1, 4),
      route,
      liveEventsCount: live.events.length,
      evaluatedAtIso: new Date().toISOString(),
    });
  });

  // Location-aware real-time alert subscription (in-memory, no PII)
  app.post('/api/alerts/subscribe', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const lat = Number(body.lat);
    const lon = Number(body.lon);
    const elevationM = body.elevationM !== undefined ? Number(body.elevationM) : 300;
    const radiusKm = body.radiusKm !== undefined ? Math.min(600, Math.max(10, Number(body.radiusKm))) : 150;
    if (!isValidLatLon(lat, lon) || !Number.isFinite(elevationM) || !Number.isFinite(radiusKm)) {
      return void res.status(400).json({ error: 'Invalid subscription coordinates or radius' });
    }

    const existingId = typeof body.clientId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(body.clientId)
      ? body.clientId
      : crypto.randomUUID();

    if (!subscribers.has(existingId) && subscribers.size >= MAX_SUBSCRIBERS) {
      const oldestKey = subscribers.keys().next().value;
      if (oldestKey) subscribers.delete(oldestKey);
    }

    const prev = subscribers.get(existingId);
    subscribers.set(existingId, {
      clientId: existingId,
      lat,
      lon,
      elevationM,
      radiusKm,
      updatedAtMs: Date.now(),
      res: prev?.res,
    });

    res.json({ subscribed: true, clientId: existingId, radiusKm });
  });

  app.delete('/api/alerts/subscribe', (req, res) => {
    const clientId = String(req.query.clientId ?? '');
    if (clientId && subscribers.has(clientId)) {
      const sub = subscribers.get(clientId);
      if (sub?.res && !sub.res.writableEnded) sub.res.end();
      subscribers.delete(clientId);
    }
    res.json({ unsubscribed: true });
  });

  // Real-time Server-Sent Events (SSE) push stream for approaching disaster alerts
  app.get('/api/alerts/stream', (req, res) => {
    const clientId = String(req.query.clientId ?? '');
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const elevationM = req.query.elevationM !== undefined ? Number(req.query.elevationM) : 300;
    const radiusKm = req.query.radiusKm !== undefined ? Math.min(600, Math.max(10, Number(req.query.radiusKm))) : 150;

    if (!clientId || !/^[a-zA-Z0-9-]{8,64}$/.test(clientId) || !isValidLatLon(lat, lon)) {
      return void res.status(400).json({ error: 'Valid clientId, lat, and lon are required' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sub: Subscriber = {
      clientId,
      lat,
      lon,
      elevationM: Number.isFinite(elevationM) ? elevationM : 300,
      radiusKm: Number.isFinite(radiusKm) ? radiusKm : 150,
      updatedAtMs: Date.now(),
      res,
    };
    subscribers.set(clientId, sub);

    res.write(`event: connected\ndata: ${JSON.stringify({ clientId, status: 'live' })}\n\n`);

    // Immediately evaluate cached live disasters + active server hazard zones for the new subscriber
    const initialHazards = [
      ...liveDisastersCache.events,
      ...zonesToHazardPoints(aiCoordinator.getCachedState().activeZones),
    ];
    if (initialHazards.length > 0) {
      broadcastToSubscriber(sub, initialHazards);
    }

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      const current = subscribers.get(clientId);
      if (current && current.res === res) {
        current.res = undefined;
      }
    });
  });

  if (enableBackgroundPoll) {
    const runAutonomousCycle = async () => {
      const live = await fetchLiveDisasters();
      const state = await aiCoordinator.refresh(live.events, false);
      const combined = [...live.events, ...zonesToHazardPoints(state.activeZones)];
      if (combined.length === 0) return;
      for (const sub of subscribers.values()) {
        if (sub.res && !sub.res.writableEnded) {
          broadcastToSubscriber(sub, combined);
        }
      }
    };
    const kickoff = setTimeout(() => void runAutonomousCycle(), 1_500);
    kickoff.unref?.();
    const timer = setInterval(() => void runAutonomousCycle(), 180_000);
    timer.unref?.();
  }

  // Shared server-side autonomous AI & real-time active-hazard state (keeps AI load on the server)
  app.get('/api/ai/live-state', async (req, res) => {
    const force = req.query.refresh === '1';
    const live = await fetchLiveDisasters();
    const state = await aiCoordinator.refresh(live.events, force);
    res.json(state);
  });

  // On-demand 5–10 minute AI hazard forecast strictly focused on active real-world hazard zones
  app.post('/api/ai/simulate-brief', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 400) : '';
    const isRainySeason = Boolean(body.isRainySeason);
    const focusLabel = typeof body.focusLabel === 'string' ? body.focusLabel.slice(0, 120) : undefined;

    try {
      const live = await fetchLiveDisasters();
      const state = await aiCoordinator.refresh(live.events, false);
      const activeZones = state.activeZones.length > 0
        ? state.activeZones
        : state.liveZones.filter((z) => z.tempC <= 10 || z.rainfallMmHr > 0).slice(0, 4);

      const forecast = await runAiLiveSimulationBrief(
        {
          prompt,
          focusLabel: focusLabel ?? (activeZones.length > 0 ? activeZones.map((z) => z.district).slice(0, 5).join(', ') : 'Active risk zones'),
          isRainySeason,
          activeZones: activeZones.length > 0 ? activeZones : state.liveZones.slice(0, 1),
          liveDisasters: live.events,
        },
        aiClientOverride,
      );
      res.json(forecast);
    } catch (err) {
      if (err instanceof AiServiceError) {
        return void res.status(err.status).json({ error: err.message });
      }
      res.status(502).json({ error: 'Server AI 5-10 minute forecast failed.' });
    }
  });

  // AI-powered safe-point search & evacuation routing (optional Open-Meteo geocoding + Gemini + OSRM)
  app.post('/api/ai/safepoint-search', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 300) : '';
    let lat = Number(body.lat);
    let lon = Number(body.lon);
    let elevationM = body.elevationM !== undefined ? Number(body.elevationM) : 300;
    const rawHazard = String(body.hazard ?? 'flood') as HazardKind;
    const hazard: HazardKind = VALID_HAZARD_KINDS.has(rawHazard) ? rawHazard : 'flood';
    const placeQuery = typeof body.placeQuery === 'string' ? body.placeQuery.trim().slice(0, 100) : '';
    let placeLabel = typeof body.placeLabel === 'string' ? body.placeLabel.slice(0, 100) : undefined;

    // Optional geocoding when user names a town/district in Nepal
    const searchTerm = placeQuery || (query.length >= 2 && query.length <= 40 && !/\b(near|safe|route|path|flood|landslide|cyclone|cold|warm|hospital|shelter|help|find|elderly|kids)\b/i.test(query) ? query : '');
    if (searchTerm) {
      try {
        const geoUrl = `${ROUTES.geocoding.url}?name=${encodeURIComponent(searchTerm)}&count=1&countryCode=NP&format=json`;
        const geoRes = await fetchImpl(geoUrl, { signal: AbortSignal.timeout(4500) });
        if (geoRes.ok) {
          const geoData = (await geoRes.json()) as {
            results?: { latitude: number; longitude: number; elevation?: number; name?: string; admin1?: string }[];
          };
          const first = geoData.results?.[0];
          if (first && isValidLatLon(first.latitude, first.longitude)) {
            lat = first.latitude;
            lon = first.longitude;
            if (typeof first.elevation === 'number' && Number.isFinite(first.elevation)) {
              elevationM = first.elevation;
            }
            placeLabel = [first.name, first.admin1].filter(Boolean).join(', ');
          }
        }
      } catch {
        // Keep provided origin coordinates if geocoding lookup fails
      }
    }

    if (!isValidLatLon(lat, lon) || !Number.isFinite(elevationM)) {
      return void res.status(400).json({ error: 'Valid lat and lon are required for AI safe-point search.' });
    }

    try {
      const live = await fetchLiveDisasters();
      const clientHazards = sanitizeClientHazards(body.hazards);
      const serverHazards = zonesToHazardPoints(aiCoordinator.getCachedState().activeZones);
      const combined = [...live.events, ...serverHazards, ...clientHazards];
      const ranked = rankSafePoints(lat, lon, elevationM, hazard, combined);

      const aiChoice = await runAiSafePointSearch(
        {
          query,
          originLat: lat,
          originLon: lon,
          originElevationM: elevationM,
          placeLabel,
          hazard,
          candidates: ranked,
          activeHazards: combined,
        },
        aiClientOverride,
      );

      const chosen = ranked.find((c) => c.id === aiChoice.selectedSafePointId) ?? ranked[0];
      const alternatives = aiChoice.alternateSafePointIds.length > 0
        ? aiChoice.alternateSafePointIds
            .map((id) => ranked.find((c) => c.id === id))
            .filter((x): x is RankedSafePoint => Boolean(x))
        : ranked.filter((c) => c.id !== chosen.id).slice(0, 4);
      const route = await buildRouteToSafePoint(lat, lon, chosen);
      const approachingAlerts = evaluateProximityHazards(lat, lon, elevationM, combined);

      res.json({
        origin: { lat, lon, elevationM, label: placeLabel },
        hazard,
        nearest: chosen,
        alternatives,
        route,
        approachingAlerts: approachingAlerts.slice(0, 6),
        aiGuidance: {
          rationale: aiChoice.rationale,
          routeWarnings: aiChoice.routeWarnings,
          stayIndoorsOrEvacuate: aiChoice.stayIndoorsOrEvacuate,
          travelAdvice: aiChoice.travelAdvice,
          model: aiChoice.model,
        },
        source: live.source,
      });
    } catch (err) {
      if (err instanceof AiServiceError) {
        return void res.status(err.status).json({ error: err.message });
      }
      res.status(502).json({ error: 'AI safe-point search failed.' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // In production, serve the built frontend from the same origin
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('*', (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  return app;
}
