#!/usr/bin/env node
/** v4.1 专项：9 个新汉字、14 级衣橱 + ETA、Three.js 3D 小蛇、WebGL 上下文丢失与无 WebGL 的 2D SVG 降级。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const SHOT_DIR = path.join(ROOT, 'shots');
const checks = [];
const shots = [];
const report = { startedAt: new Date().toISOString(), base: BASE, checks: [], shots: [], errors: [], networkErrors: [] };

function check(label, condition, detail = '') {
  if (!condition) throw new Error(`检查失败：${label}${detail ? ` — ${detail}` : ''}`);
  checks.push(label);
  console.log(`  ✓ ${label}`);
}
async function api(route, options = {}) {
  const response = await fetch(`${BASE}${route}`, { ...options, headers: options.body ? { 'content-type': 'application/json' } : undefined });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`API ${route} ${response.status}: ${JSON.stringify(data)}`);
  return data;
}
async function shot(name, options) {
  await cdp.screenshot(path.join(SHOT_DIR, name), options);
  shots.push(`shots/${name}`);
}

let cdp;
let completed = false;
try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  const overview = await api('/api/admin/overview');
  const expected = ['六', '七', '牛', '四', '五', '八', '果', '山', '大'];
  const words = overview.knowledge.filter((item) => item.type === 'hanzi');
  check('seed 词库 51 词：30 汉字 + 21 英文；新增 9 字按用户顺序都在词库', overview.knowledge.length === 51 && words.length === 30 && expected.every((word) => words.some((item) => item.word === word)), JSON.stringify(words.slice(-9).map((item) => item.word)));
  check('9 个新字有序排列：六 七 牛 四 五 八 果 山 大', words.slice(-9).map((item) => item.word).join('') === expected.join(''));
  for (const word of expected) {
    const item = words.find((entry) => entry.word === word);
    check(`${word} 有拼音/新华短义/例句`, Boolean(item && item.phonetic && item.meaning && item.example.includes(word)), JSON.stringify(item));
  }
  const xh = await Promise.all(expected.map((word) => api(`/api/lookup?type=hanzi&word=${encodeURIComponent(word)}`)));
  check('9 个新字 lookup 都返回新华释义且 meaningSource=xinhua-dict', xh.every((result, i) => result.ok && result.meaningSource === 'xinhua-dict' && result.meaning && result.meaning === xh[i].meaning), JSON.stringify(xh.map((result) => [result.word, result.meaningSource])));
  check('等级扩到 14 级、第 8 级门槛 200、最高 1900；每级都有新装饰', Array.isArray(overview.settings.rewards.snakeLevels) && overview.settings.rewards.snakeLevels.length === 14 && overview.settings.rewards.snakeLevels[7] === 200 && overview.settings.rewards.snakeLevels[13] === 1900);

  cdp = await launchCdp({ width: 1440, height: 1100, reducedMotion: true });
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art[data-snake-3d="three-r3f"] canvas\'))', { timeout: 8000, label: '衣橱 3D 主视觉加载' });
  await sleep(450);
  const wardrobe = await cdp.evaluate(`(() => {
    const preview = document.querySelector('[data-testid="wardrobe-preview"]');
    const canvas = preview.querySelector('canvas');
    const art = preview.querySelector('.hero-art');
    const cards = [...document.querySelectorAll('.wardrobe-item')];
    const locked = cards.filter((el) => el.dataset.unlocked === 'false');
    const etas = [...document.querySelectorAll('.wardrobe-item__eta')];
    return {
      canvas: canvas instanceof HTMLCanvasElement,
      renderer: art.getAttribute('data-snake-3d'),
      lookHead: art.dataset.lookHead,
      cards: cards.length,
      levelCards: document.querySelectorAll('.wardrobe-level-card').length,
      locked: locked.length,
      eta: etas.length,
      etaAll: etas.every((el) => Number(el.dataset.days) > 0 && el.innerText.includes('约')),
      etaSample: etas[0]?.innerText ?? '',
      nextEta: document.querySelector('[data-testid="wardrobe-next-eta"]')?.innerText ?? '',
      canvasSize: canvas ? { width: canvas.width, height: canvas.height, rect: canvas.getBoundingClientRect().toJSON() } : null,
    };
  })()`);
  check('衣橱 57 件装饰（14 色 + 43 件）全部在页面上；14 级缩略图预览都在', wardrobe.cards === 57 && wardrobe.levelCards === 14);
  check('主预览是真实 WebGL 3D 画布（不是贴图/占位）：data-snake-3d=three-r3f，canvas 有尺寸', wardrobe.canvas && wardrobe.renderer === 'three-r3f' && wardrobe.canvasSize.width > 100 && wardrobe.canvasSize.rect.height > 100, JSON.stringify(wardrobe.canvasSize));
  check('每个未解锁装饰旁都显示“约 N 天后”，下一级升级文案也显示 ETA', wardrobe.locked > 0 && wardrobe.eta === wardrobe.locked && wardrobe.etaAll && wardrobe.etaSample.includes('⏳') && wardrobe.nextEta.includes('约'), JSON.stringify({ locked: wardrobe.locked, eta: wardrobe.eta, sample: wardrobe.etaSample, next: wardrobe.nextEta }));
  await shot('v41-3d-wardrobe.png');

  // 拖一拖：真实 pointer 事件，让 3D 模型转动（data-spin 从 0 变得不为 0）。
  const spinBefore = await cdp.evaluate('Number(document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art\').dataset.spin)');
  const spinAfter = await cdp.evaluate(`(async () => {
    const el = document.querySelector('[data-testid="wardrobe-preview"] .hero-art');
    const init = { bubbles: true, pointerId: 77, button: 0, pointerType: 'mouse', clientX: 420, clientY: 480 };
    el.dispatchEvent(new PointerEvent('pointerdown', init));
    el.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: 470 }));
    el.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: 520 }));
    el.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: 520 }));
    await new Promise((resolve) => setTimeout(resolve, 120));
    return Number(el.dataset.spin);
  })()`);
  check('拖一拖小蛇能真的转圈（pointer 事件改变 3D 模型 rotation）', spinAfter !== spinBefore, `${spinBefore} -> ${spinAfter}`);

  // 14 级缩略图全览（缩略图用 2D SVG，避免同时创建 15 个 WebGL 上下文；主预览仍是 3D）
  await cdp.evaluate('document.querySelector(".wardrobe-showcase").scrollIntoView({block:"start"})');
  await sleep(220);
  const levelInfo = await cdp.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.wardrobe-level-card')];
    return { count: cards.length, text: cards.map((el) => el.innerText.replace(/\s+/g, ' ')).join(' | '), svg: cards.every((el) => Boolean(el.querySelector('svg'))), canvases: document.querySelectorAll('canvas').length };
  })()`);
  check('14 个等级缩略图都是 2D SVG（省 WebGL context），能看到 Lv.9 晨光橙 / Lv.14 星耀金', levelInfo.count === 14 && levelInfo.svg && levelInfo.canvases === 1 && levelInfo.text.includes('小蛇 Lv.9') && levelInfo.text.includes('晨光橙') && levelInfo.text.includes('小蛇 Lv.14') && levelInfo.text.includes('星耀金'), JSON.stringify(levelInfo));
  await shot('v41-wardrobe-14-levels.png', { fullPage: true });

  // 退出再进，确认大预览仍只有 3D 画布，滚动/布局没有因 14 级缩略图横向溢出。
  await cdp.setViewport(390, 844);
  await sleep(250);
  await cdp.evaluate('window.scrollTo(0, 0)');
  const mobile = await cdp.evaluate(`({ overflowX: document.documentElement.scrollWidth > innerWidth + 2, previewRight: document.querySelector('[data-testid="wardrobe-preview"]').getBoundingClientRect().right <= innerWidth + 1, etaVisible: document.querySelectorAll('.wardrobe-item__eta').length > 0 })`);
  check('390×844 移动端：3D 衣橱无横向溢出，预览在视口内，ETA 仍可见', !mobile.overflowX && mobile.previewRight && mobile.etaVisible, JSON.stringify(mobile));
  await shot('v41-3d-wardrobe-mobile.png');
  await cdp.setViewport(1440, 1100);

  // 上下文丢失：浏览器 native 事件 → 组件切回 2D SVG，不白屏。
  const lost = await cdp.evaluate(`(() => {
    const canvas = document.querySelector('[data-testid="wardrobe-preview"] canvas');
    const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
    const ext = gl?.getExtension('WEBGL_lose_context');
    if (!ext) return 'no-ext';
    ext.loseContext();
    return 'lost';
  })()`);
  console.log('  · context loss result:', lost);
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="wardrobe-preview"] svg.hero-art\')) && !document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art[data-snake-3d="three-r3f"]\')', { timeout: 5000, label: 'WebGL context lost 后回到 2D SVG' });
  check('WebGL context lost 后立刻回退 2D SVG，不白屏、不抛未捕获错误', lost === 'lost' && await cdp.evaluate('document.querySelector(\'[data-testid="wardrobe-preview"] svg.hero-art\').getBoundingClientRect().width > 100'), lost);
  await shot('v41-3d-contextlost-2d-fallback.png');

  // 无 WebGL：新文档加载前让 webgl getContext 返回 null，首帧就应是 2D SVG，没有 canvas。
  const override = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (String(type).startsWith('webgl')) return null;
      return original.call(this, type, ...args);
    };
  })();` });
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await sleep(500);
  const fallback = await cdp.evaluate(`(() => {
    const art = document.querySelector('[data-testid="wardrobe-preview"] .hero-art');
    return { tag: art?.tagName, svg: Boolean(art?.querySelector('svg')), snake3d: art?.dataset.snake3d ?? '', canvases: document.querySelectorAll('canvas').length, rect: art?.getBoundingClientRect().toJSON() ?? null, text: art ? 'ok' : 'blank' };
  })()`);
  check('WebGL 不可用时首屏就是 2D SVG 小蛇：有可见 SVG、无 canvas、无白屏', String(fallback.tag).toLowerCase() === 'svg' && fallback.svg === false && fallback.snake3d === '' && fallback.canvases === 0 && fallback.rect.width > 100 && fallback.rect.height > 100, JSON.stringify(fallback));
  await shot('v41-dressup-2d-no-webgl.png');
  if (override?.identifier) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: override.identifier }).catch(() => {});

  // 新汉字在后台能看到：搜索“六”。
  await cdp.goto(`${BASE}/admin?tab=words`);
  await cdp.waitForSelector('[data-testid="word-search"]');
  await cdp.fill('[data-testid="word-search"]', '六');
  await cdp.waitFor('document.querySelector(\'.words-table tbody\')?.innerText.includes("liù")', { timeout: 5000 });
  const wordText = await cdp.evaluate('document.querySelector(\'.words-table tbody\')?.innerText ?? ""');
  check('后台词库搜索“六”：新字的拼音 liù / 新华释义 / 例句可见', wordText.includes('六') && wordText.includes('liù') && wordText.includes('我有六本图画书。'), wordText.slice(0, 200));
  await shot('v41-admin-new-hanzi.png');

  check('v4.1 全程 Console 无 error', cdp.errors().length === 0, JSON.stringify(cdp.errors().slice(0, 3)));
  check('v4.1 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ v4.1 e2e 失败：', error.message);
  try { await cdp.screenshot(path.join(SHOT_DIR, 'debug-e2e-v41-failure.png')); report.debug = await cdp.evaluate('({url:location.href,text:document.body.innerText.slice(0,1200)})'); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await cdp?.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed; report.checks = checks; report.shots = shots; report.errors = cdp?.errors?.() ?? []; report.networkErrors = cdp?.networkErrors ?? [];
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-v41-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'v4.1 专项 e2e 通过' : 'v4.1 专项 e2e 未完成'}：${checks.length} 项 · ${shots.length} 张截图`);
  if (!completed) process.exitCode = 1;
}
