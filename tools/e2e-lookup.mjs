#!/usr/bin/env node
/**
 * 后台自动释义/例句/注音专项 e2e：
 * - 新增汉字只输入 word → 拼音、中文释义、例句一起自动出现（520ms 识别中）；不手填任何内容也能保存；
 * - 手改的读音/释义/例句点「重新识别」不被覆盖；清空后重新识别可恢复；
 * - 切换中/英文立刻清旧音、释义、例句；输入 orange 自动音标+中文释义+英文例句（本地精选词表，无外网）；
 * - 编辑已有词改文字后四项同步重新识别并落盘；Console/网络 0 error。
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
const report = { startedAt: new Date(startedAt).toISOString(), base: BASE, checks: [], errors: [], networkErrors: [] };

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

async function valueOf(selector) {
  return cdp.evaluate(
    `(() => { const element = document.querySelector(${JSON.stringify(selector)}); return element ? (element.value ?? '') : ''; })()`,
  );
}

async function waitValue(selector, expected, label, timeout = 6000) {
  const begin = Date.now();
  let last = '';
  while (Date.now() - begin < timeout) {
    last = await valueOf(selector);
    if (last === expected) return last;
    await sleep(60);
  }
  throw new Error(`${label}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(last)}`);
}

async function waitStatus(state, timeout = 3000) {
  await cdp.waitFor(
    `document.querySelector('[data-testid="phonetic-status"]')?.dataset.state === ${JSON.stringify(state)}`,
    { timeout },
  );
}

async function submit(savePattern) {
  await cdp.click('[data-testid="save-word"]');
  await cdp.waitFor(`!document.querySelector('[data-testid="word-form"]')`, { timeout: 5000, label: '保存后关闭词条弹窗' });
  const toast = await cdp.evaluate('document.querySelector(\'[data-testid="admin-toast"]\')?.textContent ?? document.body.innerText');
  check(`保存成功提示包含「${savePattern}」`, toast.includes(savePattern), toast.slice(-120));
}

try {
  await api('/api/admin/reset', { method: 'POST', body: '{}' });
  const initial = await api('/api/admin/overview');
  const seededDou = initial.knowledge.find((item) => item.id === 'h01');
  check('新词库预置 h01=豆、拼音 dòu（用于本次新增前腾位置）', seededDou?.word === '豆' && seededDou?.phonetic === 'dòu');
  await api('/api/admin/knowledge/h01', { method: 'DELETE' });

  console.log('▶ 新增汉字：只输入 豆，四项自动填充');
  await cdp.goto(`${BASE}/admin`);
  await cdp.waitForSelector('[data-testid="add-word"]');
  await cdp.click('[data-testid="add-word"]');
  await cdp.waitForSelector('[data-testid="word-form"]');
  await cdp.fill('[data-testid="word-input"]', '豆');
  await cdp.waitFor(
    'document.querySelector(\'[data-testid="word-phonetic"]\').placeholder === "识别中…"',
    { timeout: 2000, label: '输入后出现「识别中…」占位' },
  );
  check('输入汉字豆后，拼音框出现「识别中…」占位', true);
  await waitValue('[data-testid="word-phonetic"]', 'dòu', '汉字豆自动拼音');
  await waitValue('[data-testid="word-meaning"]', '豆子，也指豆类植物。', '汉字豆自动新新华释义');
  await waitValue('[data-testid="word-example"]', '小豆子圆圆的，真可爱。', '汉字豆自动例句');
  await waitStatus('ready');
  check('自动中文释义含「豆子」且不含古代/器皿等生僻义', (await valueOf('[data-testid="word-meaning"]')).includes('豆子') && !/(古代|器皿|姓)/.test(await valueOf('[data-testid="word-meaning"]')));
  check('自动中文例句是简单短句、包含「豆子」', (await valueOf('[data-testid="word-example"]')).includes('豆子'));
  check('不手填：豆 → 拼音 dòu / 中文释义 / 例句 三项自动出现在框里且状态 ready', (await valueOf('[data-testid="word-phonetic"]')) === 'dòu' && (await cdp.evaluate('document.querySelector(\'[data-testid="phonetic-status"]\')?.dataset.state')) === 'ready');
  check('识别成功有友好提示', (await cdp.evaluate('document.querySelector(\'[data-testid="phonetic-status"]\')?.textContent ?? ""')).includes('自动识别'));
  await cdp.screenshot(path.join(ROOT, 'shots', 'e2e-lookup-auto-pinyin.png'));
  await cdp.screenshot(path.join(ROOT, 'shots', 'e2e-lookup-autofill.png'));

  console.log('▶ 手改保护 / 重新识别 / 清空重填');
  const autoDou = {
    phonetic: await valueOf('[data-testid="word-phonetic"]'),
    meaning: await valueOf('[data-testid="word-meaning"]'),
    example: await valueOf('[data-testid="word-example"]'),
  };
  await cdp.fill('[data-testid="word-phonetic"]', 'dòu（老师手写）');
  await cdp.fill('[data-testid="word-meaning"]', '老师手写的豆子释义');
  await cdp.fill('[data-testid="word-example"]', '老师手写的例句：豆子圆圆的。');
  await cdp.click('[data-testid="lookup-again"]');
  await waitStatus('loading');
  await waitStatus('ready', 5000);
  check(
    '手改过的拼音/释义/例句点「重新识别」后不被覆盖',
    (await valueOf('[data-testid="word-phonetic"]')) === 'dòu（老师手写）' &&
      (await valueOf('[data-testid="word-meaning"]')) === '老师手写的豆子释义' &&
      (await valueOf('[data-testid="word-example"]')) === '老师手写的例句：豆子圆圆的。',
  );
  await cdp.fill('[data-testid="word-phonetic"]', '');
  await cdp.fill('[data-testid="word-meaning"]', '');
  await cdp.fill('[data-testid="word-example"]', '');
  await cdp.click('[data-testid="lookup-again"]');
  await waitStatus('loading');
  await waitStatus('ready', 5000);
  await waitValue('[data-testid="word-phonetic"]', autoDou.phonetic, '清空后重填拼音');
  await waitValue('[data-testid="word-meaning"]', autoDou.meaning, '清空后重填释义');
  await waitValue('[data-testid="word-example"]', autoDou.example, '清空后重填例句');
  check('清空三项后点「重新识别」，三项自动原值回填', true);

  console.log('▶ 不手填任何字段保存新词「豆」');
  await submit('已经放进词库');
  const afterZh = await api('/api/admin/overview');
  const dou = afterZh.knowledge.find((item) => item.word === '豆');
  check('只输入汉字+其它内容、不在拼音框输入也能保存成功', Boolean(dou) && dou.phonetic === 'dòu' && dou.id !== 'h01');
  check('保存的豆释义含豆子（无古代盛器）且例句是自动中文短句', dou?.meaning.includes('豆子') && !/(古代|器皿)/.test(dou?.meaning ?? '') && dou?.example === '小豆子圆圆的，真可爱。');
  check('保存后词库总数：清掉旧 h01 再加回豆，仍 51', afterZh.knowledge.length === 51);

  console.log('▶ 切换英文清旧值 → 输入 orange，三项自动 → 不手填保存');
  await cdp.click('[data-testid="add-word"]');
  await cdp.waitForSelector('[data-testid="word-form"]');
  await cdp.fill('[data-testid="word-input"]', '豆');
  await waitValue('[data-testid="word-phonetic"]', 'dòu', '切换类型前自动拼音');
  await waitValue('[data-testid="word-meaning"]', autoDou.meaning, '切换类型前自动释义');
  await waitValue('[data-testid="word-example"]', autoDou.example, '切换类型前自动例句');
  await cdp.click('[data-testid="word-type-english"]');
  await cdp.waitFor(
    '(() => { const v = (s) => document.querySelector(s)?.value ?? ""; return v("[data-testid=\\"word-phonetic\\"]") === "" && v("[data-testid=\\"word-meaning\\"]") === "" && v("[data-testid=\\"word-example\\"]") === ""; })()',
    { timeout: 1500, label: '切换英文清掉旧读音/释义/例句' },
  );
  check('切换为英文类型：旧拼音、中文释义、例句立刻全部清空', true);
  await cdp.fill('[data-testid="word-input"]', 'orange');
  await waitValue('[data-testid="word-phonetic"]', '/ˈɒrɪndʒ/', '英文 orange 自动音标');
  await waitValue('[data-testid="word-meaning"]', '橙子；橙色', '英文 orange 自动中文释义');
  await waitValue('[data-testid="word-example"]', 'I eat an orange.', '英文 orange 自动英文例句');
  await waitStatus('ready');
  check('输入英文 orange：自动出现 IPA /ˈɒrɪndʒ/ + 中文释义含橙子 + 英文例句', true);
  check('自动英文释义去掉了 n./v. 标签和生僻义', !/\b(?:n|v|adj)\.|橙树|橙黄色蝴蝶|人名/.test(await valueOf('[data-testid="word-meaning"]')));
  check('自动带例句中文翻译提示（可选字段）', (await cdp.evaluate('document.querySelector(\'[data-testid="example-translation"]\')?.textContent ?? ""')).includes('橙子'));
  await cdp.screenshot(path.join(ROOT, 'shots', 'e2e-lookup-english-autofill.png'));
  await submit('已经放进词库');
  const afterEn = await api('/api/admin/overview');
  const orange = afterEn.knowledge.find((item) => item.word === 'orange');
  check('不手填音标/释义/例句：orange 四项自动后保存成功', Boolean(orange) && orange.phonetic === '/ˈɒrɪndʒ/' && orange.type === 'english' && orange.meaning.includes('橙子') && orange.example === 'I eat an orange.');
  check('英文新词使总数 51 → 52', afterEn.knowledge.length === 52);

  console.log('▶ 新增汉字「雪」：只输入一个字 → 新华字典释义 + 例句自动出现');
  await cdp.click('[data-testid="add-word"]');
  await cdp.waitForSelector('[data-testid="word-form"]');
  await cdp.fill('[data-testid="word-input"]', '雪');
  await waitValue('[data-testid="word-phonetic"]', 'xuě', '雪自动拼音');
  await waitValue('[data-testid="word-meaning"]', '天气很冷时，从天上落下的白色结晶物。', '雪自动新华字典释义');
  await waitValue('[data-testid="word-example"]', '下雪了，地上白茫茫的。', '雪自动例句');
  await waitStatus('ready');
  check('输入「雪」：新华释义（白色结晶物）与例句自动出现，不手填四项可直接保存', true);
  const snowLookup = await api('/api/lookup?type=hanzi&word=%E9%9B%AA');
  check('雪 API meaningSource=xinhua-dict，exampleSource=local-lexicon', snowLookup.meaningSource === 'xinhua-dict' && snowLookup.exampleSource === 'local-lexicon', JSON.stringify({ meaningSource: snowLookup.meaningSource, exampleSource: snowLookup.exampleSource }));
  await cdp.screenshot(path.join(ROOT, 'shots', 'e2e-lookup-xinhua-autofill.png'));
  await submit('已经放进词库');
  const afterSnow = await api('/api/admin/overview');
  const snow = afterSnow.knowledge.find((item) => item.word === '雪');
  check('雪保存成功：meaning 来自新华释义、phonetic xuě、example 自动；词库 53', Boolean(snow) && snow.meaning === '天气很冷时，从天上落下的白色结晶物。' && snow.phonetic === 'xuě' && snow.example === '下雪了，地上白茫茫的。' && afterSnow.knowledge.length === 53);

  console.log('▶ 编辑已有词：小 → 苹果，重新计算四项');
  await cdp.waitForSelector('[data-testid="edit-word-h02"]');
  await cdp.click('[data-testid="edit-word-h02"]');
  await cdp.waitForSelector('[data-testid="word-form"]');
  const oldWord = await valueOf('[data-testid="word-input"]');
  check('打开已有汉字词条「小」准备编辑', oldWord === '小');
  await cdp.fill('[data-testid="word-input"]', '苹果');
  await cdp.waitFor(
    'document.querySelector(\'[data-testid="word-phonetic"]\').placeholder === "识别中…"',
    { timeout: 2000, label: '编辑文字后出现识别中占位' },
  );
  await waitValue('[data-testid="word-phonetic"]', 'píng guǒ', '编辑已有词后同步新拼音');
  await waitValue('[data-testid="word-meaning"]', '苹果，一种圆圆的、甜甜的水果，长在苹果树上。', '改词后自动新释义');
  await waitValue('[data-testid="word-example"]', '我吃了一个红苹果。', '改词后自动新例句');
  await waitStatus('ready');
  check('编辑已有词改文字：小 → 苹果，拼音、中文释义、例句同步重算', true);
  await cdp.screenshot(path.join(ROOT, 'shots', 'e2e-lookup-edit-recompute.png'));
  await submit('已经改好啦');
  const afterEdit = await api('/api/admin/overview');
  const edited = afterEdit.knowledge.find((item) => item.id === 'h02');
  check('编辑后词库落盘：h02 word=苹果、phonetic=píng guǒ、自动释义/例句', edited?.word === '苹果' && edited?.phonetic === 'píng guǒ' && edited?.meaning.includes('苹果') && edited?.example === '我吃了一个红苹果。', JSON.stringify(edited));

  const errors = cdp.errors();
  check('自动注音专项 e2e 全程 Console 无 error', errors.length === 0, JSON.stringify(errors.slice(0, 2)));
  check('自动注音专项 e2e 全程无失败网络请求', cdp.networkErrors.length === 0, JSON.stringify(cdp.networkErrors.slice(0, 2)));
  report.errors = errors;
  report.networkErrors = cdp.networkErrors;
  completed = true;
} catch (error) {
  report.failure = { message: error.message, stack: error.stack };
  console.error('\n✗ 自动注音专项 e2e 失败：', error.message);
  try {
    await cdp.screenshot(path.join(ROOT, 'shots', 'debug-e2e-lookup-failure.png'));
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
  report.durationMs = Date.now() - startedAt;
  report.finishedAt = new Date().toISOString();
  await fs.mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'docs', 'e2e-lookup-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${completed ? '自动注音专项 e2e 通过' : '自动注音专项 e2e 未完成'}：${checks.length} 项 · ${Math.round((Date.now() - startedAt) / 100) / 10}s`);
  console.log('报告：docs/e2e-lookup-report.json · 截图：shots/e2e-lookup-autofill.png / e2e-lookup-english-autofill.png');
  if (!completed) process.exitCode = 1;
}
