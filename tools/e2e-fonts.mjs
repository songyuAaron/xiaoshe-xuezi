#!/usr/bin/env node
/** 小蛇学字 · v4.2 字体回归（隔离库）：门学习卡、标准简体黑体、无 Yuanti/Maru/Rounded、学习/后台/衣橱/闯关。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { driveToFruit } from './snake-driver.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const SHOT_DIR = path.join(ROOT, 'shots');
const startedAt = Date.now();
const checks = [];
const shots = [];
const report = { startedAt: new Date(startedAt).toISOString(), base: BASE, checks: [], shots: [], errors: [], networkErrors: [] };
const BANNED = /Yuanti|Hiragino Maru|Arial Rounded/i;

function check(label, condition, detail = '') {
  if (!condition) throw new Error(`检查失败：${label}${detail ? ` — ${detail}` : ''}`);
  checks.push(label);
  console.log(`  ✓ ${label}`);
}
async function api(route, options = {}) {
  const response = await fetch(`${BASE}${route}`, { ...options, headers: options.body ? { 'content-type': 'application/json' } : undefined });
  const text = await response.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(`API ${route} ${response.status}: ${JSON.stringify(data)}`);
  return data;
}
async function shot(name) { await cdp.screenshot(path.join(SHOT_DIR, name)); shots.push(`shots/${name}`); }
function standardFamily(family) {
  return !BANNED.test(family) && family.replace(/["']/g, '').split(',')[0].trim() === 'PingFang SC';
}
function styleSnapshot(info) {
  return Boolean(info) && standardFamily(info.fontFamily) && Number(info.fontWeight) >= 600 && Number(info.fontWeight) <= 700
    && info.letterSpacing === 'normal' && info.textShadow === 'none' && info.fontStyle === 'normal' && info.transform === 'none';
}
const STYLE_FN = `const styleOf = (el) => { if (!el) return null; const c = getComputedStyle(el); return { fontFamily: c.fontFamily, fontWeight: c.fontWeight, letterSpacing: c.letterSpacing, textShadow: c.textShadow, fontStyle: c.fontStyle, transform: c.transform }; };`;

let cdp;
let completed = false;

async function openDoor(type) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await cdp.goto(`${BASE}/play?student=s_tangtang`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    await sleep(120);
    const snap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    if (snap.current?.word !== '门' || snap.current?.questionType !== type) continue;
    await cdp.click('[data-testid="start-snake"]');
    const driven = await driveToFruit(cdp, { maxIterations: 150 });
    if (!driven.state.modal) throw new Error(`没有走到门知识果：${JSON.stringify(driven.state).slice(0, 300)}`);
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="learn"]', { timeout: 5000 });
    return snap;
  }
  throw new Error(`40 次换题都没有得到 门/${type}`);
}

async function allTextFamilies() {
  return cdp.evaluate(`(() => {
    const all = [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    const families = [...new Set(all.map((el) => getComputedStyle(el).fontFamily))];
    const buttons = [...document.querySelectorAll('button')].map((el) => getComputedStyle(el).fontFamily);
    return { count: all.length, families, buttonFamilies: [...new Set(buttons)] };
  })()`);
}
function familiesOk(info) {
  return info.count > 20 && [...info.families, ...info.buttonFamilies].every(standardFamily);
}

try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  const lookup = await api(`/api/lookup?type=hanzi&word=${encodeURIComponent('门')}`);
  const created = await api('/api/admin/knowledge', { method: 'POST', body: JSON.stringify({
    type: 'hanzi', word: '门', phonetic: lookup.phonetic, meaning: lookup.meaning, example: lookup.example,
    emoji: '🚪', category: '生活', difficulty: 1,
  }) });
  const gateId = created.knowledge?.id;
  await api('/api/admin/students/s_tangtang', { method: 'PUT', body: JSON.stringify({ settings: { dailyNew: 1, reviewLimit: 0 } }) });
  check('隔离测试已加入 「门」并把糖糖今日新词设为 1（不动 5190）', Boolean(gateId) && lookup.word === '门' && lookup.phonetic === 'mén' && lookup.meaningSource === 'xinhua-dict', JSON.stringify(lookup).slice(0, 300));

  cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });

  console.log('▶ 1. 「门」学习卡：标准简体字形 / 字重 / 无花哨 CSS');
  await openDoor('speak');
  const doorText = await cdp.evaluate('document.querySelector(\'[data-testid="learn-word"]\')?.innerText ?? ""');
  check('学习卡大字正是「门」', doorText === '门', doorText);
  const doorStyle = await cdp.evaluate(`(() => { ${STYLE_FN} return styleOf(document.querySelector('[data-testid="learn-word"]')); })()`);
  check('门学习卡 computed font-family 以 PingFang SC 开头，且不含 Yuanti/Hiragino Maru/Arial Rounded', standardFamily(doorStyle?.fontFamily ?? ''), JSON.stringify(doorStyle));
  check('门学习卡字重 600–700、字距 normal、无 text-shadow、无斜体/旋转/缩放', styleSnapshot(doorStyle), JSON.stringify(doorStyle));
  const phon = await cdp.evaluate(`(() => { ${STYLE_FN} return styleOf(document.querySelector('.learn-phonetic b')); })()`);
  check('拼音 mén 也是标准字体/PingFang、字重≤700、无装饰阴影', styleSnapshot(phon), JSON.stringify(phon));
  const pageFonts = await allTextFamilies();
  check('学习卡整页所有可见文字节点 + 按钮都只用标准 PingFang 黑体栈（无禁用字体）', familiesOk(pageFonts), JSON.stringify(pageFonts).slice(0, 500));
  await shot('v42-font-door-learn.png');

  console.log('▶ 2. 看词读音大字 + 听音四选一文字选项');
  await cdp.click('[data-testid="read-ok"]');
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 5000 });
  await cdp.waitForSelector('[data-testid="speak-word"]', { timeout: 5000 });
  const speakStyle = await cdp.evaluate(`(() => { ${STYLE_FN} return styleOf(document.querySelector('[data-testid="speak-word"]')); })()`);
  check('看词读音大字「门」是 PingFang SC 标准字体、700、无字距/阴影/旋转', speakStyle && (await cdp.evaluate('document.querySelector(\'[data-testid="speak-word"]\')?.innerText.trim()')) === '门' && styleSnapshot(speakStyle), JSON.stringify(speakStyle));
  await shot('v42-font-speak-door.png');

  await openDoor('listen');
  await cdp.click('[data-testid="read-ok"]');
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 5000 });
  await cdp.waitForSelector('.quiz-option__text');
  const optionStyles = await cdp.evaluate(`(() => { ${STYLE_FN} return [...document.querySelectorAll('.quiz-option__text')].map((el) => styleOf(el)); })()`);
  check('听音四选一 4 个文字选项都是标准 PingFang 黑体、600–700 字重、字距 normal/无阴影/无变形', optionStyles.length === 4 && optionStyles.every(styleSnapshot), JSON.stringify(optionStyles).slice(0, 700));

  console.log('▶ 3. 全站页面：首页 / 衣橱 / 后台词条 / 闯关');
  await cdp.goto(`${BASE}/`); await cdp.waitForSelector('[data-testid="pat-snake"]'); await sleep(200);
  const homeFonts = await allTextFamilies();
  check('首页（孩子端）全部文字/按钮都是标准 PingFang 黑体栈', familiesOk(homeFonts));
  await cdp.goto(`${BASE}/dressup?student=s_tangtang`); await cdp.waitForSelector('[data-testid="wardrobe-preview"]'); await sleep(300);
  const wardrobeFonts = await allTextFamilies();
  check('小蛇衣橱全部文字（含标题/装饰名/按钮）都是标准 PingFang 黑体栈', familiesOk(wardrobeFonts));
  await cdp.goto(`${BASE}/admin`); await cdp.waitForSelector('.word-cell strong', { timeout: 5000 }); await sleep(200);
  const adminStyle = await cdp.evaluate(`(() => { ${STYLE_FN} const el = [...document.querySelectorAll('.word-cell strong')].find((node) => node.textContent.trim() === '门'); return { text: el?.textContent?.trim() ?? '', style: styleOf(el), phonetic: styleOf(document.querySelector('.phonetic-cell')) }; })()`);
  check('后台词库表格里「门」仍是标准 PingFang 黑体（700 重，非圆体），读音列也标准', adminStyle.text === '门' && styleSnapshot(adminStyle.style) && Boolean(adminStyle.phonetic), JSON.stringify(adminStyle));
  const adminFonts = await allTextFamilies();
  check('后台整页文字与按钮都是标准 PingFang 黑体栈', familiesOk(adminFonts));
  await cdp.goto(`${BASE}/challenge?student=s_tangtang`); await cdp.waitForSelector('[data-testid="challenge-map"]', { timeout: 6000 }); await sleep(200);
  const challengeMapFonts = await allTextFamilies();
  check('闯关地图整页文字与按钮都是标准 PingFang 黑体栈', familiesOk(challengeMapFonts));

  const cssText = await cdp.evaluate(`[...document.styleSheets].map((sheet) => { try { return [...sheet.cssRules].map((rule) => rule.cssText).join('\\n'); } catch { return ''; } }).join('\\n')`);
  check('样式表源码不再包含 Arial Rounded / Hiragino Maru Gothic / Yuanti SC 这些会命中的花体名', !BANNED.test(cssText), cssText.match(BANNED)?.[0] ?? '');

  const errors = cdp.errors();
  check('v4.2 字体 e2e 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
  check('v4.2 字体 e2e 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  report.errors = errors; report.networkErrors = cdp.networkErrors; completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ 字体 e2e 失败：', error.message);
  try { await cdp?.screenshot(path.join(SHOT_DIR, 'debug-e2e-fonts-failure.png')); report.debugState = await cdp?.evaluate('({url:location.href,text:document.body.innerText.slice(0,1200)})'); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await cdp?.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed; report.checks = checks; report.shots = shots; report.durationMs = Date.now() - startedAt; report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-fonts-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? '字体 e2e 通过' : '字体 e2e 未完成'}：${checks.length} 项 · ${shots.length} 张截图 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/e2e-fonts-report.json');
  if (!completed) process.exitCode = 1;
}
