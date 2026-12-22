import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;

createApp({
  staticDir: path.resolve(here, '../../client/dist'),
  corsOrigin: process.env.CORS_ORIGIN,
  enableBackgroundPoll: true,
}).listen(port, '0.0.0.0', () => console.log(`TerraSafe server on http://0.0.0.0:${port}`));
