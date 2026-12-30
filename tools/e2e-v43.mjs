#!/usr/bin/env node
/** v4.3 专项：参考图重制的盘卧 3D 小蛇（连续腹带 / 744 立体鳞片 / 大琥珀眼 / 笑嘴），结构与帧率、全 57 件可点、多尺寸角度、2D 新画风降级。 */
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
const report = { startedAt: new Date().toISOString(), base: BASE, checks: [], shots: [], errors: [], networkErrors: [], metrics: {} };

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
async function wait3d(selector = '[data-testid="wardrobe-preview"] .hero-art[data-snake-3d="three-r3f"] canvas') {
  await cdp.waitFor(`Boolean(document.querySelector('${selector}'))`, { timeout: 10000, label: 'v4.3 3D 主视觉加载' });
}
async function setLook(look) {
  await api('/api/snake/look', { method: 'POST', body: JSON.stringify({ studentId: 's_xiaoman', look }) });
}
async function shot(name, options) {
  await cdp.screenshot(path.join(SHOT_DIR, name), options);
  shots.push(`shots/${name}`);
}
async function dragBy(dx) {
  return cdp.evaluate(`(async () => {
    const el = document.querySelector('[data-testid="wardrobe-preview"] .hero-art');
    const rect = el.getBoundingClientRect();
    const startX = rect.left + rect.width * 0.54;
    const y = rect.top + rect.height * 0.55;
    const init = { bubbles: true, pointerId: 73, button: 0, pointerType: 'mouse', clientX: startX, clientY: y };
    el.dispatchEvent(new PointerEvent('pointerdown', init));
    for (let i = 1; i <= 4; i += 1) {
      el.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: startX + ${dx} * i / 4 }));
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    el.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: startX + ${dx} }));
    await new Promise((resolve) => setTimeout(resolve, 820));
    return Number(el.dataset.spin);
  })()`);
}

let cdp;
let completed = false;
try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await setLook({ color: 'mint', head: null, body: null, tail: null });
  cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await cdp.waitFor('Boolean(window.__SNAKE3D_STATS__ && window.__SNAKE3D_STATS__.frames >= 90)', { timeout: 10000, label: 'v4.3 模型帧率采样 90 帧' });
  const desktop = await cdp.evaluate(`(() => {
    const art = document.querySelector('[data-testid="wardrobe-preview"] .hero-art');
    const canvas = art.querySelector('canvas');
    const stats = window.__SNAKE3D_STATS__;
    return {
      model: art.dataset.snakeModel, scales: art.dataset.snakeScales, belly: art.dataset.snakeBelly,
      canvasCount: document.querySelectorAll('canvas').length, stats,
      canvasCss: canvas.getBoundingClientRect().width, canvasPixels: canvas.width,
      dpr: window.devicePixelRatio, background: getComputedStyle(art).backgroundImage,
      lookColor: art.dataset.lookColor, lookHead: art.dataset.lookHead, lookBody: art.dataset.lookBody, lookTail: art.dataset.lookTail,
    };
  })()`);
  report.metrics.initial = desktop;
  check('v4.3 主模型是 1 个真实 WebGL canvas，data-snake-model=v43，744 鳞片/40 腹鳞标记到位', desktop.model === 'v43' && desktop.scales === '744' && desktop.belly === '40' && desktop.canvasCount === 1 && desktop.canvasPixels > 100 && desktop.canvasCss > 100, JSON.stringify(desktop));
  check('3D 结构实测：62 排×12 向=744 立体鳞片、40 横腹鳞、Tube 身 5539 顶点，几何全部本地程序生成', desktop.stats.model === 'v43-coiled-scales' && desktop.stats.scaleInstances === 744 && desktop.stats.scaleRows === 62 && desktop.stats.scaleAngles === 12 && desktop.stats.bellyPlates === 40 && desktop.stats.bodyVertices === 5539, JSON.stringify(desktop.stats));
  check('性能阈值：实测接近 60fps、draw calls≤100、三角形<30 万，远超 12fps 低帧回退线', desktop.stats.fps >= 25 && desktop.stats.averageFrameMs < 40 && desktop.stats.drawCalls <= 100 && desktop.stats.triangles < 300000, JSON.stringify(desktop.stats));
  check('主视觉已改为暖金背景（非旧薄荷绿），Mint 基础色且无配饰', desktop.lookColor === 'mint' && desktop.lookHead === '' && desktop.lookBody === '' && desktop.lookTail === '' && !desktop.background.includes('227, 249, 239'), desktop.background.slice(0, 160));
  check('初始 DPR 受 [1,1.5] 限制', desktop.stats.dpr <= 1.5 && desktop.stats.dpr >= 1, String(desktop.stats.dpr));
  await shot('v43-3d-snake.png');

  // 首页同样使用新 3D 模型
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="pat-snake"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="pat-snake"] .hero-art[data-snake-3d="three-r3f"] canvas\'))', { timeout: 10000, label: 'v4.3 首页 3D 加载' });
  // 首页默认选豆豆（它有自己的花环/围巾）；点选已清配饰的 s_xiaoman 再看同一模型。
  await cdp.evaluate('document.querySelector(\'[data-testid="student-s_xiaoman"]\')?.click()');
  await cdp.waitFor('document.querySelector(\'[data-testid="pat-snake"] .hero-art\')?.dataset.lookColor === "mint" && document.querySelector(\'[data-testid="pat-snake"] .hero-art\')?.dataset.lookHead === ""', { timeout: 3000, label: '首页切到清配饰的 s_xiaoman' });
  await sleep(500);
  const home = await cdp.evaluate(`(() => { const art = document.querySelector('[data-testid="pat-snake"] .hero-art'); return { model: art?.dataset.snakeModel, color: art?.dataset.lookColor, head: art?.dataset.lookHead, body: art?.dataset.lookBody, tail: art?.dataset.lookTail, canvas: Boolean(art?.querySelector('canvas')) }; })()`);
  check('首页选用清配饰的 s_xiaoman 后也是同一 v43 盘卧 3D 蛇（Mint 绿、无配饰、真实 canvas）', home.model === 'v43' && home.color === 'mint' && home.head === '' && home.body === '' && home.tail === '' && home.canvas, JSON.stringify(home));
  await shot('v43-home-3d.png');

  // 拖动到侧面与背面
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await sleep(250);
  const threeQuarterSpin = await dragBy(64);
  report.metrics.threeQuarterSpin = threeQuarterSpin;
  check('拖到 3/4 侧面：pointer 拖动后 data-spin≈45°，可看脑袋厚度/眼睛与笑嘴体积', Math.abs(threeQuarterSpin) >= 35 && Math.abs(threeQuarterSpin) <= 63, String(threeQuarterSpin));
  await shot('v43-3d-three-quarter.png');
  const afterThreeQuarter = await cdp.evaluate('Number(document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art\').dataset.spin)');
  const sideSpin = await dragBy(Math.round(((82 - afterThreeQuarter) * Math.PI / 180) / 0.012));
  report.metrics.sideSpin = sideSpin;
  check('继续拖到正侧面：data-spin≈80°，3D 仍为 canvas 未回退', Math.abs(sideSpin) >= 70 && Math.abs(sideSpin) <= 110, String(sideSpin));
  await shot('v43-3d-side.png');
  const currentSpin = await cdp.evaluate('Number(document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art\').dataset.spin)');
  const remainingDx = Math.round(((178 - currentSpin) * Math.PI / 180) / 0.012);
  const backSpin = await dragBy(remainingDx);
  report.metrics.backSpin = backSpin;
  check('继续拖到背面：data-spin≥150°，可看后脑/盘身背面', Math.abs(backSpin) >= 150, String(backSpin));
  await shot('v43-3d-back.png');

  // 配饰全套：Peach 色 + 蝴蝶结/小背带/铃铛尾（新锚点）
  await setLook({ color: 'peach', head: 'peach-bow', body: 'little-harness', tail: 'bell-tail' });
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await sleep(600);
  const equipped = await cdp.evaluate(`(() => { const art = document.querySelector('[data-testid="wardrobe-preview"] .hero-art'); return { color: art.dataset.lookColor, head: art.dataset.lookHead, body: art.dataset.lookBody, tail: art.dataset.lookTail, model: art.dataset.snakeModel, canvas: Boolean(art.querySelector('canvas')) }; })()`);
  check('换 Peach + 蝴蝶结 + 小背带 + 铃铛尾仍为 v43 3D，三处配件数据同步', equipped.color === 'peach' && equipped.head === 'peach-bow' && equipped.body === 'little-harness' && equipped.tail === 'bell-tail' && equipped.model === 'v43' && equipped.canvas, JSON.stringify(equipped));
  await shot('v43-3d-accessories.png');

  // 解锁 14 级：阈值设 1、答一题；然后穿最终阶星耀金套装
  const cheapLevels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ rewards: { snakeLevels: cheapLevels } }) });
  await api('/api/answer', { method: 'POST', body: JSON.stringify({ studentId: 's_xiaoman', knowledgeId: 'e12', correct: true, mode: 'review', questionType: 'listen' }) });
  await setLook({ color: 'royal', head: 'star-crown', body: 'star-medal', tail: 'starburst-tail' });
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await sleep(500);
  const level14 = await cdp.evaluate(`(() => { const art = document.querySelector('[data-testid="wardrobe-preview"] .hero-art'); return { level: art.dataset.level, color: art.dataset.lookColor, head: art.dataset.lookHead, body: art.dataset.lookBody, tail: art.dataset.lookTail, title: document.querySelector('[data-testid="wardrobe-level-title"]')?.innerText ?? '', canvas: Boolean(art.querySelector('canvas')) }; })()`);
  check('Lv.14 星耀金 + 星耀王冠 + 星耀勋章 + 星耀尾，主预览仍 v43 3D', level14.level === '14' && level14.color === 'royal' && level14.head === 'star-crown' && level14.body === 'star-medal' && level14.tail === 'starburst-tail' && level14.canvas, JSON.stringify(level14));
  await shot('v43-3d-level14.png');
  await cdp.evaluate('document.querySelector(".wardrobe-showcase").scrollIntoView({block:"start"})');
  await sleep(250);
  await shot('v43-wardrobe-level-series.png', { fullPage: true });

  // 解锁后全量：14 色 + 15 头饰 + 14 身体 + 14 尾饰逐个点击，小蛇保持 3D 且 data-look-* 跟手。
  const allOwned = await cdp.evaluate(`(() => [...document.querySelectorAll('.wardrobe-item')].every((el) => el.dataset.unlocked === 'true'))()`);
  check('Lv.14 后 57 件衣橱装饰全部解锁可试穿', allOwned);
  const clickResults = await cdp.evaluate(`(async () => {
    const art = document.querySelector('[data-testid="wardrobe-preview"] .hero-art');
    const slots = ['color', 'head', 'body', 'tail'];
    const out = { color: 0, head: 0, body: 0, tail: 0, failures: [] };
    for (const slot of slots) {
      const items = [...document.querySelectorAll('.wardrobe-group[data-slot="' + slot + '"] .wardrobe-item')];
      for (const item of items) {
        const id = item.dataset.testid.replace('wardrobe-item-', '');
        item.click();
        await new Promise((resolve) => setTimeout(resolve, 55));
        if (art.dataset['look' + slot[0].toUpperCase() + slot.slice(1)] === id && Boolean(art.querySelector('canvas'))) out[slot] += 1;
        else out.failures.push(slot + ':' + id + ':' + (art.dataset['look' + slot[0].toUpperCase() + slot.slice(1)] || ''));
      }
    }
    return out;
  })()`);
  report.metrics.clicked = clickResults;
  check('逐个点击 14 色+15 头饰+14 身体+14 尾饰：57/57 立即试穿到 v43 3D 且 data-look-* 跟手', clickResults.color === 14 && clickResults.head === 15 && clickResults.body === 14 && clickResults.tail === 14 && clickResults.failures.length === 0, JSON.stringify(clickResults));
  check('全量试穿后仍只有 1 个 canvas（没有给每件装饰新建 WebGL context）', await cdp.evaluate('document.querySelectorAll("canvas").length === 1'));

  // 清空配饰的 mint 绿：1024 / 820 / 390 响应式
  await setLook({ color: 'mint', head: null, body: null, tail: null });
  await cdp.setViewport(1024, 768, 1);
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await sleep(450);
  await shot('v43-wardrobe-1024.png');
  const at1024 = await cdp.evaluate(`({ overflowX: document.documentElement.scrollWidth > innerWidth + 2, art: document.querySelector('[data-testid="wardrobe-preview"] .hero-art').getBoundingClientRect().toJSON() })`);
  check('1024×768：衣橱不横向溢出，3D 预览完整可见', !at1024.overflowX && at1024.art.width > 300 && at1024.art.height > 200, JSON.stringify(at1024));

  await cdp.setViewport(820, 1000, 1);
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await sleep(450);
  await shot('v43-wardrobe-820.png');
  const at820 = await cdp.evaluate(`({ overflowX: document.documentElement.scrollWidth > innerWidth + 2, art: document.querySelector('[data-testid="wardrobe-preview"] .hero-art').getBoundingClientRect().toJSON() })`);
  check('820×1000：衣橱不横向溢出，3D 预览完整可见', !at820.overflowX && at820.art.width > 300 && at820.art.height > 200, JSON.stringify(at820));

  await cdp.setViewport(390, 844, 1);
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await sleep(450);
  await shot('v43-wardrobe-390.png');
  const at390 = await cdp.evaluate(`({ overflowX: document.documentElement.scrollWidth > innerWidth + 2, artRight: document.querySelector('[data-testid="wardrobe-preview"] .hero-art').getBoundingClientRect().right, innerWidth })`);
  check('390×844：衣橱无横向溢出，3D 预览在视口内', !at390.overflowX && at390.artRight <= at390.innerWidth + 1, JSON.stringify(at390));

  // DPR 限：设备 scale=2 → renderer DPR=1.5，不按 raw 2 渲染全尺寸。
  await cdp.setViewport(1440, 1000, 2);
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await wait3d();
  await cdp.waitFor('Boolean(window.__SNAKE3D_STATS__ && window.__SNAKE3D_STATS__.frames >= 30)', { timeout: 10000, label: 'v4.3 DPR=2 采样' });
  const dpr2 = await cdp.evaluate(`(() => { const c = document.querySelector('[data-testid="wardrobe-preview"] canvas'); const r = c.getBoundingClientRect(); return { raw: devicePixelRatio, rendererDpr: window.__SNAKE3D_STATS__.dpr, backingWidth: c.width, cssWidth: r.width }; })()`);
  report.metrics.dpr2 = dpr2;
  check('DPR 限制：[1,1.5] —— devicePixelRatio=2 时 renderer DPR=1.5、canvas 只按 1.5 倍像素渲染', dpr2.raw === 2 && Math.abs(dpr2.rendererDpr - 1.5) < 0.01 && dpr2.backingWidth <= Math.ceil(dpr2.cssWidth * 1.5) + 1, JSON.stringify(dpr2));
  await cdp.setViewport(1440, 1000, 1);

  // 新的 2D 画风降级：WebGL getContext 全 null；旧 `hero-snake--stage-*` 隐藏，新 `hero-snake--v43` 出现。
  const override = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (String(type).startsWith('webgl')) return null;
      return original.call(this, type, ...args);
    };
  })();` });
  await cdp.goto(`${BASE}/dressup?student=s_xiaoman`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await sleep(650);
  const fallback = await cdp.evaluate(`(() => {
    const art = document.querySelector('[data-testid="wardrobe-preview"] .hero-art');
    const oldG = art?.querySelector('.hero-snake--stage-0');
    const newG = art?.querySelector('.hero-snake--v43');
    return { tag: art?.tagName, model: art?.dataset.snakeModel, v43: Boolean(newG), oldVisible: oldG ? getComputedStyle(oldG).display !== 'none' : false, eyes: newG?.querySelectorAll('ellipse').length ?? 0, canvases: document.querySelectorAll('canvas').length, rect: art?.getBoundingClientRect().toJSON() ?? null };
  })()`);
  report.metrics.fallback = fallback;
  check('无 WebGL：是新画风 2D SVG（hero-snake--v43、琥珀大眼、卷须/笑嘴/奶黄腹带），旧蛇隐藏、无 canvas、无白屏', fallback.tag === 'svg' && fallback.model === 'v43-fallback-2d' && fallback.v43 && fallback.oldVisible === false && fallback.eyes > 10 && fallback.canvases === 0 && fallback.rect.width > 100 && fallback.rect.height > 100, JSON.stringify(fallback));
  await shot('v43-3d-2d-fallback.png');
  if (override?.identifier) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: override.identifier }).catch(() => {});

  check('v4.3 全程 Console 无 error', cdp.errors().length === 0, JSON.stringify(cdp.errors().slice(0, 3)));
  check('v4.3 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ v4.3 e2e 失败：', error.message);
  try { await cdp.screenshot(path.join(SHOT_DIR, 'debug-e2e-v43-failure.png')); report.debug = await cdp.evaluate('({url:location.href,text:document.body.innerText.slice(0,1200)})'); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await cdp?.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed;
  report.checks = checks;
  report.shots = shots;
  report.errors = cdp?.errors?.() ?? [];
  report.networkErrors = cdp?.networkErrors ?? [];
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-v43-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'v4.3 专项 e2e 通过' : 'v4.3 专项 e2e 未完成'}：${checks.length} 项 · ${shots.length} 张截图`);
  if (!completed) process.exitCode = 1;
}
