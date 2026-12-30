#!/usr/bin/env node
/**
 * 项目内极简 CDP 驱动：零依赖，只用本机 Chrome + Node 24 自带的 fetch/WebSocket。
 * 用于真实浏览器端到端测试与截图。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import net from 'node:net';

export const CHROME_BIN =
  process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function freePort(start = 9530, span = 30) {
  for (let port = start; port < start + span; port += 1) {
    const free = await new Promise((resolve) => {
      const server = net.createServer();
      server.once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error(`找不到空闲调试端口（从 ${start} 开始）`);
}

export async function launchCdp(options = {}) {
  const root = path.resolve(import.meta.dirname, '..');
  const port = options.port ?? (await freePort(9530));
  const profileDir =
    options.profileDir ?? path.join(root, '.e2e-profile', `${process.pid}-${Date.now()}`);
  await fs.rm(profileDir, { recursive: true, force: true });
  await fs.mkdir(profileDir, { recursive: true });
  const width = options.width ?? 1440;
  const height = options.height ?? 1000;
  const chrome = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-breakpad',
      '--disable-crash-reporter',
      '--hide-scrollbars',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-dev-shm-usage',
      '--run-all-compositor-stages-before-draw',
      '--force-device-scale-factor=1',
      '--autoplay-policy=no-user-gesture-required',
      `--window-size=${width},${height}`,
      `--user-data-dir=${profileDir}`,
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let target = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      target = targets.find((entry) => entry.type === 'page');
      if (target) break;
    } catch {
      /* Chrome 还没起来 */
    }
    await sleep(150);
  }
  if (!target) {
    try {
      chrome.kill('SIGKILL');
    } catch {
      /* ignore */
    }
    throw new Error('连不上 Chrome DevTools');
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome WebSocket 打开超时')), 10000);
    ws.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    ws.addEventListener(
      'error',
      () => {
        clearTimeout(timer);
        reject(new Error('Chrome WebSocket 连接失败'));
      },
      { once: true },
    );
  });

  let sequence = 0;
  const pending = new Map();
  const listeners = new Map();
  const logs = [];
  const networkErrors = [];

  const emit = (method, params) => {
    for (const listener of listeners.get(method) ?? []) listener(params);
  };

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = (message.params.args ?? [])
        .map((arg) => arg.value ?? arg.description ?? arg.unserializableValue ?? '')
        .join(' ');
      logs.push({ kind: 'console', level: message.params.type, text });
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      logs.push({
        kind: 'exception',
        level: 'error',
        text: details?.exception?.description ?? details?.text ?? 'unknown exception',
      });
    } else if (message.method === 'Log.entryAdded') {
      const entry = message.params.entry;
      logs.push({ kind: 'log', level: entry.level, text: entry.text, url: entry.url });
    } else if (message.method === 'Network.loadingFailed') {
      if (!message.params.canceled) {
        networkErrors.push({ type: 'loadingFailed', errorText: message.params.errorText });
      }
    } else if (message.method === 'Network.responseReceived') {
      const response = message.params.response;
      if (response.status >= 400) {
        networkErrors.push({ type: 'http', status: response.status, url: response.url });
      }
    }
    emit(message.method, message.params);
  });

  ws.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('Chrome 连接已关闭'));
    pending.clear();
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const on = (method, callback) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(callback);
    return () => {
      const list = listeners.get(method) ?? [];
      listeners.set(
        method,
        list.filter((entry) => entry !== callback),
      );
    };
  };

  await Promise.all([
    send('Page.enable'),
    send('Runtime.enable'),
    send('Log.enable'),
    send('Network.enable'),
  ]);
  if (options.reducedMotion !== false) {
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
  }
  await setViewport(width, height);

  async function setViewport(nextWidth, nextHeight, scale = 1) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: nextWidth,
      height: nextHeight,
      deviceScaleFactor: scale,
      mobile: nextWidth <= 600,
    });
  }

  async function evaluate(expression, optionsForEval = {}) {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: optionsForEval.awaitPromise ?? true,
      returnByValue: true,
      userGesture: true,
      ...optionsForEval,
    });
    if (result.exceptionDetails) {
      const description =
        result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text ??
        'Runtime.evaluate failed';
      throw new Error(`页面脚本执行失败：${description}`);
    }
    return result.result?.value;
  }

  async function goto(url) {
    const loaded = new Promise((resolve) => {
      const off = on('Page.loadEventFired', () => {
        off();
        resolve();
      });
      setTimeout(() => {
        off();
        resolve();
      }, 12000);
    });
    await send('Page.navigate', { url });
    await loaded;
    await sleep(250);
  }

  async function waitFor(expression, { timeout = 12000, interval = 100, label } = {}) {
    const startedAt = Date.now();
    let lastError = null;
    while (Date.now() - startedAt < timeout) {
      try {
        const value = await evaluate(expression, { awaitPromise: true });
        if (value) return value;
        lastError = null;
      } catch (error) {
        lastError = error;
      }
      await sleep(interval);
    }
    throw new Error(
      `等待超时（${label ?? expression.slice(0, 150)}）${lastError ? `：${lastError.message}` : ''}`,
    );
  }

  async function waitForSelector(selector, options = {}) {
    await waitFor(
      `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
      { ...options, label: options.label ?? `selector ${selector}` },
    );
  }

  async function click(selector) {
    const found = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      if (el.disabled) return false;
      el.click();
      return true;
    })()`);
    if (!found) throw new Error(`找不到可点击元素：${selector}`);
    await sleep(70);
  }

  async function clickByText(selector, text) {
    const found = await evaluate(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const el = nodes.find((node) => (node.textContent || '').includes(${JSON.stringify(text)}));
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!found) throw new Error(`找不到文字为“${text}”的元素：${selector}`);
    await sleep(70);
  }

  async function fill(selector, value) {
    const ok = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(String(value))});
      else el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`找不到输入框：${selector}`);
    await sleep(40);
  }

  async function setFileInput(selector, filePaths) {
    await send('DOM.enable');
    const document = await send('DOM.getDocument', { depth: 1 });
    const found = await send('DOM.querySelector', {
      nodeId: document.root.nodeId,
      selector,
    });
    if (!found.nodeId) throw new Error(`找不到文件输入框：${selector}`);
    await send('DOM.setFileInputFiles', {
      nodeId: found.nodeId,
      files: (Array.isArray(filePaths) ? filePaths : [filePaths]).map((file) => path.resolve(file)),
    });
    await sleep(120);
  }

  async function screenshot(outFile, { fullPage = false } = {}) {
    await fs.mkdir(path.dirname(path.resolve(outFile)), { recursive: true });
    let clip;
    let captureBeyondViewport = false;
    if (fullPage) {
      const metrics = await send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize ?? metrics.contentSize;
      clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
      captureBeyondViewport = true;
    }
    const shot = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport,
      ...(clip ? { clip } : {}),
    });
    const target = path.resolve(outFile);
    await fs.writeFile(target, Buffer.from(shot.data, 'base64'));
    return target;
  }

  async function close() {
    try {
      await send('Browser.close');
    } catch {
      /* ignore */
    }
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    await sleep(120);
    try {
      chrome.kill('SIGKILL');
    } catch {
      /* ignore */
    }
    try {
      fsSync.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  const errors = () =>
    logs.filter((entry) => entry.level === 'error');

  return {
    chrome,
    port,
    profileDir,
    logs,
    networkErrors,
    send,
    on,
    evaluate,
    goto,
    waitFor,
    waitForSelector,
    click,
    clickByText,
    fill,
    setFileInput,
    screenshot,
    setViewport,
    close,
    errors,
  };
}
