#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';
import { startTtsPrewarm } from './prewarm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 5190);
const host = process.env.HOST ?? '127.0.0.1';
const { server, store, tts } = createApp({
  dataFile: process.env.XIAOSHE_DB ?? path.join(ROOT, 'server', 'data', 'db.json'),
  distDir: process.env.XIAOSHE_DIST ?? path.join(ROOT, 'dist'),
});

server.listen(port, host, () => {
  console.log(`[xiaoshe] 小蛇学字已开饭： http://${host}:${port}`);
  if (process.env.XIAOSHE_TTS_PREWARM !== '0') {
    void startTtsPrewarm({ tts, store, concurrency: 1 }).catch((error) => {
      console.warn('[tts] prewarm startup skipped:', error?.message ?? error);
    });
  }
});

function shoutDown(signal) {
  console.log(`\n[xiaoshe] 收到 ${signal}，收好小窝就休息。`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 3000).unref();
}
process.on('SIGINT', () => shoutDown('SIGINT'));
process.on('SIGTERM', () => shoutDown('SIGTERM'));
