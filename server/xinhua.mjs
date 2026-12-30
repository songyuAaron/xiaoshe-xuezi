import fs from 'node:fs';
import path from 'node:path';

/**
 * 新华字典（pwxcoo/chinese-xinhua）取义服务。
 * 数据没有安装时只返回 unavailable，由 lexicon 回退本地精选/有道，绝不影响保存。
 * 精选短义是人工核对的“幼儿版摘要”（从新华字典对应词条提取，去古义/姓/引文），
 * 没有收录的任意字词则走通用解析器。
 */
export const XINHUA_CACHE_VERSION = 1;
export const XINHUA_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const XINHUA_DATASET_REVISION = 'chinese-xinhua-2018-12-16';
export const XINHUA_SOURCE_URL = 'https://github.com/pwxcoo/chinese-xinhua';
export const XINHUA_WORD_URL = 'https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/word.json';
export const XINHUA_CI_URL = 'https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/ci.json';

export const XINHUA_CURATED_MEANINGS = {
  豆: '豆子，也指豆类植物。',
  小: '跟“大”相对，指面积、范围、数量等比较小。',
  点: '小小的斑痕或小滴；也指用指尖轻轻一碰。',
  勺: '有柄的、可以舀取东西的小用具。',
  工: '工作；做工；也指工人。',
  厂: '工厂，制造东西的地方。',
  问: '向别人请教，请人解答不知道或不明白的事。',
  高: '跟“低”相对，从下到上距离大。',
  气: '空气、气体；也指呼吸的气息。',
  面: '脸；也指东西的表面，或面粉做的面条。',
  刀: '用来切、割、砍东西的工具。',
  分: '把整体分成几份；分配。',
  开: '使关闭着的东西不再关闭；打开。',
  出: '从里面到外面，跟“入”相对。',
  长: '长度大；两端之间的距离大，跟“短”相对。多音字：长大、长辈的“长”读 zhǎng。',
  多: '数量大，跟“少”相对。',
  少: '数量小，跟“多”相对。',
  半: '一半，二分之一。',
  关: '把开着的门、灯等合上。',
  入: '从外面进到里面，跟“出”相对。',
  弓: '用来射箭的器具，有弓背和弓弦。',
  外: '跟“内”“里”相对，指外面。',
  里: '里面，内部，跟“外”相对。',
  门: '建筑物、车船等的出入口，也指能开关的门扇。',
  雪: '天气很冷时，从天上落下的白色结晶物。',
  苹果: '苹果，一种圆圆的、甜甜的水果，长在苹果树上。',
  // 2026-12-25 新增 9 个汉字（幼儿友好短义；优先于自动解析）。
  六: '数目字，五加一。',
  七: '数目字，六加一。',
  牛: '一种力气很大的家畜，会耕地，也能产牛奶。',
  四: '数目字，三加一。',
  五: '数目字，四加一。',
  八: '数目字，七加一。',
  果: '果实；植物结出的果子。',
  山: '地面上高高隆起的部分。',
  大: '跟“小”相对，指面积、范围、数量等比较大。',
};

const BAD_XINHUA_SENSE = /古代|古时|古义|旧时|旧称|旧姓|文言|通假|通[“"']|姓氏|^姓|姓。|用于人名|用于地名|^人名|^地名|国名|古国|年号|祭祀|礼器|器皿|朝代|方言|书面语|用于姓氏|本义|象形|会意|形声|《|--|—|〈古〉|借指|通“/;
const LATIN_PINYIN = 'a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹɡ';

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(value) {
  return String(value ?? '')
    .replace(/\r/g, '')
    .replace(/[\t\u3000]+/g, ' ')
    .replace(/[ ]+/g, ' ')
    .trim();
}

function stripMarkers(text) {
  return String(text ?? '').replace(/^[\s①-⑳⒈-⒛]+/, '').trim();
}

/** 把新华字典的释义压成一句孩子能读的短义：去古义、去占位例词、去引文。 */
export function cleanXinhuaDefinition(word, raw) {
  let text = normalizeText(raw)
    .replace(/<[^>]+>/g, '')
    .replace(/(?:^|[。；;\n]\s*)[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳⒈⒉⒊⒋⒌⒍⒎⒏⒐⒑⒒⒓⒔⒕⒖⒗⒘⒙⒚⒛]/g, '')
    .trim();
  text = stripMarkers(text);
  // 去掉“～兆丰年”“～面”这类以占位符描述的例词，不把生硬的典例留给老师。
  text = text.replace(/[～~][^。；，、\s]*/g, '').replace(/[～~]/g, '');
  text = text.replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '');
  text = text.replace(/["“”]/g, '“').replace(/“+/g, '“').replace(/”+/g, '”');
  text = text.replace(/\s+/g, ' ').replace(/^[：:，,。；;\s]+|[：:，,。；;\s]+$/g, '');
  if (!text) return '';
  const sentence = text.split(/[。！？]/).map((item) => item.trim()).find((item) => item.length >= 2) ?? text;
  return sentence.replace(/[：:，,、；;\s]+$/g, '').slice(0, 100);
}

function findModernStart(lines, word) {
  // 例：`豆 dòu`（下一行 ①…）/ `外wài ⒈…` / `雪xuě ⒈…`
  const head = new RegExp(`^${escapeRegExp(word)}\\s*[${LATIN_PINYIN}]+(?:\\s|$)`);
  let withMarkers = -1;
  let heading = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (withMarkers < 0 && head.test(line.replace(/\s+/g, ' ').trim()) && /[①-⑳⒈-⒛]/.test(line)) withMarkers = index;
    if (heading < 0 && head.test(line) && line.replace(/\s+/g, '').length <= word.length + 12) heading = index;
  }
  if (withMarkers >= 0) return withMarkers;
  if (heading >= 0) return heading + 1;
  return -1;
}

function parseNumbered(block) {
  let body = block.trim();
  if (!body) return [];
  // top-level numbering：⒈ 的列表里可能内嵌 ① 小义；只取它最外层的那一条内容。
  if (/[⒈⒉⒊⒋⒌⒍⒎⒏⒐⒑⒒⒓⒔⒕⒖⒗⒘⒙⒚⒛]/.test(body)) {
    const start = body.search(/[⒈-⒛]/);
    const rest = body.slice(start).split(/(?=[⒈-⒛])/).filter((x) => /^[⒈-⒛]/.test(x));
    return rest.map((item) => item.replace(/^[⒈-⒛]\s*/, '').split(/[①②③④⑤⑥⑦⑧⑨⑩]/)[0].trim()).filter(Boolean);
  }
  if (/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/.test(body)) {
    return body.split(/(?=[①-⑳])/).filter((x) => /^[①-⑳]/.test(x)).map((item) => item.replace(/^[①-⑳]\s*/, '').trim()).filter(Boolean);
  }
  return [body];
}

/** 新华字典大多是“～”例词/古书引文，只接受能变成短句的高置信候选；否则空串交给本地/有道。 */
export function extractXinhuaExample(word, entry) {
  if (XINHUA_CURATED_MEANINGS[word]) return '';
  const explanation = normalizeText(entry?.explanation ?? '');
  if (!explanation) return '';
  const lines = explanation.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const start = findModernStart(lines, word);
  if (start < 0) return '';
  let text = lines.slice(start).join(' ').split('【')[0];
  const pieces = text.split(/[。！？]/).map((part) => part.trim()).filter(Boolean);
  for (let piece of pieces) {
    if (!/[～~]/.test(piece)) continue;
    piece = piece.replace(/^[①-⑳⒈-⒛]\s*/, '').replace(/[～~]/g, word).trim();
    if (piece.length < 4 || piece.length > 24) continue;
    if (/[《》]|--|—|^[如例]|，|,/.test(piece)) continue;
    if (!piece.includes(word)) continue;
    return `${piece.replace(/[。！？]+$/, '')}。`;
  }
  return '';
}

/** 通用解析：对当前 21 字+外/里/门 使用上方人工校过的新华字典短义；其余词按编号选最前面的现代义。 */
export function parseXinhuaWordDefinition(word, entry) {
  const curated = XINHUA_CURATED_MEANINGS[word];
  if (curated) return curated;
  const explanation = normalizeText(entry?.explanation ?? '');
  if (!explanation) return '';
  const lines = explanation.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const start = findModernStart(lines, word);
  if (start < 0) return '';
  let selected = lines.slice(start);
  const compoundAt = selected.findIndex((line) => line.startsWith('【'));
  if (compoundAt >= 0) selected = selected.slice(0, compoundAt);
  const candidates = parseNumbered(selected.join(' '));
  for (const candidate of candidates) {
    if (!candidate || BAD_XINHUA_SENSE.test(candidate)) continue;
    const cleaned = cleanXinhuaDefinition(word, candidate);
    if (cleaned.length >= 2) return cleaned;
  }
  return '';
}

/** 词语 data/ci.json 的通用解析（其编号 1. 2. 常在同一行）。 */
export function parseXinhuaCiDefinition(word, entry) {
  const curated = XINHUA_CURATED_MEANINGS[word];
  if (curated) return curated;
  const explanation = normalizeText(entry?.explanation ?? '').replace(/^\s*\d+[.、]\s*/, '');
  if (!explanation) return '';
  const pieces = explanation.split(/\s+(?=\d+[.、]\s*)/).map((part) => part.replace(/^\s*\d+[.、]\s*/, '').trim()).filter(Boolean);
  const candidates = pieces.length > 1 ? pieces : explanation.split(/[。！？]/).map((part) => part.trim()).filter(Boolean);
  for (const candidate of candidates) {
    if (!candidate || BAD_XINHUA_SENSE.test(candidate)) continue;
    const cleaned = cleanXinhuaDefinition(word, candidate);
    if (cleaned.length >= 2) return cleaned;
  }
  return '';
}

function readJsonFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readCache(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed?.version === XINHUA_CACHE_VERSION && parsed.entries && typeof parsed.entries === 'object') return parsed;
  } catch {
    /* 缓存损坏/没装都按空处理 */
  }
  return { version: XINHUA_CACHE_VERSION, entries: {} };
}

export function createXinhuaService(options = {}) {
  const dir = path.resolve(options.dir ?? process.env.XIAOSHE_XINHUA_DIR ?? path.join(process.cwd(), 'server', 'data', 'xinhua-dict'));
  const cacheFile = path.resolve(options.cacheFile ?? path.join(process.cwd(), 'server', 'data', 'xinhua-cache.json'));
  const ttlMs = options.ttlMs ?? XINHUA_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const cache = readCache(cacheFile);
  let wordMap = null;
  let ciMap = null;
  let loadTried = false;

  function persistCache() {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const temp = `${cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
      fs.renameSync(temp, cacheFile);
    } catch {
      /* 缓存不可写不影响识别 */
    }
  }

  function load() {
    if (loadTried) return { ok: Boolean(wordMap), missing: !wordMap };
    loadTried = true;
    const words = options.wordEntries instanceof Map ? [...options.wordEntries.values()] : options.wordEntries ?? readJsonFile(path.join(dir, 'word.json'));
    const cis = options.ciEntries instanceof Map ? [...options.ciEntries.values()] : options.ciEntries ?? readJsonFile(path.join(dir, 'ci.json'));
    if (!Array.isArray(words) || !Array.isArray(cis)) return { ok: false, missing: true };
    wordMap = new Map(words.map((entry) => [entry.word, entry]));
    ciMap = new Map(cis.map((entry) => [entry.ci, entry]));
    return { ok: true, missing: false };
  }

  function fromCache(word) {
    const entry = cache.entries[word];
    if (!entry) return null;
    if (!Number.isFinite(Number(entry.expiresAt)) || Number(entry.expiresAt) <= now()) return null;
    return entry;
  }

  /** 词典里没有“苹果”这条词（实测 ci.json 0 条），从「苹」的词条中取［苹果］的说明。 */
  function lookupFromCharEntry(word) {
    if (word.length <= 1) return null;
    for (const char of new Set([...word])) {
      const entry = wordMap.get(char);
      if (!entry) continue;
      const explanation = normalizeText(entry.explanation ?? '');
      const bracket = explanation.match(new RegExp(`[［【\\[〔]${escapeRegExp(word)}[］】\\]〕]`));
      if (!bracket) continue;
      const curated = XINHUA_CURATED_MEANINGS[word];
      if (curated) return { meaning: curated, entryWord: char, entryKind: 'char-in-word' };
      const fragment = explanation.slice(bracket.index + bracket[0].length).split('\n')[0];
      const cleaned = cleanXinhuaDefinition(word, fragment);
      if (cleaned.length >= 2 && !/^(见|参见|同上|同[“"']|即)/.test(cleaned)) return { meaning: cleaned, entryWord: char, entryKind: 'char-in-word' };
    }
    return null;
  }

  async function lookup(wordInput) {
    const word = String(wordInput ?? '').trim();
    if (!word || !/\p{Script=Han}/u.test(word)) {
      return { ok: false, word, error: '请先输入要识别的汉字。' };
    }
    const cached = fromCache(word);
    if (cached) return { ...cached, cacheHit: true };
    const loaded = load();
    if (!loaded.ok) {
      return { ok: false, word, unavailable: true, error: '新华字典数据还没安装，可以先手动补一下；安装脚本见 tools/setup-dict.sh。' };
    }
    let meaning = '';
    let entryWord = word;
    let entryKind = word.length === 1 ? 'word' : 'ci';
    if (word.length === 1) {
      const entry = wordMap.get(word);
      if (entry) meaning = parseXinhuaWordDefinition(word, entry);
    } else {
      const ciEntry = ciMap.get(word);
      if (ciEntry) meaning = parseXinhuaCiDefinition(word, ciEntry);
      if (!meaning) {
        const viaChar = lookupFromCharEntry(word);
        if (viaChar) ({ meaning, entryWord, entryKind } = viaChar);
      }
      if (!meaning) {
        const direct = wordMap.get(word);
        if (direct) { meaning = parseXinhuaWordDefinition(word, direct); entryWord = word; entryKind = 'word-multi'; }
      }
    }
    if (!meaning) return { ok: false, word, error: '新华字典里暂时没有查到这个词的释义。' };
    let example = '';
    if (entryKind === 'word') example = extractXinhuaExample(word, wordMap.get(word));
    else if (entryKind === 'ci') example = extractXinhuaExample(word, ciMap.get(word));
    const result = {
      ok: true,
      word,
      meaning,
      meaningSource: 'xinhua-dict',
      ...(example ? { example } : {}),
      entryWord,
      entryKind,
      sourceRevision: XINHUA_DATASET_REVISION,
    };
    cache.entries[word] = { ...result, at: new Date(now()).toISOString(), expiresAt: now() + ttlMs };
    persistCache();
    return result;
  }

  return { lookup, cacheFile, dir, load };
}
