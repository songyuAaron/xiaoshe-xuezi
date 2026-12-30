import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSpeechError,
  englishEditDistance,
  englishWordForms,
  evaluateSpeechCandidates,
  evaluateSpokenAnswer,
  judgeSpokenAnswer,
  normalizeSpeechText,
  sameSpokenForm,
  tonelessPinyin,
} from '../src/lib/speechJudge.ts';

test('speak 中文判定：同音字、无声调拼音、多字词按音节序列、包含目标字均通过', () => {
  assert.equal(judgeSpokenAnswer('逗', '豆', 'hanzi'), true, '同音字 逗→豆 通过');
  assert.equal(judgeSpokenAnswer('豆子', '豆', 'hanzi'), true);
  assert.equal(judgeSpokenAnswer('平果', '苹果', 'hanzi'), true, '多字词同音节通过');
  assert.equal(judgeSpokenAnswer('苹果真好吃', '苹果', 'hanzi'), true);
  assert.equal(judgeSpokenAnswer('张大', '长大', 'hanzi'), true, '无声调 zhǎng/zhāng 同音通过');
  assert.equal(judgeSpokenAnswer('狗', '豆', 'hanzi'), false);
  assert.equal(judgeSpokenAnswer('果苹', '苹果', 'hanzi'), false, '顺序错不通过');
  assert.equal(judgeSpokenAnswer('', '豆', 'hanzi'), false);
  assert.equal(judgeSpokenAnswer('   ', '豆', 'hanzi'), false);
  assert.deepEqual(tonelessPinyin('苹果 豆'), ['ping', 'guo', 'dou']);
  assert.equal(sameSpokenForm('逗', '豆', 'hanzi'), true);
});

test('speak 中文近音容错：只折 zh/z、ch/c、sh/s 和 in/ing、en/eng、ang/an，整音节同序才过', () => {
  // 各折一对常见近音（别的音节保持完全一致）
  assert.equal(judgeSpokenAnswer('租', '猪', 'hanzi'), true, 'zh/z');
  assert.equal(judgeSpokenAnswer('词', '吃', 'hanzi'), true, 'ch/c');
  assert.equal(judgeSpokenAnswer('三', '山', 'hanzi'), true, 'sh/s + ang/an');
  assert.equal(judgeSpokenAnswer('京', '金', 'hanzi'), true, 'ing/in');
  assert.equal(judgeSpokenAnswer('更', '跟', 'hanzi'), true, 'eng/en');
  assert.equal(judgeSpokenAnswer('盼', '胖', 'hanzi'), true, 'an/ang');
  assert.equal(evaluateSpokenAnswer('三', '山', 'hanzi').kind, 'near-pinyin');
  // 防乱过：不放宽其他音节、n/l，也不接受乱序/少音节/任意韵母差异
  assert.equal(judgeSpokenAnswer('流', '牛', 'hanzi'), false, '不把 n/l 放宽');
  assert.equal(judgeSpokenAnswer('狗', '豆', 'hanzi'), false, '韵母不同不放宽');
  assert.equal(judgeSpokenAnswer('果苹', '苹果', 'hanzi'), false, '多字词仍要同序');
  assert.equal(judgeSpokenAnswer('苹', '苹果', 'hanzi'), false, '少一个音节不通过');
  assert.equal(judgeSpokenAnswer('平狗', '苹果', 'hanzi'), false, '只许近音一对，不许任意改');
  assert.equal(evaluateSpokenAnswer('狗', '豆', 'hanzi').matched, false);
});

test('speak 英文判定：大小写标点/所有格、完整词上下文、规则词形和一字差容错', () => {
  assert.equal(normalizeSpeechText('  Orange! '), 'orange');
  assert.equal(normalizeSpeechText("Apple's"), 'apples');
  assert.equal(judgeSpokenAnswer('Orange!', 'orange', 'english'), true);
  assert.equal(judgeSpokenAnswer('I like orange juice.', 'orange', 'english'), true, '语境句里含完整目标词仍通过');
  assert.equal(judgeSpokenAnswer('ORANGE', 'orange', 'english'), true);
  assert.equal(judgeSpokenAnswer('banana', 'orange', 'english'), false);
  assert.equal(judgeSpokenAnswer('apples', 'apple', 'english'), true, '复数 apple→apples');
  assert.equal(judgeSpokenAnswer("apple's", 'apple', 'english'), true, '所有格先归一');
  assert.equal(judgeSpokenAnswer('books', 'book', 'english'), true);
  assert.equal(judgeSpokenAnswer('danced', 'dance', 'english'), true, '规则过去式');
  assert.equal(judgeSpokenAnswer('dancing', 'dance', 'english'), true, '规则 -ing');
  assert.equal(judgeSpokenAnswer('aple', 'apple', 'english'), true, '长度≥4 的 Levenshtein=1');
  assert.equal(judgeSpokenAnswer('cook', 'book', 'english'), true, '不在其它词库时可接受 1 字差');
  assert.equal(evaluateSpokenAnswer('cook', 'book', 'english').kind, 'fuzzy');
  assert.equal(judgeSpokenAnswer('category', 'cat', 'english'), false, 'category 对 cat 明显不同且 target 太短不放宽');
  assert.equal(judgeSpokenAnswer('cut', 'cat', 'english'), false, '长度 3 不做 1 字差');
  assert.equal(judgeSpokenAnswer('applesauce', 'apple', 'english'), false, '不是完整 token 边界');
  assert.equal(englishEditDistance('apple', 'aple'), 1);
  assert.ok(englishWordForms('dance').includes('danced'));
  assert.ok(englishWordForms('book').includes('books'));
  assert.equal(judgeSpokenAnswer('', 'orange', 'english'), false);
});

test('speak 英文宽容不撞词库其它词：cats/cook 存在时拒绝把宽容候选算对', () => {
  const bank = ['apple', 'book', 'cat', 'cats', 'cook'];
  assert.equal(judgeSpokenAnswer('apples', 'apple', 'english', { otherWords: bank }), true, 'apples 仍是对 apple 的规则词形');
  assert.equal(judgeSpokenAnswer('cats', 'cat', 'english', { otherWords: bank }), false, 'cats 已是另一个词，不再宽容为 cat');
  assert.equal(judgeSpokenAnswer('cook', 'book', 'english', { otherWords: bank }), false, 'cook 已在词库，不能模糊撞成 book');
  assert.equal(judgeSpokenAnswer('category', 'cat', 'english', { otherWords: bank }), false);
});

test('多候选综合判定：错 final 后延迟正确 final / 只有正确 interim / 一个 result 多 alternatives 都能过', () => {
  assert.equal(evaluateSpeechCandidates([
    { transcript: 'zebra', isFinal: true, confidence: 0.95 },
    { transcript: 'apple', isFinal: true, confidence: 0.92 },
  ], 'apple', 'english').passed, true);
  assert.equal(evaluateSpeechCandidates([
    { transcript: '苹果', isFinal: false, confidence: 0.8 },
  ], '苹果', 'hanzi').passed, true, '只有 interim 也评');
  assert.equal(evaluateSpeechCandidates([
    { transcript: 'zebra', isFinal: true, confidence: 0.99 },
    { transcript: 'apples', isFinal: true, confidence: 0.61 },
  ], 'apple', 'english').passed, true, 'result 的 alternative 也算');
  const bad = evaluateSpeechCandidates([{ transcript: 'zebra', isFinal: true, confidence: 0.99 }], 'apple', 'english');
  assert.equal(bad.passed, false);
  assert.equal(bad.heard, 'zebra');
});

test('confidence 保守处理：低置信宽容匹配不通过并提示低置信；精确匹配不拦', () => {
  const low = evaluateSpeechCandidates([
    { transcript: 'apples', isFinal: true, confidence: 0.2 },
    { transcript: 'zebra', isFinal: true, confidence: 0.95 },
  ], 'apple', 'english');
  assert.equal(low.passed, false);
  assert.equal(low.kind, 'low-confidence');
  assert.equal(low.lowConfidence, true);
  assert.equal(evaluateSpeechCandidates([{ transcript: 'apple', confidence: 0.2 }], 'apple', 'english').passed, true, '精确匹配不因低置信被拦');
  assert.equal(evaluateSpeechCandidates([{ transcript: 'apples', confidence: 0.8 }], 'apple', 'english').passed, true);
  assert.equal(evaluateSpeechCandidates([{ transcript: 'apples', confidence: 0 }], 'apple', 'english').passed, true, '0=未提供，不误判为低置信');
});

test('speak 的 ASR 错误/超时/无结果都有中文提示且种类明确（不静默通过）', () => {
  for (const [code, expected] of [
    ['no-speech', 'no-speech'], ['not-allowed', 'not-allowed'], ['service-not-allowed', 'not-allowed'],
    ['audio-capture', 'audio-capture'], ['network', 'network'], ['timeout', 'timeout'],
    ['timeout-before-speech', 'timeout'], ['timeout-silence', 'timeout'], ['whatever', 'other'],
  ]) {
    const result = describeSpeechError(code);
    assert.equal(result.problem, expected);
    assert.match(result.message, /再|请老师|麦克风|没有|没有听/);
  }
  assert.match(describeSpeechError('network').message, /网络/);
  assert.match(describeSpeechError('timeout-before-speech').message, /开口/);
  assert.match(describeSpeechError('timeout-silence').message, /没听完整/);
  assert.notEqual(describeSpeechError('timeout-before-speech').message, describeSpeechError('timeout-silence').message);
  assert.equal(judgeSpokenAnswer('', '豆', 'hanzi'), false, '空识别结果不通过（no-speech）');
  assert.equal(judgeSpokenAnswer('   ', 'orange', 'english'), false, '空白识别结果不通过');
});
