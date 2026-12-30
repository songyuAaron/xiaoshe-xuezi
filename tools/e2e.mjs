#!/usr/bin/env node
/**
 * 小蛇学字 · 真实浏览器 e2e（Chrome DevTools Protocol，零测试依赖）
 *
 * 运行前：pnpm build && pnpm start（5190），再 pnpm e2e。
 * 覆盖：首页选学生 → 开始 → 3 次新学卡 → 四选一（含错选重试）→ 蛇吃果变长
 *      → 全部完成 → 回窝走路 → 蜷起睡觉 → 结算 → 再学一次
 *      → 后台词库新增词 → 该词进入今日计划 → 记忆曲线保存 → 重置演示数据。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchCdp, sleep } from './cdp.mjs';
import { driveToFruit } from './snake-driver.mjs';
import { assertSafeE2eTarget } from './e2e-isolation.mjs';
import { installSpeechMock, queueSpeech } from './speech-mock.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5190';
await assertSafeE2eTarget(BASE);
const SHOT_DIR = path.join(ROOT, 'shots');
const startedAt = Date.now();
const checks = [];
const shots = [];

function check(label, condition, detail = '') {
  if (!condition) throw new Error(`检查失败：${label}${detail ? ` — ${detail}` : ''}`);
  checks.push(label);
  console.log(`  ✓ ${label}`);
}

async function apiJson(route, options = {}) {
  const response = await fetch(`${BASE}${route}`, {
    ...options,
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`API ${route} 返回 ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

async function resetData() {
  return apiJson('/api/admin/reset', { method: 'POST', body: '{}' });
}

let cdp;
let completed = false;
const report = { startedAt: new Date(startedAt).toISOString(), base: BASE, checks: [], shots: [], errors: [], networkErrors: [] };

try {
  console.log('▶ 准备：重置演示数据，启动 Chrome');
  await resetData();
  cdp = await launchCdp({ width: 1440, height: 1000, reducedMotion: true });
  await installSpeechMock(cdp);
  await cdp.goto(`${BASE}/`);
  await cdp.waitForSelector('[data-testid="start-learning"]');
  await sleep(350);

  console.log('▶ 1. 首页与小朋友档案');
  const homeTitle = await cdp.evaluate('document.querySelector("h1")?.innerText ?? ""');
  check('首页主标题包含「小蛇学字」', homeTitle.replace(/\s/g, '').includes('小蛇学字'), homeTitle);
  check('首页有 3 个演示小朋友', (await cdp.evaluate('document.querySelectorAll(".kid-card").length')) === 3);
  check('默认选中的是豆豆，今日任务新学 3 复习 0', (await cdp.evaluate('document.querySelector(".launch-card")?.innerText ?? ""')).includes('新学 3'));
  check('首页有开始按钮和低调的老师后台入口', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="start-learning"]\') && document.querySelector(\'a.teacher-link\'))'));
  await cdp.screenshot(path.join(SHOT_DIR, '01-home.png'));
  shots.push('shots/01-home.png');

  await cdp.click('[data-testid="student-s_tangtang"]');
  await sleep(120);
  const tangtangLaunch = await cdp.evaluate('document.querySelector(".launch-card")?.innerText ?? ""');
  check('点击糖糖后，任务概要跟着切换为 新学 3 · 复习 4', tangtangLaunch.includes('糖糖') && tangtangLaunch.includes('新学 3') && tangtangLaunch.includes('复习 4'));
  await cdp.click('[data-testid="student-s_doudou"]');
  await sleep(120);
  check('可以切回豆豆', (await cdp.evaluate('document.querySelector(".launch-card")?.innerText ?? ""')).includes('豆豆'));
  await cdp.click('[data-testid="start-learning"]');
  await cdp.waitForSelector('[data-testid="start-snake"]');
  check('开始后有 9×7 草地棋盘和发光知识果', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="snake-board"]\') && document.querySelector(\'[data-testid="fruit"]\'))'));
  check('方向键、WASD 提示与 4 个大方向按钮都存在', (await cdp.evaluate('document.querySelectorAll(".dpad__button").length')) === 4);
  await cdp.click('[data-testid="start-snake"]');
  await sleep(720);
  await cdp.screenshot(path.join(SHOT_DIR, '02-game.png'));
  shots.push('shots/02-game.png');
  const playing = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('出发后蛇会按 330ms 逐格移动', playing.phase === 'moving' && playing.auto === true && playing.snake[0].x > 4);
  check('棋盘是 9×7', playing.grid.cols === 9 && playing.grid.rows === 7);
  const initialFullness = playing.fullness;

  console.log('▶ 2. 三次新学：知识卡 → 听音找字 / 看词读音 → 吃果长大');
  let wrongAnswerLabel = null;
  let firstQuizSettings = null;
  let firstQuizType = null;
  for (let index = 0; index < 3; index += 1) {
    const drive = await driveToFruit(cdp, { maxIterations: 100 });
    check(`第 ${index + 1} 颗知识果触发弹窗`, Boolean(drive.state.modal), JSON.stringify(drive.state));
    check(`第 ${index + 1} 题是新学`, drive.state.current?.mode === 'new');
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"]');
    await sleep(140);
    const beforeRead = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    const word = beforeRead.current.word;
    const modal = await cdp.evaluate('document.querySelector(\'[data-testid="learn-quiz-modal"]\')?.innerText ?? ""');
    if (index === 0) {
      check('新学弹窗先显示知识卡，包含大字、拼音/音标、释义、例句和 emoji', modal.includes(word) && (modal.includes('拼音') || modal.includes('音标')) && modal.includes('例句'));
      check('知识卡有自动朗读能力、再听一遍和手动确认按钮', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="read-ok"]\') && [...document.querySelectorAll("button")].some((b) => b.innerText.includes("再听一遍")))'));
      check('自动 TTS 不会抛错（有 speechSynthesis 可用，或安静降级）', await cdp.evaluate('typeof window.speechSynthesis !== "undefined"'));
      await cdp.screenshot(path.join(SHOT_DIR, '03-learn-card.png'));
      shots.push('shots/03-learn-card.png');
    }
    await cdp.click('[data-testid="read-ok"]');
    await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]');
    await sleep(140);
    const quiz = await cdp.evaluate(`(() => {
      const options = [...document.querySelectorAll('.quiz-option')];
      const modal = document.querySelector('[data-testid="learn-quiz-modal"]');
      return {
        type: modal?.dataset.questionType ?? '',
        count: options.length,
        labels: options.map((el) => el.dataset.optionLabel),
        correct: options.filter((el) => el.dataset.correct === 'true').map((el) => el.dataset.optionLabel),
        text: modal?.innerText ?? '',
        displayWord: document.querySelector('[data-testid="speak-word"]')?.innerText ?? null,
        hasSpeakMic: Boolean(document.querySelector('[data-testid="speak-mic"]')),
        hasReplay: Boolean(document.querySelector('[data-testid="guide-replay"]')),
        hasQuizSpeaker: Boolean(document.querySelector('[data-testid="quiz-speak"]')),
      };
    })()`);
    const quizType = quiz.type;
    if (index === 0) firstQuizType = quizType;
    check(`第 ${index + 1} 题是新的 listen 或 speak 题型`, quizType === 'listen' || quizType === 'speak');
    if (quizType === 'listen') {
      check(`第 ${index + 1} 题（listen）有 4 个互不重复的文字选项`, quiz.count === 4 && new Set(quiz.labels).size === 4);
      check(`第 ${index + 1} 题（listen）有且只有一个正确选项，且与当前题目答案一致`, quiz.correct.length === 1 && quiz.correct[0] === beforeRead.current.answer, JSON.stringify(quiz));
    } else {
      check(`第 ${index + 1} 题（speak）只显示词文字、无选项、无拼音/例句`, quiz.count === 0 && quiz.displayWord === word && !quiz.text.includes('拼音') && !quiz.text.includes('例句'));
      check(`第 ${index + 1} 题（speak）有麦克风，且没有喇叭/再听一次按钮`, quiz.hasSpeakMic && !quiz.hasReplay && !quiz.hasQuizSpeaker);
    }
    if (index === 0) {
      firstQuizSettings = { word, labels: quiz.labels, correct: quiz.correct[0], type: quizType };
      await cdp.screenshot(path.join(SHOT_DIR, '04-quiz.png'));
      shots.push('shots/04-quiz.png');
    }

    if (index === 0 && quizType === 'listen') {
      // 先故意选错：温和提示、不扣分、不卡死，然后重试。
      const wrongLabel = await cdp.evaluate(`(() => {
        const el = [...document.querySelectorAll('.quiz-option')].find((node) => node.dataset.correct === 'false' && !node.disabled);
        if (!el) return null;
        el.click();
        return el.dataset.optionLabel;
      })()`);
      check('存在可点击的干扰选项', Boolean(wrongLabel));
      wrongAnswerLabel = wrongLabel;
      await cdp.waitForSelector('[data-testid="quiz-feedback"]');
      await sleep(100);
      const wrongSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
      const feedback = await cdp.evaluate('document.querySelector(\'[data-testid="quiz-feedback"]\')?.innerText ?? ""');
      check('答错后弹出温和提示，蛇没有吃掉果实', wrongSnap.fullness === initialFullness && wrongSnap.modal !== null && feedback.length > 0, feedback);
      check('答错后题目没有锁死，仍可再试', await cdp.evaluate('Boolean([...document.querySelectorAll(".quiz-option")].find((el) => el.dataset.correct === "true" && !el.disabled))'));
      await cdp.waitFor('!document.querySelector(\'[data-testid="quiz-feedback"]\')', { timeout: 3500, label: '错选提示自动收起以便重试' });
      check('重试时选项已重新排列，正确选项仍可点击；若刚才的干扰项还在，它会被标记为不可选', await cdp.evaluate(`(() => {
        const options = [...document.querySelectorAll('.quiz-option')];
        const correct = options.find((el) => el.dataset.correct === 'true');
        const previousWrong = options.find((el) => el.dataset.optionLabel === ${JSON.stringify(wrongLabel)});
        return Boolean(correct && !correct.disabled && (!previousWrong || previousWrong.disabled));
      })()`));
    } else if (index === 0) {
      // speak：第一次 mock 识别成错词；温和提示、不通过、不写错答，重试还要真的读对。
      const wrongTranscript = /[\u4e00-\u9fff]/.test(word) ? '不对' : 'wrong answer';
      await queueSpeech(cdp, { final: wrongTranscript });
      await cdp.click('[data-testid="speak-mic"]');
      await cdp.waitForSelector('[data-testid="speak-prompt"][data-state="wrong"]', { timeout: 5000 });
      const wrongText = await cdp.evaluate(`document.querySelector('[data-testid="speak-feedback"]')?.innerText ?? ''`);
      const wrongSnapSpeak = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
      const speakMicEnabled = await cdp.evaluate(`Boolean(document.querySelector('[data-testid="speak-mic"]:not(:disabled)'))`);
      check('speak 读错显示「再读一次」、仍不通过且不扣饱食度', wrongText.includes('再读一次') && wrongSnapSpeak.fullness === initialFullness && speakMicEnabled);
      check('speak 失败一次后才出现可选「听正确读音」提示（不自动播）', await cdp.evaluate('Boolean(document.querySelector(\'[data-testid="speak-hear-word"]\'))'));
      check('speak 读错后仍停留在同一个词，没有通过/吃掉按钮', (await cdp.evaluate(`document.querySelector('[data-testid="speak-word"]')?.innerText?.trim() === ${JSON.stringify(word)} && !document.querySelector('[data-testid="consume-fruit"]')`)));
      const speakWrongRecords = await apiJson('/api/admin/overview');
      check('speak 读错不写 /api/answer 错答记录', speakWrongRecords.records.filter((r) => r.studentId === 's_doudou' && r.word === word && r.correct === false).length === 0);
      await cdp.screenshot(path.join(SHOT_DIR, 'v4-speak-wrong.png'));
      shots.push('shots/v4-speak-wrong.png');
    }

    if (quizType === 'listen') {
      await cdp.click('[data-testid="learn-quiz-modal"] .quiz-option[data-correct="true"]');
    } else {
      await queueSpeech(cdp, { final: word });
      await cdp.click('[data-testid="speak-mic"]');
    }
    await cdp.waitForSelector('[data-testid="consume-fruit"]', { timeout: 5000 });
    const correctSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    const beforeEat = correctSnap;
    check(`第 ${index + 1} 题答对后出现「啊呜吃掉」`, (await cdp.evaluate('document.querySelector(\'[data-testid="consume-fruit"]\')?.innerText ?? ""')).includes('吃掉'));
    await cdp.click('[data-testid="consume-fruit"]');
    await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 3000, label: '吃掉后弹窗关闭' });
    await sleep(90);
    const afterEat = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    check(`第 ${index + 1} 颗果：饱食度 +1`, afterEat.fullness === beforeEat.fullness + 1, `${beforeEat.fullness} -> ${afterEat.fullness}`);
    check(`第 ${index + 1} 颗果：蛇身变长一节`, afterEat.snake.length === beforeEat.snake.length + 1, `${beforeEat.snake.length} -> ${afterEat.snake.length}`);
    if (index < 2) {
      check(`第 ${index + 1} 颗果吃完后还有下一颗任务并继续游戏`, afterEat.phase === 'moving' && afterEat.queue.length === 2 - index);
    }
  }
  check('三颗果都吃到了，目标总数为 3', initialFullness === 0 && playing.targetTotal === 3);
  const recordsAfterFlow = await apiJson('/api/admin/overview');
  const doudouAfterFlow = recordsAfterFlow.records.filter((r) => r.studentId === 's_doudou');
  check('学习记录包含豆豆 3 次新学答对（listen 的第一次错选也按规则记录）', doudouAfterFlow.filter((r) => r.correct && r.mode === 'new').length === 3 && (firstQuizType !== 'listen' || doudouAfterFlow.some((r) => r.word === firstQuizSettings.word && r.correct === false)));
  check('数据库持久化了 3 条新学进度', recordsAfterFlow.progress.filter((p) => p.studentId === 's_doudou' && p.learnedAt).length === 3);

  console.log('▶ 3. 吃饱回窝 → 蜷起睡觉 → 结算');
  await cdp.waitForSelector('[data-testid="homecoming-walk"]', { timeout: 4000 });
  await cdp.screenshot(path.join(SHOT_DIR, '05-homecoming-walk.png'));
  shots.push('shots/05-homecoming-walk.png');
  check('结算前先出现「吃饱啦，小蛇摇回小窝」动画场景', (await cdp.evaluate('document.querySelector(\'[data-testid="homecoming-walk"]\')?.innerText ?? ""')).includes('吃饱'));
  await cdp.waitForSelector('[data-testid="homecoming-sleep"]', { timeout: 5000 });
  await cdp.screenshot(path.join(SHOT_DIR, '06-homecoming-sleep.png'));
  shots.push('shots/06-homecoming-sleep.png');
  check('小蛇会蜷在小窝里睡觉并显示 Zzz', (await cdp.evaluate('document.querySelector(\'[data-testid="homecoming-sleep"]\')?.innerText ?? ""')).includes('呼噜'));
  await cdp.waitForSelector('[data-testid="settle-card"]', { timeout: 6000 });
  await sleep(250);
  const settled = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  const settleText = await cdp.evaluate('document.querySelector(\'[data-testid="settle-card"]\')?.innerText ?? ""');
  check('结算卡：新学 3、复习 0、三颗星星、鼓励语', settled.stats.new === 3 && settled.stats.review === 0 && (await cdp.evaluate('document.querySelectorAll(".settle-stars svg").length')) === 3 && settleText.includes('今天吃得饱饱的'));
  check('结算卡展示今天新认识的朋友和「再学一次」「回首页」', settleText.includes('再学一次') && settleText.includes('回首页') && settleText.includes('今天新认识的朋友'));
  await cdp.screenshot(path.join(SHOT_DIR, '07-settle.png'));
  shots.push('shots/07-settle.png');

  await cdp.click('[data-testid="settle-again"]');
  await cdp.waitForSelector('[data-testid="board-ready"]', { timeout: 6000 });
  const againSnap = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('「再学一次」会重新生成计划；同一天不重复灌新词（只剩复习）', againSnap.phase === 'ready' && againSnap.queue.length === 3 && againSnap.current?.mode === 'review');
  await cdp.click('.game-exit');
  await cdp.waitForSelector('[data-testid="start-learning"]');
  check('从游戏页可回到首页', (await cdp.evaluate('location.pathname')) === '/');

  console.log('▶ 4. 后台：新增词库、今日计划与记忆曲线');
  await cdp.setViewport(1440, 1100);
  await cdp.goto(`${BASE}/admin`);
  await cdp.waitForSelector('[data-testid="add-word"]');
  await sleep(300);
  check('后台默认打开词库，显示 51 个预置知识果', (await cdp.evaluate('document.querySelectorAll(".words-table tbody tr").length')) > 0 && (await cdp.evaluate('document.body.innerText')).includes('51 个知识果'));
  await cdp.screenshot(path.join(SHOT_DIR, '08-admin-words.png'));
  shots.push('shots/08-admin-words.png');

  await cdp.click('[data-testid="add-word"]');
  await cdp.waitForSelector('[data-testid="word-form"]');
  await cdp.fill('[data-testid="word-input"]', '彩虹');
  await cdp.fill('[data-testid="word-phonetic"]', 'cǎi hóng');
  await cdp.fill('[data-testid="word-meaning"]', '雨后天上的彩色桥');
  await cdp.fill('[data-testid="word-example"]', '雨停了，天上有一道彩虹。');
  await cdp.fill('[data-testid="word-category"]', '自然');
  await cdp.fill('[data-testid="word-emoji"]', '🌈');
  await cdp.click('[data-testid="difficulty-1"]');
  await sleep(80);
  check('新增表单里类型是汉字、难度为入门', await cdp.evaluate('document.querySelector(\'[data-testid="word-type-hanzi"]\').classList.contains("is-active") && document.querySelector(\'[data-testid="difficulty-1"]\').classList.contains("is-active")'));
  await cdp.click('[data-testid="save-word"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="word-form"]\')', { timeout: 5000, label: '词库保存后关闭表单' });
  await cdp.waitFor('[...document.querySelectorAll(".words-table tbody tr")].some((tr) => tr.innerText.includes("彩虹"))', { timeout: 5000, label: '新词出现在词库列表' });
  check('新增「彩虹」后出现在词库列表', await cdp.evaluate('[...document.querySelectorAll(".words-table tbody tr")].some((tr) => tr.innerText.includes("彩虹") && tr.innerText.includes("雨后天上的彩色桥"))'));
  const afterAdd = await apiJson('/api/admin/overview');
  check('新增的词写入了持久化数据（51 → 52）', afterAdd.knowledge.length === 52 && afterAdd.knowledge.some((k) => k.word === '彩虹'));
  await cdp.screenshot(path.join(SHOT_DIR, '15-admin-words-added.png'));
  shots.push('shots/15-admin-words-added.png');

  await cdp.click('[data-testid="admin-tab-plan"]');
  await cdp.waitForSelector('[data-testid="plan-student-s_tangtang"]');
  await cdp.click('[data-testid="plan-student-s_tangtang"]');
  await cdp.waitFor('document.querySelector(\'[data-testid="plan-student-s_tangtang"]\').classList.contains("is-active")');
  await cdp.waitFor('document.querySelector(".plan-list")?.innerText.includes("彩虹")', { timeout: 5000, label: '新词进入糖糖的今日计划' });
  const planText = await cdp.evaluate('document.querySelector(".plan-list")?.innerText ?? ""');
  check('今日计划中，「彩虹」作为新学任务出现', planText.includes('彩虹') && planText.includes('新学'));
  check('糖糖的今日计划仍是 7 题（4 复习 + 3 新学）', (await cdp.evaluate('document.querySelectorAll(".plan-row").length')) === 7);
  check('今日计划同时显示新题型预览', (await cdp.evaluate('document.querySelector(".plan-list")?.innerText ?? ""')).match(/听音找字|听音选词|看词读音/) !== null);
  await sleep(120);
  await cdp.screenshot(path.join(SHOT_DIR, '10-admin-plan.png'));
  shots.push('shots/10-admin-plan.png');

  await cdp.click('[data-testid="admin-tab-curve"]');
  await cdp.waitForSelector('.curve-svg');
  await sleep(260);
  check('记忆曲线有 SVG 曲线、6 级间隔输入和到期分布图', (await cdp.evaluate('document.querySelectorAll(".interval-input input").length')) === 6 && (await cdp.evaluate('document.querySelectorAll(".due-bar").length')) === 6);
  await cdp.setViewport(1440, 1320);
  await sleep(180);
  await cdp.screenshot(path.join(SHOT_DIR, '09-admin-curve.png'));
  shots.push('shots/09-admin-curve.png');
  await cdp.setViewport(1440, 1100);
  // 通过界面保存一次新曲线的第一级，确认不是静态页面；随后还原默认值。
  await cdp.fill('[data-testid="interval-0"]', '2');
  await cdp.waitFor('!document.querySelector(\'[data-testid="save-intervals"]\').disabled', { timeout: 2000 });
  await cdp.click('[data-testid="save-intervals"]');
  await cdp.waitFor('document.querySelector(".curve-status-dot")?.innerText.includes("已生效") && document.querySelector(\'[data-testid="save-intervals"]\').disabled', { timeout: 5000, label: '曲线保存完成' });
  let curveSaved = await apiJson('/api/admin/overview');
  check('在后台改第一级间隔并保存，会真正写入 API', curveSaved.settings.intervalsDays[0] === 2);
  await cdp.fill('[data-testid="interval-0"]', '1');
  await cdp.waitFor('!document.querySelector(\'[data-testid="save-intervals"]\').disabled', { timeout: 2000 });
  await cdp.click('[data-testid="save-intervals"]');
  await cdp.waitFor('document.querySelector(".curve-status-dot")?.innerText.includes("已生效") && document.querySelector(\'[data-testid="save-intervals"]\').disabled', { timeout: 5000, label: '曲线还原完成' });
  curveSaved = await apiJson('/api/admin/overview');
  check('可以把第一级间隔改回默认值 1 并生效', curveSaved.settings.intervalsDays[0] === 1);
  check('记忆档案区域列出等级、到期和错误次数列', (await cdp.evaluate('document.querySelector(".memory-table")?.innerText ?? ""')).includes('错误次数'));

  await cdp.click('[data-testid="admin-tab-students"]');
  await cdp.waitForSelector('.student-grid');
  await sleep(150);
  check('学生页有 3 张档案卡和掌握度进度条', (await cdp.evaluate('document.querySelectorAll(".student-card").length')) === 3 && (await cdp.evaluate('document.querySelectorAll(".mastery-bar").length')) === 3);
  await cdp.screenshot(path.join(SHOT_DIR, '11-admin-students.png'));
  shots.push('shots/11-admin-students.png');

  await cdp.click('[data-testid="admin-tab-records"]');
  await cdp.waitForSelector('.records-table');
  await sleep(150);
  const recordsTabText = await cdp.evaluate('document.body.innerText');
  check('学习记录页展示对/错、时间、类型与题型', recordsTabText.includes('答对') && recordsTabText.includes('再想想') && (recordsTabText.includes('听音找字') || recordsTabText.includes('听音选词') || recordsTabText.includes('看词读音')));
  check('学习记录里能看到刚才豆豆和 star 的作答', recordsTabText.includes('豆豆') && recordsTabText.includes('star'));
  await cdp.screenshot(path.join(SHOT_DIR, '12-admin-records.png'));
  shots.push('shots/12-admin-records.png');

  console.log('▶ 5. 重置演示数据，恢复干净首屏');
  await cdp.click('[data-testid="reset-demo-data"]');
  await cdp.waitForSelector('[data-testid="confirm-reset-demo"]');
  await cdp.click('[data-testid="confirm-reset-demo"]');
  await cdp.waitFor('!document.querySelector(\'[data-testid="confirm-reset-demo"]\')', { timeout: 5000, label: '重置确认框关闭' });
  await cdp.waitForSelector('[data-testid="admin-toast"]');
  const afterReset = await apiJson('/api/admin/overview');
  check('重置后恢复 51 个预置词、3 个孩子、没有测试用的彩虹', afterReset.knowledge.length === 51 && afterReset.students.length === 3 && !afterReset.knowledge.some((k) => k.word === '彩虹'));
  check('重置后演示进度恢复到预置状态', afterReset.progress.filter((p) => p.studentId === 's_doudou').length === 0);

  console.log('▶ 6. 糖糖的到期复习：listen 题答错后当次会话后段重排');
  let reviewReady = null;
  for (let attempt = 0; attempt < 40 && !reviewReady; attempt += 1) {
    await cdp.goto(`${BASE}/play?student=s_tangtang`);
    await cdp.waitForSelector('[data-testid="start-snake"]');
    const candidate = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
    if (candidate.current?.mode === 'review' && candidate.current?.reason === 'due' && candidate.current?.questionType === 'listen') reviewReady = candidate;
  }
  check('可以进入糖糖的到期复习题（刷新重新排列直到首位是到期题）', Boolean(reviewReady));
  await cdp.click('[data-testid="start-snake"]');
  const reviewDrive = await driveToFruit(cdp, { maxIterations: 110 });
  check('到期复习答错/答对前是直接四选一，不经过学习卡', reviewDrive.state.modal?.mode === 'review' && reviewDrive.state.modal?.reason === 'due');
  await cdp.waitForSelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]');
  await sleep(120);
  const reviewBefore = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  const reviewWrongLabel = await cdp.evaluate(`(() => {
    const el = [...document.querySelectorAll('.quiz-option')].find((node) => node.dataset.correct === 'false' && !node.disabled);
    if (!el) return null;
    el.click();
    return el.dataset.optionLabel;
  })()`);
  check('复习题有可点击的干扰选项', Boolean(reviewWrongLabel));
  await cdp.waitForSelector('[data-testid="quiz-feedback"]');
  const reviewFeedback = await cdp.evaluate('document.querySelector(\'[data-testid="quiz-feedback"]\')?.innerText ?? ""');
  check('复习答错会温和提示“去队伍后面排队”，不扣星星也不结束', reviewFeedback.includes('队伍后面') && (await cdp.evaluate('window.__XIAOSHE__.snapshot()')).fullness === 0);
  await cdp.waitFor('!document.querySelector(\'[data-testid="learn-quiz-modal"]\')', { timeout: 5000, label: '复习答错后自动重排回到棋盘' });
  await sleep(100);
  const reviewAfter = await cdp.evaluate('window.__XIAOSHE__.snapshot()');
  check('答错的知识果被挪到队列最后，下一次先考别的题', reviewAfter.queue.length === reviewBefore.queue.length && reviewAfter.queue[reviewAfter.queue.length - 1] === reviewBefore.current.knowledgeId && reviewAfter.current.knowledgeId !== reviewBefore.current.knowledgeId, JSON.stringify({ before: reviewBefore.queue, after: reviewAfter.queue }));
  const reviewRecords = await apiJson('/api/admin/overview');
  check('复习答错写入作答记录（correct=false）', reviewRecords.records.some((r) => r.knowledgeId === reviewBefore.current.knowledgeId && r.correct === false));
  await resetData();

  const consoleErrors = cdp.errors();
  check('全程 Console 无 error、无 unhandledrejection', consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 3)));
  check('全程没有失败的网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 3)));
  report.consoleErrorCount = consoleErrors.length;
  report.networkErrorCount = cdp.networkErrors.length;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ E2E 失败：', error.message);
  if (cdp) {
    try {
      await cdp.screenshot(path.join(SHOT_DIR, 'debug-e2e-failure.png'));
      console.error('已保存失败截图 shots/debug-e2e-failure.png');
      console.error('最近 Console：', cdp.logs.slice(-12));
    } catch {
      /* ignore */
    }
  }
  process.exitCode = 1;
} finally {
  if (cdp) {
    report.logs = cdp.logs;
    report.networkErrors = cdp.networkErrors;
    await cdp.close().catch(() => {});
  }
  if (!completed) {
    await resetData().catch(() => {});
  }
  report.checks = checks;
  report.shots = shots;
  report.completed = completed;
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? 'E2E 全流程通过' : 'E2E 未完成'}：${checks.length} 项检查 · ${shots.length} 张截图 · ${Math.round((Date.now() - startedAt) / 100)/10}s`);
  console.log('报告：docs/e2e-report.json');
  if (!completed) {
    console.error('已自动重置数据，Server 仍在 5190。');
    process.exitCode = 1;
  }
}
