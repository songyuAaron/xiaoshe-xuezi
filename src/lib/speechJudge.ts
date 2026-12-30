import { pinyin } from 'pinyin-pro';
import type { KnowledgeType } from '../types';

/**
 * 朗读题（speak）的判定：纯函数，方便单测和浏览器/ASR mock 共用。
 *
 * 中文：直接包含目标字 / 无声调拼音音节序列相同 → 通过（保留原有同音字容错）。
 *      再宽容一层：只对整音节做常见儿童/ASR 近音等价
 *      （zh/z、ch/c、sh/s；in/ing、en/eng、ang/an），并要求音节数、顺序一致；
 *      不放宽韵母/任意编辑距离，避免“狗/豆”这类明显错读乱过。
 * 英文：大小写、标点、所有格（apple's → apples）先归一；接受规则词形
 *      （apples、books、danced、dancing 等）和长度 ≥4 的单 token 编辑距离 ≤1。
 *      宽容匹配不能正好是当前词库里另一个词的词形（例如词库同时有 cat/cats 时，
 *      cats 对 cat 不再走词形/模糊宽容）；`category` 对 `cat` 仍拒绝。
 *      包含完整目标词的语境句（I like orange juice. → orange）照旧通过。
 * 置信度：仅当 ASR 的 confidence 是 0<conf<0.4 的有效值时，
 *      近音/词形/模糊匹配先不通过并提示再读；精确匹配不受影响。
 */
export interface SpokenJudgeOptions {
  /** 当前词库所有词（含目标词；内部会排除目标本身）。用于阻止宽容匹配撞到别的词形。 */
  readonly otherWords?: readonly string[];
}

export type SpokenMatchKind = 'exact' | 'homophone' | 'near-pinyin' | 'inflection' | 'fuzzy' | 'none';

export interface SpokenMatchResult {
  matched: boolean;
  kind: SpokenMatchKind;
  /** normalizeSpeechText 后的候选文本（供 UI 显示“我听到…”）。 */
  normalized: string;
}

export interface SpeechCandidate {
  transcript: string;
  confidence?: number;
  isFinal?: boolean;
}

export interface SpeechCandidateVerdict {
  passed: boolean;
  kind: SpokenMatchKind | 'low-confidence';
  heard: string;
  lowConfidence: boolean;
}

/** 低于此置信度的“宽容匹配”不直接通过（0 或缺失视为浏览器没提供 confidence，不当低置信）。 */
export const SPEECH_CONFIDENCE_FLOOR = 0.4;

export function normalizeSpeechText(value: string): string {
  let text = String(value ?? '').normalize('NFKC').toLowerCase();
  text = text.replace(/[’‘]/g, "'");
  // 英文所有格：apple's → apples，再进入词形规则；不把撇号留成两个 token。
  text = text.replace(/([a-z0-9])'s\b/g, '$1s');
  text = text.replace(/'/g, '');
  return text
    .replace(/[.,!?;:"“”。，！？、；：]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hanOnly(value: string): string {
  return [...String(value ?? '')].filter((char) => /\p{Script=Han}/u.test(char)).join('');
}

/** 供中文判定和听音干扰项去重用：无声调拼音音节。 */
export function tonelessPinyin(value: string): string[] {
  const chinese = hanOnly(value);
  if (!chinese) return [];
  try {
    return pinyin(chinese, { toneType: 'none', type: 'array' })
      .map((item) => String(item).toLowerCase().replace(/[^a-z]/g, ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    let same = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[start + offset] !== needle[offset]) {
        same = false;
        break;
      }
    }
    if (same) return true;
  }
  return false;
}

/** 常见儿童发音/ASR 近音：只折整音节的首辅音与鼻韵尾，不做任意编辑距离。 */
function softenPinyinSyllable(syllable: string): string {
  return syllable
    .replace(/^zh/, 'z')
    .replace(/^ch/, 'c')
    .replace(/^sh/, 's')
    .replace(/ing$/, 'in')
    .replace(/eng$/, 'en')
    .replace(/ang$/, 'an');
}

function englishTokens(value: string): string[] {
  return normalizeSpeechText(value)
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((token) => token.replace(/^[-]+|[-]+$/g, ''))
    .filter(Boolean);
}

function isVowel(char: string): boolean {
  return 'aeiou'.includes(char);
}

function endsConsonantY(word: string): boolean {
  return word.endsWith('y') && word.length > 1 && !isVowel(word[word.length - 2]);
}

function endsCVC(word: string): boolean {
  if (word.length < 3) return false;
  const a = word[word.length - 3];
  const b = word[word.length - 2];
  const c = word[word.length - 1];
  return !isVowel(a) && isVowel(b) && !isVowel(c) && !'wxy'.includes(c);
}

/**
 * 英文常见词形（直接导出让单测和文档核对）。只做规则、不引入词典/网络。
 * 目的是接受“apple↔apples、book↔books、dance↔danced/dances/dancing”这类
 * ASR/儿童词形偏差，不是把任意形近词当成正确（模糊单候选另有 Levenshtein≤1 限制）。
 */
export function englishWordForms(word: string): string[] {
  const base = normalizeSpeechText(word);
  if (!/^[a-z]+$/.test(base)) return base ? [base] : [];
  const forms = new Set<string>([base]);
  const add = (form: string) => { if (form) forms.add(form); };
  if (base.length >= 2) {
    if (endsConsonantY(base)) add(`${base.slice(0, -1)}ies`);
    else if (/(?:s|x|z|ch|sh)$/.test(base)) add(`${base}es`);
    else if (base.endsWith('fe')) add(`${base.slice(0, -2)}ves`);
    else if (base.endsWith('f')) add(`${base.slice(0, -1)}ves`);
    else add(`${base}s`);

    if (base.endsWith('e')) add(`${base}d`);
    else if (endsConsonantY(base)) add(`${base.slice(0, -1)}ied`);
    else if (endsCVC(base)) add(`${base}${base[base.length - 1]}ed`);
    else add(`${base}ed`);

    if (base.endsWith('ie')) add(`${base.slice(0, -2)}ying`);
    else if (base.endsWith('e') && !base.endsWith('ee') && !base.endsWith('ye') && !base.endsWith('oe')) add(`${base.slice(0, -1)}ing`);
    else if (endsCVC(base)) add(`${base}${base[base.length - 1]}ing`);
    else add(`${base}ing`);
  }
  return [...forms];
}

/** Levenshtein 距离（仅用于短单词的保守 0/1 容错）。 */
export function englishEditDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const previous = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = previous;
    }
  }
  return row[b.length];
}

function englishCollisionSet(targetWord: string, otherWords: readonly string[] | undefined): Set<string> {
  const target = normalizeSpeechText(targetWord);
  const blocked = new Set<string>();
  for (const other of otherWords ?? []) {
    const normalized = normalizeSpeechText(other);
    if (!normalized || normalized === target) continue;
    blocked.add(normalized);
    for (const token of englishTokens(other)) blocked.add(token);
    for (const form of englishWordForms(other)) blocked.add(form);
  }
  return blocked;
}

/**
 * 看词读音的综合判定。返回 matched / kind，便于 UI 区分“精确通过”与
 * “宽容通过（可能被低置信度拦截）”。空文本、错读、乱序、明显不同词都为 none。
 */
export function evaluateSpokenAnswer(
  transcript: string,
  targetWord: string,
  type: KnowledgeType,
  options: SpokenJudgeOptions = {},
): SpokenMatchResult {
  const heard = normalizeSpeechText(transcript);
  if (!heard) return { matched: false, kind: 'none', normalized: '' };

  if (type === 'english') {
    const targetTokens = englishTokens(targetWord);
    const heardTokens = englishTokens(transcript);
    if (targetTokens.length === 0) return { matched: false, kind: 'none', normalized: heard };
    if (containsSequence(heardTokens, targetTokens)) return { matched: true, kind: 'exact', normalized: heard };

    if (targetTokens.length === 1) {
      const target = targetTokens[0];
      const blocked = englishCollisionSet(targetWord, options.otherWords);
      const forms = new Set(englishWordForms(target));
      if (heardTokens.some((token) => token !== target && forms.has(token) && !blocked.has(token))) {
        return { matched: true, kind: 'inflection', normalized: heard };
      }
      if (target.length >= 4) {
        for (const token of heardTokens) {
          if (blocked.has(token) || forms.has(token)) continue;
          if (Math.abs(token.length - target.length) > 1) continue;
          if (englishEditDistance(token, target) <= 1) {
            return { matched: true, kind: 'fuzzy', normalized: heard };
          }
        }
      }
    }
    return { matched: false, kind: 'none', normalized: heard };
  }

  const targetHan = hanOnly(targetWord);
  if (!targetHan) return { matched: false, kind: 'none', normalized: heard };
  const heardHan = hanOnly(transcript);
  if (heardHan.includes(targetHan)) return { matched: true, kind: 'exact', normalized: heard };
  const targetPinyin = tonelessPinyin(targetHan);
  const heardPinyin = tonelessPinyin(heardHan);
  if (containsSequence(heardPinyin, targetPinyin)) return { matched: true, kind: 'homophone', normalized: heard };
  if (
    containsSequence(
      heardPinyin.map(softenPinyinSyllable),
      targetPinyin.map(softenPinyinSyllable),
    )
  ) {
    return { matched: true, kind: 'near-pinyin', normalized: heard };
  }
  return { matched: false, kind: 'none', normalized: heard };
}

/** 兼容旧调用点：true 表示读对（包含宽容匹配，不检查置信度）。 */
export function judgeSpokenAnswer(
  transcript: string,
  targetWord: string,
  type: KnowledgeType,
  options: SpokenJudgeOptions = {},
): boolean {
  return evaluateSpokenAnswer(transcript, targetWord, type, options).matched;
}

/** 把一次识别里累积的 final/interim、多 alternatives 全部拿来判定；任何一条通过就通过。 */
export function evaluateSpeechCandidates(
  candidates: readonly SpeechCandidate[],
  targetWord: string,
  type: KnowledgeType,
  options: SpokenJudgeOptions = {},
): SpeechCandidateVerdict {
  let heard = '';
  let bestScore = -1;
  let lowConfidence = false;
  for (const candidate of candidates) {
    const normalized = normalizeSpeechText(candidate.transcript);
    if (!normalized) continue;
    const confidence =
      typeof candidate.confidence === 'number' && Number.isFinite(candidate.confidence)
        ? candidate.confidence
        : undefined;
    const match = evaluateSpokenAnswer(candidate.transcript, targetWord, type, options);
    if (match.matched) {
      const low = match.kind !== 'exact' && confidence !== undefined && confidence > 0 && confidence < SPEECH_CONFIDENCE_FLOOR;
      if (!low) return { passed: true, kind: match.kind, heard: normalized, lowConfidence: false };
      lowConfidence = true;
    }
    const score = (confidence ?? 0) + (candidate.isFinal ? 0.001 : 0);
    if (score > bestScore) {
      bestScore = score;
      heard = normalized;
    }
  }
  return { passed: false, kind: lowConfidence ? 'low-confidence' : 'none', heard, lowConfidence };
}

/** 中文听音干扰项：同一无声调拼音（同音/近音词）避开；英文只避开同词。 */
export function sameSpokenForm(a: string, b: string, type: KnowledgeType): boolean {
  if (normalizeSpeechText(a) === normalizeSpeechText(b)) return true;
  if (type !== 'hanzi') return false;
  const pa = tonelessPinyin(a);
  return pa.length > 0 && pa.join(' ') === tonelessPinyin(b).join(' ');
}

export type SpeechProblemKind = 'not-allowed' | 'no-speech' | 'audio-capture' | 'network' | 'timeout' | 'other';

/** SpeechRecognition.onerror 的错误码 / 前端超时 → 幼儿可读的中文提示（不静默放行）。 */
export function describeSpeechError(code: string): { problem: SpeechProblemKind; message: string } {
  if (code === 'no-speech') return { problem: 'no-speech', message: '我没有听到声音。再读一次，靠近麦克风慢慢读。' };
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    return { problem: 'not-allowed', message: '麦克风还没有打开。请允许麦克风权限，或请老师点“老师确认读对”。' };
  }
  if (code === 'audio-capture') return { problem: 'audio-capture', message: '没有找到可以用的麦克风。请老师点“老师确认读对”来继续。' };
  if (code === 'network') return { problem: 'network', message: '语音识别没有连上网。请检查网络后再点麦克风试一次，或请老师点“老师确认读对”。' };
  if (code === 'timeout-before-speech') return { problem: 'timeout', message: '等了一会儿还没听到你开口。再点一下麦克风，慢慢读出来吧。' };
  if (code === 'timeout-silence') return { problem: 'timeout', message: '听到你开口了，但没听完整。再读一次，慢慢读清楚一点。' };
  if (code === 'timeout') return { problem: 'timeout', message: '等了一会儿没听到声音。再读一次，慢慢来。' };
  return { problem: 'other', message: '这次没有听清。再读一次，或请老师点“老师确认读对”。' };
}
