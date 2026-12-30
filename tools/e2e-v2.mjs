#!/usr/bin/env node
/**
 * 小蛇学字 · v2 真实浏览器验收
 * 运行前：pnpm build && pnpm start（5190）
 * 覆盖：本地头像上传/预览/刷新/恢复、语音引导与音效开关、成长升级与首页演化、
 *      星星装扮、记忆翻翻乐通一关、听音摘果答对、知识果贴纸册、7 天贴纸历与成长后台。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { driveToFruit } from './snake-driver.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';
import { installSpeechMock } from './speech-mock.mjs';
import { answerModalCorrect, modalQuestionType } from './quiz-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const SHOT_DIR = path.join(ROOT, 'shots');
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'avatar-test.png');
const startedAt = Date.now();
const checks = [];
const shots = [];
const report = {
  startedAt: new Date(startedAt).toISOString(),
  base: BASE,
  checks: [],
  shots: [],
  measurements: [],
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
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) throw new Error(`API ${route} 返回 ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

async function shot(name) {
  await cdp.screenshot(path.join(SHOT_DIR, name));
  shots.push(`shots/${name}`);
}

async function voiceLogs() {
  return cdp.evaluate('Array.isArray(window.__VOICE_LOG__) ? window.__VOICE_LOG__ : []');
}

async function audioLogs() {
  return cdp.evaluate('Array.isArray(window.__AUDIO_LOG__) ? window.__AUDIO_LOG__ : []');
}

async function waitGuideSpeak(key, timeout = 10000) {
  await cdp.waitFor(
    `(window.__VOICE_LOG__ || []).some((entry) => entry.key === ${JSON.stringify(key)} && entry.action === 'speak')`,
    { timeout, label: `引导「${key}」自动发声` },
  );
}

async function studentOverview(id = 's_doudou') {
  const overview = await api('/api/overview');
  return overview.students.find((student) => student.id === id);
}

async function finishClassicModal({ newWord = false, expectCelebration = false } = {}) {
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
  if (newWord) {
    await cdp.waitForSelector('[data-testid="read-ok"]');
    await cdp.click('[data-testid="read-ok"]');
  }
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
  const quizType = await modalQuestionType(cdp);
  await waitGuideSpeak(quizType === 'speak' ? 'quiz:speak' : 'quiz:listen');
  await answerModalCorrect(cdp);
  await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
  await waitGuideSpeak('quiz:correct');
  if (expectCelebration) {
    await cdp.waitForSelector('[data-testid="stage-celebration"]', { timeout: 5000 });
  }
  await cdp.click('[data-testid="consume-fruit"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
  await sleep(80);
}

const cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
await installSpeechMock(cdp);
let completed = false;

try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });

  console.log('▶ 1. 后台上传本地头像 → 预览 → 保存 → 首页使用 → 刷新仍在 → 恢复默认');
  await cdp.goto(`${BASE}/admin`);
  await cdp.waitForSelector('[data-testid="admin-tab-students"]');
  await cdp.click('[data-testid="admin-tab-students"]');
  await cdp.waitForSelector('[data-testid="avatar-upload-s_doudou"]');
  await cdp.click('[data-testid="avatar-upload-s_doudou"]');
  await cdp.waitForSelector('[data-testid="avatar-upload-modal"]');
  check(
    '上传弹窗有本地存储隐私说明',
    (await cdp.evaluate('document.querySelector(\'[data-testid="avatar-upload-modal"]\').innerText')).includes('照片只保存在本机'),
  );
  await cdp.setFileInput('[data-testid="avatar-file-input"]', FIXTURE);
  await cdp.waitFor(
    'document.querySelector(\'[data-testid="avatar-cropped-preview"] img\')?.naturalWidth === 256 && document.querySelector(\'[data-testid="avatar-cropped-preview"] img\')?.naturalHeight === 256',
    { timeout: 5000, label: '头像预览裁成 256×256' },
  );
  const preview = await cdp.evaluate(`(() => {
    const img = document.querySelector('[data-testid="avatar-cropped-preview"] img');
    return { src: img?.getAttribute('src')?.slice(0, 30), width: img?.naturalWidth, height: img?.naturalHeight, text: document.querySelector('.avatar-upload-preview p')?.textContent ?? '' };
  })()`);
  check('选完真实文件后出现本地裁好的 256×256 预览', preview.src?.startsWith('data:image/jpeg') && preview.width === 256 && preview.height === 256 && preview.text.includes('320×240'), JSON.stringify(preview));
  await shot('v2-avatar-preview.png');
  await cdp.click('[data-testid="avatar-save"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="avatar-upload-modal"]\')', { timeout: 6000 });
  await sleep(200);
  const afterUpload = await studentOverview();
  check('接口保存了相对头像路径，原 emoji 仍作为 fallback', /^\/uploads\/avatars\/avatar-[\w-]+\.jpg$/.test(afterUpload.avatarImage) && afterUpload.avatar === '🐣', JSON.stringify({ path: afterUpload.avatarImage, emoji: afterUpload.avatar }));
  const fileResponse = await fetch(`${BASE}${afterUpload.avatarImage}`);
  check('上传的本地文件能通过现有服务静态访问', fileResponse.status === 200 && fileResponse.headers.get('content-type') === 'image/jpeg');
  check(
    '后台学生卡换成照片，并出现恢复默认入口',
    (await cdp.evaluate(`(() => {
      const image = document.querySelector('[data-testid="admin-student-s_doudou"] .student-card__avatar img');
      return Boolean(image && image.naturalWidth === 256 && document.querySelector('[data-testid="avatar-reset-s_doudou"]'));
    })()`)),
  );
  await shot('v2-avatar-admin.png');

  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="start-learning"]');
  await cdp.waitFor(`(() => { const image = document.querySelector('.kid-card__avatar img'); return Boolean(image && image.src.includes(${JSON.stringify(afterUpload.avatarImage)})); })()`, { timeout: 4000, label: '首页豆豆头像变成照片' });
  check(
    '首页档案卡和我的小蛇栏都使用上传的照片（256×256，圆形裁切）',
    (await cdp.evaluate(`(() => {
      const kid = document.querySelector('.kid-card__avatar img');
      const launch = document.querySelector('.launch-card__avatar img');
      return Boolean(kid?.naturalWidth === 256 && kid?.naturalHeight === 256 && launch?.src.includes(${JSON.stringify(afterUpload.avatarImage)}));
    })()`)),
  );
  await shot('v2-avatar-home.png');
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('.kid-card__avatar img');
  check(
    '刷新首页后照片头像仍然在',
    (await cdp.evaluate(`document.querySelector('.kid-card__avatar img')?.getAttribute('src')`)) === afterUpload.avatarImage,
  );
  await cdp.goto(`${BASE}/admin`);
  await cdp.click('[data-testid="admin-tab-students"]');
  await cdp.waitForSelector('[data-testid="avatar-reset-s_doudou"]');
  await cdp.click('[data-testid="avatar-reset-s_doudou"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="avatar-reset-s_doudou"]\')', { timeout: 4000 });
  check('恢复默认后接口 avatarImage 为空、emoji 还在', (await studentOverview()).avatarImage === null && (await studentOverview()).avatar === '🐣');
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="start-learning"]');
  check('恢复默认后首页不再渲染图片头像，回到 emoji', (await cdp.evaluate('document.querySelectorAll(".kid-card__avatar img").length')) === 0 && (await cdp.evaluate('document.querySelector(".kid-card__avatar")?.innerText')).includes('🐣'));
  await cdp.waitForSelector('[data-testid="guide-text"]');
  await sleep(180);

  console.log('▶ 2. 语音引导：首次手势解锁、独立开关、静音优先级、听提示按钮');
  const homeGuide = await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""');
  check(
    '首页显示「点一点小朋友的头像」引导文字和「听提示」；没有播引导句的「再听一次」按钮',
    homeGuide.includes('点一点小朋友的头像')
      && (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="guide-hint"]\'))'))
      && (await cdp.evaluate('!document.querySelector(\'[data-testid="guide-replay"]\') && ![...document.querySelectorAll("button")].some((button) => /再听(一次|一遍)/.test(button.innerText))')),
  );
  const preVoice = await cdp.evaluate('window.__XIAOSHE_VOICE__.snapshot()');
  const preLogs = await voiceLogs();
  check('首次手势之前语音未解锁（浏览器限制）', preVoice.unlocked === false && preVoice.enabled === true && preLogs.some((entry) => entry.action === 'skip' && entry.reason === 'locked'));
  await cdp.click('[data-testid="student-s_doudou"]');
  await cdp.waitFor('window.__XIAOSHE_VOICE__.snapshot().unlocked === true', { timeout: 2000 });
  await waitGuideSpeak('home:start');
  check('第一次点击后解锁语音，并显示/播报「点开始今天的学习」', (await voiceLogs()).some((entry) => entry.key === 'home:start' && entry.text.includes('点开始今天的学习')));
  await shot('v2-guide-home.png');
  check('儿童端点击同时记下 WebAudio 操作音效（探针）', (await audioLogs()).some((entry) => entry.result === 'play'));

  const playCountBeforeMute = (await audioLogs()).filter((entry) => entry.result === 'play').length;
  await cdp.click('[data-testid="sound-toggle"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed") === "true"');
  await cdp.click('[data-testid="pat-snake"]');
  await sleep(180);
  const afterMuteAudio = await audioLogs();
  check('静音后点按钮不再产生可播放音效，只记录 muted 跳过', afterMuteAudio.filter((entry) => entry.result === 'play').length === playCountBeforeMute && afterMuteAudio.some((entry) => entry.result === 'skip' && entry.reason === 'muted'));
  const speaksBeforeMutedReplay = (await voiceLogs()).filter((entry) => entry.action === 'speak').length;
  await cdp.click('[data-testid="guide-hint"]');
  await sleep(120);
  check('静音时点「听提示」也不会调用语音（语音与音效一起安静）', (await voiceLogs()).filter((entry) => entry.action === 'speak').length === speaksBeforeMutedReplay && (await voiceLogs()).some((entry) => entry.action === 'skip' && entry.reason === 'muted'));
  await cdp.click('[data-testid="sound-toggle"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed") === "false"');

  await cdp.click('[data-testid="voice-toggle"]');
  await cdp.waitFor('localStorage.getItem("xiaoshe.xuezi.voiceGuide.v1") === "0"');
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="voice-toggle"]');
  await cdp.waitForSelector('[data-testid="guide-text"]');
  await sleep(180);
  check('语音引导开关状态持久化（刷新后仍关闭，文案仍显示）', (await cdp.evaluate('document.querySelector(\'[data-testid="voice-toggle"]\').getAttribute("aria-pressed") === "false" && localStorage.getItem("xiaoshe.xuezi.voiceGuide.v1") === "0"')) && (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).length > 0);
  const disabledLogs = await voiceLogs();
  check('关闭语音引导后不再自动 speak，只记录 disabled 跳过', disabledLogs.some((entry) => entry.action === 'skip' && entry.reason === 'disabled') && disabledLogs.every((entry) => entry.action !== 'speak'));
  await cdp.click('[data-testid="voice-toggle"]');
  await cdp.waitFor('localStorage.getItem("xiaoshe.xuezi.voiceGuide.v1") === "1"');
  await cdp.click('[data-testid="student-s_doudou"]');
  await waitGuideSpeak('home:start');
  check('重新打开语音引导后，下一步重新有人声引导', (await voiceLogs()).some((entry) => entry.key === 'home:start' && entry.action === 'speak'));

  console.log('▶ 3. 经典小蛇完整一局：场景/学习卡/四选一/答对/吃饱/结算引导');
  await cdp.click('[data-testid="start-learning"]');
  await cdp.waitForSelector('[data-testid="start-snake"]');
  await waitGuideSpeak('play:scene');
  check('游戏场景有「用方向键或下面的按钮…」引导文字与语音', (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('用方向键或下面的按钮'));
  await shot('v2-guide-game.png');
  const beforeClassic = await studentOverview();
  for (let index = 0; index < 3; index += 1) {
    await driveToFruit(cdp, { maxIterations: 140 });
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
    const modalPhase = await cdp.evaluate('document.querySelector(\'[data-testid="learn-quiz-modal"]\').dataset.phase');
    check(`经典第 ${index + 1} 题是新学卡（先读后选）`, modalPhase === 'learn');
    await waitGuideSpeak('quiz:learn');
    check(`经典第 ${index + 1} 题出现「先听一听，再大声读出来」引导`, (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('先听一听'));
    await cdp.click('[data-testid="read-ok"]');
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
    const quizType = await modalQuestionType(cdp);
    await waitGuideSpeak(quizType === 'speak' ? 'quiz:speak' : 'quiz:listen');
    await answerModalCorrect(cdp);
    await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
    await waitGuideSpeak('quiz:correct');
    check(`经典第 ${index + 1} 题答对后出现正确引导`, (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('答对啦'));
    await cdp.click('[data-testid="consume-fruit"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
    await sleep(80);
  }
  if (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="snake-level-celebration"]\'))')) {
    await cdp.click('[data-testid="celebration-close"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="snake-level-celebration"]\')', { timeout: 3000 });
  }
  await cdp.waitForSelector('[data-testid="homecoming-walk"]', { timeout: 5000 });
  await waitGuideSpeak('ending:walk');
  check('吃饱后出现「小蛇吃饱啦，要回小窝睡觉咯」引导', (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('小蛇吃饱啦'));
  await cdp.waitForSelector('[data-testid="settle-card"]', { timeout: 7000 });
  await waitGuideSpeak('ending:summary');
  check('结算时出现「今天真棒！小蛇又长大了一点」引导', (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('今天真棒'));
  await shot('v2-guide-settle.png');
  const afterClassic = await studentOverview();
  check('经典一局后掌握数 +3、成长阶段仍为 0', afterClassic.mastery.learned - beforeClassic.mastery.learned === 3 && afterClassic.rewards.highestStageIndex === 0);
  check('结算展示可读的成长/星星明细', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="settle-rewards"]\') && document.querySelector(\'[data-testid="settle-growth"]\') && document.querySelector(\'[data-testid="settle-portrait"]\'))'));
  check('结算突出草莓积分与本次增量，有草莓 +1 弹出动画', await cdp.evaluate(`(() => {
    const berry = document.querySelector('[data-testid="settle-strawberries"]');
    return Boolean(berry && berry.innerText.includes('草莓积分') && berry.innerText.includes('+') && document.querySelector('[data-testid="settle-strawberry-pop"]'));
  })()`));
  await shot('v3-settlement.png');
  await cdp.click('[data-testid="settle-home"]');
  await cdp.waitForSelector('[data-testid="start-learning"]');

  console.log('▶ 4. 成长升级：准备 4 颗 → 再答对 1 颗触发专属庆祝 → 首页外形和家园演化');
  const prepped = await api('/api/admin/students/s_doudou', {
    method: 'PUT',
    body: JSON.stringify({ settings: { dailyNew: 10, reviewLimit: 4 } }),
  });
  check('后台把每日新词调到 10，让今日还有新朋友', prepped.student?.settings?.dailyNew === 10);
  const afterClassicAdmin = await api('/api/admin/overview');
  const doudouAdmin = afterClassicAdmin.students.find((student) => student.id === 's_doudou');
  const extraKnowledge = afterClassicAdmin.knowledge.find((knowledge) => !doudouAdmin.rewards.stickers.includes(knowledge.id));
  const fourth = await api('/api/answer', {
    method: 'POST',
    body: JSON.stringify({ studentId: 's_doudou', knowledgeId: extraKnowledge.id, correct: true, mode: 'new', questionType: 'meaning' }),
  });
  check('用接口预置第 4 颗掌握：仍未到 5，不提前升级', fourth.mastery.learned === 4 && fourth.rewardSummary.stageUp === null);
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="growth-card"]');
  check(
    '成长前首页：绿芽小蛇、再认识 1 个新朋友就长大',
    (await cdp.evaluate('document.querySelector(\'[data-testid="home-stage-name"]\').innerText')) === '绿芽小蛇' &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="growth-meter"]\').innerText')).includes('再认识 1 个新朋友就长大') &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="growth-card"]\').dataset.stage')) === '0',
  );
  await shot('v2-growth-before.png');
  await cdp.click('[data-testid="start-learning"]');
  await cdp.waitForSelector('[data-testid="start-snake"]');
  let stageReached = false;
  for (let attempt = 0; attempt < 14 && !stageReached; attempt += 1) {
    await driveToFruit(cdp, { maxIterations: 140 });
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
    const snap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    const isNew = snap.current?.mode === 'new';
    if (!isNew) {
      await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]');
      await answerModalCorrect(cdp);
      await cdp.waitForSelector('[data-testid="consume-fruit"]');
      await cdp.click('[data-testid="consume-fruit"]');
      await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
      await sleep(70);
      continue;
    }
    await cdp.waitForSelector('[data-testid="read-ok"]');
    await cdp.click('[data-testid="read-ok"]');
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
    await answerModalCorrect(cdp);
    await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
    await cdp.waitForSelector('[data-testid="stage-celebration"]', { timeout: 6000 });
    stageReached = true;
    const celebrationText = await cdp.evaluate('document.querySelector(\'[data-testid="stage-celebration"]\').innerText');
    check('第 5 颗触发全屏升级庆祝：绿芽小蛇 → 花环小蛇，并列出小窝新东西', celebrationText.includes('花环小蛇') && celebrationText.includes('小花圃') && celebrationText.includes('暖光小灯'));
    await shot('v2-celebration.png');
    await cdp.click('[data-testid="celebration-close"]');
    await cdp.click('[data-testid="consume-fruit"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
    await sleep(150);
    const afterStage = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    check('升级后游戏内小蛇立即变为花环小蛇（stage 1）', afterStage.stageIndex === 1 && afterStage.stageName === '花环小蛇');
    await cdp.waitFor('document.querySelector(".board")?.dataset.stage === "1"', { timeout: 2000 });
  }
  check('确实通过真实小游戏答对进入阶段 1', stageReached);
  const afterStageOverview = await studentOverview();
  check('升级写入后端：掌握 5、highestStageIndex 1、贴纸 5 张', afterStageOverview.mastery.learned === 5 && afterStageOverview.rewards.highestStageIndex === 1 && afterStageOverview.rewards.stickers.length === 5, JSON.stringify({ learned: afterStageOverview.mastery.learned, stage: afterStageOverview.rewards.highestStageIndex, stickers: afterStageOverview.rewards.stickers.length }));

  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="growth-card"]');
  check(
    '升级后首页：花环小蛇、再认识 10 个新朋友、进度条和星星都刷新',
    (await cdp.evaluate('document.querySelector(\'[data-testid="home-stage-name"]\').innerText')) === '花环小蛇' &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="growth-meter"]\').innerText')).includes('再认识 10 个新朋友就长大') &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="growth-card"]\').dataset.stage')) === '1' &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="home-stars"]\').innerText')).trim() === String(afterStageOverview.rewards.stars) &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="pat-snake"]\').dataset.stage')) === '1',
  );
  const nestInfo = await cdp.evaluate(`(() => {
    const scene = document.querySelector('[data-testid="home-nest-scene"]');
    return { text: scene?.innerText ?? '', stage: scene?.dataset.stage, items: [...(scene?.querySelectorAll('[data-item-id]') ?? [])].map((entry) => entry.dataset.itemId) };
  })()`);
  check('首页小窝演化：长出小花圃和暖光小灯（stage 1）', nestInfo.stage === '1' && nestInfo.items.includes('flower-bed') && nestInfo.items.includes('warm-lamp') && nestInfo.text.includes('小花圃'), JSON.stringify(nestInfo));
  await shot('v2-growth-after.png');
  await cdp.evaluate('document.querySelector(".pet-section").scrollIntoView({block:"start"})');
  await sleep(200);
  await shot('v2-home-evolution.png');
  await cdp.evaluate('window.scrollTo(0,0)');

  console.log('▶ 5. 草莓衣橱：升级解锁新套装，不花草莓；预览对比/保存/脱换；首页/游戏同步');
  await cdp.goto(`${BASE}/dressup?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="wardrobe-preview"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="wardrobe-preview"] .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: '衣橱主视觉 3D 加载' });
  const wardrobeBefore = await studentOverview();
  const wardrobeCount = await cdp.evaluate('document.querySelectorAll(".wardrobe-item").length');
  const wardrobeText = await cdp.evaluate('document.body.innerText');
  check('小蛇衣橱展示 14 色 + 头饰/身体/尾巴共 57 件装饰，强调不花草莓也没有抽卡', wardrobeCount === 57 && wardrobeText.includes('不花草莓') && wardrobeText.includes('没有抽卡'));
  check('衣橱 2D 缩略图展示 14 个等级，主预览加载真实 WebGL 3D 画布', await cdp.evaluate(`document.querySelectorAll('.wardrobe-level-card').length === 14 && Boolean(document.querySelector('[data-testid="wardrobe-level-14"]')) && document.querySelector('[data-testid="wardrobe-preview"] canvas') instanceof HTMLCanvasElement && document.querySelector('[data-testid="wardrobe-preview"] .hero-art').getAttribute('data-snake-3d') === 'three-r3f'`));
  const lockedInfo = await cdp.evaluate(`(() => {
    const el = [...document.querySelectorAll('.wardrobe-item')].find((node) => node.dataset.unlocked === 'false');
    const eta = el?.querySelector('.wardrobe-item__eta');
    return el ? { disabled: el.disabled, text: el.innerText, id: el.dataset.testid, eta: eta?.innerText ?? '', days: eta?.dataset.days ?? '', basis: eta?.dataset.basis ?? '' } : null;
  })()`);
  check('未解锁装饰显示等级与草莓进度、按学习速度还需 N 天，且不能点选', Boolean(lockedInfo && lockedInfo.disabled && /Lv\.\d+ 解锁/.test(lockedInfo.text) && lockedInfo.eta.includes('按') && Number(lockedInfo.days) > 0 && ['recent','daily-goal'].includes(lockedInfo.basis)), JSON.stringify(lockedInfo));
  await cdp.waitForSelector('[data-testid="wardrobe-item-peach"]');
  await cdp.click('[data-testid="wardrobe-item-peach"]');
  await cdp.click('[data-testid="wardrobe-item-peach-bow"]');
  await cdp.click('[data-testid="wardrobe-item-little-harness"]');
  await cdp.click('[data-testid="wardrobe-item-bell-tail"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="wardrobe-preview"]\').dataset.lookColor === "peach"', { timeout: 5000 });
  check('已解锁的颜色/头饰/身体/尾巴点选即试穿，预览立即换装', await cdp.evaluate(`(() => {
    const preview = document.querySelector('[data-testid="wardrobe-preview"]');
    return preview.dataset.lookColor === 'peach' && preview.dataset.lookHead === 'peach-bow' && preview.dataset.lookBody === 'little-harness' && preview.dataset.lookTail === 'bell-tail' && Boolean(document.querySelector('[data-testid="wardrobe-preview"] .hero-art[data-snake-3d="three-r3f"] canvas')) && document.querySelector('[data-testid="wardrobe-preview"] .hero-art').dataset.lookHead === 'peach-bow';
  })()`));
  await cdp.click('[data-testid="wardrobe-twirl"]');
  check('大预览支持转圈/眨眼动画', await cdp.evaluate('Boolean(document.querySelector(".wardrobe-preview.is-twirling"))'));
  await cdp.click('[data-testid="wardrobe-compare-toggle"]');
  await cdp.waitForSelector('[data-testid="wardrobe-compare"]');
  await cdp.waitFor('document.querySelectorAll(\'[data-testid="wardrobe-compare"] .hero-art[data-snake-3d="three-r3f"]\').length === 2', { timeout: 6000, label: '并排对比两个 3D 小蛇加载' });
  check('可打开已保存 vs 试穿中的并排对比', (await cdp.evaluate('document.querySelectorAll(\'[data-testid="wardrobe-compare"] .hero-art\').length')) === 2 && (await cdp.evaluate('document.querySelectorAll(\'[data-testid="wardrobe-compare"] canvas\').length')) === 2);
  await shot('v3-wardrobe-compare.png');
  await cdp.click('[data-testid="wardrobe-save"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="wardrobe-dirty"]\').dataset.dirty === "false"', { timeout: 5000 });
  check('14 级外观预览加入新套装：Lv.9 晨光橙/Lv.14 星耀金都能在缩略图里看到', await cdp.evaluate(`Boolean(document.querySelector('[data-testid="wardrobe-level-9"]')) && Boolean(document.querySelector('[data-testid="wardrobe-level-14"]')) && (document.querySelector('[data-testid="wardrobe-level-14"]')?.innerText ?? '').includes('星耀金')`));
  const afterLook = await studentOverview();
  check('一键保存落盘：草莓/星星都不扣，颜色+头饰+身体+尾巴整套保存', afterLook.rewards.strawberries === wardrobeBefore.rewards.strawberries && afterLook.rewards.stars === wardrobeBefore.rewards.stars && JSON.stringify(afterLook.rewards.snakeWardrobe.equipped) === JSON.stringify({ color: 'peach', head: 'peach-bow', body: 'little-harness', tail: 'bell-tail' }));
  await shot('v3-wardrobe.png');
  await cdp.evaluate('document.querySelector(".wardrobe-showcase").scrollIntoView({block:"start"})');
  await sleep(220);
  await shot('v3-wardrobe-levels.png');
  await cdp.evaluate('window.scrollTo(0,0)');
  await cdp.click('[data-testid="wardrobe-remove-group-head"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="wardrobe-preview"]\').dataset.lookHead === ""', { timeout: 3000 });
  check('可暂时脱下某个部位（未保存前仍是草稿）', (await cdp.evaluate('document.querySelector(\'[data-testid="wardrobe-dirty"]\').dataset.dirty')) === 'true');
  await cdp.click('[data-testid="wardrobe-reset-draft"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="wardrobe-preview"]\').dataset.lookHead === "peach-bow"', { timeout: 3000 });
  check('可换回上一次保存的搭配', (await cdp.evaluate('document.querySelector(\'[data-testid="wardrobe-dirty"]\').dataset.dirty')) === 'false');
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="pat-snake"]');
  await cdp.waitFor('Boolean(document.querySelector(\'[data-testid="pat-snake"] .hero-art[data-snake-3d="three-r3f"]\'))', { timeout: 6000, label: '首页 3D 小蛇加载' });
  check('首页：草莓大数字 + 今日 +N + Lv.X 进度，成长蛇戴着新配色/新装备', await cdp.evaluate(`(() => {
    const button = document.querySelector('[data-testid="pat-snake"]');
    return Boolean(document.querySelector('[data-testid="home-strawberries"]') && document.querySelector('[data-testid="home-daily-strawberries"]'))
      && document.querySelector('[data-testid="home-strawberries"]').innerText.trim() === String(${JSON.stringify(afterLook.rewards.strawberries)})
      && button.dataset.lookColor === 'peach' && button.dataset.equipped.includes('peach-bow') && button.dataset.snakeLevel !== '1'
      && document.querySelector('[data-testid="pat-snake"] .hero-art').dataset.lookHead === 'peach-bow';
  })()`));
  await cdp.click('[data-testid="pat-snake"]');
  check('摸头反馈立即出现爱心', await cdp.evaluate('Boolean(document.querySelector(".snake-pat-hearts"))'));
  await cdp.click('[data-testid="open-collection"]');
  await cdp.waitForSelector('[data-testid="sticker-album"]');
  await cdp.goto(`${BASE}/play?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="start-snake"]');
  check('游戏内棋盘/蛇头也穿着同一套新外观，草莓 HUD 正常', await cdp.evaluate(`(() => {
    const board = document.querySelector('.board');
    return board.dataset.lookColor === 'peach' && board.dataset.equipped.includes('peach-bow')
      && Boolean(document.querySelector('.snake-v3-costume--head[data-accessory-id="peach-bow"]'))
      && Boolean(document.querySelector('[data-testid="game-strawberries"]'));
  })()`));

  console.log('▶ 6. 记忆翻翻乐：错配温和翻回 → 配对成功 → 通一关');
  const beforeMemory = await studentOverview();
  const beforeMemoryRecords = (await api('/api/admin/overview')).records.length;
  await cdp.goto(`${BASE}/memory?student=s_doudou`);
  await cdp.waitFor('window.__XIAOSHE_MEMORY__?.snapshot().status === "playing"', { timeout: 5000 });
  const memoryStart = await cdp.evaluate('window.__XIAOSHE_MEMORY__.snapshot()');
  check('记忆翻翻乐从今日队列发出 3–4 对卡片', memoryStart.cards.length >= 6 && memoryStart.cards.length <= 8 && memoryStart.cards.length % 2 === 0, String(memoryStart.cards.length));
  check(
    '记忆翻翻乐有可读引导和「听提示」按钮；未翻牌时没有读引导句的「再听一次」',
    (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('翻开两张卡片')
      && (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="guide-hint"]\'))'))
      && (await cdp.evaluate('!document.querySelector(\'[data-testid="guide-replay"]\')')),
  );
  // 新页面首次点击解锁语音，同时翻起一张作为随后“配错温和翻回”的第一张。
  await cdp.click('[data-testid="memory-card-0"]');
  await waitGuideSpeak('memory:intro');
  // 先故意翻错一对，确认温和翻回，不扣星。
  const wrongTwo = await cdp.evaluate(`(() => {
    const snapshot = window.__XIAOSHE_MEMORY__.snapshot();
    const first = snapshot.cards[0];
    const second = snapshot.cards.find((card) => card.pairId !== first.pairId);
    return [snapshot.cards.indexOf(first), snapshot.cards.indexOf(second)];
  })()`);
  await cdp.click(`[data-testid="memory-card-${wrongTwo[1]}"]`);
  await cdp.waitFor('window.__XIAOSHE_MEMORY__.snapshot().flipped.length === 0 && window.__XIAOSHE_MEMORY__.snapshot().matched.length === 0', { timeout: 2500 });
  check('配错的一对会温和翻回，不扣星也不结束', (await cdp.evaluate('window.__XIAOSHE_MEMORY__.snapshot().stars')) === beforeMemory.rewards.stars && (await cdp.evaluate('document.querySelector(\'[data-testid="memory-message"]\')?.textContent ?? ""')).length > 0);
  const totalPairs = memoryStart.pairs.length;
  let firstMatchedShot = false;
  for (let pairIndex = 0; pairIndex < totalPairs; pairIndex += 1) {
    const selected = await cdp.evaluate(`(() => {
      const snapshot = window.__XIAOSHE_MEMORY__.snapshot();
      const first = snapshot.cards.find((card) => !snapshot.matched.includes(card.id));
      const second = snapshot.cards.find((card) => !snapshot.matched.includes(card.id) && card.id !== first.id && card.pairId === first.pairId);
      return [snapshot.cards.indexOf(first), snapshot.cards.indexOf(second)];
    })()`);
    await cdp.click(`[data-testid="memory-card-${selected[0]}"]`);
    await cdp.click(`[data-testid="memory-card-${selected[1]}"]`);
    await cdp.waitFor(`window.__XIAOSHE_MEMORY__.snapshot().matched.length >= ${(pairIndex + 1) * 2}`, { timeout: 5000 });
    if (!firstMatchedShot) {
      await shot('v2-memory-play.png');
      firstMatchedShot = true;
    }
  }
  await cdp.waitForSelector('[data-testid="memory-complete"]', { timeout: 4000 });
  check('所有卡片配对成功，出现通关结算', (await cdp.evaluate('document.querySelector(\'[data-testid="memory-complete"]\').innerText')).includes('通关'));
  await shot('v2-memory-complete.png');
  const afterMemory = await studentOverview();
  const afterMemoryRecords = (await api('/api/admin/overview')).records.length;
  const memoryNewPairs = memoryStart.pairs.filter((pair) => pair.mode === 'new').length;
  check(
    '记忆翻翻乐每对成功都走 /api/answer：增加 4 条答题记录，新学对增加掌握与新贴纸，星星增加',
    afterMemoryRecords === beforeMemoryRecords + totalPairs &&
      afterMemory.mastery.learned === beforeMemory.mastery.learned + memoryNewPairs &&
      afterMemory.rewards.stickers.length === beforeMemory.rewards.stickers.length + memoryNewPairs &&
      afterMemory.rewards.stars > beforeMemory.rewards.stars,
    JSON.stringify({ before: beforeMemory.mastery.learned, after: afterMemory.mastery.learned, pairs: totalPairs, newPairs: memoryNewPairs, recordsBefore: beforeMemoryRecords, recordsAfter: afterMemoryRecords }),
  );
  await cdp.click('[data-testid="memory-to-listen"]');

  console.log('▶ 7. 听音摘果：四选一，答对走 /api/answer 并加星');
  await cdp.waitFor('window.__XIAOSHE_LISTEN__?.snapshot().status === "playing"', { timeout: 6000 });
  // 记忆翻翻乐奖励可能刚好触发升级庆祝；先关掉它，否则会盖住 listen:intro 引导。
  if (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="snake-level-celebration"]\'))')) {
    await cdp.click('[data-testid="celebration-close"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="snake-level-celebration"]\')', { timeout: 3000 });
  }
  const listenStart = await cdp.evaluate('window.__XIAOSHE_LISTEN__.snapshot()');
  check('听音摘果显示 4 个选项且有听音引导', listenStart.choices.length === 4 && (await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""')).includes('听一听'));
  await waitGuideSpeak('listen:intro');
  await cdp.waitFor(
    'document.querySelector(\'[data-testid="listen-option-0"]\') !== null',
    { timeout: 4000, label: '听音选项可见' },
  );
  const beforeListen = await studentOverview();
  await cdp.evaluate('document.querySelector(\'.listen-choice[data-correct="true"]\').click()');
  await cdp.waitFor('window.__XIAOSHE_LISTEN__.snapshot().feedback === "correct"', { timeout: 4000 });
  await shot('v2-listen.png');
  const afterListen = await studentOverview();
  check('听音摘果答对后加星（至少 +1），反馈文字可见', afterListen.rewards.stars > beforeListen.rewards.stars && (await cdp.evaluate('document.querySelector(\'[data-testid="listen-feedback"]\').innerText')).includes('摘到啦'));
  // 把剩下的轮次也答完，确认能正常收尾。
  for (let guard = 0; guard < 6; guard += 1) {
    const state = await cdp.evaluate('window.__XIAOSHE_LISTEN__?.snapshot() ?? { status: "done" }');
    if (state.status === 'complete') break;
    if (state.status !== 'playing') { await sleep(250); continue; }
    if (state.feedback !== 'correct') {
      await cdp.evaluate('document.querySelector(\'.listen-choice[data-correct="true"]\').click()');
      await cdp.waitFor('window.__XIAOSHE_LISTEN__.snapshot().feedback === "correct"', { timeout: 4000 });
    }
    await sleep(1300);
  }
  await cdp.waitForSelector('[data-testid="listen-complete"]', { timeout: 5000 });
  check('听完整轮后出现通关卡，星和成长继续累积', (await cdp.evaluate('document.querySelector(\'[data-testid="listen-complete"]\').innerText')).includes('摘完啦'));

  console.log('▶ 8. 知识果贴纸册：已拥有贴纸同步、类型与分类筛选、完成度');
  await cdp.goto(`${BASE}/collection?student=s_doudou`);
  await cdp.waitForSelector('[data-testid="sticker-album"]');
  const afterGames = await studentOverview();
  const album = await cdp.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.album-sticker')];
    return { owned: cards.filter((card) => card.dataset.owned === 'true').length, total: cards.length, summary: document.querySelector('[data-testid="album-summary"]')?.innerText ?? '' };
  })()`);
  check('贴纸册按已掌握知识果显示，已点亮数量与后端一致', album.owned === afterGames.rewards.stickers.length && album.owned === afterGames.mastery.learned && album.total === 51 && album.summary.includes(String(afterGames.mastery.learned)));
  await shot('v2-collection.png');
  await cdp.click('[data-testid="album-type-english"]');
  await sleep(120);
  check('按英文筛选后只剩英文贴纸，且仍有已点亮贴纸', await cdp.evaluate(`(() => { const cards = [...document.querySelectorAll('.album-sticker')]; return cards.length > 0 && cards.every((card) => card.dataset.type === 'english') && cards.some((card) => card.dataset.owned === 'true'); })()`));
  await cdp.click('[data-testid="album-type-all"]');
  const chosenCategory = await cdp.evaluate(`(() => { const button = document.querySelectorAll('.album-category-pills button')[1]; button.click(); return (button.textContent || '').split(' ')[0]; })()`);
  await sleep(120);
  check('按分类筛选后卡片都属于该分类', await cdp.evaluate(`(() => { const cards = [...document.querySelectorAll('.album-sticker')]; return cards.length > 0 && cards.every((card) => card.dataset.category === ${JSON.stringify(chosenCategory)}); })()`));

  console.log('▶ 9. 成长与奖励后台：孩子档案、成长阈值、草莓奖励规则、奖励记录与小蛇升级页');
  await cdp.goto(`${BASE}/admin?tab=growth`);
  await cdp.waitForSelector('[data-testid="growth-save-settings"]');
  const growthAdminText = await cdp.evaluate('document.querySelector(".growth-tab")?.innerText ?? ""');
  check('后台有「成长与奖励」第六页签，展示 5 个阶段与每个孩子的成长档案', growthAdminText.includes('五个成长阶段') && growthAdminText.includes('花环小蛇') && (await cdp.evaluate('document.querySelectorAll(".growth-threshold-row").length')) === 5);
  check('成长后台能看到连续天数、贴纸完成度、新衣橱造型和奖励记录', growthAdminText.includes('连续天数') && growthAdminText.includes('贴纸图鉴') && growthAdminText.includes('已装备造型') && growthAdminText.includes('蝴蝶结') && growthAdminText.includes('草莓奖励规则') && (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="growth-log"]\'))')));
  await shot('v2-admin-growth.png');
  await cdp.fill('[data-testid="growth-daily-goal"]', '4');
  await cdp.click('[data-testid="growth-save-settings"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="growth-save-settings"]\').disabled === true', { timeout: 5000 });
  check('在后台改每日目标并保存后接口生效', (await api('/api/admin/overview')).settings.rewards.dailyGoal === 4);
  await cdp.fill('[data-testid="growth-daily-goal"]', '3');
  await cdp.click('[data-testid="growth-save-settings"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="growth-save-settings"]\').disabled === true', { timeout: 5000 });
  check('把每日目标改回 3 也保存成功', (await api('/api/admin/overview')).settings.rewards.dailyGoal === 3);

  await cdp.goto(`${BASE}/admin?tab=snake`);
  await cdp.waitForSelector('[data-testid="snake-admin-tab"]');
  const snakeAdminText = await cdp.evaluate('document.querySelector(\'[data-testid="snake-admin-tab"]\').innerText');
  check('后台新「小蛇升级」页签显示 14 级阈值、6 关奖励和孩子草莓/等级/解锁', snakeAdminText.includes('14 级小蛇升级阈值') && (await cdp.evaluate('document.querySelectorAll(".snake-threshold").length')) === 14 && snakeAdminText.includes('六关主题') && (await cdp.evaluate('document.querySelectorAll(".snake-level-config").length')) === 6 && snakeAdminText.includes('草莓') && snakeAdminText.includes('小蛇 Lv.'));
  const snakeKidDoudou = await cdp.evaluate('document.querySelector(\'[data-testid="snake-admin-student-s_doudou"]\')?.innerText ?? ""');
  check('后台能看到豆豆的草莓、等级、已解锁件数、当前装扮和闯关星数', snakeKidDoudou.includes('草莓') && snakeKidDoudou.includes('已解锁') && snakeKidDoudou.includes('蜜桃粉') && snakeKidDoudou.includes('闯关') && snakeKidDoudou.includes('蝴蝶结'));
  await shot('v3-admin-snake.png');

  console.log('▶ 10. 收尾：首页 7 天贴纸历/每日目标、Console 与网络检查');
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="daily-goal-progress"]');
  check(
    '首页 7 天贴纸历有第 1 颗，每日目标已达成且显示奖励',
    (await cdp.evaluate('document.querySelector(\'[data-testid="seven-stamps"]\').dataset.filled')) === '1' &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="seven-stamp-0"]\').dataset.filled')) === 'true' &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="daily-goal-progress"]\').dataset.rewarded')) === 'true' &&
      (await cdp.evaluate('document.querySelector(\'[data-testid="daily-goal-progress"]\').innerText')).includes('达成'),
  );
  check('首页每日小惊喜来自固定轮转、当天已领取', (await cdp.evaluate('document.querySelector(\'[data-testid="daily-surprise"]\').dataset.claimed')) === 'true');

  const errors = cdp.errors();
  check('v2 e2e 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 2)));
  check('v2 e2e 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ v2 e2e 失败：', error.message);
  try {
    await cdp.screenshot(path.join(SHOT_DIR, 'debug-e2e-v2-failure.png'));
    console.error('已保存失败截图 shots/debug-e2e-v2-failure.png');
  } catch {
    /* ignore */
  }
  try {
    report.debugState = await cdp.evaluate('({ url: location.href, text: document.body.innerText.slice(0, 1200) })');
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
} finally {
  await cdp.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed;
  report.checks = checks;
  report.shots = shots;
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  report.finalOverview = await api('/api/overview').then((data) => ({
    students: data.students.length,
    knowledge: data.knowledgeCount,
    highestStageAfter: data.students.find((student) => student.id === 's_doudou')?.rewards.highestStageIndex ?? null,
  })).catch(() => null);
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-v2-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'v2 e2e 通过' : 'v2 e2e 未完成'}：${checks.length} 项检查 · ${shots.length} 张截图 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/e2e-v2-report.json');
  if (!completed) process.exitCode = 1;
}
