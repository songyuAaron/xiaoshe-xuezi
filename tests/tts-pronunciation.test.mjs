import test from 'node:test';
import assert from 'node:assert/strict';
import { pinyin } from 'pinyin-pro';
import { createSeed } from '../server/seed.mjs';
import {
  audioTextFor,
  ENGLISH_PRONUNCIATION_AUDIT,
  HANZI_PRONUNCIATION_AUDIT,
  pronunciationAuditSummary,
  resolveTtsText,
} from '../server/pronunciation.mjs';

test('发音表覆盖全部 33 个汉字（30 seed + 扩展词 外/里/门）与 21 个英文词，逐词读音和显示 word 一致', () => {
  const seed = createSeed(Date.parse('2026-12-25T04:00:00.000Z'));
  const seedHanzi = seed.knowledge.filter((item) => item.type === 'hanzi').map((item) => item.word);
  assert.equal(seedHanzi.length, 30);
  const allHanzi = [...seedHanzi, '外', '里', '门'];
  assert.equal(allHanzi.length, 33);
  assert.equal(HANZI_PRONUNCIATION_AUDIT.length, 33);
  assert.deepEqual(HANZI_PRONUNCIATION_AUDIT.map((entry) => entry.word), allHanzi);
  assert.equal(new Set(HANZI_PRONUNCIATION_AUDIT.map((entry) => entry.word)).size, 33);
  const byWord = new Map(HANZI_PRONUNCIATION_AUDIT.map((entry) => [entry.word, entry]));
  for (const item of seed.knowledge.filter((entry) => entry.type === 'hanzi')) {
    assert.equal(byWord.get(item.word)?.reading, item.phonetic, `${item.word} 读音与词库一致`);
  }
  assert.equal(byWord.get('外').reading, 'wài');
  assert.equal(byWord.get('里').reading, 'lǐ');
  assert.equal(byWord.get('门').reading, 'mén');
  for (const entry of HANZI_PRONUNCIATION_AUDIT) {
    const spoken = pinyin(entry.ttsText, { toneType: 'symbol', type: 'array' }).join(' ');
    assert.equal(spoken, entry.reading, `${entry.word} → ttsText ${entry.ttsText} 必须读 ${entry.reading}`);
  }
  const english = seed.knowledge.filter((item) => item.type === 'english').map((item) => item.word);
  assert.equal(english.length, 21);
  assert.equal(ENGLISH_PRONUNCIATION_AUDIT.length, 21);
  assert.deepEqual(ENGLISH_PRONUNCIATION_AUDIT.map((entry) => entry.word), english);
  assert.ok(ENGLISH_PRONUNCIATION_AUDIT.every((entry) => !entry.override && entry.ttsText === entry.word));
});

test('多音字 override 只改 TTS 文本：长→常（cháng）、分→芬（fēn）；其它风险字保留默认读音', () => {
  assert.deepEqual(audioTextFor('长', 'zh-CN'), { text: '常', source: 'override', override: true, reading: 'cháng' });
  assert.deepEqual(audioTextFor('分', 'zh-CN'), { text: '芬', source: 'override', override: true, reading: 'fēn' });
  assert.deepEqual(audioTextFor('少', 'zh-CN'), { text: '少', source: 'word', override: false, reading: 'shǎo' });
  for (const word of ['大', '面', '出', '入', '六', '四', '八', '山', '果', '牛']) {
    assert.equal(resolveTtsText(word, 'zh-CN'), word, `${word} 不需要替换`);
  }
  const all = [...HANZI_PRONUNCIATION_AUDIT, ...ENGLISH_PRONUNCIATION_AUDIT];
  assert.deepEqual(all.filter((entry) => entry.override).map((entry) => entry.word), ['分', '长']);
  const summary = pronunciationAuditSummary();
  assert.equal(summary.hanziCount, 33);
  assert.equal(summary.englishCount, 21);
  assert.deepEqual(summary.overrides.map((entry) => entry.word), ['分', '长']);
  assert.equal(audioTextFor('老师新加的未知多音字', 'zh-CN').source, 'raw');
  assert.equal(audioTextFor('apple', 'en-US').source, 'word');
});
