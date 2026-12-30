import fs from 'node:fs';
import path from 'node:path';
import { createSeed } from './seed.mjs';

/** 词典缓存 schema 与 TTL：成功结果留 30 天，失败结果留 5 分钟，避免反复打外部服务。 */
export const LEXICON_CACHE_VERSION = 3;
export const LEXICON_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LEXICON_FAILURE_TTL_MS = 5 * 60 * 1000;
export const LEXICON_TIMEOUT_MS = 6500;

/**
 * 本地精选释义/例句：当前 seed 的 42 个词原样保留，再补 3 个高频教学词。
 * 本地命中永远不发外部请求；教师已有 42 词的释义/例句就是这里的标准答案。
 */
const EXTRA_LOCAL_ENTRIES = [
  { type: 'hanzi', word: '苹果', meaning: '苹果，一种圆圆的、甜甜的水果，长在苹果树上。', example: '我吃了一个红苹果。' },
  { type: 'hanzi', word: '外', meaning: '跟“内”“里”相对，指外面。', example: '外面下雨了，我们快回家吧。' },
  { type: 'hanzi', word: '里', meaning: '里面，内部，跟“外”相对。', example: '盒子里装着一颗糖。' },
  { type: 'hanzi', word: '门', meaning: '建筑物、车船等的出入口，也指能开关的门扇。', example: '请把门轻轻关上。' },
  { type: 'hanzi', word: '雪', meaning: '天气很冷时，从天上落下的白色结晶物。', example: '下雪了，地上白茫茫的。' },
  { type: 'english', word: 'orange', meaning: '橙子；橙色', example: 'I eat an orange.', exampleTranslation: '我吃一个橙子。' },
  { type: 'english', word: 'tiger', meaning: '老虎', example: 'The tiger is big and strong.', exampleTranslation: '老虎又大又强壮。' },
];

function localKey(type, word) {
  return `${type}:${String(word ?? '').trim().toLowerCase()}`;
}

const localLexicon = new Map();
for (const item of createSeed(0).knowledge) {
  localLexicon.set(localKey(item.type, item.word), {
    meaning: String(item.meaning ?? '').trim(),
    example: String(item.example ?? '').trim(),
  });
}
for (const item of EXTRA_LOCAL_ENTRIES) {
  localLexicon.set(localKey(item.type, item.word), {
    meaning: item.meaning,
    example: item.example,
    ...(item.exampleTranslation ? { exampleTranslation: item.exampleTranslation } : {}),
  });
}

export function getLocalLexicon(type, word) {
  const item = localLexicon.get(localKey(type, word));
  return item ? { ...item } : null;
}

const BAD_CHINESE_SENSE = /古代|古时|旧时|文言|通假|通[“"']|姓氏|^姓|姓。|用于人名|用于地名|^人名|^地名|国名|古国|年号|祭祀|礼器|器皿|朝代|旧称|旧姓|方言|书面语|用于姓氏/;
const POS_LABEL = /^(?:n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|abbr|aux|modal)\.\s*/i;
const ENGLISH_WORD_RE = /^[a-z][a-z'’-]*$/i;

function stripHtml(value) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function trimSentence(value) {
  const text = stripHtml(value).replace(/[.。!！?？]+$/g, '').trim();
  if (!text) return '';
  return text;
}

export function normalizeWordForLexicon(type, wordInput) {
  const raw = String(wordInput ?? '').trim();
  if (type === 'hanzi') {
    if (!raw || !/\p{Script=Han}/u.test(raw)) return { ok: false, error: '请先输入要识别的汉字。' };
    return { ok: true, word: raw.slice(0, 60) };
  }
  if (type === 'english') {
    const word = raw.toLowerCase().replace(/\s+/g, ' ');
    if (!word || !ENGLISH_WORD_RE.test(word) || word.length > 60) return { ok: false, error: '这里只能输入一个英文单词。' };
    return { ok: true, word };
  }
  return { ok: false, error: '请选择要识别的类型：汉字或英文。' };
}

function simplifyChineseDefinition(word, definition) {
  let text = stripHtml(definition).replace(/[；;]+$/g, '').trim();
  if (!text) return '';
  // 词典里常见的“果实也叫苹果，圆形，味甜……”保留更短、孩子能懂的后半句。
  const alias = text.indexOf(`也叫${word}`);
  if (alias >= 0) text = word + text.slice(alias + 2 + word.length);
  text = text.replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();
  const clauses = text.split(/[，,；;]/).map((part) => part.trim()).filter(Boolean);
  if (clauses.length > 4) text = clauses.slice(0, 4).join('，');
  return text.replace(/[。.]+$/g, '').slice(0, 100);
}

export function parseYoudaoChinese(word, data) {
  const senses = [];
  let order = 0;
  for (const entry of data?.newhh?.dataList ?? []) {
    for (const sense of entry?.sense ?? []) {
      const defs = Array.isArray(sense?.def) ? sense.def : [];
      for (const definition of defs) {
        order += 1;
        const raw = stripHtml(definition);
        if (!raw || BAD_CHINESE_SENSE.test(raw)) continue;
        const examples = Array.isArray(sense?.examples)
          ? sense.examples.map(stripHtml).filter(Boolean)
          : [];
        const meaningCandidate = simplifyChineseDefinition(word, raw);
        let score = 0;
        if (examples.length > 0) score += 12;
        if (meaningCandidate.length <= 16) score += 8;
        else if (meaningCandidate.length <= 30) score += 3;
        else if (meaningCandidate.length > 46) score -= 8;
        if (meaningCandidate.includes(word)) score += 4;
        // 词典按常用度排序；给靠前的常用义加分，避免“长度/长处”压过“长短的长”。
        score += Math.max(0, 24 - order * 4);
        senses.push({ raw: meaningCandidate, examples, score });
      }
    }
  }
  senses.sort((a, b) => b.score - a.score);
  if (senses.length === 0) return { meaning: '', example: '', exampleTranslation: '' };
  const selected = senses[0];
  const meaning = selected.raw;
  let example = selected.examples
    .map(trimSentence)
    .find((text) => text.length >= 4 && text.length <= 20 && text.includes(word)) ?? '';
  let exampleTranslation = '';
  if (!example) {
    const pairs = Array.isArray(data?.blng_sents_part?.['sentence-pair'])
      ? data.blng_sents_part['sentence-pair']
      : [];
    const candidates = pairs
      .map((pair) => ({ sentence: trimSentence(pair?.sentence), translation: trimSentence(pair?.['sentence-translation']) }))
      .filter((pair) => pair.sentence.includes(word) && pair.sentence.length <= 36)
      .sort((a, b) => a.sentence.length - b.sentence.length);
    example = candidates[0]?.sentence ?? '';
    exampleTranslation = candidates[0]?.translation ?? '';
  }
  if (!example) example = `我会读“${word}”这个字。`;
  if (example && !/[。！？]$/.test(example)) example += '。';
  return { meaning, example, exampleTranslation };
}

function cleanEnglishMeaning(word, translations) {
  const cleaned = [];
  for (const raw of translations) {
    const withoutHtml = stripHtml(raw).replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '');
    const withoutPos = withoutHtml.replace(POS_LABEL, '').trim();
    for (let chunk of withoutPos.split(/[；;]/)) {
      chunk = chunk.trim();
      if (!chunk) continue;
      if (/(人名|地名|姓氏|旧时|旧称|比喻|俚语|方言)/.test(chunk)) continue;
      if (/^[a-z]\.\s/i.test(chunk)) continue;
      // 取最常用的一小口：逗号隔开的一串只保留第一条/前两条关键义。
      const parts = chunk.split(/[，,]/).map((part) => part.trim()).filter(Boolean);
      let meaning = parts.slice(0, 2).join('；');
      if (meaning === '橙' || meaning === '柑橘' || meaning === '橙；柑橘') meaning = '橙子';
      if (meaning.length > 28) meaning = meaning.slice(0, 28);
      if (meaning) cleaned.push(meaning);
    }
  }
  // 词典义项按常见度排序；学龄前只取最常用的第一条，去掉 n./v. 等标签和生僻义。
  const unique = [...new Set(cleaned)];
  return (unique[0] ?? '').slice(0, 60);
}

export function parseYoudaoEnglish(word, data) {
  const wordEntry = data?.ec?.word?.[0];
  const rawTranslations = [];
  for (const group of wordEntry?.trs ?? []) {
    for (const tr of group?.tr ?? []) {
      const items = tr?.l?.i;
      if (Array.isArray(items)) {
        for (const item of items) if (typeof item === 'string') rawTranslations.push(item);
      } else if (typeof items === 'string') rawTranslations.push(items);
      if (typeof tr?.l?.['#tran'] === 'string') rawTranslations.push(tr.l['#tran']);
    }
  }
  const meaning = cleanEnglishMeaning(word, rawTranslations);
  const pairs = Array.isArray(data?.blng_sents_part?.['sentence-pair'])
    ? data.blng_sents_part['sentence-pair']
    : [];
  const candidates = pairs
    .map((pair) => ({
      sentence: trimSentence(pair?.sentence),
      translation: trimSentence(pair?.['sentence-translation']),
    }))
    .filter((pair) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(pair.sentence))
    .filter((pair) => pair.sentence.length >= 8 && pair.sentence.length <= 80)
    .sort((a, b) => a.sentence.length - b.sentence.length);
  let example = candidates[0]?.sentence ?? '';
  let exampleTranslation = candidates[0]?.translation ?? '';
  if (example && !/[.!?]$/.test(example)) example += '.';
  if (!example) {
    example = `I like ${word}.`;
    exampleTranslation = `我喜欢${word}。`;
  }
  return { meaning, example, exampleTranslation };
}

export function parseYoudaoLexicon(type, word, data) {
  if (type === 'hanzi') return parseYoudaoChinese(word, data);
  if (type === 'english') return parseYoudaoEnglish(word, data);
  return { meaning: '', example: '', exampleTranslation: '' };
}

function emptyCache() {
  return { version: LEXICON_CACHE_VERSION, entries: {} };
}

function readCacheFile(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw?.version === LEXICON_CACHE_VERSION && raw.entries && typeof raw.entries === 'object') {
      return raw;
    }
  } catch {
    /* 缓存损坏按空处理，不影响识别 */
  }
  return emptyCache();
}

export function createLexiconService(options = {}) {
  const cacheFile = path.resolve(options.cacheFile ?? path.join(process.cwd(), 'server', 'data', 'lexicon-cache.json'));
  const fetcher = Object.prototype.hasOwnProperty.call(options, 'fetch') ? options.fetch : globalThis.fetch?.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? LEXICON_TIMEOUT_MS;
  const ttlMs = options.ttlMs ?? LEXICON_TTL_MS;
  const failureTtlMs = options.failureTtlMs ?? LEXICON_FAILURE_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const cache = readCacheFile(cacheFile);
  const local = options.localLexicon ?? localLexicon;
  const xinhua = options.xinhua ?? null;

  function persist() {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const temp = `${cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
      fs.renameSync(temp, cacheFile);
    } catch {
      /* 缓存不可写不影响本次识别 */
    }
  }

  function localLookup(type, word) {
    const entry = local instanceof Map ? local.get(localKey(type, word)) : local?.[localKey(type, word)];
    if (!entry) return null;
    const found = { ...entry };
    if (!found.meaning || !found.example) return null;
    return found;
  }

  function freshEntry(key) {
    const entry = cache.entries[key];
    if (!entry) return null;
    if (!Number.isFinite(Number(entry.expiresAt)) || Number(entry.expiresAt) <= now()) return null;
    return entry;
  }

  function remember(key, entry, ok) {
    cache.entries[key] = {
      ...entry,
      at: new Date(now()).toISOString(),
      expiresAt: now() + (ok ? ttlMs : failureTtlMs),
    };
    persist();
  }

  async function fetchYoudao(type, word) {
    if (typeof fetcher !== 'function') {
      return { ok: false, error: '释义小助手暂时没有连接，可以手动补一下中文释义和例句。' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(word)}`;
      const response = await fetcher(url, { method: 'GET', headers: { accept: 'application/json' }, signal: controller.signal });
      if (!response?.ok) {
        return {
          ok: false,
          error: response?.status === 404
            ? '没有查到这个词的释义和例句，可以手动补一下。'
            : '释义小助手暂时没有回应，可以手动补一下中文释义和例句。',
        };
      }
      const data = await response.json().catch(() => null);
      return { ok: true, ...parseYoudaoLexicon(type, word, data) };
    } catch {
      return { ok: false, error: '释义小助手暂时没有回应，可以手动补一下中文释义和例句。' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookup(type, wordInput) {
    const normalized = normalizeWordForLexicon(type, wordInput);
    if (!normalized.ok) return { ok: false, type, word: String(wordInput ?? '').trim(), meaning: '', example: '', error: normalized.error };
    const word = normalized.word;
    const key = localKey(type, word);

    // 先看组合缓存：命中时保留原来源，但 source='cache' 兼容旧调用（cacheHit 可区分）。
    const cached = freshEntry(key);
    if (cached) {
      if (cached.ok) {
        const { at: _at, expiresAt: _expiresAt, ...value } = cached;
        return { ...value, type, word, source: 'cache', cacheHit: true };
      }
      return { ok: false, type, word, meaning: '', example: '', error: cached.error || '暂时没查到释义和例句，可以手动补一下。', source: 'cache-negative' };
    }

    // 中文释义主源：新华字典（汉字 word.json；多字词 ci.json；苹果等缺失词条的实词从单字词条抽取）。
    if (type === 'hanzi' && xinhua) {
      let fromXinhua = null;
      try {
        fromXinhua = await xinhua.lookup(word);
      } catch {
        fromXinhua = null;
      }
      if (fromXinhua?.ok && fromXinhua.meaning) {
        const localEntry = localLookup(type, word);
        let example = fromXinhua.example ?? '';
        let exampleSource = example ? 'xinhua-dict' : null;
        let exampleTranslation = '';
        if (!example) {
          example = localEntry?.example ?? '';
          exampleTranslation = localEntry?.exampleTranslation ?? '';
          exampleSource = example ? 'local-lexicon' : null;
        }
        if (!example) {
          const youdao = await fetchYoudao(type, word);
          if (youdao.ok && youdao.example) {
            example = youdao.example;
            exampleTranslation = youdao.exampleTranslation ?? '';
            exampleSource = 'youdao';
          }
        }
        const result = {
          ok: true,
          type,
          word,
          meaning: fromXinhua.meaning,
          meaningSource: 'xinhua-dict',
          example,
          ...(example ? { exampleSource } : {}),
          ...(exampleTranslation ? { exampleTranslation } : {}),
          source: 'xinhua-dict',
          ...(fromXinhua.entryWord && fromXinhua.entryWord !== word ? { xinhuaEntryWord: fromXinhua.entryWord } : {}),
          ...(fromXinhua.entryKind ? { xinhuaEntryKind: fromXinhua.entryKind } : {}),
        };
        remember(key, result, true);
        return result;
      }
    }

    const localEntry = localLookup(type, word);
    if (localEntry) {
      return {
        ok: true,
        type,
        word,
        ...localEntry,
        source: 'local-lexicon',
        meaningSource: 'local-lexicon',
        exampleSource: 'local-lexicon',
      };
    }

    const youdao = await fetchYoudao(type, word);
    if (!youdao.ok || !youdao.meaning || !youdao.example) {
      const error = youdao.error || '没有查到合适的释义或例句，可以手动补一下。';
      remember(key, { ok: false, error }, false);
      return { ok: false, type, word, meaning: youdao.meaning || '', example: youdao.example || '', error };
    }
    const result = {
      ok: true,
      type,
      word,
      meaning: youdao.meaning,
      meaningSource: 'youdao',
      example: youdao.example,
      exampleSource: 'youdao',
      ...(youdao.exampleTranslation ? { exampleTranslation: youdao.exampleTranslation } : {}),
      source: 'youdao',
    };
    remember(key, result, true);
    return result;
  }

  return { lookup, cacheFile };
}
