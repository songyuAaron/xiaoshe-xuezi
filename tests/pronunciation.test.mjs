import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';
import {
  createPronunciationService,
  hanziPronunciation,
  fillMissingPronunciations,
  LOCAL_IPA,
  LookupError,
} from '../server/pronounce.mjs';
import { createSeed } from '../server/seed.mjs';

test('汉字自动拼音：声调、词组语境、多音字 长 cháng / 长大 zhǎng dà、非法输入提示', () => {
  assert.equal(hanziPronunciation('豆').phonetic, 'dòu');
  assert.equal(hanziPronunciation('小').phonetic, 'xiǎo');
  assert.equal(hanziPronunciation('勺').phonetic, 'sháo');
  assert.equal(hanziPronunciation('长').phonetic, 'cháng');
  assert.equal(hanziPronunciation('长大').phonetic, 'zhǎng dà');
  assert.equal(hanziPronunciation('长度').phonetic, 'cháng dù');
  assert.equal(hanziPronunciation('老师').phonetic, 'lǎo shī');
  assert.equal(hanziPronunciation('豆').source, 'pinyin-pro');
  assert.throws(() => hanziPronunciation('hello'), (error) => error instanceof LookupError && error.status === 400);
  assert.throws(() => hanziPronunciation(''), (error) => error instanceof LookupError && error.status === 400);
});

test('英文本地 IPA 词典：apple / book / banana / orange 等已有 21 词都有音标来源', () => {
  assert.equal(LOCAL_IPA.apple, '/ˈæpəl/');
  assert.equal(LOCAL_IPA.book, '/bʊk/');
  assert.equal(LOCAL_IPA.banana, '/bəˈnɑːnə/');
  assert.equal(LOCAL_IPA.orange, '/ˈɒrɪndʒ/');
  assert.ok(Object.keys(LOCAL_IPA).length >= 22);
  const seed = createSeed(Date.parse('2026-12-22T04:00:00Z'));
  for (const item of seed.knowledge.filter((entry) => entry.type === 'english')) {
    assert.ok(item.phonetic && item.phonetic.startsWith('/'), `${item.word} 音标`);
    assert.equal(item.phonetic, LOCAL_IPA[item.word], `${item.word} 与本地 IPA 一致`);
  }
});

test('未知英文：外发只带单词、成功写磁盘缓存，第二次/重启后直接命中不再请求', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-ipa-'));
  const cacheFile = path.join(tempDir, 'ipa-cache.json');
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      async json() {
        return [{ word: 'zebra', phonetic: '/ˈziːbrə/', phonetics: [] }];
      },
    };
  };
  try {
    const service = createPronunciationService({ cacheFile, fetch: fetcher, now: () => 1234567890 });
    const first = await service.lookup('english', 'zebra');
    assert.deepEqual(
      { ok: first.ok, phonetic: first.phonetic, source: first.source, type: first.type },
      { ok: true, phonetic: '/ˈziːbrə/', source: 'dictionaryapi', type: 'english' },
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.dictionaryapi.dev/api/v2/entries/en/zebra');
    assert.equal(new URL(calls[0].url).search, '', '外发请求只有单词，没有其它参数');
    assert.equal(calls[0].init.method, 'GET');
    assert.ok(fs.readFileSync(cacheFile, 'utf8').includes('/ˈziːbrə/'));

    const second = await service.lookup('english', 'ZEBRA ');
    assert.equal(second.source, 'cache');
    assert.equal(second.phonetic, '/ˈziːbrə/');
    assert.equal(calls.length, 1, '缓存命中不再外发');

    const restarted = createPronunciationService({
      cacheFile,
      fetch: async () => {
        throw new Error('不应请求网络');
      },
    });
    const fromDisk = await restarted.lookup('english', 'zebra');
    assert.equal(fromDisk.ok, true);
    assert.equal(fromDisk.source, 'cache');
    assert.equal(fromDisk.phonetic, '/ˈziːbrə/');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('英文查询失败：网络/404/无结果均友好返回 ok:false，不编造音标、不抛错', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-ipa-fail-'));
  const cacheFile = path.join(tempDir, 'ipa-cache.json');
  try {
    const offline = createPronunciationService({
      cacheFile,
      fetch: async () => { throw new Error('offline'); },
    });
    const failed = await offline.lookup('english', 'zzzunknown');
    assert.equal(failed.ok, false);
    assert.equal(failed.phonetic, '');
    assert.match(failed.error, /音标|手动/);

    const missing = createPronunciationService({
      cacheFile,
      fetch: async () => ({ ok: false, status: 404, async json() { return {}; } }),
    });
    const notFound = await missing.lookup('english', 'qqqunknown');
    assert.equal(notFound.ok, false);
    assert.equal(notFound.phonetic, '');
    assert.match(notFound.error, /没有查到|手动/);

    await assert.rejects(() => offline.lookup('english', '豆'), (error) => error instanceof LookupError && error.status === 400);
    await assert.rejects(() => offline.lookup('spanish', 'apple'), (error) => error instanceof LookupError && error.status === 400);
    assert.equal(fs.existsSync(cacheFile), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('旧词库补全：空拼音/音标自动填，老师手动值不覆盖，banana 旧默认拼法校正', () => {
  const db = {
    knowledge: [
      { id: 'x1', type: 'hanzi', word: '长', phonetic: '' },
      { id: 'x2', type: 'hanzi', word: '老师', phonetic: 'lǎo shī（手写）' },
      { id: 'x3', type: 'english', word: 'orange', phonetic: '' },
      { id: 'x4', type: 'english', word: 'book', phonetic: '/bʊk/（老师手写）' },
      { id: 'x5', type: 'english', word: 'banana', phonetic: '/bəˈnænə/' },
    ],
  };
  assert.equal(fillMissingPronunciations(db), true);
  assert.equal(db.knowledge[0].phonetic, 'cháng');
  assert.equal(db.knowledge[1].phonetic, 'lǎo shī（手写）');
  assert.equal(db.knowledge[2].phonetic, '/ˈɒrɪndʒ/');
  assert.equal(db.knowledge[3].phonetic, '/bʊk/（老师手写）');
  assert.equal(db.knowledge[4].phonetic, '/bəˈnɑːnə/');
  assert.equal(fillMissingPronunciations(db), false);
});

test('GET /api/lookup：汉字走 pinyin-pro、英文走本地/外部缓存路径，非法参数 400', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-lookup-api-'));
  const dataFile = path.join(tempDir, 'db.json');
  const lookupFetch = async (url) => {
    assert.match(url, /\/api\/v2\/entries\/en\/zebra$/);
    return {
      ok: true,
      status: 200,
      async json() {
        return [{ word: 'zebra', phonetic: '/ˈziːbrə/', phonetics: [] }];
      },
    };
  };
  const app = createApp({
    dataFile,
    distDir: path.join(tempDir, 'dist'),
    now: () => Date.parse('2026-12-22T04:00:00Z'),
    lookupFetch,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const get = async (query) => {
    const response = await fetch(`${base}/api/lookup?${query}`);
    const data = await response.json();
    return { status: response.status, data };
  };
  try {
    const zh = await get('type=hanzi&word=%E9%95%BF%E5%A4%A7');
    assert.equal(zh.status, 200);
    assert.equal(zh.data.ok, true);
    assert.equal(zh.data.phonetic, 'zhǎng dà');
    assert.equal(zh.data.source, 'pinyin-pro');

    const en = await get('type=english&word=orange');
    assert.equal(en.status, 200);
    assert.equal(en.data.phonetic, '/ˈɒrɪndʒ/');
    assert.equal(en.data.source, 'local-ipa');

    const remote = await get('type=english&word=zebra');
    assert.equal(remote.status, 200);
    assert.equal(remote.data.ok, true);
    assert.equal(remote.data.phonetic, '/ˈziːbrə/');
    assert.equal(remote.data.source, 'dictionaryapi');
    const cached = await get('type=english&word=zebra');
    assert.equal(cached.data.source, 'cache');

    const invalid = await get('type=english&word=hello%20world');
    assert.equal(invalid.status, 400);
    assert.equal(invalid.data.ok, false);
    assert.ok(invalid.data.error);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
