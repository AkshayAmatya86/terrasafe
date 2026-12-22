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
