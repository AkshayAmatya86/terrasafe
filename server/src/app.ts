import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

// Only these upstreams can be reached: the client never supplies a host.
const ROUTES = {
  forecast: { url: 'https://api.open-meteo.com/v1/forecast', ttlMs: 60_000 },
  flood: { url: 'https://flood-api.open-meteo.com/v1/flood', ttlMs: 600_000 },
  geocoding: { url: 'https://geocoding-api.open-meteo.com/v1/search', ttlMs: 3_600_000 },
};

const MAX_CACHE_ENTRIES = 500;
const UPSTREAM_TIMEOUT_MS = 8000;

interface Options {
  fetchImpl?: typeof fetch;
  staticDir?: string;
  corsOrigin?: string;
}

export function createApp({ fetchImpl = fetch, staticDir, corsOrigin }: Options = {}) {
  const app = express();
  const cache = new Map<string, { expires: number; body: string }>();
  app.disable('x-powered-by');

  app.use('/api', (req, res, next) => {
    if (corsOrigin) res.set('Access-Control-Allow-Origin', corsOrigin);
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', uptimeSec: Math.round(process.uptime()) });
  });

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
