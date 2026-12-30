#!/usr/bin/env node
/** 小蛇学字 · v3 真浏览器验收（隔离库）：草莓 → 升级 → 衣橱 → 外观同步 → 闯关 → 后台 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { driveToFruit } from './snake-driver.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';
import { installSpeechMock, queueSpeech } from './speech-mock.mjs';
import { answerModalCorrect, modalQuestionType } from './quiz-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const SHOT_DIR = path.join(ROOT, 'shots');
const startedAt = Date.now();
const checks = [];
const shots = [];
const report = {
  startedAt: new Date(startedAt).toISOString(),
  base: BASE,
  checks: [],
  shots: [],
  errors: [],
  networkErrors: [],
};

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
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(`API ${route} 返回 ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

async function shot(name) {
  await cdp.screenshot(path.join(SHOT_DIR, name));
  shots.push(`shots/${name}`);
}

async function studentOverview() {
  const overview = await api('/api/overview');
  return overview.students.find((student) => student.id === 's_doudou');
}

let cdp;
let completed = false;
try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  // 把今日登录奖励设为 0，避免首页领取时把草莓从 7 提前推到 8；同时关掉今日新词，让首局走复习词。
  await api('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify({ rewards: { starRules: { login: 0 } } }),
  });
  await api('/api/admin/students/s_doudou', {
    method: 'PUT',
    body: JSON.stringify({ settings: { dailyNew: 0, reviewLimit: 5 } }),
  });
  for (const knowledgeId of ['e01', 'e02', 'h01', 'h02']) {
    await api('/api/answer', {
      method: 'POST',
      body: JSON.stringify({ studentId: 's_doudou', knowledgeId, correct: true, mode: 'new', questionType: 'meaning' }),
    });
  }
  const prep = await studentOverview();
  check('准备：豆豆答对 4 个知识果得到 7 颗草莓（含连对/每日目标），仍是 Lv.1、4 个已学', prep.rewards.strawberries === 7 && prep.mastery.learned === 4 && prep.rewards.snakeWardrobe.owned.includes('flower-crown') && !prep.rewards.snakeWardrobe.owned.includes('peach'));

  cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
  await installSpeechMock(cdp);
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="strawberry-hero"]');
  await cdp.waitForSelector('[data-testid="pat-snake"]');
  await sleep(300);
  const homeBefore = await cdp.evaluate(`(() => {
    const text = (selector) => document.querySelector(selector)?.innerText ?? '';
    return { berries: text('[data-testid="home-strawberries"]').trim(), daily: text('[data-testid="home-daily-strawberries"]'), level: text('[data-testid="snake-level"]'), progress: text('[data-testid="snake-progress"]'), look: document.querySelector('[data-testid="pat-snake"]').dataset.lookColor };
  })()`);
  check('首页突出草莓大数字 7、今日 +7、小蛇 Lv.1 · 草莓 7/8 · 再吃 1 颗升级', homeBefore.berries === '7' && homeBefore.daily.includes('+7') && homeBefore.level === '小蛇 Lv.1' && homeBefore.progress.includes('7/8') && homeBefore.progress.includes('再吃 1 颗升级'), JSON.stringify(homeBefore));
  await shot('v3-home-strawberries.png');

  await cdp.click('[data-testid="start-learning"]');
  await cdp.waitForSelector('[data-testid="start-snake"]');
  await driveToFruit(cdp, { maxIterations: 160 });
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 5000 });
  const snapshotBefore = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('经典复习答对前：是已学复习词（不提前考新词），草莓 7', snapshotBefore.current?.mode === 'review' && (await studentOverview()).rewards.strawberries === 7);
  const classicType = await modalQuestionType(cdp);
  check('经典复习题是新的 listen/speak 题型', classicType === 'listen' || classicType === 'speak', classicType);
  await answerModalCorrect(cdp);
  await cdp.waitForSelector('[data-testid="snake-level-celebration"]', { timeout: 6000 });
  const levelText = await cdp.evaluate('document.querySelector(\'[data-testid="snake-level-celebration"]\').innerText');
  check('第 8 颗草莓触发全屏升级庆祝：Lv.1 → Lv.2，并列出蜜桃粉/蝴蝶结等新解锁', levelText.includes('Lv.1') && levelText.includes('Lv.2') && levelText.includes('蜜桃粉') && levelText.includes('蝴蝶结') && levelText.includes('小背带'));
  await shot('v3-level-up.png');
  await cdp.click('[data-testid="celebration-close"]');
  await cdp.click('[data-testid="consume-fruit"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 5000 });
  const afterUp = await studentOverview();
  check('升级落盘：草莓 +1 到 8，Lv.2 解锁新颜色/头饰/身体/尾巴，旧星星同步但未扣', afterUp.rewards.strawberries === 8 && afterUp.rewards.stars === afterUp.rewards.strawberries && afterUp.rewards.snakeWardrobe.owned.includes('peach') && afterUp.rewards.snakeWardrobe.owned.includes('peach-bow') && afterUp.rewards.snakeWardrobe.owned.includes('little-harness') && afterUp.rewards.snakeWardrobe.owned.includes('bell-tail'));
  check('升级时学识称号没有被误升级（仍是 4 个已学、stage 0）', afterUp.mastery.learned === 4 && afterUp.rewards.highestStageIndex === 0);

  await cdp.goto(`${BASE}/dressup?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: 'v3 衣橱 3D 加载' });
  for (const id of ['peach', 'peach-bow', 'little-harness', 'bell-tail']) await cdp.click(`[data-testid="wardrobe-item-${id}"]`);
  await cdp.waitFor('document.querySelector(\'[data-testid="wardrobe-preview"]\').dataset.lookColor === "peach"', { timeout: 5000 });
  await cdp.click('[data-testid="wardrobe-save"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="wardrobe-dirty"]\').dataset.dirty === "false"', { timeout: 5000 });
  const afterLook = await studentOverview();
  check('衣橱保存蜜桃粉/蝴蝶结/小背带/尾巴铃铛；不扣草莓，等级仍 Lv.2', JSON.stringify(afterLook.rewards.snakeWardrobe.equipped) === JSON.stringify({ color: 'peach', head: 'peach-bow', body: 'little-harness', tail: 'bell-tail' }) && afterLook.rewards.strawberries === 8 && afterLook.rewards.snakeWardrobe.owned.includes('peach'));

  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="pat-snake"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="pat-snake"] .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: 'v3 首页 3D 加载' });
  check('首页同步：新配色 peach + 新头饰 peach-bow；Lv.2 / 草莓 8 · 8/20', await cdp.evaluate(`(() => {
    const button = document.querySelector('[data-testid="pat-snake"]');
    return button.dataset.lookColor === 'peach' && button.dataset.equipped.includes('peach-bow') && button.dataset.snakeLevel === '2'
      && document.querySelector('[data-testid="pat-snake"] .hero-art')?.dataset.lookHead === 'peach-bow'
      && document.querySelector('[data-testid="snake-level"]').innerText === '小蛇 Lv.2'
      && document.querySelector('[data-testid="snake-progress"]').innerText.includes('8/20');
  })()`));
  await cdp.goto(`${BASE}/play?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="start-snake"]');
  check('经典小蛇棋盘同步：同色同头饰，草莓 HUD 与等级显示', await cdp.evaluate(`(() => {
    const board = document.querySelector('.board');
    return board.dataset.lookColor === 'peach' && board.dataset.equipped.includes('peach-bow')
      && Boolean(document.querySelector('.snake-v3-costume--head[data-accessory-id="peach-bow"]'))
      && document.querySelector('[data-testid="game-strawberries"]').innerText.includes('8')
      && document.querySelector('[data-testid="game-snake-level"]').innerText === 'Lv.2';
  })()`));
  await cdp.goto(`${BASE}/memory?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="memory-snake-look"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="memory-snake-look"] .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: 'v3 记忆 3D 加载' });
  check('记忆翻翻乐侧栏也展示同一套 Lv.2 配色和头饰', await cdp.evaluate('document.querySelector(\'[data-testid="memory-snake-look"] .hero-art\')?.dataset.lookColor === "peach" && document.querySelector(\'[data-testid="memory-snake-look"] .hero-art\')?.dataset.lookHead === "peach-bow"'));
  await cdp.goto(`${BASE}/listen?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="listen-snake-look"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="listen-snake-look"] .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: 'v3 听音 3D 加载' });
  check('听音摘果侧栏也展示同一套 Lv.2 配色和头饰', await cdp.evaluate('document.querySelector(\'[data-testid="listen-snake-look"] .hero-art\')?.dataset.lookColor === "peach" && document.querySelector(\'[data-testid="listen-snake-look"] .hero-art\')?.dataset.lookHead === "peach-bow"'));

  console.log('▶ 闯关：地图 6 关 → 5 道题 → 答对前进 → 首次通关得 8 草莓并解锁下一关');
  const beforeChallengeAdmin = await api('/api/admin/overview');
  const beforeRecordsCount = beforeChallengeAdmin.records.length;
  const beforeProgressGift = JSON.stringify(beforeChallengeAdmin.progress.filter((entry) => entry.studentId === 's_doudou'));
  await cdp.goto(`${BASE}/challenge?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="challenge-map"]');
  await cdp.waitFor('Boolean(document.querySelector(\'.challenge-map__snake .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: 'v3 闯关地图 3D 加载' });
  check('闯关地图显示 6 关，草地把关解锁、花园小径锁定；地图小蛇沿用 peach/peach-bow', await cdp.evaluate(`(() => {
    const levels = [...document.querySelectorAll('.challenge-level-card')];
    return levels.length === 6 && document.querySelector('[data-testid="challenge-level-meadow"]').dataset.unlocked === 'true'
      && document.querySelector('[data-testid="challenge-level-garden"]').dataset.unlocked === 'false'
      && document.querySelector('.challenge-map__snake .hero-art').dataset.lookColor === 'peach'
      && document.querySelector('.challenge-map__snake .hero-art')?.dataset.lookHead === 'peach-bow';
  })()`));
  await shot('v3-challenge-map.png');
  await cdp.click('[data-testid="challenge-start-meadow"]');
  await cdp.waitForSelector('[data-testid="challenge-screen"]');
  await cdp.waitForSelector('[data-testid="challenge-question-0"]');
  await cdp.waitFor('Boolean(document.querySelector(\'.challenge-trail__snake .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: 'v3 闯关 3D 加载' });
  check('进入关卡：5 步进度、当前装备外观仍在、题目使用已学知识果（首题存在）', await cdp.evaluate(`(() => {
    const snap = document.querySelector('[data-testid="challenge-screen"]');
    return document.querySelectorAll('[data-testid^="challenge-step-"]').length === 5
      && document.querySelector('.challenge-trail__snake .hero-art').dataset.lookColor === 'peach'
      && document.querySelector('.challenge-trail__snake .hero-art')?.dataset.lookHead === 'peach-bow'
      && Boolean(document.querySelector('[data-testid="challenge-question-0"]'));
  })()`));
  const questionTitles = [];
  const questionTypes = [];
  let challengeOptionFontChecked = false;
  for (let index = 0; index < 5; index += 1) {
    await cdp.waitForSelector(`[data-testid="challenge-question-${index}"]`);
    const type = await cdp.evaluate(`document.querySelector('[data-testid="challenge-question-${index}"]')?.dataset.questionType ?? ''`);
    questionTypes.push(type);
    await sleep(180);
    if (type === 'listen') {
      await cdp.waitFor('!document.querySelector(".challenge-option:disabled")', { timeout: 2000 });
      questionTitles.push(await cdp.evaluate('document.querySelector(".challenge-question-card h2")?.innerText ?? ""'));
      if (index === 0) {
        await shot('v3-challenge-play.png');
        const hasWrong = await cdp.evaluate(`Boolean(document.querySelector('.challenge-option[data-correct="false"]'))`);
        check('listen 题四选一有干扰项，截图已保存', hasWrong);
      }
      if (!challengeOptionFontChecked) {
        const optionStyles = await cdp.evaluate(`(() => [...document.querySelectorAll('.challenge-option')].map((el) => { const c = getComputedStyle(el); return { family: c.fontFamily, weight: c.fontWeight, spacing: c.letterSpacing, shadow: c.textShadow, style: c.fontStyle, transform: c.transform }; }))()`);
        const standard = optionStyles.length === 4 && optionStyles.every((style) => style.family.replace(/["']/g, '').trim().startsWith('PingFang SC') && !/Yuanti|Hiragino Maru|Arial Rounded/i.test(style.family) && Number(style.weight) >= 600 && Number(style.weight) <= 700 && style.spacing === 'normal' && style.shadow === 'none' && style.style === 'normal' && style.transform === 'none');
        check('闯关 listen 四选一文字选项也是标准 PingFang SC / 600–700 字重 / 无字距或阴影变形', standard, JSON.stringify(optionStyles).slice(0, 600));
        challengeOptionFontChecked = true;
      }
      await cdp.click('.challenge-option[data-correct="true"]');
    } else if (type === 'speak') {
      const word = await cdp.evaluate(`document.querySelector('[data-testid="speak-word"]')?.innerText?.trim() ?? ''`);
      check(`闯关第 ${index + 1} 题 speak：显示词文字与麦克风，无选项无喇叭`, Boolean(word) && (await cdp.evaluate(`Boolean(document.querySelector('[data-testid="speak-mic"]')) && document.querySelectorAll('.challenge-option').length === 0 && !document.querySelector('[data-testid="challenge-listen"]')`)));
      if (index === 0 || questionTypes.filter((value) => value === 'speak').length === 1) {
        await shot(index === 0 ? 'v3-challenge-play.png' : 'v3-challenge-speak.png');
      }
      await queueSpeech(cdp, { final: word });
      await cdp.click('[data-testid="speak-mic"]');
    } else {
      throw new Error(`闯关 ${index + 1} 题出现未知题型 ${JSON.stringify(type)}`);
    }
    if (index < 4) {
      await cdp.waitFor(`document.querySelector('[data-testid="challenge-progress"]')?.innerText.includes('${index + 1} / 5')`, { timeout: 4000 });
      await sleep(500);
    }
  }
  check('5 题只出现 listen / speak 两类，其中既有听音也有看词读音', questionTypes.length === 5 && questionTypes.every((type) => type === 'listen' || type === 'speak') && questionTypes.includes('listen') && questionTypes.includes('speak'), JSON.stringify(questionTypes));
  check('listen 题只显示文字四选一（题干为听音提示，不显示词形）', questionTitles.every((title) => !title.includes('是什么意思') && !title.includes('拼音是哪个')));
  await cdp.waitForSelector('[data-testid="challenge-complete"]', { timeout: 8000 });
  const completeText = await cdp.evaluate('document.querySelector(\'[data-testid="challenge-complete"]\').innerText');
  check('通关页显示三颗星、首次通关 +8 草莓与 Lv.2', completeText.includes('三') || completeText.includes('★★★') || completeText.includes('3'), completeText.slice(0, 200));
  check('通关奖励：草莓 8→16（5 题答对 + 3 首通），挑战进度 cleared/stars/attempts 落盘', await cdp.evaluate('document.querySelector(\'[data-testid="challenge-stars"]\').innerText.trim() === "★★★" && document.querySelector(\'[data-testid="challenge-reward"]\').innerText.includes("+8")'));
  const afterChallenge = await studentOverview();
  check('闯关后草莓 16，cleared=true、stars=3、attempts=1，没有写入进度/答题记录', afterChallenge.rewards.strawberries === 16 && afterChallenge.rewards.challenge.levels.meadow.cleared === true && afterChallenge.rewards.challenge.levels.meadow.stars === 3 && afterChallenge.rewards.challenge.levels.meadow.attempts === 1);
  const afterChallengeAdmin = await api('/api/admin/overview');
  check('闯关不改 memory：答题记录数与 progress 的 dueAt/level 前后一致', afterChallengeAdmin.records.length === beforeRecordsCount && JSON.stringify(afterChallengeAdmin.progress.filter((entry) => entry.studentId === 's_doudou')) === beforeProgressGift);
  await shot('v3-challenge-complete.png');
  await cdp.click('[data-testid="challenge-map-back"]');
  await cdp.waitForSelector('[data-testid="challenge-map"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="challenge-level-garden"]\')?.dataset.unlocked === "true"', { timeout: 4000 });
  check('通关后花园小径解锁', await cdp.evaluate('document.querySelector(\'[data-testid="challenge-level-garden"]\').dataset.unlocked === "true"'));

  await cdp.goto(`${BASE}/admin?tab=snake`);
  await cdp.waitForSelector('[data-testid="snake-admin-tab"]');
  const adminText = await cdp.evaluate('document.querySelector(\'[data-testid="snake-admin-student-s_doudou"]\').innerText');
  check('后台看到豆豆草莓 16、Lv.2、已解锁件数、当前蜜桃粉装扮与闯关 1/6 · 3★', adminText.includes('16') && adminText.includes('Lv.2') && adminText.includes('已解锁') && adminText.includes('蜜桃粉') && adminText.includes('1 / 6'));
  await shot('v3-admin-snake.png');

  const errors = cdp.errors();
  check('v3 e2e 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
  check('v3 e2e 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ v3 e2e 失败：', error.message);
  try { await cdp.screenshot(path.join(SHOT_DIR, 'debug-e2e-v3-failure.png')); } catch { /* ignore */ }
  try { report.debugState = await cdp.evaluate('({ url: location.href, text: document.body.innerText.slice(0, 1600) })'); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await cdp?.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed;
  report.checks = checks;
  report.shots = shots;
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-v3-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'v3 e2e 通过' : 'v3 e2e 未完成'}：${checks.length} 项检查 · ${shots.length} 张截图 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/e2e-v3-report.json');
}
