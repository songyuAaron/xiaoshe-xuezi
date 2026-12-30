import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuestion, buildListenChoices, buildQuizHint } from '../src/lib/questions.ts';
import { sameSpokenForm } from '../src/lib/speechJudge.ts';
import { QUESTION_TYPE_LABEL } from '../src/types.ts';
import { seededRng } from '../shared/scheduler.mjs';

const HANZI = ['豆', '大', '小', '水', '火', '花', '鸟', '果'];
const ENGLISH = ['apple', 'banana', 'orange', 'tiger', 'water', 'bird', 'book', 'sun'];

function bank() {
  return [
    ...HANZI.map((word, index) => ({
      id: `h${index}`, type: 'hanzi', word, phonetic: 'x', meaning: `意思${index}`, example: `例句${word}`,
      emoji: '🍎', category: '测试', difficulty: 1, createdAt: '', updatedAt: '',
    })),
    ...ENGLISH.map((word, index) => ({
      id: `e${index}`, type: 'english', word, phonetic: '/x/', meaning: `意思${index}`, example: `Example ${word}`,
      emoji: '🍎', category: '测试', difficulty: 1, createdAt: '', updatedAt: '',
    })),
  ];
}

function itemFor(knowledge, questionType) {
  return { knowledgeId: knowledge.id, mode: 'review', reason: 'due', language: knowledge.type, questionType, knowledge };
}

test('buildQuestion 只出 listen/speak：旧 meaning/emoji/pinyin 类型也归入 listen，不再生成旧题', () => {
  assert.equal(QUESTION_TYPE_LABEL.listen, '听音找字/词');
  assert.equal(QUESTION_TYPE_LABEL.speak, '看词读音');
  assert.ok(QUESTION_TYPE_LABEL.pinyin && QUESTION_TYPE_LABEL.meaning && QUESTION_TYPE_LABEL.emoji, '旧记录题型仍有显示标签，不崩');
  const all = bank();
  const knowledge = all[0];
  for (const type of ['listen', 'speak', 'meaning', 'emoji', 'pinyin']) {
    const q = buildQuestion(itemFor(knowledge, type), all, seededRng(1));
    assert.ok(['listen', 'speak'].includes(q.type));
    if (type === 'speak') assert.equal(q.type, 'speak');
    else assert.equal(q.type, 'listen');
  }
});

test('listen：只给读音、无 displayWord/displayEmoji/displayPhonetic；4 个同类型文字选项含正确答案', () => {
  const all = bank();
  for (const target of [all[0], all.find((x) => x.type === 'english')]) {
    const q = buildQuestion(itemFor(target, 'listen'), all, seededRng(2));
    assert.equal(q.type, 'listen');
    assert.equal(q.listenOnly, true);
    assert.equal('displayWord' in q, false);
    assert.equal('displayEmoji' in q, false);
    assert.equal('displayPhonetic' in q, false);
    assert.equal(q.choices.length, 4);
    assert.equal(q.choices.filter((choice) => choice === q.answer).length, 1);
    assert.ok(q.choices.includes(target.word));
    const sameType = new Set(all.filter((entry) => entry.type === target.type).map((entry) => entry.word));
    assert.ok(q.choices.every((choice) => sameType.has(choice)), '选项全是同语言文字');
    assert.equal(new Set(q.choices).size, 4);
    assert.ok(!q.title.includes(target.word), '题干不泄露词形');
    assert.ok(!q.helper.includes(target.word));
  }
});

test('listen 中文同音干扰项尽量避开（大/达 音同）、英文不混中文选项；speak 题只带 displayWord', () => {
  const all = bank();
  const extra = { ...all[0], id: 'h99', word: '达', phonetic: 'dá' };
  const withHomophone = [...all, extra];
  const target = all.find((entry) => entry.word === '大');
  const q = buildQuestion(itemFor(target, 'listen'), withHomophone, seededRng(11));
  assert.equal(q.choices.some((choice) => sameSpokenForm(choice, target.word, 'hanzi') && choice !== target.word), false);
  const choicesForEnglish = buildListenChoices(all.find((entry) => entry.type === 'english'), all, seededRng(9));
  assert.ok(choicesForEnglish.every((word) => ENGLISH.includes(word)));
  const speakTarget = all.find((entry) => entry.word === '水');
  const speak = buildQuestion(itemFor(speakTarget, 'speak'), all, seededRng(3));
  assert.equal(speak.type, 'speak');
  assert.equal(speak.speakOnly, true);
  assert.equal(speak.displayWord, '水');
  assert.equal(speak.choices.length, 0);
  assert.equal('displayPhonetic' in speak, false);
  assert.equal('displayEmoji' in speak, false);
  assert.equal(speak.answer, '水');
  assert.ok(!speak.title.includes('水'));
  const hint = buildQuizHint(itemFor(speakTarget, 'speak'), speak);
  assert.ok(!hint.includes('水') && !hint.includes('shuǐ'));
  const listenHint = buildQuizHint(itemFor(speakTarget, 'listen'), q);
  assert.ok(!listenHint.includes('大') && !listenHint.includes('dà'));
});
