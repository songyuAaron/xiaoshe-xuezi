#!/usr/bin/env node
/**
 * 小蛇学字 · v2 新页面/新开关的真实浏览器布局验收。
 * 1440×900 / 1024×768 / 820×1180 / 390×844：
 * 新首页成长区、新玩法、贴纸册、装扮间、成长后台、头像上传弹窗都不出现页面级横向滚动，
 * 关键按钮与可点卡片高度 ≥44px；不改动 v1 的 80 项布局回归。
 */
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

async function measurePage(label, width, height) {
  const data = await cdp.evaluate(`(() => {
    const visible = [...document.querySelectorAll('button')].filter((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    });
    const min = visible.reduce((acc, el) => {
      const r = el.getBoundingClientRect();
      if (r.height < acc.height) return { height: r.height, text: (el.innerText || el.getAttribute('aria-label') || el.dataset.testid || '').slice(0, 40) };
      return acc;
    }, { height: 9999, text: '' });
    return {
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      visibleButtons: visible.length,
      minButtonHeight: Math.round(min.height * 10) / 10,
      minButtonText: min.text,
    };
  })()`);
  measurements.push({ page: label, width, height, ...data });
  check(`${width}×${height} ${label} 无页面级横向滚动`, data.sw <= data.cw + 1, JSON.stringify({ sw: data.sw, cw: data.cw }));
  return data;
}

async function measureAllButtons(label, width, height) {
  const data = await measurePage(label, width, height);
  check(`${width}×${height} ${label} 可见按钮高度都 ≥44px`, data.minButtonHeight >= 44, JSON.stringify({ height: data.minButtonHeight, text: data.minButtonText }));
  return data;
}

try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  const sizes = [
    [1440, 900],
    [1024, 768],
    [820, 1180],
    [390, 844],
  ];

  for (const [width, height] of sizes) {
    await cdp.setViewport(width, height);
    console.log(`▶ ${width}×${height}`);

    await cdp.goto(`${BASE}/`);
    await cdp.waitForSelector('[data-testid="growth-card"]');
    await cdp.waitForSelector('[data-testid="guide-text"]');
    await sleep(150);
    await measureAllButtons('v2 首页（成长卡/小窝/今日目标/新玩法入口）', width, height);
    const homeDetails = await cdp.evaluate(`(() => {
      const boxes = ['.growth-card, [data-testid="growth-card"]', '[data-testid="home-nest-scene"]', '[data-testid="daily-goal-progress"]', '.mode-grid', '.album-student-switcher'];
      const cards = [...document.querySelectorAll('[data-testid="growth-card"], [data-testid="home-nest-scene"], [data-testid="daily-goal-progress"], .mode-card')].map((el) => {
        const r = el.getBoundingClientRect(); return { l: r.left, r: r.right };
      });
      return { inside: cards.every((card) => card.l >= -1 && card.r <= innerWidth + 1), voiceHeight: document.querySelector('[data-testid="voice-toggle"]')?.getBoundingClientRect().height ?? 0 };
    })()`);
    check(`${width}×${height} 首页成长/小窝/每日目标/模式卡都在视口内，语音开关 ≥44px`, homeDetails.inside && homeDetails.voiceHeight >= 44, JSON.stringify(homeDetails));

    await cdp.goto(`${BASE}/play?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    await sleep(120);
    const play = await measurePage('v2 游戏页（带语音开关/引导条/成长外观）', width, height);
    const playDetails = await cdp.evaluate(`(() => {
      const ids = ['voice-toggle', 'sound-toggle', 'guide-hint'];
      const heights = Object.fromEntries(ids.map((id) => [id, Math.round(document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect().height ?? 0)]));
      const board = document.querySelector('.board').getBoundingClientRect();
      return { heights, boardInside: board.left >= -1 && board.right <= innerWidth + 1 };
    })()`);
    check(`${width}×${height} 游戏页语音开关/听提示/静音都 ≥44px 且棋盘在视口内`, Object.values(playDetails.heights).every((value) => value >= 44) && playDetails.boardInside, JSON.stringify(playDetails));
    if (play.sw > play.cw + 1) throw new Error('play overflow');

    await cdp.goto(`${BASE}/memory?student=s_doudou`);
    await cdp.waitFor('window.__XIAOSHE_MEMORY__?.snapshot().status === "playing"', { timeout: 5000 });
    await sleep(150);
    await measureAllButtons('v2 记忆翻翻乐', width, height);

    await cdp.goto(`${BASE}/listen?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="listen-option-0"]');
    await sleep(120);
    await measureAllButtons('v2 听音摘果', width, height);

    await cdp.goto(`${BASE}/collection?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="sticker-album"]');
    await sleep(120);
    await measureAllButtons('v2 知识果贴纸册', width, height);
    const albumDetails = await cdp.evaluate(`(() => {
      const grid = document.querySelector('[data-testid="sticker-album"]').getBoundingClientRect();
      const pills = [...document.querySelectorAll('.album-category-pills button')].every((el) => el.getBoundingClientRect().height >= 44);
      const cards = [...document.querySelectorAll('.album-sticker')].every((el) => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; });
      return { gridInside: grid.left >= -1 && grid.right <= innerWidth + 1, pills, cards };
    })()`);
    check(`${width}×${height} 贴纸册卡片/分类标签都在视口内且可点区域 ≥44px`, albumDetails.gridInside && albumDetails.pills && albumDetails.cards, JSON.stringify(albumDetails));

    await cdp.goto(`${BASE}/dressup?student=s_doudou`);
    await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
    await sleep(120);
    await measureAllButtons('v3 小蛇衣橱', width, height);
    const dressupDetails = await cdp.evaluate(`(() => {
      const preview = document.querySelector('[data-testid="wardrobe-preview"]').getBoundingClientRect();
      const items = [...document.querySelectorAll('.wardrobe-item')];
      return { previewInside: preview.left >= -1 && preview.right <= innerWidth + 1, cards: items.length, itemsInside: items.every((el) => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }) };
    })()`);
    check(`${width}×${height} 小蛇衣橱大预览在视口内，57 件装饰卡都在视口内`, dressupDetails.previewInside && dressupDetails.cards === 57 && dressupDetails.itemsInside, JSON.stringify(dressupDetails));

    await cdp.goto(`${BASE}/admin?tab=growth`);
    await cdp.waitForSelector('[data-testid="growth-save-settings"]');
    await sleep(150);
    await measurePage('v2 成长与奖励后台页面', width, height);
    const growth = await cdp.evaluate(`(() => {
      const tab = document.querySelector('.growth-tab');
      const buttons = [...tab.querySelectorAll('button')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      return { min: Math.round(Math.min(...buttons.map((el) => el.getBoundingClientRect().height))), count: document.querySelectorAll('[data-testid^="growth-threshold-"]').length };
    })()`);
    check(`${width}×${height} 成长后台按钮高度 ≥44px，5 个成长阈值输入仍在`, growth.min >= 44 && growth.count === 5, JSON.stringify(growth));

    await cdp.goto(`${BASE}/admin`);
    await cdp.click('[data-testid="admin-tab-students"]');
    await cdp.waitForSelector('[data-testid="avatar-upload-s_doudou"]');
    await sleep(120);
    await measurePage('v2 后台学生（头像上传入口）', width, height);
    const uploadEntry = await cdp.evaluate(`(() => { const r = document.querySelector('[data-testid="avatar-upload-s_doudou"]').getBoundingClientRect(); return { height: Math.round(r.height), inside: r.left >= -1 && r.right <= innerWidth + 1 }; })()`);
    check(`${width}×${height} 学生卡上的上传照片入口高度 ≥44px 且在视口内`, uploadEntry.height >= 44 && uploadEntry.inside, JSON.stringify(uploadEntry));
    await cdp.click('[data-testid="avatar-upload-s_doudou"]');
    await cdp.waitForSelector('[data-testid="avatar-upload-modal"]');
    await sleep(180);
    const modal = await cdp.evaluate(`(() => {
      const modal = document.querySelector('.avatar-upload-modal');
      const r = modal.getBoundingClientRect();
      const buttons = [...modal.querySelectorAll('button')].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
      return {
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        inside: r.left >= -1 && r.right <= innerWidth + 1,
        minButton: Math.round(Math.min(...buttons.map((el) => el.getBoundingClientRect().height))),
        hasFile: Boolean(modal.querySelector('[data-testid="avatar-file-input"]')),
        scrollable: modal.scrollHeight <= modal.clientHeight + 2,
      };
    })()`);
    measurements.push({ page: 'avatar-upload-modal', width, height, ...modal });
    check(`${width}×${height} 头像上传弹窗在视口内、不横向溢出，文件选择区存在`, modal.sw <= modal.cw + 1 && modal.inside && modal.hasFile, JSON.stringify(modal));
    check(`${width}×${height} 头像上传弹窗内按钮（选择/保存/恢复默认/关闭）都 ≥44px`, modal.minButton >= 44, JSON.stringify(modal));
  }

  const errors = cdp.errors();
  check('v2 layout 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 2)));
  check('v2 layout 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 2)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ v2 layout 失败：', error.message);
  try {
    await cdp.screenshot(path.join(ROOT, 'shots', 'debug-layout-v2-failure.png'));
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
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'layout-v2-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'v2 layout 通过' : 'v2 layout 未完成'}：${checks.length} 项 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/layout-v2-report.json');
  if (!completed) process.exitCode = 1;
}
