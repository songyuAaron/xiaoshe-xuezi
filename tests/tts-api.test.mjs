import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';
import { mp3DurationMs, parseVoiceList, selectVoiceName, wavDurationMs } from '../server/tts.mjs';
import { buildPrewarmTasks } from '../server/prewarm.mjs';

const HAS_SAY = fs.existsSync('/usr/bin/say') && fs.existsSync('/usr/bin/afconvert');
let tempDir;
let app;
let base;
let edgeCalls = [];

function wavStats(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WAVE');
  let offset = 12;
  let byteRate = 0;
  let dataStart = 0;
  let dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && size >= 16) byteRate = buffer.readUInt32LE(body + 8);
    if (id === 'data') {
      dataStart = body;
      dataSize = Math.min(size, buffer.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  let sum = 0;
  let count = 0;
  for (let index = dataStart; index + 1 < dataStart + dataSize; index += 2) {
    const sample = buffer.readInt16LE(index) / 32768;
    sum += sample * sample;
    count += 1;
  }
  return { byteRate, dataSize, durationMs: Math.round((dataSize / byteRate) * 1000), rms: Math.sqrt(sum / Math.max(1, count)) };
}

function assertMp3(buffer) {
  assert.ok(buffer.length > 200);
  assert.equal(buffer[0], 0xff);
  assert.equal(buffer[1] & 0xe0, 0xe0);
  assert.ok(mp3DurationMs(buffer) > 0);
}

function fakeMp3() {
  const frame = Buffer.alloc(144);
  frame.writeUInt32BE(0xfff364c4, 0);
  return Buffer.concat(Array.from({ length: 50 }, () => frame));
}

/** 所有 tts-api 单测都用它：记录真实 argv 数组，写回可解析的假 MP3，不触网。 */
function makeRecordingEdgeRunner(recorded) {
  return async (command, args) => {
    assert.ok(Array.isArray(args), 'edge 参数必须是数组 argv');
    assert.ok(args.every((arg) => typeof arg === 'string'));
    assert.match(path.basename(command), /python/i);
    const media = args.find((arg) => arg.startsWith('--write-media='));
    assert.ok(media, '缺少 --write-media');
    recorded.push({ command, args: [...args] });
    // 给并发请求一个会合窗口：否则再快的本地 stub 会让第二个 fetch 永远错过 inflight。
    await new Promise((resolve) => setTimeout(resolve, 15));
    fs.writeFileSync(media.slice('--write-media='.length), fakeMp3());
    return { stdout: '', stderr: '' };
  };
}

/** 本地 mock `python -m edge_tts`: 用真实 spawn 验证 argv/shell 安全，但完全不联网。 */
function makeMockEdgeVendor(rootDir, argvFile) {
  const vendorDir = path.join(rootDir, 'mock-edge-tts');
  const packageDir = path.join(vendorDir, 'edge_tts');
  fs.mkdirSync(packageDir, { recursive: true });
  fs.writeFileSync(path.join(packageDir, '__init__.py'), '');
  const program = [
    'import json, sys',
    'args = sys.argv[1:]',
    'media = next((arg.split("=", 1)[1] for arg in args if arg.startswith("--write-media=")), None)',
    'if media is None: raise SystemExit(2)',
    `with open(${JSON.stringify(argvFile)}, "w", encoding="utf-8") as handle: json.dump({"executable": sys.executable, "argv": args}, handle, ensure_ascii=False)`,
    'frame = bytes.fromhex("fff364c4" + "00" * 140)',
    'with open(media, "wb") as handle: handle.write(frame * 50)',
  ].join('\n');
  fs.writeFileSync(path.join(packageDir, '__main__.py'), `${program}\n`);
  return vendorDir;
}

async function requestAt(origin, route, options) {
  const response = await fetch(`${origin}${route}`, options);
  const type = response.headers.get('content-type') ?? '';
  const body = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, buffer: body, type };
}

async function request(route, options) {
  return requestAt(base, route, options);
}

async function getJson(route) {
  const response = await fetch(`${base}${route}`);
  return { status: response.status, data: await response.json() };
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-tts-'));
  const dataFile = path.join(tempDir, 'db.json');
  edgeCalls = [];
  app = createApp({ dataFile, distDir: path.join(tempDir, 'dist'), now: () => Date.parse('2026-12-22T04:00:00Z'), edgeRunCommand: makeRecordingEdgeRunner(edgeCalls) });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => app.server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('TTS health：edge-tts 为主引擎，给出 edge/say voices、选中 voice、缓存数与引擎链', async () => {
  const health = await getJson('/api/tts/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.available, true);
  assert.equal(health.data.engine, 'edge-tts');
  assert.equal(health.data.primaryEngine, 'edge-tts');
  assert.equal(health.data.edgeAvailable, true);
  assert.deepEqual(health.data.edgeSelectedVoices, {
    'zh-CN': 'zh-CN-XiaoxiaoNeural',
    'en-US': 'en-US-JennyNeural',
  });
  assert.deepEqual(health.data.edgeGuideVoices, { 'zh-CN': 'zh-CN-XiaoyiNeural', 'en-US': 'en-US-AnaNeural' });
  assert.equal(health.data.edgeKindProfiles['zh-CN'].word.voice, 'zh-CN-XiaoxiaoNeural');
  assert.equal(health.data.edgeKindProfiles['zh-CN'].listen.voice, 'zh-CN-XiaoxiaoNeural');
  assert.equal(health.data.edgeKindProfiles['zh-CN'].word.rate, '-29%');
  assert.equal(health.data.edgeKindProfiles['zh-CN'].word.pitch, '+0Hz');
  assert.equal(health.data.edgeKindProfiles['en-US'].word.voice, 'en-US-JennyNeural');
  assert.equal(health.data.edgeKindProfiles['en-US'].example.rate, '-15%');
  assert.equal(health.data.edgeKindProfiles['zh-CN'].guide.voice, 'zh-CN-XiaoyiNeural');
  assert.equal(health.data.edgeKindProfiles['zh-CN'].guide.pitch, '+8Hz');
  assert.equal(health.data.defaultRate, 0.78);
  assert.equal(health.data.pronunciation.hanziCount, 33);
  assert.equal(health.data.pronunciation.englishCount, 21);
  assert.ok(health.data.pronunciation.overrides.some((entry) => entry.word === '长' && entry.ttsText === '常'));
  assert.ok(health.data.pronunciation.overrides.some((entry) => entry.word === '分' && entry.ttsText === '芬'));
  assert.ok(health.data.edgeVoices['zh-CN'].includes('zh-CN-XiaoyiNeural'));
  assert.ok(health.data.edgeVoices['zh-CN'].includes('zh-CN-XiaoxiaoNeural'));
  assert.ok(health.data.edgeVoices['en-US'].includes('en-US-AnaNeural'));
  assert.ok(health.data.voices['zh-CN'].includes('zh-CN-XiaoyiNeural'));
  assert.ok(health.data.voices['en-US'].includes('en-US-AnaNeural'));
  assert.deepEqual(health.data.engineChain, ['edge-tts', 'say', 'speechSynthesis']);
  assert.equal(health.data.cacheCount, 0);
  assert.deepEqual(health.data.cacheComposition, { edge: 0, say: 0, total: 0 });
  assert.equal(health.data.cacheVersion, 'tts-cache-v3-clear-voice-slow-2026-12-25');
  assert.equal(health.data.edgeTtsVersion, '7.4.2');
  assert.ok(Array.isArray(health.data.recentErrors));
  assert.equal(health.data.lastError, null);
  assert.equal(health.data.sayAvailable, HAS_SAY);
  assert.equal(health.data.afconvertAvailable, HAS_SAY);
});

test('edge-tts 中文与英文各生成音频（本地 edgeRunCommand stub，不联网）：audio/mpeg、x-tts-engine/voice/kind/rate/pitch、duration>0', { skip: !HAS_SAY }, async () => {
  edgeCalls.length = 0;
  const query = new URLSearchParams({ text: '小蛇学字，听一听。', lang: 'zh-CN', rate: '0.96', kind: 'guide' });
  const first = await request(`/api/tts?${query}`);
  assert.equal(first.status, 200);
  assert.match(first.type, /^audio\/mpeg/);
  assert.equal(first.headers.get('x-tts-engine'), 'edge-tts');
  assert.equal(first.headers.get('x-tts-cache'), 'MISS');
  assert.equal(decodeURIComponent(first.headers.get('x-tts-voice')), 'zh-CN-XiaoyiNeural');
  assert.equal(first.headers.get('x-tts-kind'), 'guide');
  assert.equal(first.headers.get('x-tts-rate'), '-6%');
  assert.equal(first.headers.get('x-tts-pitch'), '+8Hz');
  assert.equal(first.headers.get('content-length'), String(first.buffer.length));
  assertMp3(first.buffer);
  const zhDuration = Number(first.headers.get('x-tts-duration-ms'));
  assert.ok(zhDuration > 0);
  assert.equal(zhDuration, mp3DurationMs(first.buffer));

  const second = await request(`/api/tts?${query}`);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-tts-cache'), 'HIT');
  assert.equal(second.headers.get('x-tts-engine'), 'edge-tts');
  assert.deepEqual(second.buffer, first.buffer);

  const range = await request(`/api/tts?${query}`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), `bytes 0-99/${first.buffer.length}`);
  assert.equal(range.buffer.length, 100);
  assert.deepEqual(range.buffer, first.buffer.subarray(0, 100));

  const en = await request(`/api/tts?${new URLSearchParams({ text: 'I eat a red apple.', lang: 'en-US', rate: '0.82', kind: 'example' })}`);
  assert.equal(en.status, 200);
  assert.match(en.type, /^audio\/mpeg/);
  assert.equal(en.headers.get('x-tts-engine'), 'edge-tts');
  assert.equal(decodeURIComponent(en.headers.get('x-tts-voice')), 'en-US-JennyNeural');
  assert.equal(en.headers.get('x-tts-rate'), '-14%');
  assert.equal(en.headers.get('x-tts-pitch'), '+0Hz');
  assert.ok(mp3DurationMs(en.buffer) > 0);

  const word = await request(`/api/tts?${new URLSearchParams({ text: '豆', lang: 'zh-CN', rate: '0.82', kind: 'word' })}`);
  assert.equal(word.status, 200);
  assert.equal(decodeURIComponent(word.headers.get('x-tts-voice')), 'zh-CN-XiaoxiaoNeural');
  assert.equal(word.headers.get('x-tts-rate'), '-28%');
  assert.equal(word.headers.get('x-tts-pitch'), '+0Hz');
  assert.equal(decodeURIComponent(word.headers.get('x-tts-spoken-text')), '豆');
  assert.equal(word.headers.get('x-tts-pronunciation-source'), 'word');
  assertMp3(word.buffer);

  const long = await request(`/api/tts?${new URLSearchParams({ text: '长', lang: 'zh-CN', rate: '0.78', kind: 'word' })}`);
  assert.equal(long.status, 200);
  assert.equal(decodeURIComponent(long.headers.get('x-tts-spoken-text')), '常', '长→常 override：只改 TTS 文本');
  assert.equal(long.headers.get('x-tts-pronunciation-source'), 'override');
  assert.equal(long.headers.get('x-tts-rate'), '-29%');
  assert.equal(long.headers.get('x-tts-pitch'), '+0Hz');
  assert.equal(decodeURIComponent(long.headers.get('x-tts-voice')), 'zh-CN-XiaoxiaoNeural');

  const health = (await getJson('/api/tts/health')).data;
  const wavCount = fs.readdirSync(app.tts.cacheDir).filter((name) => name.endsWith('.wav')).length;
  assert.equal(health.cacheCount, fs.readdirSync(app.tts.cacheDir).filter((name) => /\.(wav|mp3)$/.test(name)).length);
  assert.equal(health.cacheComposition.edge, health.cacheCount - wavCount);
  assert.equal(health.cacheComposition.say, wavCount);
  assert.equal(health.cacheComposition.say, 0, '正常 edge 状态不产生 say 条目');
  assert.ok(health.cacheCount >= 3);
  assert.equal(health.lastError, null);
  assert.equal(edgeCalls.length, 4, 'guide/en/豆/长 各一次；重复和 Range 请求走缓存不再调 edge');
  assert.deepEqual(edgeCalls.map(({ args }) => args.find((arg) => arg.startsWith('--text='))), ['--text=小蛇学字，听一听。', '--text=I eat a red apple.', '--text=豆', '--text=常']);
  assert.ok(edgeCalls.every(({ args }) => args.includes('--no-progress') && args.some((arg) => arg.startsWith('--write-media='))));
});

test('并发去重（本地 edgeRunCommand stub，不联网）：同一条新文本的三个并发请求共享一次 edge-tts 生成，全部拿到同一份 MP3', { skip: !HAS_SAY }, async () => {
  edgeCalls.length = 0;
  const query = new URLSearchParams({ text: '并排听三遍，一样好听。', lang: 'zh-CN', rate: '0.82', kind: 'word' });
  const beforeStats = { ...app.tts.metrics };
  const responses = await Promise.all([1, 2, 3].map(() => request(`/api/tts?${query}`)));
  assert.ok(responses.every((response) => response.status === 200));
  assert.ok(responses.every((response) => response.headers.get('x-tts-engine') === 'edge-tts'));
  assert.ok(responses.every((response) => response.buffer.equals(responses[0].buffer)));
  assert.equal(app.tts.metrics.generations - beforeStats.generations, 1, '只生成一次');
  assert.equal(app.tts.metrics.edgeGenerations - beforeStats.edgeGenerations, 1);
  assert.equal(edgeCalls.length, 1, '只有一次真正的 edge argv 调用');
  assert.ok(edgeCalls[0].args.includes('--text=并排听三遍，一样好听。'));
  assert.ok(app.tts.metrics.joined - beforeStats.joined >= 2, '另两个请求加入同一个 inflight');
  assert.ok(fs.readdirSync(app.tts.cacheDir).every((name) => !name.startsWith('.tmp-')), '临时文件已清理');
});

test('参数校验：空文本/超长/未知语言/非法 rate/未知 kind 返回 400 中文 JSON', async () => {
  const cases = [
    'text=&lang=zh-CN',
    `text=${encodeURIComponent('豆'.repeat(201))}&lang=zh-CN`,
    `text=${encodeURIComponent('豆')}&lang=fr-FR`,
    `text=${encodeURIComponent('豆')}&lang=zh-CN&rate=9`,
    `text=${encodeURIComponent('豆')}&lang=zh-CN&kind=unknown`,
  ];
  for (const query of cases) {
    const response = await getJson(`/api/tts?${query}`);
    assert.equal(response.status, 400, query);
    assert.match(response.data.error, /文字|语言|语速|朗读类型/);
  }
});

test('spawn 安全（本地 mock edge_tts，真实 spawn，不联网）：文本是数组 argv，shell 元字符不创建 marker，仍返回 MP3', { skip: !fs.existsSync('/usr/bin/python3') }, async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-tts-spawn-safe-'));
  // /tmp 短名 + pid：整段危险文本必须保持在 TTS maxTextLength(200) 以内。
  const marker = `/tmp/xiaoshe-tts-pwn-${process.pid}-a`;
  const marker2 = `/tmp/xiaoshe-tts-pwn-${process.pid}-b`;
  const argvFile = path.join(temp, 'edge-argv.json');
  fs.rmSync(marker, { force: true });
  fs.rmSync(marker2, { force: true });
  const vendorDir = makeMockEdgeVendor(temp, argvFile);
  const text = `--version; touch ${marker}; $(touch ${marker2})`;
  const localApp = createApp({
    dataFile: path.join(temp, 'db.json'),
    distDir: path.join(temp, 'dist'),
    now: () => Date.parse('2026-12-22T04:00:00Z'),
    sayPath: path.join(temp, 'no-such-say'),
    pythonPath: '/usr/bin/python3',
    edgeVendorDir: vendorDir,
  });
  await new Promise((resolve) => localApp.server.listen(0, '127.0.0.1', resolve));
  const localBase = `http://127.0.0.1:${localApp.server.address().port}`;
  try {
    const response = await requestAt(localBase, `/api/tts?${new URLSearchParams({ text, lang: 'zh-CN', rate: '0.82', kind: 'word' })}`);
    assert.equal(response.status, 200);
    assert.match(response.type, /^audio\/mpeg/);
    assert.equal(response.headers.get('x-tts-engine'), 'edge-tts');
    assert.equal(response.headers.get('x-tts-cache'), 'MISS');
    assertMp3(response.buffer);
    // 本地 mock 是真实 `python3 -m edge_tts`：把实际收到的 argv 写出来。
    const recorded = JSON.parse(fs.readFileSync(argvFile, 'utf8'));
    assert.match(path.basename(recorded.executable), /^python/i, '确实由 python 执行');
    assert.ok(Array.isArray(recorded.argv));
    assert.equal(recorded.argv.filter((arg) => arg.startsWith('--text=')).length, 1, '整段危险文本只占一个 argv 元素');
    assert.equal(recorded.argv.includes(`--text=${text}`), true, '文本原样进入数组 argv，不经 shell 拼接');
    assert.ok(recorded.argv.includes('--no-progress'));
    assert.ok(recorded.argv.some((arg) => arg.startsWith('--write-media=')));
    assert.equal(fs.existsSync(marker), false, 'marker 不应被 shell 创建');
    assert.equal(fs.existsSync(marker2), false, 'marker2 不应被 $(...) 创建');
    assert.equal(localApp.tts.metrics.edgeGenerations, 1);
    assert.equal(localApp.tts.metrics.sayGenerations, 0);
  } finally {
    await new Promise((resolve) => localApp.server.close(resolve));
    fs.rmSync(marker, { force: true });
    fs.rmSync(marker2, { force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('没有 edge 且没有 say 的环境：health available=false / engine none；/api/tts 返回 503 友好 JSON', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-tts-none-'));
  const localApp = createApp({
    dataFile: path.join(temp, 'db.json'),
    distDir: path.join(temp, 'dist'),
    now: () => Date.parse('2026-12-22T04:00:00Z'),
    sayPath: path.join(temp, 'no-such-say'),
    edgeEnabled: false,
  });
  await new Promise((resolve) => localApp.server.listen(0, '127.0.0.1', resolve));
  const localBase = `http://127.0.0.1:${localApp.server.address().port}`;
  try {
    const health = await (await fetch(`${localBase}/api/tts/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.available, false);
    assert.equal(health.engine, 'none');
    assert.equal(health.edgeAvailable, false);
    assert.equal(health.sayAvailable, false);
    const failed = await fetch(`${localBase}/api/tts?text=${encodeURIComponent('豆')}&lang=zh-CN`);
    assert.equal(failed.status, 503);
    assert.match((await failed.json()).error, /语音/);
  } finally {
    await new Promise((resolve) => localApp.server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('edge 失败回退 say：真实 /api/tts 返回 audio/wav、x-tts-engine: say，health 记录最近错误', { skip: !HAS_SAY }, async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-tts-fallback-'));
  const localApp = createApp({
    dataFile: path.join(temp, 'db.json'),
    distDir: path.join(temp, 'dist'),
    now: () => Date.parse('2026-12-22T04:00:00Z'),
    edgeRunCommand: async () => {
      throw new Error('fake edge network down');
    },
  });
  await new Promise((resolve) => localApp.server.listen(0, '127.0.0.1', resolve));
  const localBase = `http://127.0.0.1:${localApp.server.address().port}`;
  try {
    const response = await fetch(`${localBase}/api/tts?${new URLSearchParams({ text: '离线备用小蛇', lang: 'zh-CN', rate: '0.82', kind: 'word' })}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^audio\/wav/);
    assert.equal(response.headers.get('x-tts-engine'), 'say');
    assert.equal(decodeURIComponent(response.headers.get('x-tts-voice')), 'Tingting');
    const buffer = Buffer.from(await response.arrayBuffer());
    const stats = wavStats(buffer);
    assert.ok(stats.byteRate > 0 && stats.durationMs > 0);
    assert.ok(stats.rms > 0.005, 'say WAV 非静音');
    assert.equal(wavDurationMs(buffer), stats.durationMs);
    const health = await (await fetch(`${localBase}/api/tts/health`)).json();
    assert.equal(health.engine, 'edge-tts', '主引擎仍配置为 edge（只是本次失败回退）');
    assert.ok(health.recentErrors.some((entry) => entry.engine === 'edge-tts' && entry.message.includes('fake edge')));
    assert.equal(health.lastError.engine, 'edge-tts');
    assert.equal(localApp.tts.metrics.edgeFallbacks, 1);
    assert.equal(localApp.tts.metrics.sayGenerations, 1);
  } finally {
    await new Promise((resolve) => localApp.server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('全量预热集成断言：edge 可用时 51 词 + 51 例句 + 14 引导 116 条全部 edge-tts；学习 Xiaoxiao/Jenny，引导 Xiaoyi/Ana，无 say 缓存', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-tts-all-edge-'));
  let fakeEdgeCalls = 0;
  const localApp = createApp({
    dataFile: path.join(temp, 'db.json'),
    distDir: path.join(temp, 'dist'),
    now: () => Date.parse('2026-12-22T04:00:00Z'),
    edgeRunCommand: async (command, args) => {
      fakeEdgeCalls += 1;
      const media = args.find((arg) => arg.startsWith('--write-media='));
      assert.ok(media);
      const frame = Buffer.alloc(144);
      frame.writeUInt32BE(0xfff364c4, 0);
      fs.writeFileSync(media.slice('--write-media='.length), Buffer.concat(Array.from({ length: 50 }, () => frame)));
      return { stdout: '', stderr: '' };
    },
  });
  await new Promise((resolve) => localApp.server.listen(0, '127.0.0.1', resolve));
  const localBase = `http://127.0.0.1:${localApp.server.address().port}`;
  try {
    const tasks = buildPrewarmTasks(localApp.store.read().knowledge);
    assert.equal(tasks.length, 116);
    const voicesSeen = new Set();
    let edgeResponses = 0;
    for (const task of tasks) {
      const query = new URLSearchParams({
        text: task.text,
        lang: task.lang,
        rate: String(task.rate),
        kind: task.kind,
      });
      const response = await fetch(`${localBase}/api/tts?${query}`);
      assert.equal(response.status, 200, `${task.kind} ${task.lang} ${task.text}`);
      assert.match(response.headers.get('content-type'), /^audio\/mpeg/);
      assert.equal(response.headers.get('x-tts-engine'), 'edge-tts', `${task.text}`);
      const voice = response.headers.get('x-tts-voice');
      const guide = task.kind === 'guide';
      const expectedVoice = guide
        ? (task.lang === 'zh-CN' ? 'zh-CN-XiaoyiNeural' : 'en-US-AnaNeural')
        : (task.lang === 'zh-CN' ? 'zh-CN-XiaoxiaoNeural' : 'en-US-JennyNeural');
      assert.equal(voice, expectedVoice);
      if (task.kind === 'word' && task.text === '长') {
        assert.equal(decodeURIComponent(response.headers.get('x-tts-spoken-text') ?? ''), '常');
        assert.equal(response.headers.get('x-tts-pronunciation-source'), 'override');
      }
      assert.equal(response.headers.get('x-tts-kind'), task.kind);
      voicesSeen.add(voice);
      await response.arrayBuffer();
      edgeResponses += 1;
    }
    assert.equal(edgeResponses, 116);
    assert.deepEqual([...voicesSeen].sort(), ['en-US-JennyNeural', 'zh-CN-XiaoxiaoNeural', 'zh-CN-XiaoyiNeural']);
    assert.equal(fakeEdgeCalls, 116, '全部由 edge-tts 生成（无 say 回退）');
    const health = await (await fetch(`${localBase}/api/tts/health`)).json();
    assert.equal(health.engine, 'edge-tts');
    assert.equal(health.edgeAvailable, true);
    assert.equal(health.cacheComposition.edge, 116);
    assert.equal(health.cacheComposition.say, 0);
    assert.equal(health.cacheCount, 116);
    assert.equal(health.recentErrors.length, 0);
    assert.equal(health.lastError, null);
    assert.equal(localApp.tts.metrics.edgeGenerations, 116);
    assert.equal(localApp.tts.metrics.sayGenerations, 0);
  } finally {
    await new Promise((resolve) => localApp.server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('voice 列表解析与选择：macOS 兜底仍优先 Tingting / Samantha，找不到就 null（用系统默认）', () => {
  const voices = parseVoiceList(
    'Eddy (中文（中国大陆）)        zh_CN    # 示例\nTingting            zh_CN    # 示例\nSamantha            en_US    # 示例\nBad News            en_US    # 示例\n',
  );
  assert.deepEqual(voices[1], { name: 'Tingting', locale: 'zh_CN' });
  assert.equal(selectVoiceName(voices, 'zh-CN'), 'Tingting');
  assert.equal(selectVoiceName(voices, 'en-US'), 'Samantha');
  assert.equal(selectVoiceName([{ name: 'Bad News', locale: 'en_US' }], 'en-US'), 'Bad News');
  assert.equal(selectVoiceName([], 'en-US'), null);
});
