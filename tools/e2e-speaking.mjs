#!/usr/bin/env node
/** 小蛇学字 · 新题型专项 e2e（隔离库）：listen 听音找字 / speak 看词读音 / ASR mock / 老师确认降级 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { driveToFruit } from './snake-driver.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';
import { installSpeechMock, queueSpeech, speechStarts } from './speech-mock.mjs';
import { answerModalCorrect, modalQuestionType } from './quiz-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const SHOT_DIR = path.join(ROOT, 'shots');
const startedAt = Date.now();
const checks = [];
const shots = [];
const report = { startedAt: new Date(startedAt).toISOString(), base: BASE, checks: [], shots: [], errors: [], networkErrors: [] };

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

async function logs() {
  return cdp.evaluate('Array.isArray(window.__VOICE_LOG__) ? window.__VOICE_LOG__ : []');
}

let cdp;
let completed = false;
let kmap = new Map();

async function refreshKnowledge() {
  const overview = await api('/api/overview');
  kmap = new Map(overview.knowledge.map((entry) => [entry.id, entry]));
}

async function closeCelebrationIfAny() {
  for (const selector of ['[data-testid="snake-level-celebration"]', '[data-testid="stage-celebration"]']) {
    if (await cdp.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) {
      await cdp.click('[data-testid="celebration-close"]');
      await cdp.waitFor(`!document.querySelector(${JSON.stringify(selector)})`, { timeout: 3000 });
    }
  }
}

/** 刷新 /play 直到做题队列最前面正好是想要的题型（review，dailyNew=0 下只有复习题）。 */
async function openClassicWithType(want, accept = () => true) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await cdp.goto(`${BASE}/play?student=s_tangtang`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    const snap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    if (snap.current?.questionType !== want) continue;
    const knowledge = kmap.get(snap.current.knowledgeId);
    if (!knowledge) throw new Error(`没有找到当前知识果 ${snap.current.knowledgeId}`);
    if (!accept(knowledge)) continue;
    await cdp.click('[data-testid="start-snake"]');
    const drive = await driveToFruit(cdp, { maxIterations: 150 });
    if (!drive.state.modal) throw new Error('没有触发知识果弹窗');
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]', { timeout: 5000 });
    const type = await modalQuestionType(cdp);
    if (type !== want) throw new Error(`队列题型 ${want} 但弹窗是 ${type}`);
    return { knowledge, snap };
  }
  throw new Error(`60 次刷新都没有抽到 ${want} 题型`);
}

async function finishQuestion() {
  await closeCelebrationIfAny();
  await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
  await cdp.click('[data-testid="consume-fruit"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 4000 });
  await sleep(120);
}

try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await api('/api/admin/students/s_tangtang', {
    method: 'PUT',
    body: JSON.stringify({ settings: { dailyNew: 0, reviewLimit: 4 } }),
  });
  await refreshKnowledge();
  cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
  await installSpeechMock(cdp);

  console.log('▶ 1. 经典小蛇·题型 A（listen）：只给读音，四个同类型文字选项');
  const listenSession = await openClassicWithType('listen');
  const listenWord = listenSession.knowledge.word;
  const listenLang = listenSession.knowledge.type === 'hanzi' ? 'zh-CN' : 'en-US';
  await cdp.waitFor(
    `(window.__VOICE_LOG__ || []).some((entry) => entry.action === 'speak' && entry.kind === 'listen' && entry.source === 'auto' && entry.text === ${JSON.stringify(listenWord)})`,
    { timeout: 5000, label: 'listen 题自动读目标词' },
  );
  const listenInfo = await cdp.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]');
    const options = [...document.querySelectorAll('.quiz-option')];
    return {
      type: modal?.dataset.questionType,
      title: document.querySelector('#quiz-title')?.textContent?.trim() ?? '',
      guide: document.querySelector('[data-testid="guide-text"]')?.textContent ?? '',
      optionTexts: options.map((node) => node.querySelector('.quiz-option__text')?.textContent?.trim() ?? ''),
      hasVisualWord: Boolean(document.querySelector('.quiz-word, .quiz-phonetic, .quiz-emoji, .quiz-visual')),
      hasSpeakerButton: Boolean(document.querySelector('[data-testid="quiz-speak"]')),
      hasSpeakPrompt: Boolean(document.querySelector('[data-testid="speak-mic"]')),
      hasChoicesMode: options.every((node) => node.dataset.correct !== undefined),
    };
  })()`);
  check('经典 listen 题：只给读音，无单独词形/拼音/emoji/词义卡，有听音按钮', listenInfo.type === 'listen' && !listenInfo.hasVisualWord && listenInfo.hasSpeakerButton && !listenInfo.hasSpeakPrompt);
  check('经典 listen 题：4 个互不重复的文字选项，正确词在选项中；全是同语言文本', listenInfo.optionTexts.length === 4 && new Set(listenInfo.optionTexts).size === 4 && listenInfo.optionTexts.includes(listenWord) && listenInfo.optionTexts.every((text) => text && !/[🍎🍌🍓🌈]/u.test(text)));
  check('经典 listen 题：题干/引导不包含目标词，语音引导为听音提示', !listenInfo.title.includes(listenWord) && listenInfo.guide.includes('听一听，选出') && listenInfo.guide !== listenWord);
  await shot('v4-listen-question.png');
  await answerModalCorrect(cdp);
  await finishQuestion();

  console.log('▶ 2. 经典小蛇·题型 B（speak）：只显示词，读错可重试，读对才通过');
  const speakSession = await openClassicWithType('speak');
  const speakWord = speakSession.knowledge.word;
  const speakInfo = await cdp.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="learn-quiz-modal"]');
    return {
      type: modal?.dataset.questionType,
      title: document.querySelector('#quiz-title')?.textContent?.trim() ?? '',
      guide: document.querySelector('[data-testid="guide-text"]')?.textContent ?? '',
      text: modal?.innerText ?? '',
      displayWord: document.querySelector('[data-testid="speak-word"]')?.innerText?.trim() ?? '',
      options: document.querySelectorAll('.quiz-option').length,
      hasSpeaker: Boolean(document.querySelector('[data-testid="quiz-speak"]')),
      hasReplay: Boolean(document.querySelector('[data-testid="guide-replay"]')),
      hasMic: Boolean(document.querySelector('[data-testid="speak-mic"]')),
    };
  })()`);
  check('经典 speak 题：只显示词文字和麦克风，没有选项/喇叭/再听一次', speakInfo.type === 'speak' && speakInfo.displayWord === speakWord && speakInfo.options === 0 && !speakInfo.hasSpeaker && !speakInfo.hasReplay && speakInfo.hasMic);
  check('经典 speak 题：不显示拼音/音标/释义/例句', !speakInfo.text.includes(speakSession.knowledge.phonetic) && !speakInfo.text.includes(speakSession.knowledge.meaning) && !speakInfo.text.includes(speakSession.knowledge.example) && !speakInfo.text.includes('拼音') && !speakInfo.text.includes('例句'));
  check('经典 speak 题：引导只说“看这个词，大声读出来”，绝不读目标词', speakInfo.guide.includes('看这个词，大声读出来') && !speakInfo.guide.includes(speakWord));
  await sleep(350);
  const autoSpeech = (await logs()).filter((entry) => entry.action === 'speak' && (entry.text === speakWord || entry.kind === 'listen' || entry.key === 'learn:auto-listen'));
  check('经典 speak 题不会自动播读音（没有任何目标词 TTS）', autoSpeech.length === 0, JSON.stringify(autoSpeech.slice(0, 2)));
  await shot('v4-speak-question.png');

  const beforeWrongSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  const wrongTranscript = speakSession.knowledge.type === 'hanzi' ? '不对' : 'zebra';
  await queueSpeech(cdp, { final: wrongTranscript });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="wrong"]', { timeout: 5000 });
  const wrongInfo = await cdp.evaluate(`(() => ({
    text: document.querySelector('[data-testid="speak-feedback"]')?.innerText ?? '',
    heard: Boolean(document.querySelector('[data-testid="speak-heard"]')),
    micLabel: document.querySelector('[data-testid="speak-mic"]')?.innerText ?? '',
    hasHint: Boolean(document.querySelector('[data-testid="speak-hear-word"]')),
    hasPass: Boolean(document.querySelector('[data-testid="consume-fruit"]')),
  }))()`);
  const afterWrongSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('经典 speak 读错：显示「再读一次」、小蛇听到错误词、没有通过也没有吃果', wrongInfo.text.includes('再读一次') && wrongInfo.heard && wrongInfo.micLabel.includes('再读一次') && !wrongInfo.hasPass && afterWrongSnap.fullness === beforeWrongSnap.fullness);
  check('经典 speak 失败 1 次后才出现可选「听正确读音」提示', wrongInfo.hasHint);
  await shot('v4-speak-wrong.png');
  const beforeHintLogs = await logs();
  await cdp.click('[data-testid="speak-hear-word"]');
  await cdp.waitFor(
    `(window.__VOICE_LOG__ || []).slice(${beforeHintLogs.length}).some((entry) => entry.action === 'speak' && entry.text === ${JSON.stringify(speakWord)} && entry.key === 'speak:hint-word')`,
    { timeout: 5000, label: '手动听正确读音入队' },
  );
  check('失败后的「听正确读音」是手动提示：读的是目标词，但提示后仍需重读通过', !(await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="consume-fruit"]\'))')));
  await queueSpeech(cdp, { interim: speakWord, final: speakWord, finalDelay: 450 });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="listening"]', { timeout: 3000 });
  check('录音/识别中状态出现：speak prompt listening + 波形动画', await cdp.evaluate(`Boolean(document.querySelector('[data-testid="speak-listening"]'))`));
  await shot('v4-speak-listening.png');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
  check('读对（interim+final mock）后显示绿色通过反馈，出现「啊呜吃掉」', (await cdp.evaluate(`document.querySelector('[data-testid="speak-feedback"]')?.classList.contains('is-passed') ?? false`)));
  await closeCelebrationIfAny();
  await shot('v4-speak-passed.png');
  await finishQuestion();

  console.log('▶ 3. 权限拒绝的神态：不许静默通过，老师确认是明确降级并写进记录');
  const permissionSession = await openClassicWithType('speak');
  const permissionWord = permissionSession.knowledge.word;
  const beforePermissionSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  await queueSpeech(cdp, { error: 'not-allowed' });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="error"]', { timeout: 5000 });
  const permissionInfo = await cdp.evaluate(`(() => ({
    text: document.querySelector('[data-testid="speak-feedback"]')?.innerText ?? '',
    problem: document.querySelector('[data-testid="speak-prompt"]')?.dataset.problem,
    hasTeacher: Boolean(document.querySelector('[data-testid="speak-teacher-confirm"]')),
    micDisabled: Boolean(document.querySelector('[data-testid="speak-mic"]')?.disabled),
    hasPass: Boolean(document.querySelector('[data-testid="consume-fruit"]')),
  }))()`);
  const afterPermissionSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('麦克风权限被拒：显示中文说明、可重试，不静默通过', permissionInfo.text.includes('麦克风还没有打开') && permissionInfo.problem === 'not-allowed' && !permissionInfo.micDisabled && !permissionInfo.hasPass && afterPermissionSnap.fullness === beforePermissionSnap.fullness);
  check('权限问题明确提供「老师确认读对」降级按钮', permissionInfo.hasTeacher);
  await shot('v4-speak-permission.png');
  await cdp.click('[data-testid="speak-teacher-confirm"]');
  await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
  check('老师确认读对之后才出现通过按钮（不是自动判定）', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="speak-teacher-confirm"]\')) === false'));
  await finishQuestion();
  const recordsAfter = await api('/api/admin/overview');
  const recent = recordsAfter.records.filter((record) => record.studentId === 's_tangtang');
  const fallbackRecord = recent.find((record) => record.knowledgeId === permissionSession.knowledge.id && record.questionType === 'speak' && record.correct === true);
  check('老师确认的 speak 答对记录明确标记 speechFallback=teacher-confirmed', fallbackRecord?.speechFallback === 'teacher-confirmed', JSON.stringify(fallbackRecord));
  check('普通 speak 读对记录是 questionType=speak、没有 fallback 标记', recent.some((record) => record.knowledgeId === speakSession.knowledge.id && record.correct === true && record.questionType === 'speak' && record.speechFallback === undefined));
  check('经典 listen 通过记录写 questionType=listen（不是旧 meaning/emoji/pinyin）', recent.some((record) => record.knowledgeId === listenSession.knowledge.id && record.correct === true && record.questionType === 'listen'));

  console.log('▶ 4. 看词读音更耐心：累积迟到 final、只用 interim、多 alternatives、英文复数与低置信');
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await api('/api/admin/students/s_tangtang', {
    method: 'PUT',
    body: JSON.stringify({ settings: { dailyNew: 0, reviewLimit: 4 } }),
  });
  await refreshKnowledge();

  const lateSession = await openClassicWithType('speak');
  const lateWord = lateSession.knowledge.word;
  const lateWrong = lateSession.knowledge.type === 'hanzi' ? '不对' : 'zebra';
  await queueSpeech(cdp, { steps: [
    { after: 50, speechstart: true },
    { after: 40, isFinal: true, alternatives: [{ transcript: lateWrong, confidence: 0.95 }] },
    { after: 420, isFinal: true, alternatives: [{ transcript: lateWord, confidence: 0.92 }] },
    { after: 30, speechend: true },
    { after: 20, end: true },
  ] });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="listening"]', { timeout: 3000 });
  const firstStarts = await speechStarts(cdp);
  const lastStart = firstStarts[firstStarts.length - 1];
  check('speak 识别配置：continuous=true、interimResults=true、maxAlternatives=5', lastStart?.continuous === true && lastStart?.interimResults === true && lastStart?.maxAlternatives === 5, JSON.stringify(lastStart));
  await sleep(340);
  const midLateState = await cdp.evaluate(`document.querySelector('[data-testid="speak-prompt"]')?.dataset.state ?? ''`);
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('第一条错 final 不提前判死；延迟到达的正确 final 被累积并最终通过', midLateState === 'listening', `midState=${midLateState}`);
  await finishQuestion();

  const interimSession = await openClassicWithType('speak');
  const interimWord = interimSession.knowledge.word;
  await queueSpeech(cdp, { steps: [
    { after: 40, speechstart: true },
    { after: 40, isFinal: false, alternatives: [{ transcript: interimWord, confidence: 0.88 }] },
    { after: 120, speechend: true },
    { after: 30, end: true },
  ] });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('只有 interim 正确、随后 onend：正确 interim 不被丢掉，照样通过', true);
  await finishQuestion();

  const multiSession = await openClassicWithType('speak');
  const multiWord = multiSession.knowledge.word;
  const multiWrong = multiSession.knowledge.type === 'hanzi' ? '不对' : 'zebra';
  await queueSpeech(cdp, { steps: [
    { after: 40, speechstart: true },
    { after: 30, isFinal: true, alternatives: [{ transcript: multiWrong, confidence: 0.99 }, { transcript: multiWord, confidence: 0.76 }] },
    { after: 30, speechend: true },
    { after: 20, end: true },
  ] });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('一个 result 的 alternatives 中 top-1 错、第 2 个对：多 alternatives 能被看到并通过', true);
  await finishQuestion();

  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await api('/api/admin/students/s_tangtang', {
    method: 'PUT',
    body: JSON.stringify({ settings: { dailyNew: 0, reviewLimit: 4 } }),
  });
  await refreshKnowledge();
  const pluralSession = await openClassicWithType('speak', (knowledge) => knowledge.type === 'english' && knowledge.word === 'apple');
  check('抽到英文 apple 的 speak 题，测试复数 apples 宽容', pluralSession.knowledge.word === 'apple');
  await queueSpeech(cdp, { final: 'apples', confidence: 0.2 });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="wrong"]', { timeout: 5000 });
  const lowConfidenceInfo = await cdp.evaluate(`(() => ({
    text: document.querySelector('[data-testid="speak-feedback"]')?.innerText ?? '',
    hasPass: Boolean(document.querySelector('[data-testid="consume-fruit"]')),
    label: document.querySelector('[data-testid="speak-mic"]')?.innerText ?? '',
  }))()`);
  check('低置信度的宽容匹配（apples@0.2）不通过：提示不太确定、不放行、可再读一次', lowConfidenceInfo.text.includes('不太确定') && !lowConfidenceInfo.hasPass && lowConfidenceInfo.label.includes('再读一次'), JSON.stringify(lowConfidenceInfo));
  await queueSpeech(cdp, { final: 'apples', confidence: 0.9 });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('英文 ASR 把 apple 听成 apples：常见复数词形通过', true);
  await finishQuestion();

  console.log('▶ 5. 网络错误诚实提示 + 重试；开口前 15s 耐心，开口后静默 3.5–4s 才超时');
  const networkSession = await openClassicWithType('speak');
  const networkWord = networkSession.knowledge.word;
  await queueSpeech(cdp, { error: 'network' });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="error"]', { timeout: 3000 });
  const networkInfo = await cdp.evaluate(`(() => ({
    problem: document.querySelector('[data-testid="speak-prompt"]')?.dataset.problem ?? '',
    text: document.querySelector('[data-testid="speak-feedback"]')?.innerText ?? '',
    micDisabled: Boolean(document.querySelector('[data-testid="speak-mic"]')?.disabled),
    hasTeacher: Boolean(document.querySelector('[data-testid="speak-teacher-confirm"]')),
    hasPass: Boolean(document.querySelector('[data-testid="consume-fruit"]')),
  }))()`);
  check('network 错误显示“网络没连上/再试一次”，不静默通过，重试按钮可用且有老师确认', networkInfo.problem === 'network' && networkInfo.text.includes('网络') && networkInfo.text.includes('再') && !networkInfo.micDisabled && networkInfo.hasTeacher && !networkInfo.hasPass, JSON.stringify(networkInfo));
  await shot('v4-speak-network-error.png');
  await queueSpeech(cdp, { final: networkWord });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('network 失败后再点一次（重试）能正常识别并通过', true);
  await finishQuestion();

  const patientSession = await openClassicWithType('speak');
  const patientWord = patientSession.knowledge.word;
  await queueSpeech(cdp, { steps: [
    { after: 9700, speechstart: true },
    { after: 150, isFinal: true, alternatives: [{ transcript: patientWord, confidence: 0.91 }] },
    { after: 20, speechend: true },
    { after: 20, end: true },
  ] });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="listening"]', { timeout: 3000 });
  await sleep(9300);
  const afterNineSeconds = await cdp.evaluate(`(() => ({ state: document.querySelector('[data-testid="speak-prompt"]')?.dataset.state ?? '', problem: document.querySelector('[data-testid="speak-prompt"]')?.dataset.problem ?? '' }))()`);
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('开口前不开口也等 15s：到 9.3s 仍在听（不再从点麦克风算 9s 死线），之后开口读对能过', afterNineSeconds.state === 'listening' && afterNineSeconds.problem === '', JSON.stringify(afterNineSeconds));
  await finishQuestion();

  const silenceSession = await openClassicWithType('speak');
  const silenceWord = silenceSession.knowledge.word;
  await queueSpeech(cdp, { steps: [{ after: 50, speechstart: true }] });
  await cdp.click('[data-testid="speak-mic"]');
  const silenceStartedAt = Date.now();
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="error"]', { timeout: 6000 });
  const silenceElapsed = Date.now() - silenceStartedAt;
  const silenceInfo = await cdp.evaluate(`(() => ({
    problem: document.querySelector('[data-testid="speak-prompt"]')?.dataset.problem ?? '',
    text: document.querySelector('[data-testid="speak-feedback"]')?.innerText ?? '',
    micDisabled: Boolean(document.querySelector('[data-testid="speak-mic"]')?.disabled),
    hasPass: Boolean(document.querySelector('[data-testid="consume-fruit"]')),
  }))()`);
  check('开口后静默约 3.5–4s 才结束（不是立刻 no-speech），提示“没听完整/再读一次”', silenceElapsed >= 3300 && silenceElapsed < 6000 && silenceInfo.problem === 'timeout' && silenceInfo.text.includes('没听完整') && silenceInfo.text.includes('再读一次') && !silenceInfo.micDisabled && !silenceInfo.hasPass, `${silenceElapsed}ms ${JSON.stringify(silenceInfo)}`);
  await shot('v4-speak-timeout.png');
  await queueSpeech(cdp, { final: silenceWord });
  await cdp.click('[data-testid="speak-mic"]');
  await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="passed"]', { timeout: 5000 });
  check('静默超时后点“再读一次”能重新开始并读对通过（不卡死）', true);
  await finishQuestion();

  console.log('▶ 6. 听音摘果 ListenPage：文字选项，不再 displayMode=emoji');
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  await cdp.goto(`${BASE}/listen?student=s_tangtang`);
  await cdp.waitFor('window.__XIAOSHE_LISTEN__?.snapshot().status === "playing"', { timeout: 6000 });
  await cdp.waitForSelector('[data-testid="listen-option-0"]');
  const listenPageInfo = await cdp.evaluate(`(() => {
    const snap = window.__XIAOSHE_LISTEN__.snapshot();
    const options = [...document.querySelectorAll('.listen-choice')];
    return {
      displayMode: snap.displayMode,
      modes: [...new Set(snap.choices.map((choice) => choice.displayMode))],
      labels: snap.choices.map((choice) => choice.label),
      texts: options.map((node) => node.innerText.trim()),
      emojiOptions: options.filter((node) => /[🍎🍌🍓🌈🐱🐶]/u.test(node.innerText)).length,
      hasEmojiClass: Boolean(document.querySelector('.listen-choice__content--emoji')),
    };
  })()`);
  check('ListenPage 听音摘果的选项全是文字（4 个），不再有 emoji/图片选项', listenPageInfo.displayMode === 'word' && listenPageInfo.modes.length === 1 && listenPageInfo.modes[0] === 'word' && listenPageInfo.labels.length === 4 && listenPageInfo.emojiOptions === 0 && !listenPageInfo.hasEmojiClass);
  await shot('v4-listen-text-options.png');

  const errors = cdp.errors();
  check('新题型专项 e2e 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
  check('新题型专项 e2e 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ 新题型专项 e2e 失败：', error.message);
  try {
    await cdp.screenshot(path.join(SHOT_DIR, 'debug-e2e-speaking-failure.png'));
    report.debugState = await cdp.evaluate('({ url: location.href, text: document.body.innerText.slice(0, 1400), logs: (window.__VOICE_LOG__ || []).slice(-8) })');
  } catch { /* ignore */ }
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
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-speaking-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? '新题型专项 e2e 通过' : '新题型专项 e2e 未完成'}：${checks.length} 项 · ${shots.length} 张截图 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/e2e-speaking-report.json');
  if (!completed) process.exitCode = 1;
}
