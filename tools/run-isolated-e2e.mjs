#!/usr/bin/env node
/**
 * 串行在临时 XIAOSHE_DB 上跑浏览器 e2e / layout：绝不 reset 5190 正式库。
 * 用法: node tools/run-isolated-e2e.mjs e2e.mjs e2e-v2.mjs ...
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const scripts = process.argv.slice(2);
if (scripts.length === 0) {
  console.error('用法: node tools/run-isolated-e2e.mjs <tools/e2e*.mjs ...>');
  process.exit(2);
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-e2e-isolated-'));
const dataFile = path.join(tempDir, 'db.json');
const port = Number(process.env.E2E_PORT ?? 5192);
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  PORT: String(port),
  HOST: '127.0.0.1',
  XIAOSHE_DB: dataFile,
  XIAOSHE_DIST: path.join(ROOT, 'dist'),
  XIAOSHE_TTS_PREWARM: '0',
  E2E_BASE: base,
};

const server = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], {
  cwd: ROOT,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (chunk) => { serverLog += chunk; });
server.stderr.on('data', (chunk) => { serverLog += chunk; });
let stopped = false;
async function stopServer() {
  if (stopped) return;
  stopped = true;
  if (server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([
      new Promise((resolve) => server.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
    if (server.exitCode === null) server.kill('SIGKILL');
  }
}

async function waitForHealth() {
  for (let i = 0; i < 120; i += 1) {
    if (server.exitCode !== null) throw new Error(`隔离服务提前退出 (${server.exitCode}):\n${serverLog}`);
    try {
      const response = await fetch(`${base}/api/health`);
      const health = await response.json();
      if (response.ok && health.storage?.dataFile === dataFile && !health.storage.isDefaultDataFile) return;
    } catch {
      /* not ready */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`隔离服务未在 12s 内就绪:\n${serverLog}`);
}

let code = 0;
try {
  console.log(`[e2e] 隔离临时库：${dataFile}`);
  console.log(`[e2e] 目标 ${base}（绝不触碰 5190 的 server/data/db.json）`);
  await waitForHealth();
  for (const script of scripts) {
    console.log(`\n========== ${script} ==========`);
    const child = spawn(process.execPath, [path.join(ROOT, 'tools', script)], { cwd: ROOT, env, stdio: 'inherit' });
    const result = await new Promise((resolve) => child.once('exit', (exitCode) => resolve(exitCode ?? 1)));
    if (result !== 0) {
      code = result;
      break;
    }
  }
} catch (error) {
  console.error(`[e2e] ${error?.message ?? error}`);
  code = 1;
} finally {
  await stopServer();
  if (code === 0 && process.env.E2E_KEEP_TMP !== '1') {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } else {
    console.error(`[e2e] 隔离临时库保留供排查：${dataFile}`);
  }
}
process.exit(code);
