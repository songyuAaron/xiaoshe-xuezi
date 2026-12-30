import type { Knowledge, PlanItem, QuestionType } from '../types';
import { sameSpokenForm } from './speechJudge.ts';

/**
 * 现在只有一个“读”的小测验家族：
 * - listen：只播读音，选文字（同语言 4 个文字选项）；
 * - speak：只看词文字，用麦克风读出并判定。
 * 新学 seed 的计划 item.questionType 只会是这两类；旧记录仍由 QUESTION_TYPE_LABEL 兼容显示。
 */
export interface Question {
  type: QuestionType;
  title: string;
  eyebrow: string;
  answer: string;
  choices: string[];
  /** 仅 speak 题显示词文字；listen 题绝不带词形/音标/emoji/释义。 */
  displayWord?: string;
  listenOnly?: boolean;
  speakOnly?: boolean;
  speakText: string;
  speechLang: 'zh-CN' | 'en-US';
  helper: string;
}

type RandomSource = () => number;

function shuffle<T>(items: T[], rng: RandomSource): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * listen 的 4 个选项都是同类型文字：正确词 + 3 个干扰词，打乱。
 * 中文优先挑**无声调拼音不同**的同类型字/词（减少同音混淆）；不够 3 个时才回填不同词形的同类型词。
 */
export function buildListenChoices(
  target: Knowledge,
  bank: Knowledge[],
  rng: RandomSource = Math.random,
): string[] {
  const sameType = bank.filter((entry) => entry.type === target.type);
  const seen = new Set<string>([target.word]);
  const others = shuffle(
    sameType.filter((entry) => entry.id !== target.id && entry.word !== target.word),
    rng,
  );
  const preferred: string[] = [];
  const fallback: string[] = [];
  for (const entry of others) {
    if (seen.has(entry.word)) continue;
    seen.add(entry.word);
    if (!sameSpokenForm(entry.word, target.word, target.type)) preferred.push(entry.word);
    else fallback.push(entry.word);
  }
  return shuffle([target.word, ...preferred.slice(0, 3), ...fallback.slice(0, Math.max(0, 3 - preferred.length))], rng);
}

/**
 * buildQuestion 只出 listen / speak。为避免旧代码把旧 type 当一回事，
 * 非 speak 一律按 listen 处理（不保留 meaning/emoji/pinyin）。
 */
export function buildQuestion(item: PlanItem, bank: Knowledge[], rng: RandomSource = Math.random): Question {
  const knowledge = item.knowledge;
  const lang = knowledge.type === 'hanzi' ? 'zh-CN' : 'en-US';
  const q = item.questionType === 'speak' ? 'speak' : 'listen';

  if (q === 'speak') {
    return {
      type: 'speak',
      title: '看这个词，大声读出来',
      eyebrow: '看词读音',
      answer: knowledge.word,
      choices: [],
      displayWord: knowledge.word,
      speakOnly: true,
      speakText: knowledge.word,
      speechLang: lang,
      helper: '看这个词，大声读出来。读对就能吃掉它。',
    };
  }

  return {
    type: 'listen',
    title: knowledge.type === 'hanzi' ? '听一听，选出你听到的汉字' : '听一听，选出你听到的单词',
    eyebrow: knowledge.type === 'hanzi' ? '听音找字' : '听音选词',
    answer: knowledge.word,
    choices: buildListenChoices(knowledge, bank, rng),
    listenOnly: true,
    speakText: knowledge.word,
    speechLang: lang,
    helper: '听清楚再选，没有听清可以再听一遍。',
  };
}

/** 提示不能说答案、拼音、首字母或例句；只能是鼓励/方法。 */
export function buildQuizHint(item: PlanItem, question: Question): string {
  if (question.type === 'speak') return '小蜜蜂说：慢慢读，把每个音读清楚就好。';
  return '小蜜蜂说：再听一遍，注意它的声音，再选你觉得对的那个词。';
}
