import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createTtsService,
  edgeProsody,
  mp3DurationMs,
  TtsError,
  wavDurationMs,
} from '../server/tts.mjs';
import { buildPrewarmTasks, PREWARM_GUIDE_TEXTS } from '../server/prewarm.mjs';
import { createSeed } from '../server/seed.mjs';

/** 50 帧 MPEG-2 Layer III 48kbps 24kHz：每帧 144B / 24ms → 共 1200ms。 */
function fakeMp3() {
  const frame = Buffer.alloc(144);
  frame.writeUInt32BE(0xfff364c4, 0);
  return Buffer.concat(Array.from({ length: 50 }, () => frame));
}

function fakeWav() {
  const dataSize = 22050; // 44.1k bytes/s → 500ms
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(22050, 24);
  buffer.writeUInt32LE(44100, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 44; index < buffer.length; index += 2) buffer.writeInt16LE(1200, index);
  return buffer;
}

function makeSayRunner(recorded, { failSay = false } = {}) {
  return async (command, args) => {
    recorded.push({ command, args });
    if (args.includes('-v') && args.includes('?')) {
      return {
        stdout: 'Tingting            zh_CN    # test\nSamantha            en_US    # test\n',
        stderr: '',
      };
    }
    if (command === '/usr/bin/say') {
      if (failSay) throw new TtsError(502, 'fake say failure');
      const out = args[args.indexOf('-o') + 1];
      fs.writeFileSync(out, 'AIFF');
      return { stdout: '', stderr: '' };
    }
    if (command === '/usr/bin/afconvert') {
      const out = args[args.length - 1];
      fs.writeFileSync(out, fakeWav());
      return { stdout: '', stderr: '' };
    }
    throw new Error(`unexpected command ${command}`);
  };
}

test('edge 参数：word/listen -28% 0Hz（默认 rate .78 时 -29%），example -14% 0Hz，guide -6% +8Hz', () => {
  assert.deepEqual(edgeProsody('word', 0.82), { rate: '-28%', pitch: '+0Hz' });
  assert.deepEqual(edgeProsody('listen', 0.82), { rate: '-28%', pitch: '+0Hz' });
  assert.deepEqual(edgeProsody('example', 0.82), { rate: '-14%', pitch: '+0Hz' });
  assert.deepEqual(edgeProsody('word', 0.78), { rate: '-29%', pitch: '+0Hz' });
  assert.deepEqual(edgeProsody('example', 0.78), { rate: '-15%', pitch: '+0Hz' });
  assert.deepEqual(edgeProsody('guide', 0.96), { rate: '-6%', pitch: '+8Hz' });
  const mp3 = fakeMp3();
  assert.ok(mp3DurationMs(mp3) > 0);
  assert.equal(wavDurationMs(fakeWav()), 500);
});

test('引擎选择：edge 可用时用 edge-tts，不生成 say 文件；第二次走缓存', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-engine-edge-'));
  const edgeCalls = [];
  const edgeRunner = async (command, args) => {
    edgeCalls.push({ command, args });
    const media = args.find((arg) => arg.startsWith('--write-media='));
    assert.ok(media);
    fs.writeFileSync(media.slice('--write-media='.length), fakeMp3());
    return { stdout: '', stderr: '' };
  };
  try {
    const service = createTtsService({
      cacheDir,
      sayPath: '/no/such/say',
      edgeRunCommand: edgeRunner,
    });
    assert.equal(service.edgeAvailable, true);
    const first = await service.synthesize({ text: '豆', lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(first.engine, 'edge-tts');
    assert.equal(first.mime, 'audio/mpeg');
    assert.equal(first.voice, 'zh-CN-XiaoxiaoNeural');
    assert.equal(first.durationMs, 1200);
    assert.equal(first.cacheHit, false);
    assert.equal(first.prosodyRate, '-28%');
    assert.equal(first.pitch, '+0Hz');
    assert.equal(first.ttsText, '豆');
    assert.equal(first.pronunciationSource, 'word');
    assert.equal(edgeCalls.length, 1);
    assert.equal(edgeCalls[0].command, '/usr/bin/python3');
    assert.equal(edgeCalls[0].args.includes('-m'), true);
    assert.equal(edgeCalls[0].args.includes('edge_tts'), true);
    assert.ok(edgeCalls[0].args.includes('--voice=zh-CN-XiaoxiaoNeural'));
    assert.ok(edgeCalls[0].args.includes('--rate=-28%'));
    assert.ok(edgeCalls[0].args.includes('--pitch=+0Hz'));
    assert.ok(edgeCalls[0].args.includes('--text=豆'));
    assert.ok(edgeCalls[0].args.includes('--no-progress'));

    const second = await service.synthesize({ text: '豆', lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(second.cacheHit, true);
    assert.equal(second.engine, 'edge-tts');
    assert.equal(edgeCalls.length, 1, '缓存命中不再调用 python');

    const en = await service.synthesize({ text: 'Hello', lang: 'en-US', rate: 0.82, kind: 'example' });
    assert.equal(en.engine, 'edge-tts');
    assert.equal(en.voice, 'en-US-JennyNeural');
    assert.ok(edgeCalls[1].args.includes('--rate=-14%'));
    assert.ok(edgeCalls[1].args.includes('--pitch=+0Hz'));
    assert.equal(service.metrics.edgeGenerations, 2);
    assert.equal(service.metrics.sayGenerations, 0);

    const guide = await service.synthesize({ text: '先听一听，再大声读出来', lang: 'zh-CN', rate: 0.96, kind: 'guide' });
    assert.equal(guide.voice, 'zh-CN-XiaoyiNeural', '可爱声线只留给引导句');
    assert.equal(guide.pitch, '+8Hz');
    assert.equal(guide.prosodyRate, '-6%');
    const pronounced = await service.synthesize({ text: '长', lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(pronounced.ttsText, '常');
    assert.equal(pronounced.pronunciationSource, 'override');
    assert.ok(edgeCalls[2].args.includes('--text=先听一听，再大声读出来'));
    assert.ok(edgeCalls[3].args.includes('--text=常'), '内部 override 才送去 TTS，不走显示字长');
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

test('引擎选择：edge 失败 → 自动用 say/afconvert 的 WAV，并记录最近错误', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-engine-fallback-'));
  const sayCalls = [];
  try {
    const service = createTtsService({
      cacheDir,
      runCommand: makeSayRunner(sayCalls),
      edgeRunCommand: async () => {
        throw new TtsError(502, 'fake edge network down');
      },
    });
    const result = await service.synthesize({ text: '小蛇', lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(result.engine, 'say');
    assert.equal(result.mime, 'audio/wav');
    assert.equal(result.voice, 'Tingting');
    assert.equal(result.durationMs, 500);
    assert.equal(result.cacheHit, false);
    assert.equal(service.metrics.edgeFailures, 1);
    assert.equal(service.metrics.edgeFallbacks, 1);
    assert.equal(service.metrics.sayGenerations, 1);
    assert.equal(service.recentErrors[0].engine, 'edge-tts');
    assert.match(service.recentErrors[0].message, /fake edge network down/);
    const sayGeneration = sayCalls.find((call) => call.command === '/usr/bin/say' && call.args.includes('-o'));
    assert.ok(sayGeneration.args.includes('Tingting'));
    assert.ok(sayCalls.some((call) => call.command === '/usr/bin/afconvert'));

    const second = await service.synthesize({ text: '小蛇', lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(second.engine, 'say');
    assert.equal(second.cacheHit, true);
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

test('引擎选择：edge 与 say 都失败 → 服务抛 503，留给前端 speechSynthesis 做最后回退', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-engine-bothfail-'));
  try {
    const service = createTtsService({
      cacheDir,
      runCommand: makeSayRunner([], { failSay: true }),
      edgeRunCommand: async () => {
        throw new TtsError(502, 'edge down');
      },
    });
    await assert.rejects(
      () => service.synthesize({ text: '都没空', lang: 'zh-CN', rate: 0.82, kind: 'word' }),
      (error) => error instanceof TtsError && error.status === 503,
    );
    assert.equal(service.metrics.edgeFailures, 1);
    assert.equal(service.metrics.sayFailures, 1);
    assert.equal(service.recentErrors.length, 2);
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

test('启动预热清单：51 词 + 51 例句 + 常见引导句（去重），语言/kind/rate 与前端一致且 ≤200 字', () => {
  const seed = createSeed(Date.parse('2026-12-22T04:00:00.000Z'));
  const tasks = buildPrewarmTasks(seed.knowledge);
  assert.equal(tasks.filter((task) => task.kind === 'word').length, 51);
  assert.equal(tasks.filter((task) => task.kind === 'example').length, 51);
  assert.equal(tasks.filter((task) => task.kind === 'guide').length, PREWARM_GUIDE_TEXTS.length);
  assert.ok(tasks.every((task) => Array.from(task.text).length <= 200));
  assert.ok(tasks.some((task) => task.text === '豆' && task.lang === 'zh-CN' && task.rate === 0.78));
  assert.ok(tasks.filter((task) => task.kind === 'word' || task.kind === 'example').every((task) => task.rate === 0.78));
  assert.ok(tasks.some((task) => task.text === 'I eat a red apple.' && task.lang === 'en-US' && task.kind === 'example'));
  assert.ok(tasks.some((task) => task.text === '先听一听，再大声读出来，读完点我读好啦' && task.kind === 'guide' && task.rate === 0.96));
  assert.equal(new Set(tasks.map((task) => `${task.lang}|${task.kind}|${task.text}`)).size, tasks.length);
});

test('缓存键隔离：旧 say 缓存不得挡住 edge 生成；首次升级清旧 WAV；换 voice/引擎会换键', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-cache-isolation-'));
  const text = '缓存隔离小蛇';
  const oldSayKey = createHash('sha256').update(`${text}|zh-CN|Tingting|0.82`).digest('hex');
  const legacyFile = path.join(cacheDir, `${oldSayKey}.wav`);
  const edgeCalls = [];
  const edgeRunner = async (command, args) => {
    edgeCalls.push(args);
    const media = args.find((arg) => arg.startsWith('--write-media='));
    fs.writeFileSync(media.slice('--write-media='.length), fakeMp3());
    return { stdout: '', stderr: '' };
  };
  try {
    fs.writeFileSync(legacyFile, fakeWav());
    const oldMp3 = path.join(cacheDir, 'old-v2-cache.mp3');
    fs.writeFileSync(oldMp3, fakeMp3());
    const service = createTtsService({ cacheDir, runCommand: makeSayRunner([]), edgeRunCommand: edgeRunner });
    assert.equal(fs.existsSync(legacyFile), false, 'v3 升级会清掉旧 say WAV 缓存');
    assert.equal(fs.existsSync(oldMp3), false, 'v3 升级也清掉旧 v2 mp3 缓存，预热会重新生成');
    // 即使旧 say 文件在初始化后又出现，edge 可用时也绝不能提前 HIT 它。
    fs.writeFileSync(legacyFile, fakeWav());
    const result = await service.synthesize({ text, lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(result.engine, 'edge-tts');
    assert.equal(result.cacheHit, false);
    assert.equal(result.voice, 'zh-CN-XiaoxiaoNeural');
    assert.equal(edgeCalls.length, 1);
    fs.rmSync(legacyFile, { force: true });

    const voiceChanged = createTtsService({
      cacheDir,
      runCommand: makeSayRunner([]),
      edgeRunCommand: edgeRunner,
      edgeVoices: { 'zh-CN': 'zh-CN-XiaoyiNeural', 'en-US': 'en-US-AnaNeural' },
    });
    const alt = await voiceChanged.synthesize({ text, lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(alt.engine, 'edge-tts');
    assert.equal(alt.voice, 'zh-CN-XiaoyiNeural');
    assert.equal(alt.cacheHit, false, 'voice 改变 → 换缓存键并重新生成');
    assert.equal(edgeCalls.length, 2);

    const sayService = createTtsService({
      cacheDir,
      runCommand: makeSayRunner([]),
      edgeEnabled: false,
    });
    const sayText = '缓存隔离小蛇说';
    const say = await sayService.synthesize({ text: sayText, lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(say.engine, 'say');
    assert.equal(say.cacheHit, false, '引擎切换 → say 新键不是 edge HIT');
    const backToEdge = await service.synthesize({ text: sayText, lang: 'zh-CN', rate: 0.82, kind: 'word' });
    assert.equal(backToEdge.engine, 'edge-tts', '已有 say 缓存也不挡 edge');
    assert.equal(backToEdge.cacheHit, false);
    const health = await sayService.getHealth();
    assert.equal(health.cacheComposition.edge, 3);
    assert.equal(health.cacheComposition.say, 1);
    assert.equal(health.cacheVersion, 'tts-cache-v3-clear-voice-slow-2026-12-25');
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});
