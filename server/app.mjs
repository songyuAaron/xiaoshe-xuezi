import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  buildSession,
  dayKey,
  DEFAULT_DAILY_NEW,
  DEFAULT_REVIEW_LIMIT,
  gradeAnswer,
  hashString,
  seededRng,
} from '../shared/scheduler.mjs';
import {
  applyAnswerRewards,
  applyChallengeComplete,
  applyLoginReward,
  applyReadReward,
  beginChallengeAttempt,
  computeStageIndex,
  defaultRewardSettings,
  normalizeDaily,
  normalizeRewards,
  setSnakeLook,
  validateRewardSettings,
} from '../shared/growth.ts';
import { createStore } from './store.mjs';
import { createTtsService, TtsError } from './tts.mjs';
import { createPronunciationService, LookupError } from './pronounce.mjs';
import { createLexiconService } from './lexicon.mjs';
import { createXinhuaService } from './xinhua.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DEFAULT_DIST = path.join(ROOT, 'dist');
const MAX_BODY_BYTES = 9 * 1024 * 1024;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(['hanzi', 'english']);
const QUESTION_TYPES = new Set(['listen', 'speak', 'pinyin', 'meaning', 'emoji']);
const CODE_TO_LABEL = { hanzi: '汉字', english: '英文' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) fail(413, '照片或请求内容太大了，请选一张小于 5MB 的图片。');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail(400, '请求不是合法的 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(400, '请求体必须是对象');
  return parsed;
}

function imageExtensionFromBuffer(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function parseAvatarDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') fail(400, '请选择一张本地图片。');
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) fail(400, '只能上传 JPG、PNG 或 WebP 图片哦。');
  const declared = match[1] === 'jpg' ? 'jpeg' : match[1];
  let buffer;
  try {
    buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  } catch {
    fail(400, '这张图片没有读懂，请换一张试试。');
  }
  if (!buffer || buffer.length === 0) fail(400, '这张图片是空的，请换一张试试。');
  if (buffer.length > MAX_AVATAR_BYTES) fail(413, '这张原图超过 5MB 啦，请选一张小一点的图片。');
  const ext = imageExtensionFromBuffer(buffer);
  const actual = ext === 'jpg' ? 'jpeg' : ext;
  if (!actual) fail(400, '这个文件不是有效的 JPG、PNG 或 WebP 图片。');
  if (actual !== declared) fail(400, '这个文件的图片格式和内容对不上，请换一张试试。');
  return { buffer, ext };
}

function safeRemoveAvatar(uploadsDir, avatarImage) {
  if (typeof avatarImage !== 'string' || !avatarImage.startsWith('/uploads/avatars/')) return;
  const name = path.basename(avatarImage);
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return;
  const file = path.join(uploadsDir, name);
  if (!file.startsWith(uploadsDir + path.sep)) return;
  try {
    fs.rmSync(file, { force: true });
  } catch {
    /* 旧头像文件清理失败不影响新头像保存 */
  }
}

function cleanText(value, label, { min = 1, max = 200, fallback } = {}) {
  if (value === undefined && fallback !== undefined) value = fallback;
  if (typeof value !== 'string') fail(400, `${label}必须是文字`);
  const trimmed = value.trim();
  if (trimmed.length < min) fail(400, `${label}不能为空`);
  if (trimmed.length > max) fail(400, `${label}最多 ${max} 个字`);
  return trimmed;
}

function cleanInt(value, label, { min, max, fallback } = {}) {
  if (value === undefined && fallback !== undefined) value = fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(number)) fail(400, `${label}必须是整数`);
  if (number < min || number > max) fail(400, `${label}需要在 ${min}–${max} 之间`);
  return number;
}

function cleanNumber(value, label, { min, max } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number)) fail(400, `${label}必须是数字`);
  if (number < min || number > max) fail(400, `${label}需要在 ${min}–${max} 之间`);
  return number;
}

function effectiveSettings(db, student) {
  const studentSettings = student?.settings ?? {};
  const intervalsDays = Array.isArray(db.settings.intervalsDays)
    ? db.settings.intervalsDays
    : [1, 2, 4, 7, 15, 30];
  return {
    dailyNew: clampInt(studentSettings.dailyNew, 0, 20, DEFAULT_DAILY_NEW),
    reviewLimit: clampInt(studentSettings.reviewLimit, 0, 20, DEFAULT_REVIEW_LIMIT),
    intervalsDays: [...intervalsDays],
    maxLevel: intervalsDays.length,
    wrongDelayMinutes: db.settings.wrongDelayMinutes ?? 10,
    timeZone: db.settings.timeZone ?? 'Asia/Shanghai',
  };
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(number)));
}

function masteryOf(studentId, db) {
  const total = db.knowledge.length;
  const learned = db.progress.filter((p) => p.studentId === studentId && Number(p.level) >= 1).length;
  const mastered = db.progress.filter((p) => p.studentId === studentId && Number(p.level) >= 4).length;
  return { learned, mastered, total, percent: total ? Math.round((learned / total) * 100) : 0 };
}

function rewardSettingsOf(db) {
  return db.settings.rewards ?? defaultRewardSettings();
}

function masteredIdsOf(db, studentId) {
  return db.progress
    .filter((entry) => entry.studentId === studentId && Number(entry.level) >= 1)
    .map((entry) => entry.knowledgeId);
}

/** 给读接口用的学生视图：按当前日期归一化每日状态，但不在这里写盘。 */
function studentViewWithRewards(db, student, nowMs) {
  const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
  const settings = rewardSettingsOf(db);
  const base = normalizeRewards(student.rewards, {
    masteredIds: masteredIdsOf(db, student.id),
    thresholds: settings.growthThresholds,
    snakeLevels: settings.snakeLevels,
    now: nowMs,
    timeZone,
  });
  return {
    ...student,
    rewards: normalizeDaily(base, nowMs, timeZone),
  };
}

function rewardLogFor(db) {
  return db.students
    .flatMap((student) =>
      (student.rewards?.log ?? []).map((entry) => ({
        ...entry,
        studentId: student.id,
        studentName: student.name,
        studentAvatar: student.avatar,
      })),
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 220);
}

function buildPlan(db, student, nowMs, seedKey, withKnowledge = true) {
  const settings = effectiveSettings(db, student);
  const core = buildSession(student.id, {
    knowledge: db.knowledge,
    progress: db.progress,
    settings,
    now: nowMs,
    rng: seededRng(hashString(`${seedKey}:${student.id}`)),
  });
  if (!withKnowledge) return core;
  const knowledgeById = new Map(db.knowledge.map((item) => [item.id, item]));
  return {
    ...core,
    settings,
    items: core.items.map((item) => ({ ...item, knowledge: knowledgeById.get(item.knowledgeId) })),
  };
}

function studentSummary(plan) {
  return { new: plan.counts.new, review: plan.counts.review, total: plan.counts.total };
}

function knowledgeFromBody(body) {
  const type = cleanText(body.type, '类型', { max: 10 });
  if (!TYPES.has(type)) fail(400, '类型只能是 hanzi（汉字）或 english（英文）');
  return {
    type,
    word: cleanText(body.word, '词语', { max: 30 }),
    phonetic: cleanText(body.phonetic, type === 'hanzi' ? '拼音' : '音标', { max: 60 }),
    meaning: cleanText(body.meaning, '中文释义', { max: 120 }),
    example: cleanText(body.example, '例句', { max: 240 }),
    emoji: cleanText(body.emoji, 'emoji', { max: 16 }),
    category: cleanText(body.category, '分类', { max: 20 }),
    difficulty: cleanInt(body.difficulty, '难度', { min: 1, max: 3 }),
  };
}

function studentSettingsFromBody(raw, current = {}) {
  const settings = { ...current };
  if (raw && typeof raw === 'object') {
    for (const key of ['dailyNew', 'reviewLimit']) {
      if (raw[key] !== undefined) {
        settings[key] = cleanInt(raw[key], key === 'dailyNew' ? '每日新词数' : '复习上限', {
          min: 0,
          max: 20,
        });
      }
    }
  }
  if (settings.dailyNew === undefined) settings.dailyNew = DEFAULT_DAILY_NEW;
  if (settings.reviewLimit === undefined) settings.reviewLimit = DEFAULT_REVIEW_LIMIT;
  return settings;
}

function validateIntervals(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
    fail(400, '复习间隔需要 1–12 个数字（单位：天）');
  }
  const intervals = value.map((entry, index) => {
    const number = cleanNumber(entry, `第 ${index + 1} 个间隔`, { min: 0.1, max: 365 });
    return Math.round(number * 100) / 100;
  });
  if (intervals.some((entry, index) => index > 0 && entry < intervals[index - 1])) {
    fail(400, '复习间隔需要从小到大排列');
  }
  return intervals;
}

function baseOverview(db, nowMs) {
  const studentList = db.students.map((student) => ({
    ...studentViewWithRewards(db, student, nowMs),
    mastery: masteryOf(student.id, db),
  }));
  return {
    serverTime: new Date(nowMs).toISOString(),
    dayKey: dayKey(nowMs, db.settings.timeZone ?? 'Asia/Shanghai'),
    knowledgeCount: db.knowledge.length,
    students: studentList,
  };
}

function childOverview(db, nowMs) {
  const seedKey = `home:${dayKey(nowMs, db.settings.timeZone ?? 'Asia/Shanghai')}`;
  return {
    ...baseOverview(db, nowMs),
    knowledge: db.knowledge,
    settings: {
      intervalsDays: db.settings.intervalsDays,
      timeZone: db.settings.timeZone,
      wrongDelayMinutes: db.settings.wrongDelayMinutes,
      rewards: rewardSettingsOf(db),
    },
    students: db.students.map((student) => {
      const view = studentViewWithRewards(db, student, nowMs);
      const plan = buildPlan(db, student, nowMs, seedKey, false);
      return {
        ...view,
        mastery: masteryOf(student.id, db),
        summary: studentSummary(plan),
      };
    }),
  };
}

function adminOverview(db, nowMs) {
  const seedKey = `admin:${dayKey(nowMs, db.settings.timeZone ?? 'Asia/Shanghai')}:${db.knowledge.length}:${db.updatedAt ?? ''}`;
  const plans = {};
  const students = db.students.map((student) => {
    const view = studentViewWithRewards(db, student, nowMs);
    const plan = buildPlan(db, student, nowMs, seedKey, true);
    plans[student.id] = plan;
    return {
      ...view,
      mastery: masteryOf(student.id, db),
      summary: studentSummary(plan),
      settings: effectiveSettings(db, student),
    };
  });
  const records = [...db.records].sort((a, b) => Date.parse(b.answeredAt) - Date.parse(a.answeredAt));
  const dueTotal = db.progress.filter((p) => Number(p.level) >= 1 && p.dueAt && Date.parse(p.dueAt) <= nowMs).length;
  return {
    ...baseOverview(db, nowMs),
    settings: {
      intervalsDays: db.settings.intervalsDays,
      timeZone: db.settings.timeZone,
      wrongDelayMinutes: db.settings.wrongDelayMinutes,
      maxLevel: db.settings.intervalsDays.length,
      rewards: rewardSettingsOf(db),
    },
    students,
    knowledge: db.knowledge,
    progress: db.progress,
    records: records.slice(0, 400),
    rewardLog: rewardLogFor(db),
    plans,
    stats: {
      knowledge: db.knowledge.length,
      hanzi: db.knowledge.filter((item) => item.type === 'hanzi').length,
      english: db.knowledge.filter((item) => item.type === 'english').length,
      students: db.students.length,
      learned: db.progress.filter((p) => Number(p.level) >= 1).length,
      dueNow: dueTotal,
      recordCount: db.records.length,
      rewardLogCount: rewardLogFor(db).length,
      totalStars: students.reduce((sum, student) => sum + (student.rewards?.stars ?? 0), 0),
      totalStickers: students.reduce((sum, student) => sum + (student.rewards?.stickers?.length ?? 0), 0),
    },
  };
}

function staticMime(file) {
  const extension = path.extname(file).toLowerCase();
  return (
    {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.map': 'application/json; charset=utf-8',
    }[extension] ?? 'application/octet-stream'
  );
}

function sendTtsAudio(req, res, buffer, meta) {
  const headers = {
    'content-type': meta.mime ?? 'audio/wav',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
    'x-tts-engine': meta.engine ?? 'say',
    'x-tts-cache': meta.cacheHit ? 'HIT' : 'MISS',
    'x-tts-voice': encodeURIComponent(meta.voice),
    'x-tts-kind': meta.kind ?? 'other',
    'x-tts-rate': meta.prosodyRate ?? String(meta.rate ?? ''),
    'x-tts-pitch': meta.pitch ?? '',
    'x-tts-duration-ms': String(meta.durationMs ?? 0),
    'x-tts-spoken-text': encodeURIComponent(meta.ttsText ?? ''),
    'x-tts-pronunciation-source': meta.pronunciationSource ?? '',
    'access-control-expose-headers': 'X-TTS-Engine, X-TTS-Cache, X-TTS-Voice, X-TTS-Kind, X-TTS-Rate, X-TTS-Pitch, X-TTS-Duration-Ms, X-TTS-Spoken-Text, X-TTS-Pronunciation-Source, Content-Length, Content-Range',
  };
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(range));
    if (match) {
      let start;
      let end;
      if (match[1] === '' && match[2] !== '') {
        const suffix = Number(match[2]);
        start = Math.max(0, buffer.length - suffix);
        end = buffer.length - 1;
      } else {
        start = match[1] === '' ? 0 : Number(match[1]);
        end = match[2] === '' ? buffer.length - 1 : Number(match[2]);
      }
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        start < buffer.length &&
        end >= start
      ) {
        end = Math.min(end, buffer.length - 1);
        const part = buffer.subarray(start, end + 1);
        res.writeHead(206, {
          ...headers,
          'content-range': `bytes ${start}-${end}/${buffer.length}`,
          'content-length': part.length,
        });
        return res.end(part);
      }
    }
    res.writeHead(416, { ...headers, 'content-range': `bytes */${buffer.length}` });
    return res.end();
  }
  res.writeHead(200, { ...headers, 'content-length': buffer.length });
  return res.end(buffer);
}

export function createApp(options = {}) {
  const clock = options.now ?? (() => Date.now());
  const distDir = path.resolve(options.distDir ?? process.env.XIAOSHE_DIST ?? DEFAULT_DIST);
  const store = createStore({ dataFile: options.dataFile, now: clock });
  const uploadsDir = path.resolve(
    options.uploadsDir ?? path.join(path.dirname(store.dataFile), 'uploads', 'avatars'),
  );
  fs.mkdirSync(uploadsDir, { recursive: true });
  const tts = createTtsService({
    cacheDir: path.resolve(options.ttsCacheDir ?? path.join(path.dirname(store.dataFile), 'tts-cache')),
    sayPath: options.sayPath,
    afconvertPath: options.afconvertPath,
    timeoutMs: options.ttsTimeoutMs,
    edgeEnabled: options.edgeEnabled,
    edgeRunCommand: options.edgeRunCommand,
    edgeVoices: options.edgeVoices,
    pythonPath: options.pythonPath,
    edgeVendorDir: options.edgeVendorDir,
    edgeTimeoutMs: options.edgeTimeoutMs,
  });
  const pronounce = createPronunciationService({
    cacheFile: options.pronunciationCacheFile
      ?? path.join(path.dirname(store.dataFile), 'ipa-cache.json'),
    fetch: options.lookupFetch,
    timeoutMs: options.lookupTimeoutMs,
  });
  const lexiconFetch = options.lexiconFetch !== undefined
    ? options.lexiconFetch
    : (options.lookupFetch ? null : globalThis.fetch?.bind(globalThis));
  const xinhua = createXinhuaService({
    dir: options.xinhuaDir ?? process.env.XIAOSHE_XINHUA_DIR ?? path.join(process.cwd(), 'server', 'data', 'xinhua-dict'),
    cacheFile: options.xinhuaCacheFile ?? path.join(path.dirname(store.dataFile), 'xinhua-cache.json'),
    now: clock,
  });
  const lexicon = createLexiconService({
    cacheFile: options.lexiconCacheFile
      ?? path.join(path.dirname(store.dataFile), 'lexicon-cache.json'),
    fetch: lexiconFetch,
    timeoutMs: options.lexiconTimeoutMs,
    now: clock,
    xinhua,
  });
  const allowedOrigins = new Set(['http://127.0.0.1:5191', 'http://localhost:5191']);

  async function handleApi(req, res, url) {
    const segments = url.pathname.split('/').filter(Boolean);
    const method = req.method ?? 'GET';

    if (method === 'GET' && url.pathname === '/api/health') {
      return json(res, 200, {
        ok: true,
        name: 'xiaoshe-xuezi',
        time: new Date(clock()).toISOString(),
        storage: store.storageInfo(),
      });
    }
    if (method === 'GET' && url.pathname === '/api/tts/health') {
      return json(res, 200, await tts.getHealth());
    }
    if (method === 'GET' && url.pathname === '/api/tts') {
      try {
        const result = await tts.synthesize({
          text: url.searchParams.get('text') ?? '',
          lang: url.searchParams.get('lang') ?? '',
          rate: url.searchParams.get('rate') ?? undefined,
          kind: url.searchParams.get('kind') ?? undefined,
        });
        return sendTtsAudio(req, res, result.buffer, result);
      } catch (error) {
        if (error instanceof TtsError) return json(res, error.status, { error: error.message });
        console.error('[tts] unexpected error:', error);
        return json(res, 500, { error: '语音生成暂时出了点小问题，请稍后再试。' });
      }
    }
    if (method === 'GET' && url.pathname === '/api/lookup') {
      try {
        const type = url.searchParams.get('type') ?? '';
        const word = url.searchParams.get('word') ?? '';
        const phonetic = await pronounce.lookup(type, word);
        let lexiconResult = null;
        try {
          lexiconResult = await lexicon.lookup(type, word);
        } catch {
          lexiconResult = { ok: false, meaning: '', example: '', error: '释义小助手暂时没有回应，可以手动补一下。' };
        }
        const lexiconOk = Boolean(lexiconResult?.ok);
        const ok = Boolean(phonetic.ok || lexiconOk);
        const meaningSource = lexiconOk ? (lexiconResult.meaningSource ?? lexiconResult.source ?? null) : null;
        const exampleSource = lexiconResult?.exampleSource ?? null;
        return json(res, 200, {
          ...phonetic,
          ok,
          ...(phonetic.ok ? {} : (phonetic.error ? { error: phonetic.error } : {})),
          meaning: lexiconResult?.meaning ?? '',
          example: lexiconResult?.example ?? '',
          ...(lexiconResult?.exampleTranslation ? { exampleTranslation: lexiconResult.exampleTranslation } : {}),
          lexiconOk,
          ...(lexiconOk ? {} : { lexiconError: lexiconResult?.error ?? '没有查到释义和例句，可以手动补一下。' }),
          meaningSource,
          exampleSource,
          lexiconSource: meaningSource,
          ...(lexiconResult?.xinhuaEntryWord ? { xinhuaEntryWord: lexiconResult.xinhuaEntryWord } : {}),
          ...(lexiconResult?.xinhuaEntryKind ? { xinhuaEntryKind: lexiconResult.xinhuaEntryKind } : {}),
          sources: {
            phonetic: phonetic.ok ? phonetic.source : null,
            meaning: meaningSource,
            example: exampleSource,
          },
        });
      } catch (error) {
        if (error instanceof LookupError) return json(res, error.status, { ok: false, error: error.message });
        console.error('[lookup] unexpected error:', error);
        return json(res, 500, { ok: false, error: '读音小助手暂时没有回应，可以手动补一下。' });
      }
    }
    if (method === 'GET' && url.pathname === '/api/overview') {
      return json(res, 200, childOverview(store.read(), clock()));
    }
    if (method === 'POST' && url.pathname === '/api/session') {
      const body = await readJson(req);
      const db = store.read();
      const student = db.students.find((entry) => entry.id === body.studentId);
      if (!student) fail(404, '没有找到这个小朋友');
      const nowMs = clock();
      const plan = buildPlan(
        db,
        student,
        nowMs,
        `play:${randomUUID()}:${randomInt(0, 2 ** 31)}`,
        true,
      );
      return json(res, 200, {
        ...plan,
        student: {
          ...studentViewWithRewards(db, student, nowMs),
          mastery: masteryOf(student.id, db),
        },
        rewardSettings: rewardSettingsOf(db),
        knowledgeBank: db.knowledge,
        dayKey: dayKey(nowMs, db.settings.timeZone ?? 'Asia/Shanghai'),
      });
    }
    if (method === 'POST' && url.pathname === '/api/answer') {
      const body = await readJson(req);
      const correct = body.correct;
      if (typeof correct !== 'boolean') fail(400, 'correct 必须是 true 或 false');
      const nowMs = clock();
      const result = store.transact((db) => {
        const student = db.students.find((entry) => entry.id === body.studentId);
        if (!student) fail(404, '没有找到这个小朋友');
        const knowledge = db.knowledge.find((entry) => entry.id === body.knowledgeId);
        if (!knowledge) fail(404, '没有找到这个知识点');
        const studentSettings = effectiveSettings(db, student);
        const rewardSettings = rewardSettingsOf(db);
        const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
        const rewardsBefore = normalizeDaily(
          normalizeRewards(student.rewards, {
            masteredIds: masteredIdsOf(db, student.id),
            thresholds: rewardSettings.growthThresholds,
            snakeLevels: rewardSettings.snakeLevels,
            now: nowMs,
            timeZone,
          }),
          nowMs,
          timeZone,
        );
        const index = db.progress.findIndex(
          (entry) => entry.studentId === student.id && entry.knowledgeId === knowledge.id,
        );
        const before = index >= 0 ? db.progress[index] : null;
        const updated = gradeAnswer(before, correct, {
          now: nowMs,
          studentId: student.id,
          knowledgeId: knowledge.id,
          intervalsDays: studentSettings.intervalsDays,
          maxLevel: studentSettings.maxLevel,
          wrongDelayMinutes: studentSettings.wrongDelayMinutes,
          timeZone: studentSettings.timeZone,
        });
        if (index >= 0) db.progress[index] = updated;
        else db.progress.push(updated);
        const mode =
          body.mode === 'new' || body.mode === 'review'
            ? body.mode
            : Number(before?.level) >= 1
              ? 'review'
              : 'new';
        const questionType = QUESTION_TYPES.has(body.questionType) ? body.questionType : 'listen';
        const speechFallback = questionType === 'speak' && correct && body.speechFallback === 'teacher-confirmed'
          ? 'teacher-confirmed'
          : undefined;
        const answerRecord = {
          id: `r_${randomUUID()}`,
          studentId: student.id,
          knowledgeId: knowledge.id,
          word: knowledge.word,
          type: knowledge.type,
          correct,
          answeredAt: new Date(nowMs).toISOString(),
          mode,
          questionType,
          ...(speechFallback ? { speechFallback } : {}),
        };
        db.records.push(answerRecord);
        if (db.records.length > 5000) db.records.splice(0, db.records.length - 5000);
        const masteredCount = db.progress.filter(
          (entry) => entry.studentId === student.id && Number(entry.level) >= 1,
        ).length;
        const rewardResult = applyAnswerRewards(rewardsBefore, {
          correct,
          knowledgeId: knowledge.id,
          masteredCount,
          settings: rewardSettings,
          now: nowMs,
          timeZone,
          rainbow: body.rainbow === true,
        });
        student.rewards = rewardResult.rewards;
        return {
          ok: true,
          record: answerRecord,
          progress: updated,
          mastery: masteryOf(student.id, db),
          rewards: rewardResult.rewards,
          rewardSummary: rewardResult.summary,
        };
      });
      return json(res, 200, result);
    }
    if (method === 'POST' && url.pathname === '/api/reward/read') {
      const body = await readJson(req);
      const nowMs = clock();
      const result = store.transact((db) => {
        const student = db.students.find((entry) => entry.id === body.studentId);
        if (!student) fail(404, '没有找到这个小朋友');
        const knowledge = db.knowledge.find((entry) => entry.id === body.knowledgeId);
        if (!knowledge) fail(404, '没有找到这个知识点');
        const settings = rewardSettingsOf(db);
        const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
        const current = normalizeDaily(
          normalizeRewards(student.rewards, {
            masteredIds: masteredIdsOf(db, student.id),
            thresholds: settings.growthThresholds,
            snakeLevels: settings.snakeLevels,
            now: nowMs,
            timeZone,
          }),
          nowMs,
          timeZone,
        );
        const reward = applyReadReward(current, {
          knowledgeId: knowledge.id,
          masteredCount: masteryOf(student.id, db).learned,
          settings,
          now: nowMs,
          timeZone,
        });
        student.rewards = reward.rewards;
        return { ok: true, rewards: reward.rewards, rewardSummary: reward.summary };
      });
      return json(res, 200, result);
    }
    if (method === 'POST' && url.pathname === '/api/daily/login') {
      const body = await readJson(req);
      const nowMs = clock();
      const result = store.transact((db) => {
        const student = db.students.find((entry) => entry.id === body.studentId);
        if (!student) fail(404, '没有找到这个小朋友');
        const settings = rewardSettingsOf(db);
        const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
        const current = normalizeDaily(
          normalizeRewards(student.rewards, {
            masteredIds: masteredIdsOf(db, student.id),
            thresholds: settings.growthThresholds,
            snakeLevels: settings.snakeLevels,
            now: nowMs,
            timeZone,
          }),
          nowMs,
          timeZone,
        );
        const reward = applyLoginReward(current, {
          studentId: student.id,
          masteredCount: masteryOf(student.id, db).learned,
          settings,
          now: nowMs,
          timeZone,
        });
        student.rewards = reward.rewards;
        return {
          ok: true,
          alreadyClaimed: reward.alreadyClaimed,
          surprise: reward.surprise,
          rewards: reward.rewards,
          rewardSummary: reward.summary,
        };
      });
      return json(res, 200, result);
    }
    if (method === 'POST' && url.pathname === '/api/rewards/costume') {
      return json(res, 410, {
        error: '星星小铺已经升级为小蛇衣橱啦：装饰按草莓等级解锁，不用星星购买。',
      });
    }
    if (method === 'POST' && url.pathname === '/api/snake/look') {
      const body = await readJson(req);
      const nowMs = clock();
      const result = store.transact((db) => {
        const student = db.students.find((entry) => entry.id === body.studentId);
        if (!student) fail(404, '没有找到这个小朋友');
        const settings = rewardSettingsOf(db);
        const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
        const current = normalizeDaily(
          normalizeRewards(student.rewards, {
            masteredIds: masteredIdsOf(db, student.id),
            thresholds: settings.growthThresholds,
            snakeLevels: settings.snakeLevels,
            now: nowMs,
            timeZone,
          }),
          nowMs,
          timeZone,
        );
        const look = body.look && typeof body.look === 'object' ? body.look : {};
        const next = setSnakeLook(current, look, settings);
        if (!next.ok) {
          if (next.error === 'unknown') fail(404, '没有找到这件小蛇装饰');
          if (next.error === 'slot') fail(400, '这件装饰不能放在这个部位');
          fail(400, '这件装饰还没有解锁，再吃一些草莓升级吧');
        }
        student.rewards = next.rewards;
        return { ok: true, rewards: next.rewards };
      });
      return json(res, 200, result);
    }
    if (method === 'GET' && url.pathname === '/api/challenge') {
      const db = store.read();
      const studentId = url.searchParams.get('studentId');
      const student = db.students.find((entry) => entry.id === studentId);
      if (!student) fail(404, '没有找到这个小朋友');
      const settings = rewardSettingsOf(db);
      const nowMs = clock();
      const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
      const rewards = normalizeDaily(
        normalizeRewards(student.rewards, {
          masteredIds: masteredIdsOf(db, student.id),
          thresholds: settings.growthThresholds,
          snakeLevels: settings.snakeLevels,
          now: nowMs,
          timeZone,
        }),
        nowMs,
        timeZone,
      );
      const learnedIds = new Set(
        db.progress
          .filter((entry) => entry.studentId === student.id && Number(entry.level) >= 1)
          .map((entry) => entry.knowledgeId),
      );
      const eligible = db.knowledge.filter((item) => learnedIds.has(item.id));
      const state = rewards.challenge?.levels ?? {};
      const levels = settings.challenge.levels.map((level, index) => {
        const previous = index > 0 ? settings.challenge.levels[index - 1] : null;
        return {
          ...level,
          unlocked: !previous || Boolean(state[previous.id]?.cleared),
          progress: state[level.id] ?? { cleared: false, stars: 0, attempts: 0, bestStars: 0 },
        };
      });
      return json(res, 200, {
        ok: true,
        levels,
        questionCount: settings.challenge.questionCount,
        eligibleIds: [...learnedIds],
        eligibleCount: eligible.length,
        challenge: state,
      });
    }
    if (method === 'POST' && url.pathname === '/api/challenge/start') {
      const body = await readJson(req);
      const nowMs = clock();
      const result = store.transact((db) => {
        const student = db.students.find((entry) => entry.id === body.studentId);
        if (!student) fail(404, '没有找到这个小朋友');
        const settings = rewardSettingsOf(db);
        const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
        const index = settings.challenge.levels.findIndex((level) => level.id === body.levelId);
        if (index < 0) fail(404, '没有找到这一关');
        const level = settings.challenge.levels[index];
        const previous = index > 0 ? settings.challenge.levels[index - 1] : null;
        const current = normalizeDaily(
          normalizeRewards(student.rewards, {
            masteredIds: masteredIdsOf(db, student.id),
            thresholds: settings.growthThresholds,
            snakeLevels: settings.snakeLevels,
            now: nowMs,
            timeZone,
          }),
          nowMs,
          timeZone,
        );
        if (previous && !current.challenge?.levels?.[previous.id]?.cleared) {
          fail(403, '先通过上一关，才能来这一关探险哦');
        }
        const learnedCount = db.progress.filter(
          (entry) => entry.studentId === student.id && Number(entry.level) >= 1,
        ).length;
        if (learnedCount < 1) fail(409, '先去认识几颗知识果，再回来闯关吧');
        const begun = beginChallengeAttempt(current, level.id, settings);
        if (!begun.ok) fail(404, '没有找到这一关');
        student.rewards = begun.rewards;
        return { ok: true, rewards: begun.rewards, level, questionCount: settings.challenge.questionCount };
      });
      return json(res, 200, result);
    }
    if (method === 'POST' && url.pathname === '/api/challenge/complete') {
      const body = await readJson(req);
      const nowMs = clock();
      const result = store.transact((db) => {
        const student = db.students.find((entry) => entry.id === body.studentId);
        if (!student) fail(404, '没有找到这个小朋友');
        const settings = rewardSettingsOf(db);
        const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
        const index = settings.challenge.levels.findIndex((level) => level.id === body.levelId);
        if (index < 0) fail(404, '没有找到这一关');
        const level = settings.challenge.levels[index];
        const previous = index > 0 ? settings.challenge.levels[index - 1] : null;
        const current = normalizeDaily(
          normalizeRewards(student.rewards, {
            masteredIds: masteredIdsOf(db, student.id),
            thresholds: settings.growthThresholds,
            snakeLevels: settings.snakeLevels,
            now: nowMs,
            timeZone,
          }),
          nowMs,
          timeZone,
        );
        if (previous && !current.challenge?.levels?.[previous.id]?.cleared) {
          fail(403, '先通过上一关，才能来这一关探险哦');
        }
        const correctCount = Number(body.correctCount);
        const mistakes = Number(body.mistakes);
        const totalQuestions = Number(body.totalQuestions);
        if (![correctCount, mistakes, totalQuestions].every(Number.isInteger) || totalQuestions < 0 || mistakes < 0) {
          fail(400, '闯关结果格式不对');
        }
        if (totalQuestions !== settings.challenge.questionCount) {
          fail(400, '闯关题目数量与当前规则不一致，请重新进入这一关');
        }
        if (correctCount < 1 || correctCount > totalQuestions) fail(400, '需要完成本关所有题目');
        const applied = applyChallengeComplete(current, {
          levelId: level.id,
          correctCount,
          mistakes,
          totalQuestions,
          masteredCount: masteryOf(student.id, db).learned,
          settings,
          now: nowMs,
          timeZone,
        });
        if (!applied.ok) fail(404, '没有找到这一关');
        student.rewards = applied.rewards;
        return {
          ok: true,
          rewards: applied.rewards,
          rewardSummary: applied.summary,
          levelName: applied.levelName,
          stars: applied.stars,
        };
      });
      return json(res, 200, result);
    }
    if (method === 'GET' && url.pathname === '/api/admin/overview') {
      return json(res, 200, {
        ...adminOverview(store.read(), clock()),
        storage: store.storageInfo(),
      });
    }
    if (method === 'POST' && url.pathname === '/api/admin/knowledge') {
      const body = await readJson(req);
      const payload = knowledgeFromBody(body);
      const nowIso = new Date(clock()).toISOString();
      const created = store.transact((db) => {
        const duplicate = db.knowledge.some(
          (item) =>
            item.type === payload.type && item.word.toLowerCase() === payload.word.toLowerCase(),
        );
        if (duplicate) fail(409, '这个词已经在词库里啦，可以直接编辑它');
        const item = {
          id: `k_${randomUUID().slice(0, 8)}`,
          ...payload,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.knowledge.push(item);
        return item;
      });
      return json(res, 201, { ok: true, knowledge: created });
    }
    if (segments[0] === 'api' && segments[1] === 'admin' && segments[2] === 'knowledge' && segments[3]) {
      const id = decodeURIComponent(segments[3]);
      if (method === 'PUT' || method === 'PATCH') {
        const body = await readJson(req);
        const payload = knowledgeFromBody({ ...store.read().knowledge.find((k) => k.id === id), ...body });
        const updated = store.transact((db) => {
          const index = db.knowledge.findIndex((item) => item.id === id);
          if (index < 0) fail(404, '没有找到这个知识点');
          const duplicate = db.knowledge.some(
            (item) =>
              item.id !== id &&
              item.type === payload.type &&
              item.word.toLowerCase() === payload.word.toLowerCase(),
          );
          if (duplicate) fail(409, '同类型里已经有一个同名词啦');
          const next = {
            ...db.knowledge[index],
            ...payload,
            updatedAt: new Date(clock()).toISOString(),
          };
          db.knowledge[index] = next;
          return next;
        });
        return json(res, 200, { ok: true, knowledge: updated });
      }
      if (method === 'DELETE') {
        store.transact((db) => {
          const index = db.knowledge.findIndex((item) => item.id === id);
          if (index < 0) fail(404, '没有找到这个知识点');
          db.knowledge.splice(index, 1);
          db.progress = db.progress.filter((item) => item.knowledgeId !== id);
          for (const student of db.students) {
            if (Array.isArray(student.rewards?.stickers)) {
              student.rewards.stickers = student.rewards.stickers.filter((stickerId) => stickerId !== id);
            }
          }
        });
        return json(res, 200, { ok: true });
      }
    }
    if (method === 'POST' && url.pathname === '/api/admin/students') {
      const body = await readJson(req);
      const name = cleanText(body.name, '名字', { max: 12 });
      const avatar = cleanText(body.avatar, '头像 emoji', { max: 16, fallback: '🐣' });
      const color = cleanText(body.color, '颜色', { max: 20, fallback: '#ffd98a' });
      const tagline = cleanText(body.tagline, '小介绍', { max: 40, fallback: '今天也要开心识字呀' });
      const settings = studentSettingsFromBody(body.settings);
      const created = store.transact((db) => {
        const duplicate = db.students.some((student) => student.name === name);
        if (duplicate) fail(409, '已经有一位同名的小朋友啦');
        const student = {
          id: `s_${randomUUID().slice(0, 8)}`,
          name,
          avatar,
          color,
          tagline,
          settings,
          createdAt: new Date(clock()).toISOString(),
          avatarImage: null,
          rewards: normalizeRewards(undefined, {
            masteredIds: [],
            thresholds: rewardSettingsOf(db).growthThresholds,
            snakeLevels: rewardSettingsOf(db).snakeLevels,
            now: clock(),
            timeZone: db.settings.timeZone ?? 'Asia/Shanghai',
          }),
        };
        db.students.push(student);
        return student;
      });
      return json(res, 201, { ok: true, student: created });
    }
    if (
      segments.length === 5 &&
      segments[0] === 'api' &&
      segments[1] === 'admin' &&
      segments[2] === 'students' &&
      segments[3] &&
      segments[4] === 'avatar' &&
      (method === 'POST' || method === 'DELETE')
    ) {
      const id = decodeURIComponent(segments[3]);
      const before = store.read();
      const existing = before.students.find((student) => student.id === id);
      if (!existing) fail(404, '没有找到这个小朋友');
      if (method === 'DELETE') {
        const oldAvatar = existing.avatarImage;
        const updated = store.transact((db) => {
          const student = db.students.find((entry) => entry.id === id);
          if (!student) fail(404, '没有找到这个小朋友');
          student.avatarImage = null;
          return student;
        });
        safeRemoveAvatar(uploadsDir, oldAvatar);
        return json(res, 200, {
          ok: true,
          student: { ...updated, mastery: masteryOf(updated.id, store.read()) },
          avatarImage: null,
        });
      }
      const body = await readJson(req);
      const { buffer, ext } = parseAvatarDataUrl(body.dataUrl);
      const filename = `avatar-${randomUUID()}.${ext}`;
      const target = path.join(uploadsDir, filename);
      const temporary = `${target}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(temporary, buffer, { mode: 0o600 });
        fs.renameSync(temporary, target);
      } catch (error) {
        try {
          fs.rmSync(temporary, { force: true });
        } catch {
          /* ignore */
        }
        throw error;
      }
      let updated;
      try {
        updated = store.transact((db) => {
          const student = db.students.find((entry) => entry.id === id);
          if (!student) fail(404, '没有找到这个小朋友');
          student.avatarImage = `/uploads/avatars/${filename}`;
          return student;
        });
      } catch (error) {
        try {
          fs.rmSync(target, { force: true });
        } catch {
          /* ignore */
        }
        throw error;
      }
      safeRemoveAvatar(uploadsDir, existing.avatarImage);
      return json(res, 200, {
        ok: true,
        student: { ...updated, mastery: masteryOf(updated.id, store.read()) },
        avatarImage: updated.avatarImage,
      });
    }
    if (segments[0] === 'api' && segments[1] === 'admin' && segments[2] === 'students' && segments[3]) {
      const id = decodeURIComponent(segments[3]);
      if (method === 'PUT' || method === 'PATCH') {
        const body = await readJson(req);
        const updated = store.transact((db) => {
          const index = db.students.findIndex((student) => student.id === id);
          if (index < 0) fail(404, '没有找到这个小朋友');
          const current = db.students[index];
          const name = body.name === undefined ? current.name : cleanText(body.name, '名字', { max: 12 });
          if (db.students.some((student) => student.id !== id && student.name === name)) {
            fail(409, '已经有一位同名的小朋友啦');
          }
          const next = {
            ...current,
            name,
            avatar:
              body.avatar === undefined ? current.avatar : cleanText(body.avatar, '头像 emoji', { max: 16 }),
            color: body.color === undefined ? current.color : cleanText(body.color, '颜色', { max: 20 }),
            tagline:
              body.tagline === undefined
                ? current.tagline
                : cleanText(body.tagline, '小介绍', { max: 40 }),
            settings: studentSettingsFromBody(body.settings, current.settings ?? {}),
          };
          db.students[index] = next;
          return next;
        });
        return json(res, 200, { ok: true, student: updated });
      }
      if (method === 'DELETE') {
        let oldAvatar = null;
        store.transact((db) => {
          const index = db.students.findIndex((student) => student.id === id);
          if (index < 0) fail(404, '没有找到这个小朋友');
          oldAvatar = db.students[index].avatarImage ?? null;
          db.students.splice(index, 1);
          db.progress = db.progress.filter((item) => item.studentId !== id);
          db.records = db.records.filter((item) => item.studentId !== id);
        });
        safeRemoveAvatar(uploadsDir, oldAvatar);
        return json(res, 200, { ok: true });
      }
    }
    if (method === 'PATCH' && url.pathname === '/api/admin/settings') {
      const body = await readJson(req);
      const updated = store.transact((db) => {
        if (body.intervalsDays !== undefined) db.settings.intervalsDays = validateIntervals(body.intervalsDays);
        if (body.wrongDelayMinutes !== undefined) {
          db.settings.wrongDelayMinutes = Math.round(
            cleanNumber(body.wrongDelayMinutes, '答错后再考间隔', { min: 1, max: 180 }),
          );
        }
        if (body.timeZone !== undefined) {
          const tz = cleanText(body.timeZone, '时区', { max: 60 });
          try {
            new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
          } catch {
            fail(400, '无法识别的时区');
          }
          db.settings.timeZone = tz;
        }
        if (body.rewards !== undefined) {
          const checked = validateRewardSettings(body.rewards, rewardSettingsOf(db));
          if (!checked.ok) fail(400, checked.error);
          db.settings.rewards = checked.settings;
          for (const student of db.students) {
            if (!student.rewards) {
              student.rewards = normalizeRewards(undefined, {
                masteredIds: masteredIdsOf(db, student.id),
                thresholds: checked.settings.growthThresholds,
                snakeLevels: checked.settings.snakeLevels,
                now: clock(),
                timeZone: db.settings.timeZone ?? 'Asia/Shanghai',
              });
            }
            const computed = computeStageIndex(
              masteryOf(student.id, db).learned,
              checked.settings.growthThresholds,
            );
            student.rewards.highestStageIndex = Math.max(
              Number(student.rewards.highestStageIndex) || 0,
              computed,
            );
          }
        }
        return db.settings;
      });
      return json(res, 200, { ok: true, settings: updated });
    }
    if (method === 'POST' && url.pathname === '/api/admin/reset') {
      store.reset();
      return json(res, 200, {
        ok: true,
        ...adminOverview(store.read(), clock()),
        storage: store.storageInfo(),
      });
    }
    return json(res, 404, { error: '没有这个 API' });
  }

  function serveStatic(req, res, url) {
    if (!fs.existsSync(distDir)) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('前端还没有构建：请先运行 pnpm build。');
    }
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      return res.end('Bad Request');
    }
    if (pathname === '/') pathname = '/index.html';
    let file = path.resolve(distDir, `.${pathname}`);
    if (!file.startsWith(distDir + path.sep) && file !== distDir) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    let stat = null;
    try {
      stat = fs.statSync(file);
    } catch {
      /* fall through to SPA index */
    }
    if (!stat || !stat.isFile()) {
      if (path.extname(pathname)) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }
      file = path.join(distDir, 'index.html');
    }
    let body;
    try {
      body = fs.readFileSync(file);
    } catch {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const isAsset = file.includes(`${path.sep}assets${path.sep}`);
    res.writeHead(200, {
      'content-type': staticMime(file),
      'content-length': body.length,
      'cache-control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  }

  function serveAvatarFile(req, res, url) {
    let name;
    try {
      name = decodeURIComponent(url.pathname.slice('/uploads/avatars/'.length));
    } catch {
      res.writeHead(400);
      return res.end('Bad Request');
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name)) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const file = path.join(uploadsDir, name);
    if (!file.startsWith(uploadsDir + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    let body;
    try {
      body = fs.readFileSync(file);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    res.writeHead(200, {
      'content-type': staticMime(file),
      'content-length': body.length,
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    let url;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400);
      return res.end('Bad Request');
    }
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type');
    }
    if (method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    if (url.pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
        return json(res, 405, { error: '不支持这个请求方法' });
      }
      try {
        await handleApi(req, res, url);
      } catch (error) {
        if (res.headersSent) {
          res.destroy();
          return;
        }
        if (error instanceof HttpError) return json(res, error.status, { error: error.message });
        console.error('[api] unexpected error:', error);
        return json(res, 500, { error: '服务打了个小盹，请再试一次' });
      }
      return;
    }
    if ((method === 'GET' || method === 'HEAD') && url.pathname.startsWith('/uploads/avatars/')) {
      return serveAvatarFile(req, res, url);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' });
      return res.end('Method Not Allowed');
    }
    return serveStatic(req, res, url);
  });

  return {
    server,
    store,
    tts,
    pronounce,
    lexicon,
    xinhua,
    buildPlan,
    adminOverview: () => ({
      ...adminOverview(store.read(), clock()),
      storage: store.storageInfo(),
    }),
  };
}

// 保持 Node 原生默认导出的命名兼容；此文件不产生其它副作用。
export { CODE_TO_LABEL };
