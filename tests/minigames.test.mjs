import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEMORY_MAX_PAIRS,
  MEMORY_MIN_PAIRS,
  buildListenRound,
  buildMemoryRound,
  isMemoryMatch,
  listenRoundCount,
  memoryPairCount,
  memoryProgress,
  seededMiniRng,
} from '../src/lib/minigames.ts';

const HANZI = [
  ['h01', '大', 'dà', '大的', '🐘'],
  ['h02', '小', 'xiǎo', '小的', '🐜'],
  ['h03', '水', 'shuǐ', '水', '💧'],
  ['h04', '火', 'huǒ', '火', '🔥'],
  ['h05', '花', 'huā', '花', '🌸'],
  ['h06', '鸟', 'niǎo', '鸟', '🐦'],
];

const ENGLISH = [
  ['e01', 'apple', '/ˈæpəl/', '苹果', '🍎'],
  ['e02', 'banana', '/bəˈnænə/', '香蕉', '🍌'],
  ['e03', 'cat', '/kæt/', '小猫', '🐱'],
  ['e04', 'dog', '/dɔːɡ/', '小狗', '🐶'],
  ['e05', 'fish', '/fɪʃ/', '鱼', '🐟'],
  ['e06', 'bird', '/bɜːrd/', '小鸟', '🐦'],
];

function bankFrom(rows, type = 'hanzi') {
  return rows.map(([id, word, phonetic, meaning, emoji], index) => ({
    id,
    type,
    word,
    phonetic,
    meaning,
    example: `Example ${word}`,
    emoji,
    category: index % 2 === 0 ? '自然' : '身体',
    difficulty: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }));
}

const HANZI_BANK = bankFrom(HANZI, 'hanzi');
const ENGLISH_BANK = bankFrom(ENGLISH, 'english');
const BANK = [...HANZI_BANK, ...ENGLISH_BANK];

function itemFromKnowledge(knowledge, index = 0) {
  const mode = index % 2 === 0 ? 'new' : 'review';
  return {
    knowledgeId: knowledge.id,
    mode,
    reason: mode === 'new' ? 'new' : 'due',
    language: knowledge.type,
    questionType: knowledge.type === 'hanzi' ? 'pinyin' : 'listen',
    knowledge,
  };
}

test('记忆翻翻乐：3–4 对上限，少于 3 对时 canStart=false', () => {
  assert.equal(MEMORY_MIN_PAIRS, 3);
  assert.equal(MEMORY_MAX_PAIRS, 4);
  assert.equal(memoryPairCount(0), 0);
  assert.equal(memoryPairCount(2), 2);
  assert.equal(memoryPairCount(3), 3);
  assert.equal(memoryPairCount(4), 4);
  assert.equal(memoryPairCount(9), 4);

  const three = buildMemoryRound([itemFromKnowledge(HANZI_BANK[0]), itemFromKnowledge(HANZI_BANK[1]), itemFromKnowledge(HANZI_BANK[2])], seededMiniRng(1));
  assert.equal(three.pairs.length, 3);
  assert.equal(three.cards.length, 6);
  assert.equal(three.canStart, true);
  const two = buildMemoryRound([itemFromKnowledge(HANZI_BANK[0]), itemFromKnowledge(HANZI_BANK[1])], seededMiniRng(1));
  assert.equal(two.pairs.length, 2);
  assert.equal(two.canStart, false);
});

test('翻牌牌组：每对一明一暗、词↔意思/emoji 交替、卡 id 唯一且洗牌可复现', () => {
  const items = [0, 1, 2, 3, 4].map((index) => itemFromKnowledge(BANK[index], index));
  const a = buildMemoryRound(items, seededMiniRng(42));
  const b = buildMemoryRound(items, seededMiniRng(42));
  assert.equal(a.pairs.length, 4);
  assert.equal(a.cards.length, 8);
  assert.deepEqual(a.cards.map((card) => card.id), b.cards.map((card) => card.id), '同一个 seed 的洗牌可复现');
  assert.equal(new Set(a.cards.map((card) => card.id)).size, 8);
  assert.equal(a.cards.filter((card) => card.kind === 'word').length, 4);
  assert.equal(a.cards.filter((card) => card.kind === 'match').length, 4);
  assert.deepEqual(a.pairs.map((pair) => pair.matchField), ['meaning', 'emoji', 'meaning', 'emoji']);
  for (const pair of a.pairs) {
    const pairCards = a.cards.filter((card) => card.pairId === pair.pairId);
    assert.equal(pairCards.length, 2);
    assert.equal(pairCards.some((card) => card.kind === 'word'), true);
    assert.equal(pairCards.some((card) => card.kind === 'match'), true);
    assert.equal(pairCards.some((card) => card.kind === 'match' && card.display === (pair.matchField === 'emoji' ? pair.emoji : pair.meaning)), true);
  }
});

test('记忆配对判定：同一对的一张词卡与一张配对卡才成功；配错不会算完成', () => {
  const round = buildMemoryRound([0, 1, 2].map((index) => itemFromKnowledge(HANZI_BANK[index])), seededMiniRng(4));
  const firstPair = round.pairs[0];
  const cards = round.cards.filter((card) => card.pairId === firstPair.pairId);
  const word = cards.find((card) => card.kind === 'word');
  const match = cards.find((card) => card.kind === 'match');
  const other = round.cards.find((card) => card.pairId !== firstPair.pairId);
  assert.equal(isMemoryMatch(word, match), true);
  assert.equal(isMemoryMatch(word, other), false, '不同 pair 的卡不能配对');
  assert.equal(isMemoryMatch(word, word), false, '同一张卡不能配自己');
  assert.equal(isMemoryMatch(word, undefined), false);
  assert.equal(memoryProgress(round.cards, []).completed, false);
  assert.equal(memoryProgress(round.cards, [word.id, match.id]).matchedPairs, 1);
  assert.equal(memoryProgress(round.cards, [word.id, other.id]).matchedPairs, 0);
  assert.equal(memoryProgress(round.cards, [word.id, match.id]).completed, false);
  const allIds = round.cards.map((card) => card.id);
  assert.deepEqual(memoryProgress(round.cards, allIds), { matchedPairs: 3, totalPairs: 3, completed: true });
});

test('听音摘果统一为文字选项：正确项唯一、四个文字选项不重复、干扰项同语言；不再出 emoji/图片', () => {
  for (const [knowledge, bank] of [
    [HANZI_BANK[0], HANZI_BANK],
    [ENGLISH_BANK[0], ENGLISH_BANK],
  ]) {
    const item = itemFromKnowledge(knowledge);
    const round = buildListenRound(item, bank, 0, seededMiniRng(11));
    assert.equal(round.displayMode, 'word');
    assert.equal(round.choices.length, 4);
    assert.equal(round.choices.filter((choice) => choice.knowledgeId === knowledge.id).length, 1);
    assert.equal(round.answerKnowledgeId, knowledge.id);
    assert.equal(round.speakText, knowledge.word);
    assert.equal(new Set(round.choices.map((choice) => choice.display)).size, 4);
    assert.equal(new Set(round.choices.map((choice) => choice.knowledgeId)).size, 4);
    for (const choice of round.choices) {
      const matching = bank.find((entry) => entry.id === choice.knowledgeId);
      assert.ok(matching);
      assert.equal(matching.type, knowledge.type);
      assert.equal(choice.display, matching.word, '选项必须是字/词文字');
      assert.equal(choice.displayMode, 'word');
      assert.equal(choice.label, matching.word);
    }
  }
});

test('听音摘果：每轮都是文字（含英文第 0 轮也不是 emoji）；中文优先避开同音干扰项；同 seed 可复现', () => {
  const english = itemFromKnowledge(ENGLISH_BANK[1]);
  const round = buildListenRound(english, ENGLISH_BANK, 0, seededMiniRng(9));
  assert.equal(round.displayMode, 'word');
  assert.equal(round.choices.find((choice) => choice.knowledgeId === english.knowledgeId).display, 'banana');
  assert.equal(round.speechLang, 'en-US');
  assert.equal(round.choices.some((choice) => choice.display === '🍌'), false);
  const hanzi = buildListenRound(itemFromKnowledge(HANZI_BANK[2]), HANZI_BANK, 0, seededMiniRng(9));
  assert.equal(hanzi.displayMode, 'word');
  assert.equal(hanzi.speechLang, 'zh-CN');
  assert.equal(hanzi.choices.find((choice) => choice.knowledgeId === HANZI_BANK[2].id).display, '水');
  // 同音干扰项优先避开：达 dá 与 大 dà（无声调相同）同时存在时，目标为大时不能拿达作干扰项。
  const daBank = [
    ...HANZI_BANK,
    { ...HANZI_BANK[0], id: 'h99', word: '达', phonetic: 'dá', emoji: '↗️' },
  ];
  const homophone = buildListenRound(itemFromKnowledge(HANZI_BANK[0]), daBank, 0, seededMiniRng(11));
  assert.equal(homophone.choices.some((choice) => choice.display === '达'), false, '中文同音干扰项尽量减少');
  assert.equal(homophone.choices.length, 4);

    const again = buildListenRound(english, ENGLISH_BANK, 0, seededMiniRng(9));
  assert.deepEqual(again.choices, round.choices);
  assert.equal(listenRoundCount(0), 0);
  assert.equal(listenRoundCount(2), 2);
  assert.equal(listenRoundCount(9), 4);
});
