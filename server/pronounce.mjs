import fs from 'node:fs';
import path from 'node:path';
import { pinyin } from 'pinyin-pro';

const HAN_RE = /\p{Script=Han}/u;
const ENGLISH_WORD_RE = /^[a-z][a-z'’-]*$/i;
const MAX_WORD_LENGTH = 60;

/**
 * 本地 IPA 词典：优先本地、零外发；未知英文才请求 dictionaryapi.dev。
 * 全部为常见、可核对的音标；同一词以首次成功结果缓存。
 */
export const LOCAL_IPA = {
  apple: '/ˈæpəl/',
  banana: '/bəˈnɑːnə/',
  cat: '/kæt/',
  dog: '/dɔːɡ/',
  egg: '/eɡ/',
  fish: '/fɪʃ/',
  girl: '/ɡɜːrl/',
  boy: '/bɔɪ/',
  milk: '/mɪlk/',
  red: '/red/',
  blue: '/bluː/',
  sun: '/sʌn/',
  moon: '/muːn/',
  star: '/stɑːr/',
  tree: '/triː/',
  book: '/bʊk/',
  hand: '/hænd/',
  happy: '/ˈhæpi/',
  water: '/ˈwɔːtər/',
  bird: '/bɜːrd/',
  dance: '/dæns/',
  orange: '/ˈɒrɪndʒ/',
};

export class LookupError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'LookupError';
    this.status = status;
  }
}

/** pinyin-pro 覆盖任意汉字/词组，带声调，多音字按词组语境（长 / 长大 / 长度）。 */
export function hanziPronunciation(word, type = 'word') {
  const text = String(word ?? '').trim();
  if (!text) throw new LookupError(400, '请先输入要识别读音的汉字。');
  if (Array.from(text).length > MAX_WORD_LENGTH) {
    throw new LookupError(400, '要识别的汉字或词语有点长，请控制在 60 个字以内。');
  }
  if (!HAN_RE.test(text)) {
    throw new LookupError(400, '这里需要输入汉字或词语哦。');
  }
  try {
    const reading = pinyin(text, { toneType: 'symbol', type: 'array' }).join(' ').trim();
    if (!reading) throw new Error('empty');
    return { type, word: text, phonetic: reading, source: 'pinyin-pro' };
  } catch {
    throw new LookupError(200, '这个词语暂时没有识别出来，可以手动补一下拼音。');
  }
}

export function normalizeEnglishWord(value) {
  const word = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!word) throw new LookupError(400, '请先输入要识别音标的英文单词。');
  if (word.length > MAX_WORD_LENGTH) {
    throw new LookupError(400, '要识别的英文单词有点长，请控制在 60 个字符以内。');
  }
  if (!ENGLISH_WORD_RE.test(word)) {
    throw new LookupError(400, '这里只能输入一个英文单词（字母、连字符或撇号）。');
  }
  return word;
}

function normalizeIpa(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return '';
  if (/^\/.*\/$/.test(text)) return text;
  return `/${text.replace(/^[\/\[]/, '').replace(/[\/\]]$/, '')}/`;
}

function readCacheFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean = {};
    for (const [word, value] of Object.entries(parsed)) {
      if (typeof word === 'string' && value && typeof value === 'object' && typeof value.phonetic === 'string') {
        clean[word] = value;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function createPronunciationService(options = {}) {
  const cacheFile = path.resolve(options.cacheFile ?? path.join(process.cwd(), 'server', 'data', 'ipa-cache.json'));
  const fetcher = options.fetch ?? globalThis.fetch?.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? 6000;
  const now = options.now ?? (() => Date.now());
  const cache = readCacheFile(cacheFile);

  function persistCache() {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const temporary = `${cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
      fs.renameSync(temporary, cacheFile);
    } catch {
      /* 缓存写不进去也不影响本次识别；下次重新查即可 */
    }
  }

  function remember(word, phonetic, source) {
    cache[word] = { phonetic, source, at: new Date(now()).toISOString() };
    persistCache();
  }

  async function lookupEnglish(wordInput) {
    const word = normalizeEnglishWord(wordInput);
    const local = LOCAL_IPA[word];
    if (local) return { ok: true, type: 'english', word, phonetic: local, source: 'local-ipa' };
    if (cache[word]?.phonetic) {
      return { ok: true, type: 'english', word, phonetic: cache[word].phonetic, source: 'cache' };
    }
    if (typeof fetcher !== 'function') {
      return { ok: false, type: 'english', word, phonetic: '', error: '暂时查不到这个单词的音标，请手动补一下。' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;
      const response = await fetcher(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        return {
          ok: false,
          type: 'english',
          word,
          phonetic: '',
          error: response.status === 404
            ? '没有查到这个英文单词的音标，请手动补一下。'
            : '音标小字典暂时没有回应，请稍后再试或手动补一下。',
        };
      }
      const data = await response.json();
      let phonetic = '';
      if (Array.isArray(data)) {
        for (const entry of data) {
          if (entry && typeof entry.phonetic === 'string' && entry.phonetic.trim()) {
            phonetic = entry.phonetic;
            break;
          }
          for (const item of entry?.phonetics ?? []) {
            if (typeof item?.text === 'string' && item.text.trim()) {
              phonetic = item.text;
              break;
            }
          }
          if (phonetic) break;
        }
      }
      const normalized = normalizeIpa(phonetic);
      if (!normalized) {
        return { ok: false, type: 'english', word, phonetic: '', error: '没有查到这个英文单词的音标，请手动补一下。' };
      }
      remember(word, normalized, 'dictionaryapi');
      return { ok: true, type: 'english', word, phonetic: normalized, source: 'dictionaryapi' };
    } catch {
      return { ok: false, type: 'english', word, phonetic: '', error: '音标小字典暂时没有回应，请稍后再试或手动补一下。' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookup(type, word) {
    if (type === 'hanzi') {
      const result = hanziPronunciation(word, type);
      return { ok: true, ...result };
    }
    if (type === 'english') return lookupEnglish(word);
    throw new LookupError(400, '请选择要识别的类型：汉字或英文。');
  }

  return { lookup, cacheFile };
}

/**
 * 旧数据/种子加载时只补空字段或已知默认值的单字校正，不覆盖老师手动填过的读音。
 * 返回是否有改动，交给 migrateDb 统一持久化。
 */
export function fillMissingPronunciations(db) {
  let changed = false;
  for (const item of Array.isArray(db.knowledge) ? db.knowledge : []) {
    if (!item || typeof item.word !== 'string') continue;
    const current = typeof item.phonetic === 'string' ? item.phonetic.trim() : '';
    if (!current && item.type === 'hanzi') {
      try {
        item.phonetic = pinyin(item.word, { toneType: 'symbol', type: 'array' }).join(' ');
        changed = true;
      } catch {
        /* 留给老师手动补 */
      }
      continue;
    }
    if (!current && item.type === 'english') {
      const local = LOCAL_IPA[item.word.trim().toLowerCase()];
      if (local) {
        item.phonetic = local;
        changed = true;
      }
    }
    // 仅旧的默认 banana 拼法统一到用户示例的英式 IPA；不碰其它教师手改值。
    if (item.type === 'english' && item.word === 'banana' && current === '/bəˈnænə/') {
      item.phonetic = LOCAL_IPA.banana;
      changed = true;
    }
  }
  return changed;
}
