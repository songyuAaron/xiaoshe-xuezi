import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';
import { createSeed } from '../server/seed.mjs';
import {
  createLexiconService,
  getLocalLexicon,
  parseYoudaoChinese,
  parseYoudaoEnglish,
  LEXICON_TTL_MS,
  LEXICON_FAILURE_TTL_MS,
} from '../server/lexicon.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/youdao-lexicon.json', import.meta.url), 'utf8'));
const xinhuaSample = JSON.parse(fs.readFileSync(new URL('./fixtures/xinhua-sample.json', import.meta.url), 'utf8'));

function fixtureFetch(calls = []) {
  return async (url) => {
    calls.push({ url });
    const word = new URL(url).searchParams.get('q');
    const type = /[\u4e00-\u9fff]/.test(word) ? 'hanzi' : 'english';
    const payload = fixture.entries[`${type}:${word}`];
    if (!payload) return { ok: false, status: 404, async json() { return {}; } };
    return { ok: true, status: 200, async json() { return JSON.parse(JSON.stringify(payload)); } };
  };
}

test('本地词表保留 seed 42 词（中文释义已换新华字典短义）与例句，并补 orange/tiger/苹果/外里门雪；本地命中不发请求', async () => {
  const seed = createSeed(0);
  for (const item of seed.knowledge) {
    const local = getLocalLexicon(item.type, item.word);
    assert.ok(local, `${item.word} 本地释义`);
    assert.equal(local.meaning, item.meaning, `${item.word} 保留原释义`);
    assert.equal(local.example, item.example, `${item.word} 保留原例句`);
  }
  assert.equal(getLocalLexicon('hanzi', '豆').meaning, '豆子，也指豆类植物。');
  assert.equal(getLocalLexicon('hanzi', '外').example, '外面下雨了，我们快回家吧。');
  assert.equal(getLocalLexicon('hanzi', '雪').example, '下雪了，地上白茫茫的。');
  assert.match(getLocalLexicon('english', 'orange').meaning, /橙子/);
  assert.match(getLocalLexicon('english', 'tiger').meaning, /老虎/);
  assert.match(getLocalLexicon('hanzi', '苹果').meaning, /苹果.*水果/);
  const calls = [];
  const service = createLexiconService({ cacheFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-lex-local-')), 'lexicon-cache.json'), fetch: fixtureFetch(calls) });
  const local = await service.lookup('hanzi', '豆');
  assert.equal(local.ok, true);
  assert.equal(local.meaning, '豆子，也指豆类植物。');
  assert.equal(local.source, 'local-lexicon');
  assert.equal(calls.length, 0);
});

test('有道中文解析：跳过古代/姓等义项，豆→豆子、长→常用形容词义、苹果→水果短释义，并取短句例句', () => {
  const dou = parseYoudaoChinese('豆', fixture.entries['hanzi:豆']);
  assert.equal(dou.meaning, '豆子');
  assert.doesNotMatch(dou.meaning, /古代|器皿/);
  assert.ok(dou.example && dou.example.includes('豆'));
  assert.ok(dou.example.endsWith('。'));

  const chang = parseYoudaoChinese('长', fixture.entries['hanzi:长']);
  assert.equal(chang.meaning, '从一端到另一端的距离大');
  assert.doesNotMatch(chang.meaning, /姓|长度|长处/);
  assert.equal(chang.example, '这座桥很长。');

  const apple = parseYoudaoChinese('苹果', fixture.entries['hanzi:苹果']);
  assert.match(apple.meaning, /苹果/);
  assert.match(apple.meaning, /水果/);
  assert.doesNotMatch(apple.meaning, /落叶乔木|叶子椭圆形/);
  assert.equal(apple.example, '树上都挂满了苹果。');
});

test('有道英文解析：去 n./v. 标签和生僻义，orange→橙子、banana→香蕉、tiger→老虎；例句短并带中文翻译', () => {
  for (const [word, expected] of [['orange', '橙子'], ['banana', '香蕉'], ['tiger', '老虎']]) {
    const parsed = parseYoudaoEnglish(word, fixture.entries[`english:${word}`]);
    assert.equal(parsed.meaning, expected, `${word} 最常用义`);
    assert.doesNotMatch(parsed.meaning, /\b(?:n|v|adj)\.|人名|地名|凶暴|姓氏/);
    assert.ok(parsed.example.toLowerCase().includes(word), `${word} 英文例句包含单词`);
    assert.ok(parsed.example.length < 70, `${word} 例句短`);
    assert.ok(parsed.exampleTranslation, `${word} 有中文翻译`);
  }
});

test('词典成功结果缓存 30 天（重启命中），过期后重查；请求只含单词 q 参数', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-lex-cache-'));
  const cacheFile = path.join(dir, 'lexicon-cache.json');
  let tick = 1_000_000_000_000;
  const calls = [];
  const fetcher = fixtureFetch(calls);
  try {
    const first = createLexiconService({ cacheFile, fetch: fetcher, now: () => tick, localLexicon: new Map() });
    const online = await first.lookup('english', 'tiger');
    assert.equal(online.ok, true);
    assert.equal(online.source, 'youdao');
    assert.equal(online.meaning, '老虎');
    assert.equal(calls.length, 1);
    const url = new URL(calls[0].url);
    assert.equal(url.origin + url.pathname, 'https://dict.youdao.com/jsonapi');
    assert.deepEqual([...url.searchParams.keys()], ['q']);
    assert.equal(url.searchParams.get('q'), 'tiger');
    assert.ok(fs.readFileSync(cacheFile, 'utf8').includes('english:tiger'));
    assert.ok(fs.readFileSync(cacheFile, 'utf8').includes('"meaning": "老虎"'));

    const again = await first.lookup('english', 'TIGER');
    assert.equal(again.source, 'cache');
    assert.equal(again.meaning, '老虎');
    assert.equal(calls.length, 1);

    const restarted = createLexiconService({ cacheFile, fetch: async () => { throw new Error('不应请求'); }, now: () => tick + 1000, localLexicon: new Map() });
    assert.equal((await restarted.lookup('english', 'tiger')).source, 'cache');

    tick += LEXICON_TTL_MS + 1;
    const expired = createLexiconService({ cacheFile, fetch: fetcher, now: () => tick, localLexicon: new Map() });
    assert.equal((await expired.lookup('english', 'tiger')).source, 'youdao');
    assert.equal(calls.length, 2, '过期后重新查一次');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('失败回退：网络/404/无释义返回 ok:false + 手填提示；失败缓存 5 分钟避免反复请求，过期可重试', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-lex-fail-'));
  const cacheFile = path.join(dir, 'lexicon-cache.json');
  let tick = 2_000_000_000_000;
  let calls = 0;
  try {
    const offline = createLexiconService({
      cacheFile,
      now: () => tick,
      localLexicon: new Map(),
      fetch: async () => { calls += 1; throw new Error('offline'); },
    });
    const failed = await offline.lookup('hanzi', '未收录词');
    assert.equal(failed.ok, false);
    assert.equal(failed.meaning, '');
    assert.match(failed.error, /手动/);
    assert.equal(calls, 1);
    const negative = await offline.lookup('hanzi', '未收录词');
    assert.equal(negative.ok, false);
    assert.equal(negative.source, 'cache-negative');
    assert.equal(calls, 1, '失败结果缓存期内不再外发');
    tick += LEXICON_FAILURE_TTL_MS + 1;
    await offline.lookup('hanzi', '未收录词');
    assert.equal(calls, 2, '失败缓存过期后可重试');

    const notFound = createLexiconService({
      cacheFile: path.join(dir, '404.json'),
      now: () => tick,
      localLexicon: new Map(),
      fetch: async () => ({ ok: false, status: 404, async json() { return {}; } }),
    });
    const missing = await notFound.lookup('english', 'no-such-word');
    assert.equal(missing.ok, false);
    assert.match(missing.error, /没有查到|手动/);

    const noFetch = createLexiconService({ cacheFile: path.join(dir, 'off.json'), fetch: null, localLexicon: new Map() });
    assert.equal((await noFetch.lookup('hanzi', '葡萄')).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('GET /api/lookup 扩展返回 meaning/example/exampleTranslation，同时保留旧 phonetic/source；本地命中不外发，在线失败仍可手填', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-lex-api-'));
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const word = new URL(url).searchParams.get('q');
    if (word === '葡萄') {
      return { ok: true, status: 200, async json() { return { newhh: { dataList: [{ sense: [{ def: ['葡萄'], examples: ['一颗葡萄'] }] }] }, blng_sents_part: { 'sentence-pair': [] } }; } };
    }
    throw new Error('offline');
  };
  const xinhuaDir = path.join(dir, 'xinhua-dict');
  fs.mkdirSync(xinhuaDir, { recursive: true });
  fs.writeFileSync(path.join(xinhuaDir, 'word.json'), JSON.stringify(xinhuaSample.word));
  fs.writeFileSync(path.join(xinhuaDir, 'ci.json'), JSON.stringify(xinhuaSample.ci));
  const app = createApp({
    dataFile: path.join(dir, 'db.json'),
    lexiconCacheFile: path.join(dir, 'lexicon-cache.json'),
    lexiconFetch: fetch,
    xinhuaDir,
    xinhuaCacheFile: path.join(dir, 'xinhua-cache.json'),
    distDir: path.join(dir, 'dist'),
    now: () => Date.parse('2026-12-23T01:00:00Z'),
  });
  app.server.listen(0, '127.0.0.1');
  await new Promise((resolve) => app.server.once('listening', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const get = async (query) => {
    const response = await fetchUrl(`${base}/api/lookup?${query}`);
    return { status: response.status, data: await response.json() };
  };
  // 上面的局部 fetch 被词表 service 使用；测试自己的 HTTP 请求用全局 fetch。
  const nativeFetch = globalThis.fetch;
  function fetchUrl(url) { return nativeFetch(url); }
  try {
    const dou = await get('type=hanzi&word=%E8%B1%86');
    assert.equal(dou.status, 200);
    assert.equal(dou.data.ok, true);
    assert.equal(dou.data.phonetic, 'dòu');
    assert.equal(dou.data.meaning, '豆子，也指豆类植物。');
    assert.equal(dou.data.example, '小豆子圆圆的，真可爱。');
    assert.equal(dou.data.source, 'pinyin-pro');
    assert.equal(dou.data.meaningSource, 'xinhua-dict');
    assert.equal(dou.data.exampleSource, 'local-lexicon');

    const orange = await get('type=english&word=orange');
    assert.equal(orange.data.ok, true);
    assert.equal(orange.data.phonetic, '/ˈɒrɪndʒ/');
    assert.match(orange.data.meaning, /橙子/);
    assert.equal(orange.data.example, 'I eat an orange.');
    assert.equal(orange.data.exampleTranslation, '我吃一个橙子。');
    assert.equal(orange.data.source, 'local-ipa');
    assert.equal(orange.data.meaningSource, 'local-lexicon');
    assert.equal(calls.length, 0, '本地词表不外发');

    const grape = await get('type=hanzi&word=%E8%91%A1%E8%90%84');
    assert.equal(grape.data.ok, true);
    assert.equal(grape.data.phonetic, 'pú táo');
    assert.equal(grape.data.meaning, '葡萄');
    assert.equal(grape.data.example, '一颗葡萄。');
    assert.equal(grape.data.meaningSource, 'youdao');
    assert.equal(grape.data.sources.pronunciation ?? grape.data.sources.phonetic, 'pinyin-pro');
    assert.ok(calls.length >= 1);

    const unknown = await get('type=hanzi&word=%E7%8C%95%E7%8C%B4%E6%A1%83');
    assert.equal(unknown.status, 200);
    assert.equal(unknown.data.ok, true, '拼音成功仍保持旧 ok:true 兼容');
    assert.equal(unknown.data.phonetic, 'mí hóu táo');
    assert.equal(unknown.data.lexiconOk, false);
    assert.equal(unknown.data.meaning, '');
    assert.match(unknown.data.lexiconError, /手动/);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
