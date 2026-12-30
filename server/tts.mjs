/**
 * 服务端 TTS：
 *   1. edge-tts 神经语音（主引擎，项目内 server/vendor/edge-tts，联网）→ mp3；
 *   2. macOS say/afconvert（离线兜底）→ wav；
 *   3. 都失败时由前端回退 speechSynthesis（有 voices 才用）。
 * 所有子进程都用 spawn 参数数组，不经过 shell；文本始终是独立参数。
 */
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioTextFor, pronunciationAuditSummary } from './pronunciation.mjs';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export class TtsError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'TtsError';
    this.status = status;
  }
}

export const TTS_MAX_TEXT_LENGTH = 200;
export const TTS_DEFAULT_RATE = 0.78;
export const TTS_LANG = { 'zh-CN': 'zh_CN', 'en-US': 'en_US' };
export const TTS_KINDS = ['guide', 'word', 'example', 'listen', 'other'];
export const TTS_CACHE_VERSION = 'tts-cache-v3-clear-voice-slow-2026-12-25';
export const EDGE_TTS_VERSION = '7.4.2';
const ALLOWED_LANGS = new Set(Object.keys(TTS_LANG));
const ALLOWED_KINDS = new Set(TTS_KINDS);

export const EDGE_ENGINE = 'edge-tts';
export const SAY_ENGINE = 'say';
// 学习词/例句用清晰标准声线；可爱声线只留给引导句。
export const EDGE_DEFAULT_VOICES = {
  'zh-CN': 'zh-CN-XiaoxiaoNeural',
  'en-US': 'en-US-JennyNeural',
};
export const EDGE_GUIDE_VOICES = {
  'zh-CN': 'zh-CN-XiaoyiNeural',
  'en-US': 'en-US-AnaNeural',
};
export const EDGE_VOICE_CHOICES = {
  'zh-CN': ['zh-CN-XiaoyiNeural', 'zh-CN-XiaoxiaoNeural'],
  'en-US': ['en-US-AnaNeural', 'en-US-JennyNeural', 'en-US-AriaNeural'],
};

/**
 * v4.2 慢而准：word/listen -28%（前面 rate=0.78 时实际 -29%）、pitch 0Hz；
 * example -14% / 0Hz；引导句仍可爱 -6% / +8Hz。rate 是相对基准 request rate
 * （.82/.96）缩放，所以前端仍可按需传 rate。
 */
export const EDGE_STYLES = {
  word: { ratePercent: -28, pitchHz: 0, referenceRate: 0.82 },
  listen: { ratePercent: -28, pitchHz: 0, referenceRate: 0.82 },
  guide: { ratePercent: -6, pitchHz: 8, referenceRate: 0.96 },
  example: { ratePercent: -14, pitchHz: 0, referenceRate: 0.82 },
  other: { ratePercent: -12, pitchHz: 0, referenceRate: 0.92 },
};

export function edgeProsody(kind, rate) {
  const style = EDGE_STYLES[kind] ?? EDGE_STYLES.other;
  const safeRate = Number.isFinite(rate) ? Math.max(0.5, Math.min(1.5, rate)) : style.referenceRate;
  const scaled = style.ratePercent * (style.referenceRate / safeRate);
  const pct = Math.max(-30, Math.min(10, Math.round(scaled)));
  return {
    rate: `${pct >= 0 ? '+' : ''}${pct}%`,
    pitch: `${style.pitchHz >= 0 ? '+' : ''}${style.pitchHz}Hz`,
  };
}

const ZH_PREFERENCE = [
  'Tingting',
  'Flo (中文（中国大陆）)',
  'Flo',
  'Sandy (中文（中国大陆）)',
  'Sandy',
  'Shelley (中文（中国大陆）)',
  'Shelley',
  'Eddy (中文（中国大陆）)',
  'Eddy',
  'Grandma (中文（中国大陆）)',
  'Grandma',
];
const EN_PREFERENCE = [
  'Samantha',
  'Alex',
  'Ava',
  'Allison',
  'Susan',
  'Tom',
  'Kate',
  'Serena',
  'Jenny (英语（美国）)',
  'Flo (英语（美国）)',
  'Sandy (英语（美国）)',
];
const NOVELTY = /^(Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Jester|Organ|Superstar|Trinoids|Whisper|Zarvox|Albert|Fred|Junior|Kathy|Ralph|Good News|Deranged|Hysterical|Pipe Organ)$/i;

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** 解析 `say -v '?'` 的输出版本；导出让单测在无 say 的机器上也能验证。 */
export function parseVoiceList(stdout) {
  const voices = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const match = line.match(/^(.+?)\s{2,}([a-z]{2}_[A-Z]{2})\s+#/);
    if (!match) continue;
    voices.push({ name: match[1].trim(), locale: match[2] });
  }
  return voices;
}

export function selectVoiceName(voices, lang) {
  const locale = TTS_LANG[lang];
  if (!locale) return null;
  const same = voices.filter((voice) => voice.locale === locale);
  if (same.length === 0) return null;
  const preferences = lang === 'zh-CN' ? ZH_PREFERENCE : EN_PREFERENCE;
  for (const preferred of preferences) {
    const hit = same.find((voice) => voice.name === preferred);
    if (hit) return hit.name;
  }
  const nonNovelty = same.find((voice) => !NOVELTY.test(voice.name));
  return (nonNovelty ?? same[0]).name;
}

/** 读取 RIFF/WAVE 的 byteRate 与 data chunk 大小，返回时长毫秒。 */
export function wavDurationMs(buffer) {
  try {
    if (
      buffer.length < 44 ||
      buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WAVE'
    ) {
      return 0;
    }
    let offset = 12;
    let byteRate = 0;
    let dataSize = 0;
    while (offset + 8 <= buffer.length) {
      const id = buffer.toString('ascii', offset, offset + 4);
      const size = buffer.readUInt32LE(offset + 4);
      const body = offset + 8;
      if (id === 'fmt ' && size >= 16 && body + 16 <= buffer.length) {
        byteRate = buffer.readUInt32LE(body + 8);
      }
      if (id === 'data') {
        dataSize = Math.min(size, Math.max(0, buffer.length - body));
        break;
      }
      offset = body + size + (size % 2);
    }
    if (!byteRate || !dataSize) return 0;
    return Math.round((dataSize / byteRate) * 1000);
  } catch {
    return 0;
  }
}

const MP3_BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_SAMPLE_RATES = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  3: [11025, 12000, 8000],
};

/** 对 edge-tts 的 MP3（MPEG layer III, VBR/CBR 均可）逐帧求时长；单测可直接喂实际 mp3。 */
export function mp3DurationMs(buffer) {
  try {
    if (!buffer || buffer.length < 4) return 0;
    let offset = 0;
    if (buffer.toString('ascii', 0, 3) === 'ID3') {
      const a = buffer[6] & 0x7f;
      const b = buffer[7] & 0x7f;
      const c = buffer[8] & 0x7f;
      const d = buffer[9] & 0x7f;
      offset = 10 + ((a << 21) | (b << 14) | (c << 7) | d);
    }
    let frames = 0;
    let seconds = 0;
    while (offset + 4 <= buffer.length) {
      if (buffer[offset] !== 0xff || (buffer[offset + 1] & 0xe0) !== 0xe0) {
        if (frames > 0) break;
        offset += 1;
        continue;
      }
      const header = buffer.readUInt32BE(offset);
      const versionBits = (header >> 19) & 3;
      const layerBits = (header >> 17) & 3;
      const bitrateIndex = (header >> 12) & 15;
      const sampleRateIndex = (header >> 10) & 3;
      const padding = (header >> 9) & 1;
      if (
        versionBits === 1 ||
        layerBits !== 1 ||
        bitrateIndex === 0 ||
        bitrateIndex === 15 ||
        sampleRateIndex === 3
      ) {
        if (frames > 0) break;
        offset += 1;
        continue;
      }
      const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 3;
      const bitrate = MP3_BITRATES[version][bitrateIndex] * 1000;
      const sampleRate = MP3_SAMPLE_RATES[version][sampleRateIndex];
      const frameLength = Math.floor((version === 1 ? 144 : 72) * bitrate / sampleRate) + padding;
      if (frameLength < 24 || offset + frameLength > buffer.length) break;
      const samplesPerFrame = version === 1 ? 1152 : 576;
      seconds += samplesPerFrame / sampleRate;
      frames += 1;
      offset += frameLength;
    }
    return frames > 0 ? Math.round(seconds * 1000) : 0;
  } catch {
    return 0;
  }
}

function normalizeInput(input, maxTextLength) {
  const text = typeof input.text === 'string'
    ? input.text.replace(/\r\n?/g, '\n').normalize('NFC').trim()
    : '';
  if (!text) throw new TtsError(400, '请提供要朗读的文字。');
  if (Array.from(text).length > maxTextLength) {
    throw new TtsError(400, `要朗读的文字太长了，最多 ${maxTextLength} 个字。`);
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
    throw new TtsError(400, '要朗读的文字里有不支持的字符。');
  }
  if (!ALLOWED_LANGS.has(input.lang)) {
    throw new TtsError(400, '不支持的朗读语言，只支持 zh-CN 或 en-US。');
  }
  const kind = input.kind === undefined || input.kind === '' || input.kind === null
    ? 'other'
    : String(input.kind);
  if (!ALLOWED_KINDS.has(kind)) {
    throw new TtsError(400, '不支持的朗读类型，只支持 guide、word、example、listen 或 other。');
  }
  const rate = input.rate === undefined || input.rate === '' || input.rate === null
    ? TTS_DEFAULT_RATE
    : Number(input.rate);
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 1.5) {
    throw new TtsError(400, '朗读语速需要是 0.5 到 1.5 之间的数字。');
  }
  return { text, lang: input.lang, rate: Number(rate.toFixed(2)), kind };
}

function runCommand(command, args, timeoutOrOptions) {
  const options = typeof timeoutOrOptions === 'object' && timeoutOrOptions !== null
    ? timeoutOrOptions
    : { timeoutMs: timeoutOrOptions ?? 20000 };
  const timeoutMs = options.timeoutMs ?? 20000;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: options.env ?? process.env,
      });
    } catch {
      reject(new TtsError(503, '本机语音引擎暂时不可用，请稍后再试。'));
      return;
    }
    let settled = false;
    let stdout = '';
    let stderr = '';
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      finish(() => reject(new TtsError(504, '语音生成超时了，请稍后再试。')));
    }, timeoutMs);
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 200_000) stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 2000) stderr += chunk.toString('utf8');
    });
    child.on('error', () => {
      finish(() => reject(new TtsError(503, '本机语音引擎暂时不可用，请稍后再试。')));
    });
    child.on('close', (code) => {
      finish(() => {
        if (code === 0) resolve({ stdout, stderr });
        else {
          const error = new TtsError(502, '语音生成没有成功，请稍后再试。');
          error.detail = stderr.slice(0, 240);
          reject(error);
        }
      });
    });
  });
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function createTtsService(options = {}) {
  const sayPath = options.sayPath ?? '/usr/bin/say';
  const afconvertPath = options.afconvertPath ?? '/usr/bin/afconvert';
  const timeoutMs = options.timeoutMs ?? 20000;
  const edgeTimeoutMs = options.edgeTimeoutMs ?? 25000;
  const maxTextLength = options.maxTextLength ?? TTS_MAX_TEXT_LENGTH;
  const cacheDir = path.resolve(options.cacheDir ?? path.join(process.cwd(), 'server', 'data', 'tts-cache'));
  const cacheTtlMs = options.voiceCacheTtlMs ?? 60_000;
  const runner = options.runCommand ?? runCommand;
  const edgeRunner = options.edgeRunCommand ?? runner;
  const now = options.now ?? (() => Date.now());
  const pythonPath = options.pythonPath
    ?? process.env.XIAOSHE_TTS_PYTHON
    ?? (isExecutable('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const edgeVendorDir = path.resolve(
    options.edgeVendorDir ?? path.join(MODULE_DIR, 'vendor', 'edge-tts'),
  );
  const edgeEnabledOption = options.edgeEnabled !== false && process.env.XIAOSHE_TTS_EDGE !== '0';
  const voiceChoice = (lang, envName, fallback, key = 'clear') => {
    const raw = options.edgeVoices?.[lang];
    const fromOption = typeof raw === 'string'
      ? raw
      : raw && typeof raw === 'object'
        ? raw[key] ?? raw.clear ?? raw.word ?? raw.learning
        : undefined;
    return fromOption ?? process.env[envName] ?? fallback;
  };
  const edgeVoices = {
    'zh-CN': voiceChoice('zh-CN', 'XIAOSHE_TTS_ZH_VOICE', EDGE_DEFAULT_VOICES['zh-CN']),
    'en-US': voiceChoice('en-US', 'XIAOSHE_TTS_EN_VOICE', EDGE_DEFAULT_VOICES['en-US']),
  };
  const edgeGuideVoices = {
    'zh-CN': voiceChoice('zh-CN', 'XIAOSHE_TTS_ZH_GUIDE_VOICE', EDGE_GUIDE_VOICES['zh-CN'], 'guide'),
    'en-US': voiceChoice('en-US', 'XIAOSHE_TTS_EN_GUIDE_VOICE', EDGE_GUIDE_VOICES['en-US'], 'guide'),
  };
  const edgeVoiceFor = (lang, kind) => (kind === 'guide' ? edgeGuideVoices[lang] : edgeVoices[lang]);
  const edgeAvailable = edgeEnabledOption
    && isExecutable(pythonPath)
    && fs.existsSync(path.join(edgeVendorDir, 'edge_tts', '__init__.py'));
  const edgeEnv = {
    ...process.env,
    PYTHONPATH: [edgeVendorDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  };
  fs.mkdirSync(cacheDir, { recursive: true });
  // v3：更换清晰声线、放慢 word/listen、pitch 归零、加入发音 override 后，
  // v2 的旧 mp3 / wav 必须一次清掉，保证预热用新 key 重新生成。
  // （新 key 同时含 TTS_CACHE_VERSION 和 voice/rate/pitch，天然不会再命中旧文件。）
  const cacheVersionFile = path.join(cacheDir, '.cache-version');
  let cacheVersion = '';
  try {
    cacheVersion = fs.readFileSync(cacheVersionFile, 'utf8').trim();
  } catch {
    cacheVersion = '';
  }
  if (cacheVersion !== TTS_CACHE_VERSION) {
    try {
      for (const name of fs.readdirSync(cacheDir)) {
        if (name.endsWith('.wav') || name.endsWith('.mp3')) fs.rmSync(path.join(cacheDir, name), { force: true });
      }
    } catch {
      /* ignore */
    }
    try {
      fs.writeFileSync(cacheVersionFile, `${TTS_CACHE_VERSION}\n`, 'utf8');
    } catch {
      /* ignore */
    }
  }

  const inflight = new Map();
  const metrics = {
    generations: 0,
    cacheHits: 0,
    joined: 0,
    edgeGenerations: 0,
    sayGenerations: 0,
    edgeFailures: 0,
    sayFailures: 0,
    edgeFallbacks: 0,
  };
  const recentErrors = [];
  let cachedVoices = [];
  let voicesLoadedAt = 0;
  let voicesPromise = null;

  function rememberError(engine, error) {
    recentErrors.unshift({
      at: new Date(now()).toISOString(),
      engine,
      message: String(error?.message ?? 'unknown').slice(0, 160),
    });
    recentErrors.length = Math.min(recentErrors.length, 5);
    if (engine === EDGE_ENGINE) metrics.edgeFailures += 1;
    if (engine === SAY_ENGINE) metrics.sayFailures += 1;
  }

  async function loadVoices(force = false) {
    if (!force && voicesLoadedAt > 0 && now() - voicesLoadedAt < cacheTtlMs) return cachedVoices;
    if (voicesPromise) return voicesPromise;
    voicesPromise = (async () => {
      if (!isExecutable(sayPath)) {
        cachedVoices = [];
        voicesLoadedAt = now();
        return cachedVoices;
      }
      try {
        const { stdout } = await runner(sayPath, ['-v', '?'], { timeoutMs });
        cachedVoices = parseVoiceList(stdout);
      } catch {
        cachedVoices = [];
      }
      voicesLoadedAt = now();
      return cachedVoices;
    })();
    try {
      return await voicesPromise;
    } finally {
      voicesPromise = null;
    }
  }

  function cacheComposition() {
    try {
      const names = fs.readdirSync(cacheDir).filter((name) => /\.(wav|mp3)$/.test(name));
      const edge = names.filter((name) => name.endsWith('.mp3')).length;
      const say = names.filter((name) => name.endsWith('.wav')).length;
      return { edge, say, total: edge + say };
    } catch {
      return { edge: 0, say: 0, total: 0 };
    }
  }

  async function getHealth() {
    const sayAvailable = isExecutable(sayPath);
    const afconvertAvailable = isExecutable(afconvertPath);
    const sayReady = sayAvailable && afconvertAvailable;
    const macOSVoices = sayAvailable ? await loadVoices() : [];
    const zhSayVoices = macOSVoices.filter((voice) => voice.locale === 'zh_CN').map((voice) => voice.name);
    const enSayVoices = macOSVoices.filter((voice) => voice.locale === 'en_US').map((voice) => voice.name);
    const edgeZh = edgeAvailable ? EDGE_VOICE_CHOICES['zh-CN'] : [];
    const edgeEn = edgeAvailable ? EDGE_VOICE_CHOICES['en-US'] : [];
    const composition = cacheComposition();
    return {
      ok: true,
      available: edgeAvailable || sayReady,
      engine: edgeAvailable ? EDGE_ENGINE : sayReady ? SAY_ENGINE : 'none',
      primaryEngine: edgeAvailable ? EDGE_ENGINE : sayReady ? SAY_ENGINE : 'none',
      engineChain: [EDGE_ENGINE, SAY_ENGINE, 'speechSynthesis'],
      edgeAvailable: edgeAvailable,
      edgeEngine: EDGE_ENGINE,
      edgeVoices: { 'zh-CN': edgeZh, 'en-US': edgeEn },
      edgeSelectedVoices: edgeVoices,
      edgeGuideVoices,
      edgeKindProfiles: Object.fromEntries(['zh-CN', 'en-US'].map((lang) => [lang, Object.fromEntries(TTS_KINDS.map((kind) => {
        const style = EDGE_STYLES[kind] ?? EDGE_STYLES.other;
        const sampleRate = kind === 'guide' ? EDGE_STYLES.guide.referenceRate : TTS_DEFAULT_RATE;
        return [kind, { voice: edgeVoiceFor(lang, kind), rate: edgeProsody(kind, sampleRate).rate, pitch: edgeProsody(kind, sampleRate).pitch, ratePercent: style.ratePercent, pitchHz: style.pitchHz }];
      }))])),
      edgeProsody: edgeProsody('word', TTS_DEFAULT_RATE),
      pronunciation: pronunciationAuditSummary(),
      sayAvailable,
      afconvertAvailable,
      sayVoices: { 'zh-CN': zhSayVoices, 'en-US': enSayVoices },
      selectedVoices: edgeAvailable
        ? { ...edgeVoices }
        : {
            'zh-CN': selectVoiceName(macOSVoices, 'zh-CN'),
            'en-US': selectVoiceName(macOSVoices, 'en-US'),
          },
      voices: {
        'zh-CN': [...new Set([...edgeZh, ...zhSayVoices])],
        'en-US': [...new Set([...edgeEn, ...enSayVoices])],
      },
      cacheCount: composition.total,
      cacheComposition: composition,
      cacheVersion: TTS_CACHE_VERSION,
      edgeTtsVersion: EDGE_TTS_VERSION,
      cacheDir: path.basename(cacheDir),
      maxTextLength,
      defaultRate: TTS_DEFAULT_RATE,
      pronunciationAuditRevision: pronunciationAuditSummary().revision,
      edgeTimeoutMs,
      recentErrors: [...recentErrors],
      lastError: recentErrors[0] ?? null,
      metrics: { ...metrics },
      fallbackOrder: [EDGE_ENGINE, SAY_ENGINE, 'speechSynthesis'],
    };
  }

  async function generateEdge(key, voiceName, text, lang, rate, kind, prosody) {
    const id = randomUUID();
    const tempFile = path.join(cacheDir, `.tmp-${id}.mp3`);
    const cacheFile = path.join(cacheDir, `${key}.mp3`);
    try {
      await edgeRunner(
        pythonPath,
        [
          '-m',
          'edge_tts',
          `--voice=${voiceName}`,
          `--rate=${prosody.rate}`,
          `--pitch=${prosody.pitch}`,
          `--text=${text}`,
          `--write-media=${tempFile}`,
          '--no-progress',
        ],
        { timeoutMs: edgeTimeoutMs, env: edgeEnv },
      );
      let buffer;
      try {
        buffer = fs.readFileSync(tempFile);
      } catch {
        throw new TtsError(502, '神经语音生成没有成功，请稍后再试。');
      }
      const durationMs = mp3DurationMs(buffer);
      if (buffer.length < 200 || durationMs <= 0) {
        throw new TtsError(502, '神经语音生成没有成功，请稍后再试。');
      }
      fs.renameSync(tempFile, cacheFile);
      metrics.generations += 1;
      metrics.edgeGenerations += 1;
      return {
        buffer,
        cacheHit: false,
        engine: EDGE_ENGINE,
        mime: 'audio/mpeg',
        voice: voiceName,
        durationMs,
        rate,
        pitch: prosody.pitch,
        prosodyRate: prosody.rate,
        kind,
        key,
        lang,
      };
    } finally {
      try {
        fs.rmSync(tempFile, { force: true });
      } catch {
        /* ignore */
      }
    }
  }

  async function generateSay(key, voiceName, text, lang, rate, kind) {
    const id = randomUUID();
    const aiffFile = path.join(cacheDir, `.tmp-${id}.aiff`);
    const wavFile = path.join(cacheDir, `.tmp-${id}.wav`);
    const cacheFile = path.join(cacheDir, `${key}.wav`);
    try {
      const wpm = Math.max(110, Math.min(260, Math.round(180 * rate)));
      const sayArgs = [];
      if (voiceName) sayArgs.push('-v', voiceName);
      sayArgs.push('-r', String(wpm), '-o', aiffFile, '--', text);
      await runner(sayPath, sayArgs, { timeoutMs });
      await runner(afconvertPath, ['-f', 'WAVE', '-d', 'LEI16@22050', aiffFile, wavFile], { timeoutMs });
      let buffer;
      try {
        buffer = fs.readFileSync(wavFile);
      } catch {
        throw new TtsError(502, '语音生成没有成功，请稍后再试。');
      }
      if (
        buffer.length < 44 ||
        buffer.toString('ascii', 0, 4) !== 'RIFF' ||
        buffer.toString('ascii', 8, 12) !== 'WAVE'
      ) {
        throw new TtsError(502, '语音生成没有成功，请稍后再试。');
      }
      fs.renameSync(wavFile, cacheFile);
      metrics.generations += 1;
      metrics.sayGenerations += 1;
      return {
        buffer,
        cacheHit: false,
        engine: SAY_ENGINE,
        mime: 'audio/wav',
        voice: voiceName ?? 'system',
        durationMs: wavDurationMs(buffer),
        rate,
        pitch: null,
        prosodyRate: null,
        kind,
        key,
        lang,
      };
    } finally {
      for (const file of [aiffFile, wavFile]) {
        try {
          fs.rmSync(file, { force: true });
        } catch {
          /* ignore */
        }
      }
    }
  }

  function readCache(file) {
    try {
      return fs.readFileSync(file);
    } catch {
      return null;
    }
  }

  async function synthesize(input = {}) {
    const { text, lang, rate, kind } = normalizeInput(input, maxTextLength);
    const spoken = audioTextFor(text, lang);
    const ttsText = spoken.text;
    const voices = await loadVoices();
    const sayVoiceName = selectVoiceName(voices, lang);
    const sayKey = sha256(`${SAY_ENGINE}|${TTS_CACHE_VERSION}|${ttsText}|${lang}|${sayVoiceName ?? 'system'}|${rate.toFixed(2)}`);
    const edgeVoiceName = edgeVoiceFor(lang, kind);
    const prosody = edgeProsody(kind, rate);
    const edgeKey = sha256(`${EDGE_ENGINE}|${TTS_CACHE_VERSION}|${ttsText}|${lang}|${edgeVoiceName}|${prosody.rate}|${prosody.pitch}`);
    const withSpokenMeta = (result) => ({ ...result, ttsText, pronunciationSource: spoken.source });
    const requestKey = `${edgeKey}:${sayKey}`;
    const edgeFile = path.join(cacheDir, `${edgeKey}.mp3`);
    const sayFile = path.join(cacheDir, `${sayKey}.wav`);

    const cachedEdge = readCache(edgeFile);
    if (cachedEdge) {
      metrics.cacheHits += 1;
      return withSpokenMeta({
        buffer: cachedEdge,
        cacheHit: true,
        engine: EDGE_ENGINE,
        mime: 'audio/mpeg',
        voice: edgeVoiceName,
        durationMs: mp3DurationMs(cachedEdge),
        rate,
        pitch: prosody.pitch,
        prosodyRate: prosody.rate,
        kind,
        key: edgeKey,
        lang,
      });
    }
    if (inflight.has(requestKey)) {
      metrics.joined += 1;
      return inflight.get(requestKey);
    }
    if (!edgeAvailable && !(isExecutable(sayPath) && isExecutable(afconvertPath))) {
      throw new TtsError(503, '这台电脑暂时没有可用的语音引擎。');
    }
    const promise = (async () => {
      if (edgeAvailable) {
        try {
          return withSpokenMeta(await generateEdge(edgeKey, edgeVoiceName, ttsText, lang, rate, kind, prosody));
        } catch (error) {
          rememberError(EDGE_ENGINE, error);
          metrics.edgeFallbacks += 1;
        }
      }
      // 只有 edge 不可用/本次失败时才允许用 say 的旧式离线兜底缓存。
      // 即使磁盘上有 say 的 .wav，也不能在 edge 正常时被提前 HIT 挡住。
      const cachedSay = readCache(sayFile);
      if (cachedSay) {
        metrics.cacheHits += 1;
        return withSpokenMeta({
          buffer: cachedSay,
          cacheHit: true,
          engine: SAY_ENGINE,
          mime: 'audio/wav',
          voice: sayVoiceName ?? 'system',
          durationMs: wavDurationMs(cachedSay),
          rate,
          pitch: null,
          prosodyRate: null,
          kind,
          key: sayKey,
          lang,
        });
      }
      if (isExecutable(sayPath) && isExecutable(afconvertPath)) {
        try {
          return withSpokenMeta(await generateSay(sayKey, sayVoiceName, ttsText, lang, rate, kind));
        } catch (error) {
          rememberError(SAY_ENGINE, error);
        }
      }
      throw new TtsError(503, '语音生成暂时不可用，请稍后再试。');
    })();
    inflight.set(requestKey, promise);
    try {
      return await promise;
    } finally {
      inflight.delete(requestKey);
    }
  }

  return {
    synthesize,
    getHealth,
    loadVoices,
    metrics,
    cacheDir,
    sayPath,
    afconvertPath,
    edgeAvailable,
    edgeVendorDir,
    edgeVoices,
    edgeGuideVoices,
    pythonPath,
    maxTextLength,
    recentErrors,
  };
}
