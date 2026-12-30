#!/usr/bin/env node
/** 小蛇学字 · v3 新页面/新按钮布局验收（1440/1024/820/390，隔离库） */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const startedAt = Date.now();
const checks = [];
const measurements = [];
const report = { startedAt: new Date(startedAt).toISOString(), base: BASE };

function check(label, condition, detail = '') {
  if (!condition) throw new Error(`检查失败：${label}${detail ? ` — ${detail}` : ''}`);
  checks.push(label);
  console.log(`  ✓ ${label}`);
}

async function api(route, options = {}) {
  const response = await fetch(`${BASE}${route}`, {
    ...options,
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
  });
  if (!response.ok) throw new Error(`${route} 返回 ${response.status}`);
  return response.json();
}

const cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
let completed = false;

async function measureAllButtons(label, width, height, selector = 'button') {
  const data = await cdp.evaluate(`(() => {
    const visible = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    });
    const min = visible.reduce((acc, el) => {
      const r = el.getBoundingClientRect();
      if (r.height < acc.height) return { height: r.height, text: (el.innerText || el.getAttribute('aria-label') || el.dataset.testid || '').slice(0, 40) };
      return acc;
    }, { height: 9999, text: '' });
    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, visibleButtons: visible.length, minButtonHeight: Math.round(min.height * 10) / 10, minButtonText: min.text };
  })()`);
  measurements.push({ page: label, width, height, ...data });
  check(`${width}×${height} ${label} 无页面级横向滚动`, data.sw <= data.cw + 1, JSON.stringify({ sw: data.sw, cw: data.cw }));
  check(`${width}×${height} ${label} 可见按钮都 ≥44px`, data.minButtonHeight >= 44, JSON.stringify({ height: data.minButtonHeight, text: data.minButtonText }));
  return data;
}

try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  const sizes = [[1440, 900], [1024, 768], [820, 1180], [390, 844]];
  for (const [width, height] of sizes) {
    await cdp.setViewport(width, height);
    console.log(`▶ ${width}×${height}`);

    await cdp.goto(`${BASE}/`);
    await cdp.waitForSelector('[data-testid="strawberry-hero"]');
    await cdp.waitForSelector('[data-testid="guide-text"]');
    await sleep(160);
    await measureAllButtons('v3 首页（草莓大数字/Lv.进度/模式卡）', width, height);
    const home = await cdp.evaluate(`(() => {
      const el = document.querySelector('[data-testid="strawberry-hero"]').getBoundingClientRect();
      const cards = [...document.querySelectorAll('.mode-card')].map((node) => node.getBoundingClientRect());
      return { inside: el.left >= -1 && el.right <= innerWidth + 1, modeCardsInside: cards.every((r) => r.left >= -1 && r.right <= innerWidth + 1), modeCards: cards.length };
    })()`);
    check(`${width}×${height} 草莓进度条和 4 张模式卡在视口内`, home.inside && home.modeCardsInside && home.modeCards === 4, JSON.stringify(home));

    await cdp.goto(`${BASE}/dressup?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
    await sleep(160);
    await measureAllButtons('v3 小蛇衣橱', width, height);
    const wardrobe = await cdp.evaluate(`(() => {
      const preview = document.querySelector('[data-testid="wardrobe-preview"]').getBoundingClientRect();
      const cards = [...document.querySelectorAll('.wardrobe-item')];
      return { previewInside: preview.left >= -1 && preview.right <= innerWidth + 1, cards: cards.length, cardsInside: cards.every((el) => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }) };
    })()`);
    check(`${width}×${height} 衣橱预览与 57 件装饰卡都在视口内`, wardrobe.previewInside && wardrobe.cards === 57 && wardrobe.cardsInside, JSON.stringify(wardrobe));

    await cdp.goto(`${BASE}/challenge?student=s_tangtang`);
    await cdp.waitForSelector('[data-testid="challenge-map"]');
    await sleep(160);
    await measureAllButtons('v3 闯关地图', width, height);
    const map = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('.challenge-level-card')];
      return { count: cards.length, inside: cards.every((el) => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }) };
    })()`);
    check(`${width}×${height} 6 张闯关关卡卡都在视口内`, map.count === 6 && map.inside, JSON.stringify(map));
    if (width === 1440) await cdp.screenshot(path.join(ROOT, 'shots', 'v3-layout-challenge-map.png'));

    await cdp.click('[data-testid="challenge-start-meadow"]');
    await cdp.waitForSelector('[data-testid="challenge-question-0"]');
    await sleep(120);
    await measureAllButtons('v3 闯关答题中', width, height);
    const play = await cdp.evaluate(`(() => {
      const card = document.querySelector('.challenge-question-card').getBoundingClientRect();
      const options = [...document.querySelectorAll('.challenge-option')].map((el) => el.getBoundingClientRect());
      return { cardInside: card.left >= -1 && card.right <= innerWidth + 1, options: options.length, optionsInside: options.every((r) => r.left >= -1 && r.right <= innerWidth + 1) };
    })()`);
    check(`${width}×${height} 闯关答题卡与 4 个选项在视口内`, play.cardInside && play.options === 4 && play.optionsInside, JSON.stringify(play));
    if (width === 1440) await cdp.screenshot(path.join(ROOT, 'shots', 'v3-layout-challenge-play.png'));

    await cdp.goto(`${BASE}/admin?tab=snake`);
    await cdp.waitForSelector('[data-testid="snake-admin-tab"]');
    await sleep(160);
    await measureAllButtons('v3 小蛇升级后台', width, height, '[data-testid="snake-admin-tab"] button');
    const admin = await cdp.evaluate(`(() => {
      const tab = document.querySelector('[data-testid="snake-admin-tab"]').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('[data-testid="snake-admin-tab"] button')].filter((el) => el.getBoundingClientRect().width > 0);
      return { inside: tab.left >= -1 && tab.right <= innerWidth + 1, min: Math.round(Math.min(...buttons.map((el) => el.getBoundingClientRect().height))) };
    })()`);
    check(`${width}×${height} 小蛇升级后台在视口内且按钮 ≥44px`, admin.inside && admin.min >= 44, JSON.stringify(admin));
    if (width === 1440) await cdp.screenshot(path.join(ROOT, 'shots', 'v3-layout-admin-snake.png'));
  }

  const errors = cdp.errors();
  check('v3 layout 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 2)));
  check('v3 layout 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 2)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ v3 layout 失败：', error.message);
  try { await cdp.screenshot(path.join(ROOT, 'shots', 'debug-layout-v3-failure.png')); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await cdp.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed;
  report.checks = checks;
  report.measurements = measurements;
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'layout-v3-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'v3 layout 通过' : 'v3 layout 未完成'}：${checks.length} 项 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/layout-v3-report.json');
}
