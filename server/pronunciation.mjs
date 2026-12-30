/**
 * 朗读用发音表（2026-12-25 全量审校）。
 *
 * - 只改发给 TTS 的 ttsText，不改知识库/页面上的显示 word；
 * - 当前收录词库 30 个 seed 汉字 + 扩展词 外/里/门 = 33 字，以及 21 个英文词；
 * - 长→常（同为 cháng）、分→芬（同为 fēn）：用同音同调常用字避开多音字误读。
 *   其余单音字/单读词保留原文，经 pinyin-pro 与词库 phonetic 逐字核对；
 *   英文 21 词均为常见单读词，用清晰的 en-US-JennyNeural + 慢速，无需替换。
 * - 这是“避开 TTS 多音字默认读错”的保守硬表，不会覆盖老师之后新加词的安全默认朗读。
 */
export const PRONUNCIATION_AUDIT_REVISION = 'tts-pronunciation-audit-2026-12-25';

/**
 * @typedef {{ word: string, reading: string, ttsText: string, override: boolean, note: string }} PronunciationAuditEntry
 */

/** @type {PronunciationAuditEntry[]} */
export const HANZI_PRONUNCIATION_AUDIT = [
  { word: '豆', reading: 'dòu', ttsText: '豆', override: false, note: '单读 dòu（豆子）' },
  { word: '小', reading: 'xiǎo', ttsText: '小', override: false, note: '单读 xiǎo（大小）' },
  { word: '点', reading: 'diǎn', ttsText: '点', override: false, note: '单读 diǎn（一点）' },
  { word: '勺', reading: 'sháo', ttsText: '勺', override: false, note: '单读 sháo（勺子）' },
  { word: '工', reading: 'gōng', ttsText: '工', override: false, note: '单读 gōng（工作）' },
  { word: '厂', reading: 'chǎng', ttsText: '厂', override: false, note: '单读 chǎng（工厂）' },
  { word: '问', reading: 'wèn', ttsText: '问', override: false, note: '单读 wèn（问一问）' },
  { word: '高', reading: 'gāo', ttsText: '高', override: false, note: '单读 gāo（高低）' },
  { word: '气', reading: 'qì', ttsText: '气', override: false, note: '单读 qì（空气）' },
  { word: '面', reading: 'miàn', ttsText: '面', override: false, note: '单读 miàn（脸面、面条）' },
  { word: '刀', reading: 'dāo', ttsText: '刀', override: false, note: '单读 dāo（小刀）' },
  { word: '分', reading: 'fēn', ttsText: '芬', override: true, note: '多音 fēn/fèn；换成同音同调常用字“芬”读 fēn（不是 fèn）' },
  { word: '开', reading: 'kāi', ttsText: '开', override: false, note: '单读 kāi（打开）' },
  { word: '出', reading: 'chū', ttsText: '出', override: false, note: '单读 chū（出来）' },
  { word: '长', reading: 'cháng', ttsText: '常', override: true, note: '多音 cháng/zhǎng；词库义为长短，用同音同调常用字“常”读 cháng（不是 zhǎng）' },
  { word: '多', reading: 'duō', ttsText: '多', override: false, note: '单读 duō（多少）' },
  { word: '少', reading: 'shǎo', ttsText: '少', override: false, note: '多音 shǎo/shào；词库义为数量小、孤立单字最常用读 shǎo（不是 shào）' },
  { word: '半', reading: 'bàn', ttsText: '半', override: false, note: '单读 bàn（一半）' },
  { word: '关', reading: 'guān', ttsText: '关', override: false, note: '单读 guān（关门）' },
  { word: '入', reading: 'rù', ttsText: '入', override: false, note: '单读 rù（出入）' },
  { word: '弓', reading: 'gōng', ttsText: '弓', override: false, note: '单读 gōng（弓弦）' },
  { word: '六', reading: 'liù', ttsText: '六', override: false, note: '数字单读 liù（不按地名六安的 lù）' },
  { word: '七', reading: 'qī', ttsText: '七', override: false, note: '单读 qī（六加一）' },
  { word: '牛', reading: 'niú', ttsText: '牛', override: false, note: '单读 niú（黄牛）' },
  { word: '四', reading: 'sì', ttsText: '四', override: false, note: '单读 sì（三加一）' },
  { word: '五', reading: 'wǔ', ttsText: '五', override: false, note: '单读 wǔ（四加一）' },
  { word: '八', reading: 'bā', ttsText: '八', override: false, note: '单读 bā（七加一）' },
  { word: '果', reading: 'guǒ', ttsText: '果', override: false, note: '单读 guǒ（果子）' },
  { word: '山', reading: 'shān', ttsText: '山', override: false, note: '单读 shān（大山）' },
  { word: '大', reading: 'dà', ttsText: '大', override: false, note: '单读 dà（大小；不按“大夫”的 dài）' },
  { word: '外', reading: 'wài', ttsText: '外', override: false, note: '扩展词；单读 wài（外面）' },
  { word: '里', reading: 'lǐ', ttsText: '里', override: false, note: '扩展词；单读 lǐ（里面）' },
  { word: '门', reading: 'mén', ttsText: '门', override: false, note: '扩展词；单读 mén（门口）' },
];

/** @type {PronunciationAuditEntry[]} */
export const ENGLISH_PRONUNCIATION_AUDIT = [
  ['apple', '/ˈæpəl/'], ['banana', '/bəˈnɑːnə/'], ['cat', '/kæt/'], ['dog', '/dɔːɡ/'],
  ['egg', '/eɡ/'], ['fish', '/fɪʃ/'], ['girl', '/ɡɜːrl/'], ['boy', '/bɔɪ/'], ['milk', '/mɪlk/'],
  ['red', '/red/'], ['blue', '/bluː/'], ['sun', '/sʌn/'], ['moon', '/muːn/'],
  ['star', '/stɑːr/'], ['tree', '/triː/'], ['book', '/bʊk/'], ['hand', '/hænd/'],
  ['happy', '/ˈhæpi/'], ['water', '/ˈwɔːtər/'], ['bird', '/bɜːrd/'], ['dance', '/dæns/'],
].map(([word, reading]) => ({
  word,
  reading,
  ttsText: word,
  override: false,
  note: '常见单读英文词；用 en-US-JennyNeural 清晰慢速，保留原词',
}));

const ZH_ENTRIES = new Map(HANZI_PRONUNCIATION_AUDIT.map((entry) => [entry.word, entry]));
const EN_ENTRIES = new Map(ENGLISH_PRONUNCIATION_AUDIT.map((entry) => [entry.word, entry]));
const AUDIT_BY_LANG = { 'zh-CN': ZH_ENTRIES, 'en-US': EN_ENTRIES };

/**
 * 只给 TTS 用的文本 + 来源。
 * @returns {{ text: string, source: 'override'|'word'|'raw', override: boolean, reading: string|null }}
 */
export function audioTextFor(text, lang) {
  const raw = String(text ?? '').trim();
  const entry = AUDIT_BY_LANG[lang]?.get(raw);
  if (!entry) return { text: raw, source: 'raw', override: false, reading: null };
  return { text: entry.ttsText, source: entry.override ? 'override' : 'word', override: entry.override, reading: entry.reading };
}

export function resolveTtsText(text, lang) {
  return audioTextFor(text, lang).text;
}

/** 给 /api/tts/health 用的轻量摘要（不把 54 条全表塞进 health）。 */
export function pronunciationAuditSummary() {
  const overrides = [...HANZI_PRONUNCIATION_AUDIT, ...ENGLISH_PRONUNCIATION_AUDIT]
    .filter((entry) => entry.override)
    .map((entry) => ({ word: entry.word, reading: entry.reading, ttsText: entry.ttsText, note: entry.note }));
  return {
    revision: PRONUNCIATION_AUDIT_REVISION,
    hanziCount: HANZI_PRONUNCIATION_AUDIT.length,
    englishCount: ENGLISH_PRONUNCIATION_AUDIT.length,
    overrides,
  };
}
