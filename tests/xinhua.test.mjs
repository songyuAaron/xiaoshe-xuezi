import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';
import { createLexiconService } from '../server/lexicon.mjs';
import {
  createXinhuaService,
  parseXinhuaWordDefinition,
  parseXinhuaCiDefinition,
  cleanXinhuaDefinition,
  extractXinhuaExample,
  XINHUA_CURATED_MEANINGS,
  XINHUA_TTL_MS,
} from '../server/xinhua.mjs';

const sample = JSON.parse(fs.readFileSync(new URL('./fixtures/xinhua-sample.json', import.meta.url), 'utf8'));
const word = (value) => sample.word.find((entry) => entry.word === value);
const ci = (value) => sample.ci.find((entry) => entry.ci === value);

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('新华字典解析：豆/外/长去古义与姓氏，豆保留豆子/豆类、外=外面、长=与短相对并带多音字；去～占位', () => {
  const dou = parseXinhuaWordDefinition('豆', word('豆'));
  assert.equal(dou, XINHUA_CURATED_MEANINGS['豆']);
  assert.match(dou, /豆子|豆类植物/);
  assert.doesNotMatch(dou, /古代|器皿|姓|～|~/);
  const wai = parseXinhuaWordDefinition('外', word('外'));
  assert.match(wai, /外面|内.*里/);
  assert.doesNotMatch(wai, /疏远|戏曲|姓|～/);
  const chang = parseXinhuaWordDefinition('长', word('长'));
  assert.match(chang, /长度大|距离大/);
  assert.match(chang, /短/);
  assert.match(chang, /zhǎng/);
  assert.doesNotMatch(chang, /古代|姓|～/);
  const snow = parseXinhuaWordDefinition('雪', word('雪'));
  assert.match(snow, /天上落下/);
  assert.match(snow, /白色/);
  assert.equal(cleanXinhuaDefinition('豆', '豆类植物黄～、绿～。').includes('～'), false);
  assert.equal(cleanXinhuaDefinition('外', '跟"内"、"里"相对～面。～因。').includes('～'), false);
});

test('新华字典词条：水果从 ci.json 取简短首义；苹果虽无 ci 词条，从「苹」的［苹果］释义取并标 char-in-word', async () => {
  const fruit = parseXinhuaCiDefinition('水果', ci('水果'));
  assert.match(fruit, /水分|果品|果实/);
  assert.doesNotMatch(fruit, /^1[.、]|～/);
  const dir = tempDir('xiaoshe-xh-ci-');
  try {
    const xh = createXinhuaService({ wordEntries: sample.word, ciEntries: sample.ci, cacheFile: path.join(dir, 'xh.json') });
    const missingCi = await xh.lookup('苹果');
    assert.equal(missingCi.ok, true);
    assert.equal(missingCi.meaningSource, 'xinhua-dict');
    assert.equal(missingCi.entryKind, 'char-in-word');
    assert.equal(missingCi.entryWord, '苹');
    assert.match(missingCi.meaning, /苹果/);
    assert.match(missingCi.meaning, /水果/);
    assert.doesNotMatch(missingCi.meaning, /落叶乔木|叶椭圆形|～/);
    const watermelon = await xh.lookup('西瓜');
    assert.equal(watermelon.ok, true);
    assert.equal(watermelon.meaningSource, 'xinhua-dict');
    assert.match(watermelon.meaning, /西瓜|双子叶植物|葫芦科/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('新华字典缓存 xinhua-cache 30 天：重启命中不读数据，过期再解析；缺数据只返回 unavailable 不抛错', async () => {
  const dir = tempDir('xiaoshe-xh-cache-');
  const cacheFile = path.join(dir, 'xinhua-cache.json');
  let tick = 10_000_000_000_000;
  try {
    const first = createXinhuaService({ wordEntries: sample.word, ciEntries: sample.ci, cacheFile, now: () => tick });
    const live = await first.lookup('豆');
    assert.equal(live.ok, true);
    assert.equal(live.cacheHit, undefined);
    const onDisk = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.equal(onDisk.version, 1);
    assert.equal(onDisk.entries['豆'].meaningSource, 'xinhua-dict');
    assert.ok(onDisk.entries['豆'].expiresAt > tick);

    const restarted = createXinhuaService({ wordEntries: [], ciEntries: [], cacheFile, now: () => tick + 1000 });
    const cached = await restarted.lookup('豆');
    assert.equal(cached.ok, true);
    assert.equal(cached.cacheHit, true);
    assert.equal(cached.meaningSource, 'xinhua-dict');
    assert.match(cached.meaning, /豆子/);

    tick += XINHUA_TTL_MS + 1;
    const expiredNoData = createXinhuaService({ dir: path.join(dir, 'no-data'), cacheFile, now: () => tick });
    assert.equal((await expiredNoData.lookup('豆')).unavailable, true);

    const missing = createXinhuaService({ dir: path.join(dir, 'no-such-dir'), cacheFile: path.join(dir, 'empty.json'), now: () => tick });
    const unavailable = await missing.lookup('豆');
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.unavailable, true);
    assert.match(unavailable.error, /安装|手/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('回退链：新华数据缺失→本地脚本；新华有释义但无本地例句→有道双语例句，source 分开标注', async () => {
  const dir = tempDir('xiaoshe-xh-fallback-');
  let calls = [];
  try {
    const missing = createXinhuaService({ dir: path.join(dir, 'missing'), cacheFile: path.join(dir, 'missing-cache.json') });
    const lexLocal = createLexiconService({
      cacheFile: path.join(dir, 'lex-local.json'),
      localLexicon: undefined,
      xinhua: missing,
      fetch: null,
    });
    const fallbackLocal = await lexLocal.lookup('hanzi', '豆');
    assert.equal(fallbackLocal.meaningSource, 'local-lexicon');
    assert.equal(fallbackLocal.exampleSource, 'local-lexicon');
    assert.match(fallbackLocal.meaning, /豆子/);

    const xh = createXinhuaService({ wordEntries: sample.word, ciEntries: sample.ci, cacheFile: path.join(dir, 'xh.json') });
    const lex = createLexiconService({
      cacheFile: path.join(dir, 'lex.json'),
      localLexicon: new Map(),
      xinhua: xh,
      fetch: async (url) => {
        calls.push(url);
        const q = new URL(url).searchParams.get('q');
        return { ok: true, status: 200, async json() {
          return { newhh: { dataList: [{ sense: [{ def: [q === '雪' ? '从天上落下的白色结晶物' : '雪'] }] }] }, blng_sents_part: { 'sentence-pair': [{ sentence: '下雪了。', 'sentence-translation': 'It is snowing.' }] } };
        } };
      },
    });
    const fromXh = await lex.lookup('hanzi', '雪');
    assert.equal(fromXh.ok, true);
    assert.equal(fromXh.meaningSource, 'xinhua-dict');
    assert.equal(fromXh.meaning, '天气很冷时，从天上落下的白色结晶物。');
    assert.equal(fromXh.example, '下雪了。');
    assert.equal(fromXh.exampleSource, 'youdao');
    assert.ok(calls[0].startsWith('https://dict.youdao.com/jsonapi?q='));
    // 已知更优美的本地例句不应被有道覆盖（同时说明例句优先级：xx例句可用→本地→有道）。
    assert.equal(extractXinhuaExample('雪', word('雪')), '', '人工精选义不回填生硬的古语例词');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('GET /api/lookup 中文豆/外/长/苹果 meaningSource=xinhua-dict，exampleSource 分别为 local-lexicon；英文 orange 保持 local-lexicon 来源', async () => {
  const dir = tempDir('xiaoshe-xh-api-');
  const xhDir = path.join(dir, 'xinhua');
  fs.mkdirSync(xhDir, { recursive: true });
  fs.writeFileSync(path.join(xhDir, 'word.json'), JSON.stringify(sample.word));
  fs.writeFileSync(path.join(xhDir, 'ci.json'), JSON.stringify(sample.ci));
  const externalCalls = [];
  const app = createApp({
    dataFile: path.join(dir, 'db.json'),
    lexiconCacheFile: path.join(dir, 'lexicon-cache.json'),
    lexiconFetch: async (url) => { externalCalls.push(url); throw new Error('不应外发（本地/新华已命中）'); },
    xinhuaDir: xhDir,
    xinhuaCacheFile: path.join(dir, 'xinhua-cache.json'),
    distDir: path.join(dir, 'dist'),
    now: () => Date.parse('2026-12-23T02:00:00Z'),
  });
  app.server.listen(0, '127.0.0.1');
  await new Promise((resolve) => app.server.once('listening', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const nativeFetch = globalThis.fetch;
  const get = async (query) => (await nativeFetch(`${base}/api/lookup?${query}`)).json();
  try {
    const expectations = {
      '豆': ['豆子，也指豆类植物。', '小豆子圆圆的，真可爱。'],
      '外': ['跟“内”“里”相对，指外面。', '外面下雨了，我们快回家吧。'],
      '长': [XINHUA_CURATED_MEANINGS['长'], '小蛇的身体长长的。'],
      '苹果': [XINHUA_CURATED_MEANINGS['苹果'], '我吃了一个红苹果。'],
    };
    for (const [wordText, [meaning, example]] of Object.entries(expectations)) {
      const data = await get(`type=hanzi&word=${encodeURIComponent(wordText)}`);
      assert.equal(data.ok, true, wordText);
      assert.equal(data.meaning, meaning, `${wordText} 新新华释义`);
      assert.equal(data.meaningSource, 'xinhua-dict', `${wordText} meaningSource`);
      assert.equal(data.example, example, `${wordText} 例句`);
      assert.equal(data.exampleSource, 'local-lexicon', `${wordText} exampleSource`);
      assert.equal(data.sources.meaning, 'xinhua-dict');
    }
    const apple = await get('type=hanzi&word=%E8%8B%B9%E6%9E%9C');
    assert.equal(apple.xinhuaEntryWord, '苹');
    assert.equal(apple.xinhuaEntryKind, 'char-in-word');
    const orange = await get('type=english&word=orange');
    assert.equal(orange.ok, true);
    assert.equal(orange.meaning, '橙子；橙色');
    assert.equal(orange.meaningSource, 'local-lexicon');
    assert.equal(orange.exampleSource, 'local-lexicon');
    assert.equal(externalCalls.length, 0);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
