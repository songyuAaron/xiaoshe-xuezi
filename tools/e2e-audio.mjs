#!/usr/bin/env node
/**
 * v2 听读按钮专项 e2e：
 * - 用统一 window.__VOICE_LOG__ 断言进入队列的 text/lang；
 * - 用 window.__AUDIO_PLAY_LOG__ 断言真实 Audio 播放（server-tts / playing / ended / bytes / duration）
 *   以及浏览器资源计时中的 /api/tts 200；不再只看逻辑日志。
 * - 总静音时没有朗读；只关语音引导时手动读词/例句仍生效；
 * - 引导条重听的是引导句，不是单词；
 * - 学习卡大单词、再听一遍、例句小喇叭、听音摘果大喇叭、四选一听音按钮。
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
const startedAt = Date.now();
const checks = [];
const report = {
  startedAt: new Date(startedAt).toISOString(),
  base: BASE,
  checks: [],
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
  if (!response.ok) throw new Error(`${route} 返回 ${response.status}`);
  return response.json();
}

const cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
await installSpeechMock(cdp);
let completed = false;

async function logs() {
  return cdp.evaluate('Array.isArray(window.__VOICE_LOG__) ? window.__VOICE_LOG__ : []');
}

async function logCount() {
  return cdp.evaluate('Array.isArray(window.__VOICE_LOG__) ? window.__VOICE_LOG__.length : 0');
}

async function waitForLog(predicate, label, timeout = 6000, since = 0) {
  const begin = Date.now();
  let last = [];
  while (Date.now() - begin < timeout) {
    last = await logs();
    const hit = last.slice(since).find(predicate);
    if (hit) return hit;
    await sleep(80);
  }
  throw new Error(`等待语音日志超时：${label}；最近日志：${JSON.stringify(last.slice(-6))}`);
}

async function waitForNewSpeak(predicate, label, since, timeout = 6000) {
  const hit = await waitForLog(
    (entry) => entry.action === 'speak' && predicate(entry),
    label,
    timeout,
    since,
  );
  return hit;
}

async function audioLogs() {
  return cdp.evaluate('Array.isArray(window.__AUDIO_PLAY_LOG__) ? window.__AUDIO_PLAY_LOG__ : []');
}

async function audioLogCount() {
  return cdp.evaluate('Array.isArray(window.__AUDIO_PLAY_LOG__) ? window.__AUDIO_PLAY_LOG__.length : 0');
}

async function waitForPlay(predicate, label, since = 0, timeout = 12000) {
  const begin = Date.now();
  let last = [];
  while (Date.now() - begin < timeout) {
    last = await audioLogs();
    const hit = last.slice(since).find(predicate);
    if (hit) return hit;
    await sleep(60);
  }
  throw new Error(`等待真实音频播放超时：${label}；最近播放日志：${JSON.stringify(last.slice(-4))}`);
}

async function expectAudioPlaying(predicate, label, since = 0, timeout = 12000) {
  const entry = await waitForPlay(
    (item) => item.state === 'playing'
      && ['edge-tts', 'say', 'server-tts'].includes(item.engine)
      && predicate(item),
    label,
    since,
    timeout,
  );
  check(
    `${label}真的 Audio playing`,
    Boolean(entry.url?.startsWith('/api/tts?')) && entry.bytes > 44 && entry.duration > 0,
    JSON.stringify(entry),
  );
  return entry;
}

function langOf(knowledge) {
  return knowledge.type === 'hanzi' ? 'zh-CN' : 'en-US';
}

async function knowledgeMapFromOverview() {
  const overview = await api('/api/overview');
  return new Map(overview.knowledge.map((entry) => [entry.id, entry]));
}

try {
  console.log('▶ 1. 四选一听音按钮：进入英文听音题 → 点读当前目标词（en-US）并读例句');
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await api('/api/admin/students/s_doudou', {
    method: 'PUT',
    body: JSON.stringify({ settings: { dailyNew: 20, reviewLimit: 4 } }),
  });
  let kmap = await knowledgeMapFromOverview();
  await cdp.goto(`${BASE}/play?student=s_doudou`);
  await cdp.waitFor('Boolean(window.__XIAOSHE__?.snapshot?.())', { timeout: 4000 });
  check(
    '游戏草地（还未弹知识卡）只有「听提示」，没有播引导句的「再听一次」',
    (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="guide-hint"]\')) && !document.querySelector(\'[data-testid="guide-replay"]\') && ![...document.querySelectorAll("button")].some((button) => button.innerText.includes("再听一次") || button.innerText.includes("再听一遍"))')),
  );
  let listenCurrent = null;
  for (let attempt = 0; attempt < 20 && !listenCurrent; attempt += 1) {
    const snap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    if (snap.current?.mode === 'new' && snap.current?.questionType === 'listen') {
      const knowledge = kmap.get(snap.current.knowledgeId);
      if (knowledge?.type === 'english') listenCurrent = knowledge;
      if (listenCurrent) break;
    }
    // 先做完排队在前面的题，直到今天的队列轮到听音选词。
    await driveToFruit(cdp, { maxIterations: 160 });
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
    const phase = await cdp.evaluate('document.querySelector(\'[data-testid="learn-quiz-modal"]\').dataset.phase');
    if (phase === 'learn') {
      await cdp.click('[data-testid="read-ok"]');
      await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
    }
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
    await answerModalCorrect(cdp);
    await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
    await sleep(120);
    if (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="stage-celebration"]\'))')) {
      await cdp.click('[data-testid="celebration-close"]');
    }
    await cdp.click('[data-testid="consume-fruit"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
    await sleep(90);
  }
  check('按今日队列顺序做到一道英文「听音选词」新学题', Boolean(listenCurrent), JSON.stringify(listenCurrent));
  if (!listenCurrent) throw new Error('没有抽到听音题');
  const listenWord = listenCurrent.word;
  const listenExample = listenCurrent.example;
  const listenLang = langOf(listenCurrent);
  await driveToFruit(cdp, { maxIterations: 160 });
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
  await cdp.waitForSelector('[data-testid="read-ok"]');
  const autoWord = await waitForLog(
    (entry) => entry.action === 'speak' && entry.kind === 'word' && entry.source === 'auto' && entry.text === listenWord && entry.lang === listenLang,
    '进入听音题时自动朗读英文目标词',
  );
  check('进入英文学习卡自动读词，日志 text=word、lang=en-US', autoWord.text === listenWord && autoWord.lang === 'en-US');
  const autoPlay = await expectAudioPlaying(
    (entry) => entry.kind === 'word' && entry.source === 'auto' && entry.text === listenWord && entry.lang === listenLang,
    '英文学习卡自动读词',
  );
  check('首段自动读词由 edge-tts 神经语音播放', autoPlay.engine === 'edge-tts', JSON.stringify({ engine: autoPlay.engine, voice: autoPlay.voice }));
  const autoEnded = await waitForPlay(
    (entry) => entry.state === 'ended' && entry.key === autoPlay.key && entry.at >= autoPlay.at,
    '英文自动读词 ended',
    0,
    8000,
  );
  check(
    '英文自动读词自然播完：ended 后 currentTime 与 duration 都 > 0',
    autoEnded.currentTime > 0 && autoEnded.duration > 0,
    JSON.stringify(autoEnded),
  );
  const ttsResources = await cdp.evaluate(
    'performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/tts?")).map((e) => ({ status: e.responseStatus, bytes: e.decodedBodySize, name: e.name }))',
  );
  check(
    '浏览器资源计时证明 /api/tts 请求确实发生且 200、响应 >44 字节',
    ttsResources.some((entry) => entry.status === 200 && entry.bytes > 44),
    JSON.stringify(ttsResources),
  );
  const learnGuideText = await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""');
  const beforeReplayCurrent = await logCount();
  const beforeReplayCurrentAudio = await audioLogCount();
  await cdp.click('[data-testid="guide-replay"]');
  const currentWordReplay = await waitForLog(
    (entry) => entry.action === 'speak' && entry.key === 'learn:replay-current' && entry.text === listenWord && entry.lang === listenLang && entry.kind === 'word' && entry.source === 'manual',
    '学习卡「再听一次」读当前单词',
    5000,
    beforeReplayCurrent,
  );
  check(
    '学习卡点「再听一次」→ text 等于当前单词（≠ 引导句），kind=word',
    currentWordReplay.text === listenWord && currentWordReplay.kind === 'word' && currentWordReplay.text !== learnGuideText,
    JSON.stringify({ text: currentWordReplay.text, guide: learnGuideText, kind: currentWordReplay.kind }),
  );
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:replay-current' && entry.text === listenWord && entry.lang === listenLang,
    '学习卡再听一次当前单词',
    beforeReplayCurrentAudio,
  );
  const beforeBigWord = await logCount();
  const beforeBigWordAudio = await audioLogCount();
  await cdp.click('[data-testid="learn-word"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'learn:word' && entry.text === listenWord && entry.lang === 'en-US',
    '点学习卡大单词读英文目标词',
    beforeBigWord,
  );
  check('学习卡「大单词」按钮读该词（en-US）', true);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:word' && entry.text === listenWord && entry.lang === 'en-US',
    '英文大单词点读',
    beforeBigWordAudio,
  );
  const beforeExampleEn = await logCount();
  const beforeExampleEnAudio = await audioLogCount();
  await cdp.click('[data-testid="example-speak"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'learn:example' && entry.text === listenExample && entry.lang === 'en-US',
    '点例句喇叭读英文例句',
    beforeExampleEn,
  );
  check('学习卡「例句小喇叭」读的是 knowledge.example 而不是 word（en-US）', listenExample !== listenWord);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:example' && entry.text === listenExample && entry.lang === 'en-US',
    '英文例句小喇叭',
    beforeExampleEnAudio,
  );
  const beforeReadOk = await logCount();
  const beforeReadOkAudio = await audioLogCount();
  await cdp.click('[data-testid="read-ok"]');
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]');
  await waitForNewSpeak(
    (entry) => entry.kind === 'listen' && entry.source === 'auto' && entry.text === listenWord && entry.lang === 'en-US' && entry.key === 'learn:auto-listen',
    '进入听音四选一时自动读当前目标词',
    beforeReadOk,
  );
  check('进入听音找字/词会自动读当前目标词（这是题目自动读词，不是 read-ok 按钮的朗读）', true);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:auto-listen' && entry.text === listenWord && entry.lang === 'en-US',
    '听音找字/词自动读词',
    beforeReadOkAudio,
  );
  await cdp.waitForSelector('[data-testid="quiz-speak"]');
  const beforeQuizSpeak = await logCount();
  const beforeQuizSpeakAudio = await audioLogCount();
  await cdp.click('[data-testid="quiz-speak"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'quiz:listen-speak' && entry.text === listenWord && entry.lang === 'en-US',
    '四选一听音按钮读当前目标词',
    beforeQuizSpeak,
  );
  check('四选一听音「点我听一听」读当前目标词 listenWord（en-US）', true);
  await expectAudioPlaying(
    (entry) => entry.key === 'quiz:listen-speak' && entry.text === listenWord && entry.lang === 'en-US',
    '听音四选一点读',
    beforeQuizSpeakAudio,
  );
  const quizGuideText = await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""');
  const beforeQuizReplay = await logCount();
  const beforeQuizReplayAudio = await audioLogCount();
  await cdp.click('[data-testid="guide-replay"]');
  const quizListenReplay = await waitForLog(
    (entry) => entry.action === 'speak' && entry.key === 'quiz:replay-listen' && entry.text === listenWord && entry.lang === 'en-US' && entry.kind === 'listen' && entry.source === 'manual',
    '听音四选一「再听一次」读当前目标词',
    5000,
    beforeQuizReplay,
  );
  check(
    '听音四选一点「再听一次」→ text 等于当前目标词（≠ 引导句），kind=listen',
    quizListenReplay.text === listenWord && quizListenReplay.kind === 'listen' && quizListenReplay.text !== quizGuideText,
    JSON.stringify({ text: quizListenReplay.text, guide: quizGuideText, kind: quizListenReplay.kind }),
  );
  await expectAudioPlaying(
    (entry) => entry.key === 'quiz:replay-listen' && entry.text === listenWord && entry.lang === 'en-US',
    '听音四选一再听一次',
    beforeQuizReplayAudio,
  );
  check('前段 Console 无 error', cdp.errors().length === 0, JSON.stringify(cdp.errors().slice(0, 2)));

  console.log('▶ 2. 首页：自动引导照常；没有当前内容时不显示「再听一次」；「听提示」才重播引导句');
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  kmap = await knowledgeMapFromOverview();
  const allWords = new Set([...kmap.values()].map((entry) => entry.word));
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="start-learning"]');
  await cdp.waitForSelector('[data-testid="guide-text"]');
  await sleep(180);
  check(
    '首页没有读引导句的「再听一次」按钮；只有明确命名的「听提示」',
    (await cdp.evaluate('!document.querySelector(\'[data-testid="guide-replay"]\') && ![...document.querySelectorAll("button")].some((button) => button.innerText.includes("再听一次") || button.innerText.includes("再听一遍"))'))
      && (await cdp.evaluate('document.querySelector(\'[data-testid="guide-hint"]\')?.innerText.includes("听提示") ?? false')),
  );
  await cdp.click('[data-testid="student-s_doudou"]');
  await cdp.waitFor('window.__XIAOSHE_VOICE__.snapshot().unlocked === true');
  const homeGuideText = await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""');
  await cdp.waitFor(
    `(window.__VOICE_LOG__ || []).some((entry) => entry.key === "home:start" && entry.action === "speak" && entry.text === ${JSON.stringify(homeGuideText)} && entry.lang === "zh-CN")`,
    { timeout: 5000, label: '首页引导句 home:start 入队/朗读' },
  );
  check('首页解锁后自动播报的是引导句（zh-CN），不是单词', homeGuideText.includes('点开始今天的学习') && homeGuideText !== '水' && !allWords.has(homeGuideText), homeGuideText);
  await expectAudioPlaying(
    (entry) => entry.kind === 'guide' && entry.text === homeGuideText && entry.lang === 'zh-CN',
    '首页引导句',
  );
  const beforeReplay = await logCount();
  const beforeReplayAudio = await audioLogCount();
  await cdp.click('[data-testid="guide-hint"]');
  const replay = await waitForLog(
    (entry) => entry.action === 'speak' && entry.reason === 'replay' && entry.text === homeGuideText && entry.lang === 'zh-CN',
    '听提示重播当前引导句',
    5000,
    beforeReplay,
  );
  check('首页「听提示」重播当前引导句，text 与 lang 正确且不等于任何单词', replay.text === homeGuideText && replay.lang === 'zh-CN' && !allWords.has(replay.text));
  await expectAudioPlaying(
    (entry) => entry.kind === 'guide' && entry.text === homeGuideText && entry.lang === 'zh-CN',
    '首页听提示',
    beforeReplayAudio,
  );
  const guideSpeech = await waitForLog(
    (entry) => entry.action === 'speak' && entry.kind === 'guide' && entry.text === homeGuideText && entry.lang === 'zh-CN',
    '引导句实际进入语音队列（kind=guide）',
    5000,
  );
  check('引导句实际进入统一语音队列并记录 kind=guide / lang=zh-CN', guideSpeech.kind === 'guide');

  console.log('▶ 3. 只关语音引导 → 中文学习卡：自动读词/大单词/再听一遍/例句仍生效；静音时全部不读');
  await cdp.click('[data-testid="voice-toggle"]');
  await cdp.waitFor('localStorage.getItem("xiaoshe.xuezi.voiceGuide.v1") === "0"');
  const beforeStartNavigation = await logCount();
  await cdp.click('[data-testid="start-learning"]');
  await cdp.waitForSelector('[data-testid="start-snake"]');
  await cdp.waitForSelector('[data-testid="guide-text"]');
  await sleep(500);
  const afterGuideOff = (await logs()).slice(beforeStartNavigation);
  check('语音引导关闭后：游戏场景的引导不 speak，仅文字仍在', afterGuideOff.every((entry) => !(entry.action === 'speak' && (entry.kind === 'guide' || entry.key === 'play:scene'))));
  let chineseItem = null;
  for (let attempt = 0; attempt < 8 && !chineseItem; attempt += 1) {
    const snap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    if (snap.current?.mode === 'new') {
      const knowledge = kmap.get(snap.current.knowledgeId);
      if (knowledge?.type === 'hanzi') chineseItem = knowledge;
    }
    if (chineseItem) break;
    // 前面的题先用真实界面做完，直到轮到一个汉字新朋友。
    await driveToFruit(cdp, { maxIterations: 160 });
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
    const phase = await cdp.evaluate('document.querySelector(\'[data-testid="learn-quiz-modal"]\').dataset.phase');
    if (phase === 'learn') {
      await cdp.click('[data-testid="read-ok"]');
      await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
    }
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 4000 });
    await answerModalCorrect(cdp);
    await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
    await sleep(120);
    if (await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="stage-celebration"]\'))')) {
      await cdp.click('[data-testid="celebration-close"]');
    }
    await cdp.click('[data-testid="consume-fruit"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
    await sleep(90);
  }
  check('按今日队列顺序做到一道汉字新学题', Boolean(chineseItem), JSON.stringify(chineseItem));
  if (!chineseItem) throw new Error('没有抽到汉字题');
  const word = chineseItem.word;
  const example = chineseItem.example;
  await driveToFruit(cdp, { maxIterations: 160 });
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
  await cdp.waitForSelector('[data-testid="read-ok"]');
  await waitForLog(
    (entry) => entry.action === 'speak' && entry.kind === 'word' && entry.source === 'auto' && entry.text === word && entry.lang === 'zh-CN',
    '语音引导关闭时自动读中文词仍生效',
  );
  check('语音引导关闭时：进入汉字学习卡自动读词仍生效（zh-CN）', true);
  await expectAudioPlaying(
    (entry) => entry.kind === 'word' && entry.source === 'auto' && entry.text === word && entry.lang === 'zh-CN',
    '中文学习卡自动读词',
  );
  const beforeWordButton = await logCount();
  const beforeWordButtonAudio = await audioLogCount();
  await cdp.click('[data-testid="learn-word"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'learn:word' && entry.text === word && entry.lang === 'zh-CN',
    '点中文大单词读该词',
    beforeWordButton,
  );
  check('语音引导关闭时：「大单词」按钮读中文目标词（zh-CN）', true);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:word' && entry.text === word && entry.lang === 'zh-CN',
    '中文大单词点读',
    beforeWordButtonAudio,
  );
  const beforeWordReplay = await logCount();
  const beforeWordReplayAudio = await audioLogCount();
  await cdp.click('[data-testid="word-replay"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'learn:replay-word' && entry.text === word && entry.lang === 'zh-CN',
    '点「再听一遍」读中文词',
    beforeWordReplay,
  );
  check('语音引导关闭时：「再听一遍」按钮读中文目标词（zh-CN）', true);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:replay-word' && entry.text === word && entry.lang === 'zh-CN',
    '中文再听一遍',
    beforeWordReplayAudio,
  );
  const beforeExampleZh = await logCount();
  const beforeExampleZhAudio = await audioLogCount();
  await cdp.click('[data-testid="example-speak"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'learn:example' && entry.text === example && entry.lang === 'zh-CN',
    '点例句喇叭读中文例句',
    beforeExampleZh,
  );
  check('学习卡「例句小喇叭」读中文 knowledge.example，而不是 word', example !== word);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:example' && entry.text === example && entry.lang === 'zh-CN',
    '中文例句小喇叭',
    beforeExampleZhAudio,
  );

  await cdp.click('[data-testid="sound-toggle"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed") === "true"');
  const mutedBefore = await logCount();
  const mutedPlaysBefore = (await cdp.evaluate('Array.isArray(window.__AUDIO_LOG__) ? window.__AUDIO_LOG__.filter((entry) => entry.result === "play").length : 0'));
  const mutedAudioLogLength = await audioLogCount();
  await cdp.click('[data-testid="word-replay"]');
  await sleep(500);
  const mutedEntries = (await logs()).slice(mutedBefore);
  check('总静音时点读词不产生 speak，只留 skipped/muted 日志且 text/lang 正确', !mutedEntries.some((entry) => entry.action === 'speak' || entry.text === word && entry.action === 'speak') && mutedEntries.some((entry) => entry.action === 'skip' && entry.reason === 'muted' && entry.text === word && entry.lang === 'zh-CN'));
  check('总静音时 WebAudio 也没有新的可播放音效', (await cdp.evaluate('Array.isArray(window.__AUDIO_LOG__) ? window.__AUDIO_LOG__.filter((entry) => entry.result === "play").length : 0')) === mutedPlaysBefore);
  const mutedAudioEntries = (await audioLogs()).slice(mutedAudioLogLength);
  check('总静音时 /api/tts 音频后端没有新的 requesting/playing', !mutedAudioEntries.some((entry) => entry.state === 'requesting' || entry.state === 'playing'), JSON.stringify(mutedAudioEntries));
  await cdp.click('[data-testid="sound-toggle"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="sound-toggle"]\').getAttribute("aria-pressed") === "false"');
  const afterUnmute = await logCount();
  const afterUnmuteAudio = await audioLogCount();
  await cdp.click('[data-testid="word-replay"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'learn:replay-word' && entry.text === word && entry.lang === 'zh-CN',
    '解除静音后手动读词恢复',
    afterUnmute,
  );
  check('解除总静音后同一按钮又能读出中文词', true);
  await expectAudioPlaying(
    (entry) => entry.key === 'learn:replay-word' && entry.text === word && entry.lang === 'zh-CN',
    '解除静音后中文再听一遍',
    afterUnmuteAudio,
  );
  const beforeReadOkZh = await logCount();
  const beforeReadOkAudioZh = await audioLogCount();
  await cdp.click('[data-testid="read-ok"]');
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]');
  await sleep(350);
  const quizTypeZh = await modalQuestionType(cdp);
  const afterReadOkZh = (await logs()).slice(beforeReadOkZh);
  if (quizTypeZh === 'listen') {
    await waitForNewSpeak(
      (entry) => entry.kind === 'listen' && entry.source === 'auto' && entry.text === word && entry.lang === 'zh-CN' && entry.key === 'learn:auto-listen',
      '语音引导关闭时 listen 题仍自动读目标词',
      beforeReadOkZh,
    );
    check('语音引导关闭时：listen 题进入后自动读目标词（不是 read-ok 在读）', true);
    await expectAudioPlaying(
      (entry) => entry.key === 'learn:auto-listen' && entry.text === word && entry.lang === 'zh-CN',
      '语音引导关闭时 listen 题自动读词',
      beforeReadOkAudioZh,
    );
    const quizTitleZh = await cdp.evaluate('document.querySelector("#quiz-title")?.textContent?.trim() ?? ""');
    const quizOptions = await cdp.evaluate('[...document.querySelectorAll(".quiz-option__text")].map((element) => element.innerText.trim())');
    check('listen 题题干不直接给词形；4 个文字选项中有目标词', !quizTitleZh.includes(word) && quizOptions.length === 4 && quizOptions.includes(word));
    const beforeListenZhReplay = await logCount();
    await cdp.click('[data-testid="guide-replay"]');
    const listenZhReplay = await waitForLog(
      (entry) => entry.action === 'speak' && entry.key === 'quiz:replay-listen' && entry.text === word && entry.lang === 'zh-CN' && entry.kind === 'listen' && entry.source === 'manual',
      '语音引导关闭时 listen 题「再听一次」读目标词',
      5000,
      beforeListenZhReplay,
    );
    check('listen 题点「再听一次」读当前目标词（kind=listen），不读引导句', listenZhReplay.text === word && listenZhReplay.kind === 'listen');
  } else {
    check('语音引导关闭时：speak 题进入后不自动播词（没有 new word/listen auto）', !afterReadOkZh.some((entry) => entry.action === 'speak' && (entry.text === word || entry.text === example)));
    const speakInfo = await cdp.evaluate(`(() => {
      const modal = document.querySelector('[data-testid="learn-quiz-modal"]');
      return {
        title: document.querySelector('#quiz-title')?.textContent?.trim() ?? '',
        options: document.querySelectorAll('.quiz-option').length,
        speakWord: document.querySelector('[data-testid="speak-word"]')?.textContent?.trim() ?? '',
        hasSpeaker: Boolean(document.querySelector('[data-testid="quiz-speak"]')),
        hasReplay: Boolean(document.querySelector('[data-testid="guide-replay"]')),
        guide: document.querySelector('[data-testid="guide-text"]')?.textContent ?? '',
        text: modal?.innerText ?? '',
      };
    })()`);
    check('speak 题显示的是目标词，没有选项、没有显示拼音/释义/例句', speakInfo.speakWord === word && speakInfo.options === 0 && !speakInfo.text.includes('拼音') && !speakInfo.text.includes('例句'));
    check('speak 题没有喇叭按钮，也没有「再听一次」作弊入口', !speakInfo.hasSpeaker && !speakInfo.hasReplay);
    check('speak 题引导固定只说“看这个词，大声读出来”（不等于目标词本身；目标是“大”时句子里自然含“大”不算读词）', speakInfo.guide.trim() === '看这个词，大声读出来' && speakInfo.guide.trim() !== word, speakInfo.guide);
  }

  console.log('▶ 4. 听音摘果：进入时自动读目标词，点「点我听一听」重读同一目标词（按目标语言）');
  await cdp.goto(`${BASE}/listen?student=s_doudou`);
  await cdp.waitFor('window.__XIAOSHE_LISTEN__?.snapshot().status === "playing"', { timeout: 6000 });
  const listenSnap = await cdp.evaluate('window.__XIAOSHE_LISTEN__.snapshot()');
  const listenTarget = kmap.get(listenSnap.targetKnowledgeId);
  check('听音摘果目标词能从当前会话读取', Boolean(listenTarget), String(listenSnap.targetKnowledgeId));
  if (!listenTarget) throw new Error('没有听音目标');
  const targetWord = listenTarget.word;
  const targetLang = langOf(listenTarget);
  await waitForLog(
    (entry) => entry.action === 'speak' && entry.kind === 'listen' && entry.source === 'auto' && entry.text === targetWord && entry.lang === targetLang,
    '进入听音摘果自动朗读当前目标词',
  );
  check('听音摘果进入时自动读当前目标词，语言正确', true);
  await expectAudioPlaying(
    (entry) => entry.kind === 'listen' && entry.source === 'auto' && entry.text === targetWord && entry.lang === targetLang,
    '听音摘果自动读词',
  );
  const listenGuideText = await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""');
  const beforeListenGuideReplay = await logCount();
  const beforeListenGuideReplayAudio = await audioLogCount();
  await cdp.click('[data-testid="guide-replay"]');
  const listenReplayCurrent = await waitForLog(
    (entry) => entry.action === 'speak'
      && entry.key === 'listen:replay-current'
      && entry.text === targetWord
      && entry.lang === targetLang
      && entry.kind === 'listen'
      && entry.source === 'manual',
    '听音摘果「再听一次」读当前目标词',
    5000,
    beforeListenGuideReplay,
  );
  check(
    '听音摘果点「再听一次」→ text 等于当前目标词（≠ 引导句），kind=listen',
    listenReplayCurrent.text === targetWord && listenReplayCurrent.kind === 'listen' && listenReplayCurrent.text !== listenGuideText,
    JSON.stringify({ text: listenReplayCurrent.text, guide: listenGuideText, kind: listenReplayCurrent.kind }),
  );
  await expectAudioPlaying(
    (entry) => entry.key === 'listen:replay-current' && entry.text === targetWord && entry.lang === targetLang,
    '听音摘果再听一次',
    beforeListenGuideReplayAudio,
  );
  const beforeListenClick = await logCount();
  const beforeListenClickAudio = await audioLogCount();
  await cdp.click('[data-testid="listen-speak"]');
  await waitForNewSpeak(
    (entry) => entry.key === 'listen:speak' && entry.text === targetWord && entry.lang === targetLang,
    '点听音摘果大喇叭读当前目标词',
    beforeListenClick,
  );
  check('听音摘果「点我听一听」/「再听一遍读音」读当前目标词，不读别的单词', true);
  const listenManualPlay = await expectAudioPlaying(
    (entry) => entry.key === 'listen:speak' && entry.text === targetWord && entry.lang === targetLang,
    '听音摘果点我听一听',
    beforeListenClickAudio,
  );
  const listenEnded = await waitForPlay(
    (entry) => entry.state === 'ended' && entry.key === listenManualPlay.key && entry.at >= listenManualPlay.at,
    '听音摘果 ended',
    0,
    8000,
  );
  check('听音摘果手动点读自然 ended（currentTime/duration > 0）', listenEnded.currentTime > 0 && listenEnded.duration > 0, JSON.stringify(listenEnded));

  console.log('▶ 5. 记忆翻翻乐：翻牌前没有「再听一次」；翻开后只读刚翻开卡片所属的目标词');
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await cdp.goto(`${BASE}/memory?student=s_doudou`);
  await cdp.waitFor('window.__XIAOSHE_MEMORY__?.snapshot().status === "playing"', { timeout: 6000 });
  check(
    '记忆翻翻乐未翻牌时没有「再听一次」，只有「听提示」',
    (await cdp.evaluate('!document.querySelector(\'[data-testid="guide-replay"]\') && Boolean(document.querySelector(\'[data-testid="guide-hint"]\'))')),
  );
  await cdp.click('[data-testid="memory-card-0"]');
  await cdp.waitFor('window.__XIAOSHE_MEMORY__.snapshot().flipped.length === 1', { timeout: 3000 });
  const memoryNow = await cdp.evaluate('window.__XIAOSHE_MEMORY__.snapshot()');
  const firstFlipped = memoryNow.cards.find((card) => card.id === memoryNow.flipped[0]);
  const firstPair = memoryNow.pairs.find((pair) => pair.pairId === firstFlipped?.pairId);
  if (!firstFlipped || !firstPair) throw new Error('记忆翻翻乐没有读到翻开的卡片');
  const memoryKnowledge = kmap.get(firstPair.knowledgeId);
  const memoryLang = memoryKnowledge ? langOf(memoryKnowledge) : firstPair.language === 'hanzi' ? 'zh-CN' : 'en-US';
  const memoryGuide = await cdp.evaluate('document.querySelector(\'[data-testid="guide-text"]\')?.textContent ?? ""');
  check(
    '记忆翻翻乐翻开第一张牌后出现「再听一次」',
    await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="guide-replay"]\'))'),
  );
  const beforeMemoryReplay = await logCount();
  const beforeMemoryReplayAudio = await audioLogCount();
  await cdp.click('[data-testid="guide-replay"]');
  const memoryReplayCurrent = await waitForLog(
    (entry) => entry.action === 'speak'
      && entry.key === 'memory:replay-word'
      && entry.text === firstPair.word
      && entry.lang === memoryLang
      && entry.kind === 'word'
      && entry.source === 'manual',
    '记忆翻翻乐「再听一次」读刚翻开牌的目标词',
    5000,
    beforeMemoryReplay,
  );
  check(
    '记忆翻翻乐「再听一次」→ 读刚翻开卡片所属目标词（≠ 引导句），kind=word',
    memoryReplayCurrent.text === firstPair.word && memoryReplayCurrent.kind === 'word' && memoryReplayCurrent.text !== memoryGuide,
    JSON.stringify({ text: memoryReplayCurrent.text, target: firstPair.word, guide: memoryGuide }),
  );
  await expectAudioPlaying(
    (entry) => entry.key === 'memory:replay-word' && entry.text === firstPair.word && entry.lang === memoryLang,
    '记忆翻翻乐再听一次目标词',
    beforeMemoryReplayAudio,
  );

  const actualPlays = (await audioLogs()).filter((entry) => entry.state === 'playing' || entry.state === 'ended');
  check(
    'e2e 全程所有真实 Audio playing/ended 都是 engine=edge-tts（没有旧 say 缓存漏网）',
    actualPlays.length > 0 && actualPlays.every((entry) => entry.engine === 'edge-tts'),
    JSON.stringify(actualPlays.filter((entry) => entry.engine !== 'edge-tts').slice(0, 3)),
  );
  const errors = cdp.errors();
  check('听读专项 e2e 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 2)));
  check('听读专项 e2e 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 2)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ 听读专项 e2e 失败：', error.message);
  try {
    await cdp.screenshot(path.join(ROOT, 'shots', 'debug-e2e-audio-failure.png'));
    report.debugState = await cdp.evaluate('({ url: location.href, text: document.body.innerText.slice(0, 1000), voice: (window.__VOICE_LOG__ || []).slice(-12) })');
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
} finally {
  await cdp.close().catch(() => {});
  await api('/api/admin/reset', { method: 'POST', body: '{}' }).catch(() => {});
  report.completed = completed;
  report.checks = checks;
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-audio-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? '听读专项 e2e 通过' : '听读专项 e2e 未完成'}：${checks.length} 项 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/e2e-audio-report.json');
  if (!completed) process.exitCode = 1;
}
