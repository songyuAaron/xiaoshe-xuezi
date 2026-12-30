import type { Knowledge, PlanItem } from '../types';
import { sameSpokenForm } from './speechJudge.ts';

/** 记忆翻翻乐与听音摘果的纯规则（随机只用于洗牌，可注入 seed）。 */

export type RandomSource = () => number;

export function shuffleWithRng<T>(items: T[], rng: RandomSource = Math.random): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.min(index, Math.floor(rng() * (index + 1)));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

export function seededMiniRng(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export type MemoryMatchField = 'meaning' | 'emoji';

export interface MemoryPair {
  pairId: string;
  knowledgeId: string;
  word: string;
  phonetic: string;
  meaning: string;
  emoji: string;
  language: Knowledge['type'];
  mode: PlanItem['mode'];
  reason: PlanItem['reason'];
  questionType: PlanItem['questionType'];
  matchField: MemoryMatchField;
}

export interface MemoryCard {
  id: string;
  pairId: string;
  knowledgeId: string;
  kind: 'word' | 'match';
  display: string;
  subLabel?: string;
  pairMode: PlanItem['mode'];
  pairReason: PlanItem['reason'];
  matchField: MemoryMatchField;
}

export const MEMORY_MIN_PAIRS = 3;
export const MEMORY_MAX_PAIRS = 4;

/** 3–4 对：今日队列只剩 1–2 项时如实返回更少，由页面提示“再攒几颗就能玩”。 */
export function memoryPairCount(available: number): number {
  return Math.min(MEMORY_MAX_PAIRS, Math.max(0, Math.floor(available)));
}

export function buildMemoryRound(
  items: PlanItem[],
  rng: RandomSource = Math.random,
): { pairs: MemoryPair[]; cards: MemoryCard[]; canStart: boolean } {
  const wanted = memoryPairCount(items.length);
  const chosen = items.slice(0, wanted);
  const pairs: MemoryPair[] = chosen.map((item, index) => {
    const knowledge = item.knowledge;
    const matchField: MemoryMatchField = index % 2 === 0 ? 'meaning' : 'emoji';
    return {
      pairId: item.knowledgeId,
      knowledgeId: item.knowledgeId,
      word: knowledge.word,
      phonetic: knowledge.phonetic,
      meaning: knowledge.meaning,
      emoji: knowledge.emoji,
      language: knowledge.type,
      mode: item.mode,
      reason: item.reason,
      questionType: item.questionType,
      matchField,
    };
  });
  const cards: MemoryCard[] = [];
  for (const pair of pairs) {
    cards.push({
      id: `${pair.pairId}::word`,
      pairId: pair.pairId,
      knowledgeId: pair.knowledgeId,
      kind: 'word',
      display: pair.word,
      subLabel: pair.phonetic,
      pairMode: pair.mode,
      pairReason: pair.reason,
      matchField: pair.matchField,
    });
    cards.push({
      id: `${pair.pairId}::match`,
      pairId: pair.pairId,
      knowledgeId: pair.knowledgeId,
      kind: 'match',
      display: pair.matchField === 'emoji' ? pair.emoji : pair.meaning,
      subLabel: pair.matchField === 'emoji' ? '看图片' : '看意思',
      pairMode: pair.mode,
      pairReason: pair.reason,
      matchField: pair.matchField,
    });
  }
  return {
    pairs,
    cards: shuffleWithRng(cards, rng),
    canStart: pairs.length >= MEMORY_MIN_PAIRS,
  };
}

export function isMemoryMatch(first: MemoryCard | undefined, second: MemoryCard | undefined): boolean {
  if (!first || !second) return false;
  if (first.id === second.id) return false;
  return first.pairId === second.pairId && first.kind !== second.kind;
}

export function memoryProgress(cards: MemoryCard[], matchedCardIds: string[]): {
  matchedPairs: number;
  totalPairs: number;
  completed: boolean;
} {
  const matched = new Set(matchedCardIds);
  const pairIds = [...new Set(cards.map((card) => card.pairId))];
  const matchedPairs = pairIds.filter((pairId) => {
    const pairCards = cards.filter((card) => card.pairId === pairId);
    return pairCards.length === 2 && pairCards.every((card) => matched.has(card.id));
  }).length;
  return {
    matchedPairs,
    totalPairs: pairIds.length,
    completed: pairIds.length > 0 && matchedPairs === pairIds.length,
  };
}

export interface ListenChoice {
  knowledgeId: string;
  /** 选项显示的文字：只可能是汉字/英文单词，不再显示 emoji/图片。 */
  display: string;
  /** 无障碍标签与结果提示用。 */
  label: string;
  /** 只保留旧字段兼容；界面不显示 emoji 选项。 */
  emoji: string;
  displayMode: 'word';
}

export interface ListenRound {
  targetKnowledgeId: string;
  targetWord: string;
  targetMode: PlanItem['mode'];
  targetReason: PlanItem['reason'];
  targetQuestionType: PlanItem['questionType'];
  speakText: string;
  speechLang: 'zh-CN' | 'en-US';
  displayMode: 'word';
  choices: ListenChoice[];
  answerKnowledgeId: string;
  roundIndex: number;
}

/**
 * 听音找字/词（ListenPage）：只播读音，四个选项都是同类型文字。
 * 汉字题优先避开与目标同无声调拼音的字/词，再回填不同字样；英文题全部同类型英文单词。
 */
export function buildListenRound(
  item: PlanItem,
  bank: Knowledge[],
  roundIndex: number,
  rng: RandomSource = Math.random,
): ListenRound {
  const target = item.knowledge;
  const isEnglish = target.type === 'english';
  const sameType = bank.filter(
    (knowledge) =>
      knowledge.id !== target.id &&
      knowledge.type === target.type &&
      knowledge.word !== target.word &&
      knowledge.word.trim(),
  );
  const preferred: Knowledge[] = [];
  const fallback: Knowledge[] = [];
  const seen = new Set<string>([target.word]);
  for (const knowledge of shuffleWithRng(sameType, rng)) {
    if (seen.has(knowledge.word)) continue;
    seen.add(knowledge.word);
    if (!sameSpokenForm(knowledge.word, target.word, target.type)) preferred.push(knowledge);
    else fallback.push(knowledge);
  }
  const distractors = [...preferred.slice(0, 3), ...fallback.slice(0, Math.max(0, 3 - preferred.length))].slice(0, 3);
  const choiceOf = (knowledge: Knowledge): ListenChoice => ({
    knowledgeId: knowledge.id,
    display: knowledge.word,
    label: knowledge.word,
    emoji: knowledge.emoji,
    displayMode: 'word',
  });
  const choices = shuffleWithRng([choiceOf(target), ...distractors.map(choiceOf)], rng);
  return {
    targetKnowledgeId: target.id,
    targetWord: target.word,
    targetMode: item.mode,
    targetReason: item.reason,
    targetQuestionType: item.questionType,
    speakText: target.word,
    speechLang: isEnglish ? 'en-US' : 'zh-CN',
    displayMode: 'word',
    choices,
    answerKnowledgeId: target.id,
    roundIndex,
  };
}

export function listenRoundCount(available: number): number {
  return Math.min(4, Math.max(0, Math.floor(available)));
}

