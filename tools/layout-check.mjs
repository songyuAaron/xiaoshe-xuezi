#!/usr/bin/env node
/**
 * 小蛇学字 · 布局与输入回归（真实 Chrome）
 *   pnpm test:layout
 * 检查 1440×900 / 1024×768 / 820×1180 / 390×844 下不出现页面级横向滚动、
 * 触控方向按钮至少 44px、后台表格在平板/桌面不藏按钮；
 * 另验证键盘方向键/WASD、滑动、撞墙温和停住、静音记忆。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { driveToFruit } from './snake-driver.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const startedAt = Date.now();
const checks = [];
const measurements = [];
const shots = [];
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

async function shot(cdp, name) {
  await cdp.screenshot(path.join(ROOT, 'shots', name));
  shots.push(`shots/${name}`);
}

async function pressKey(cdp, key, code, virtualKeyCode) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  });
}

const cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
let completed = false;
try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  console.log('▶ 1. 四种尺寸：首页 / 游戏 / 后台五页签');
  const sizes = [
    [1440, 900],
    [1024, 768],
    [820, 1180],
    [390, 844],
  ];
  for (const [width, height] of sizes) {
    await cdp.setViewport(width, height);
    await cdp.goto(`${BASE}/`);
    await cdp.waitForSelector('[data-testid="start-learning"]');
    await sleep(180);
    const home = await cdp.evaluate(`(() => {
      const cards = [...document.querySelectorAll('.kid-card')].map((el) => {
        const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
      const start = document.querySelector('[data-testid="start-learning"]').getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        cardCount: cards.length,
        cardsInside: cards.every((c) => c.left >= -1 && c.right <= innerWidth + 1),
        startHeight: Math.round(start.height),
      };
    })()`);
    measurements.push({ page: 'home', width, height, ...home });
    check(`${width}×${height} 首页无页面级横向滚动`, home.sw <= home.cw + 1, JSON.stringify(home));
    check(`${width}×${height} 首页三张小朋友卡都在视口宽度内`, home.cardCount === 3 && home.cardsInside, JSON.stringify(home.cardsInside));
    check(`${width}×${height} 首页开始按钮高度 ≥ 44px`, home.startHeight >= 44, String(home.startHeight));
    if (width === 820) await shot(cdp, '13-tablet-home.png');

    await cdp.goto(`${BASE}/play?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    await sleep(120);
    const play = await cdp.evaluate(`(() => {
      const board = document.querySelector('.board').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('.dpad__button')].map((el) => {
        const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)];
      });
      return {
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        board: { left: Math.round(board.left), right: Math.round(board.right), top: Math.round(board.top) },
        dpad: buttons,
      };
    })()`);
    measurements.push({ page: 'play', width, height, ...play });
    check(`${width}×${height} 游戏页无页面级横向滚动`, play.sw <= play.cw + 1, JSON.stringify(play));
    check(`${width}×${height} 9×7 棋盘完整在视口宽度内`, play.board.left >= 0 && play.board.right <= width, JSON.stringify(play.board));
    check(`${width}×${height} 四个方向按钮都至少 44×44px`, play.dpad.length === 4 && play.dpad.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(play.dpad));
    if (width === 820) {
      await cdp.click('[data-testid="start-snake"]');
      await sleep(600);
      await shot(cdp, '14-tablet-game.png');
    }

    await cdp.goto(`${BASE}/admin`);
    await cdp.waitForSelector('[data-testid="add-word"]');
    await sleep(180);
    for (const tab of ['words', 'students', 'plan', 'curve', 'records']) {
      if (tab !== 'words') {
        await cdp.click(`[data-testid="admin-tab-${tab}"]`);
        await sleep(220);
        if (tab === 'students') await cdp.waitForSelector('.student-grid');
        if (tab === 'plan') await cdp.waitForSelector('.plan-student-picker');
        if (tab === 'curve') await cdp.waitForSelector('.curve-svg');
        if (tab === 'records') await cdp.waitForSelector('.records-table');
      }
      const admin = await cdp.evaluate(`(() => {
        const scrolls = [...document.querySelectorAll('.admin-table-scroll')].map((el) => ({
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
        }));
        return {
          sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
          tables: scrolls,
        };
      })()`);
      measurements.push({ page: `admin-${tab}`, width, height, ...admin });
      check(`${width}×${height} 后台「${tab}」无页面级横向滚动`, admin.sw <= admin.cw + 1, JSON.stringify(admin));
      if (width >= 820) {
        check(`${width}×${height} 后台「${tab}」表格不把操作列藏到横向滚动里`, admin.tables.every((table) => table.scrollWidth <= table.clientWidth + 1), JSON.stringify(admin.tables));
      }
      if (width === 820 && tab === 'words') await shot(cdp, '16-tablet-admin-words.png');
      if (width === 820 && tab === 'curve') await shot(cdp, '17-tablet-admin-curve.png');
    }
  }

  console.log('▶ 2. 输入方式：键盘方向键 / WASD / 滑动 / 撞墙不惩罚');
  await cdp.setViewport(1440, 1000);

  // 静音可记忆
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="sound-toggle"]');
  await cdp.click('[data-testid="sound-toggle"]');
  check('点击声音按钮会静音并写入 localStorage', (await cdp.evaluate('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed")')) === 'true' && (await cdp.evaluate('localStorage.getItem("xiaoshe.xuezi.muted.v1")')) === '1');
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="sound-toggle"]');
  check('刷新页面后仍然记得静音', (await cdp.evaluate('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed")')) === 'true');
  await cdp.click('[data-testid="sound-toggle"]');
  check('再次点击恢复声音并写回偏好', (await cdp.evaluate('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed")')) === 'false' && (await cdp.evaluate('localStorage.getItem("xiaoshe.xuezi.muted.v1")')) === '0');

  // 方向键 + WASD：先向下，再向左；提前避开知识果位置
  let keyboardReady = false;
  for (let attempt = 0; attempt < 10 && !keyboardReady; attempt += 1) {
    await cdp.goto(`${BASE}/play?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    const initial = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    const hitsFruit = initial.fruit && ((initial.fruit.x === 4 && initial.fruit.y === 4) || (initial.fruit.x === 3 && initial.fruit.y === 4));
    if (!hitsFruit) keyboardReady = true;
  }
  check('抽到一条没有知识果挡路的键盘测试路线', keyboardReady);
  await cdp.click('[data-testid="start-snake"]');
  await sleep(35);
  await pressKey(cdp, 'ArrowDown', 'ArrowDown', 40);
  await cdp.waitFor('window.__XIAOSHE__.snapshot().direction === "down"', { timeout: 1800, label: '方向键让蛇向下' });
  check('方向键 ArrowDown 能改变小蛇方向', (await cdp.evaluate('window.__XIAOSHE__.snapshot().direction')) === 'down');
  await sleep(30);
  await pressKey(cdp, 'a', 'KeyA', 65);
  await cdp.waitFor('window.__XIAOSHE__.snapshot().direction === "left"', { timeout: 1800, label: 'WASD 的 A 让蛇向左' });
  check('WASD 的 A 也能控制小蛇转向', (await cdp.evaluate('window.__XIAOSHE__.snapshot().direction')) === 'left');
  check('键盘转向时饱食度不变、无惩罚', (await cdp.evaluate('window.__XIAOSHE__.snapshot().fullness')) === 0);

  // 滑动：换一局，从棋盘下部向上滑，真实鼠标/指针事件
  let swipeReady = false;
  for (let attempt = 0; attempt < 10 && !swipeReady; attempt += 1) {
    await cdp.goto(`${BASE}/play?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    const initial = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    if (!(initial.fruit?.x === 4 && initial.fruit?.y === 2)) swipeReady = true;
  }
  check('抽到一条没有知识果挡路的滑动测试路线', swipeReady);
  const boardRect = await cdp.evaluate('document.querySelector(".board").getBoundingClientRect().toJSON()');
  const sx = Math.round(boardRect.left + boardRect.width * 0.36);
  const sy = Math.round(boardRect.bottom - 64);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy - 86, button: 'left', buttons: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx, y: sy - 86, button: 'left', buttons: 0, clickCount: 1 });
  await cdp.waitFor('window.__XIAOSHE__.snapshot().phase === "moving"', { timeout: 1500, label: '向上滑动让蛇出发' });
  const swipeSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('在草地上向上滑动，小蛇会出发并转向向上', swipeSnap.phase === 'moving' && (swipeSnap.queued.includes('up') || swipeSnap.direction === 'up'), JSON.stringify({ dir: swipeSnap.direction, queued: swipeSnap.queued }));
  await cdp.waitFor('window.__XIAOSHE__.snapshot().direction === "up"', { timeout: 1500, label: '蛇实际向上走一格' });
  check('滑动后下一拍小蛇实际改为向上走', (await cdp.evaluate('window.__XIAOSHE__.snapshot().direction')) === 'up');

  // 撞墙：让蛇一路向右，直到花围栏（先避开知识果）
  let wallReady = false;
  for (let attempt = 0; attempt < 14 && !wallReady; attempt += 1) {
    await cdp.goto(`${BASE}/play?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    const initial = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    const f = initial.fruit;
    const blocksWallRun = f && ((f.y === 3 && f.x > 4) || (f.x === 8 && f.y === 2));
    if (!blocksWallRun) wallReady = true;
  }
  check('抽到一条能安全测试撞墙的路线', wallReady);
  await cdp.click('[data-testid="start-snake"]');
  await cdp.waitFor('(() => { const s = window.__XIAOSHE__.snapshot(); return s.phase === "moving" && s.auto === false && Boolean(s.notice) && !s.modal; })()', { timeout: 3500, label: '小蛇遇到围栏后温柔停住' });
  const wallSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('撞到围栏不会 game over：仍是进行中、饱食度不变', wallSnap.phase === 'moving' && wallSnap.fullness === 0 && wallSnap.targetTotal === 3);
  check('撞墙后显示「小花围栏」温和提示与暂停提示条', wallSnap.notice.includes('围栏') && (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="board-paused"]\'))')));
  await sleep(35);
  await pressKey(cdp, 'w', 'KeyW', 87);
  await cdp.waitFor('window.__XIAOSHE__.snapshot().auto === true', { timeout: 1500, label: '换个方向可继续走' });
  check('围栏旁按 W 换方向后，小蛇可继续走（不卡死）', (await cdp.evaluate('window.__XIAOSHE__.snapshot().auto')) === true);
  check('整段交互没有卡死或隐藏结算弹窗', !(await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="settle-card"]\'))')));

  console.log('▶ 3. 没有 SpeechRecognition 时安静回退到手动确认');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "(() => { try { Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true }); Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true }); } catch (e) {} })();",
  });
  await cdp.goto(`${BASE}/play?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="start-snake"]');
  check('测试环境已模拟浏览器不支持语音识别', (await cdp.evaluate('typeof window.webkitSpeechRecognition')) === 'undefined');
  await driveToFruit(cdp, { maxIterations: 110 });
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
  await sleep(100);
  check('没有 SpeechRecognition 时不显示麦克风按钮，也不报错', !(await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="mic-button"]\'))')) && cdp.errors().length === 0);
  check('手动确认「我读好啦」仍可用，能顺利进入四选一', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="read-ok"]\'))'));
  await cdp.click('[data-testid="read-ok"]');
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 2500 });
  const noSpeechQuizType = await cdp.evaluate('document.querySelector(\'[data-testid="learn-quiz-modal"][data-phase="quiz"]\')?.dataset.questionType ?? ""');
  check('没有 SpeechRecognition 时新题型仍出现，没有被语音能力阻塞', ['listen', 'speak'].includes(noSpeechQuizType));
  check(
    '不支持麦克风时 speak 题显示中文说明与老师确认降级，而不是静默通过',
    noSpeechQuizType === 'listen'
      ? (await cdp.evaluate('document.querySelectorAll(".quiz-option").length')) === 4
      : (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="speak-teacher-confirm"]\')) && !document.querySelector(\'[data-testid="speak-prompt"]\')?.dataset.state.includes("passed")'))
  );

  const errors = cdp.errors();
  check('布局与交互回归全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
  check('布局与交互回归全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ 布局回归失败：', error.message);
  try {
    await cdp.screenshot(path.join(ROOT, 'shots', 'debug-layout-failure.png'));
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
} finally {
  await cdp.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed;
  report.checks = checks;
  report.measurements = measurements;
  report.shots = shots;
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'layout-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? '布局与交互回归通过' : '布局回归未完成'}：${checks.length} 项检查 · ${shots.length} 张截图 · ${Math.round((Date.now() - startedAt) / 100)/10}s`);
  console.log('报告：docs/layout-report.json');
  if (!completed) process.exitCode = 1;
}
