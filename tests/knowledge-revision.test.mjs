import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed, HANZI_DATASET_REVISION, HANZI_EXPANSION_REVISION, HANZI_EXPANSION_WORDS } from '../server/seed.mjs';
import { migrateDb } from '../server/migrate.mjs';
import { hanziPronunciation, LOCAL_IPA } from '../server/pronounce.mjs';

const NOW = Date.parse('2026-12-22T04:00:00.000Z');
const NEW_HANZI = ['豆', '小', '点', '勺', '工', '厂', '问', '高', '气', '面', '刀', '分', '开', '出', '长', '多', '少', '半', '关', '入', '弓', '六', '七', '牛', '四', '五', '八', '果', '山', '大'];
const PINYIN = ['dòu', 'xiǎo', 'diǎn', 'sháo', 'gōng', 'chǎng', 'wèn', 'gāo', 'qì', 'miàn', 'dāo', 'fēn', 'kāi', 'chū', 'cháng', 'duō', 'shǎo', 'bàn', 'guān', 'rù', 'gōng', 'liù', 'qī', 'niú', 'sì', 'wǔ', 'bā', 'guǒ', 'shān', 'dà'];
const OLD_HANZI = ['大', '小', '人', '口', '日', '月', '水', '火', '山', '木', '手', '心', '上', '下', '中', '书', '花', '鸟', '鱼', '天'];
const ENGLISH_WORDS = ['apple', 'banana', 'cat', 'dog', 'egg', 'fish', 'girl', 'boy', 'milk', 'red', 'blue', 'sun', 'moon', 'star', 'tree', 'book', 'hand', 'happy', 'water', 'bird', 'dance'];

test('新种子：30 个指定汉字按顺序、读音准确，英文 21 个原样保留，总 51', () => {
  const seed = createSeed(NOW);
  const hanzi = seed.knowledge.filter((item) => item.type === 'hanzi');
  const english = seed.knowledge.filter((item) => item.type === 'english');
  assert.equal(seed.knowledge.length, 51);
  assert.equal(seed.knowledgeRevision, HANZI_DATASET_REVISION);
  assert.deepEqual(hanzi.map((item) => item.word), NEW_HANZI);
  assert.equal(new Set(hanzi.map((item) => item.word)).size, 30);
  assert.deepEqual(hanzi.map((item) => item.phonetic), PINYIN);
  assert.deepEqual(english.map((item) => item.word), ENGLISH_WORDS);
  assert.equal(english.length, 21);
  assert.ok(hanzi.every((item) => item.meaning && item.example && item.emoji && item.category && item.difficulty >= 1));
  for (const item of hanzi) {
    assert.equal(hanziPronunciation(item.word).phonetic, item.phonetic, `${item.word} 拼音`);
    assert.ok(item.example.includes(item.word), `${item.word} 出现在例句中`);
  }
  assert.equal(hanzi.find((item) => item.word === '长').meaning.includes('zhǎng'), true);
  assert.equal(hanziPronunciation('长').phonetic, 'cháng');
  assert.equal(hanziPronunciation('长大').phonetic, 'zhǎng dà');
  assert.equal(hanziPronunciation('长度').phonetic, 'cháng dù');
  for (const item of english) {
    assert.ok(item.phonetic.startsWith('/') && item.phonetic.endsWith('/'), `${item.word} 音标非空`);
    assert.equal(item.phonetic, LOCAL_IPA[item.word], `${item.word} 本地 IPA 一致`);
  }
  assert.equal(english.find((item) => item.word === 'banana').phonetic, '/bəˈnɑːnə/');
  assert.equal(english.find((item) => item.word === 'apple').phonetic, '/ˈæpəl/');
  assert.equal(english.find((item) => item.word === 'book').phonetic, '/bʊk/');
  const remnant = OLD_HANZI.filter((word) => !NEW_HANZI.includes(word));
  assert.deepEqual(remnant.filter((word) => hanzi.some((item) => item.word === word)), []);
  assert.equal(hanzi.some((item) => ['水', '人', '木', '火'].includes(item.word)), false);
});

test('种子进度：旧中文进度/记录已清，英文进度与星星/阶段保留', () => {
  const seed = createSeed(NOW);
  assert.deepEqual(seed.progress.map((item) => item.knowledgeId).sort(), ['e01', 'e02', 'e03', 'e04', 'e06', 'e07', 'e10', 'e11', 'e12', 'e14', 'e21']);
  assert.equal(seed.records.length, 16);
  assert.equal(seed.records.some((item) => item.type === 'hanzi'), false, '新中文全部是新学候选，无中文进度/旧记录');
  const tangtang = seed.students.find((student) => student.id === 's_tangtang');
  const xiaoman = seed.students.find((student) => student.id === 's_xiaoman');
  assert.equal(tangtang.rewards.stickers.length, 4);
  assert.equal(tangtang.rewards.stars, 6, '旧 seed 的 6 星不回退');
  assert.equal(tangtang.rewards.highestStageIndex, 1, '旧 seed 的阶段不回退');
  assert.equal(xiaoman.rewards.stickers.length, 7);
  assert.equal(xiaoman.rewards.stars, 12);
  assert.equal(xiaoman.rewards.highestStageIndex, 1);
  assert.equal(tangtang.rewards.stickers.some((id) => id.startsWith('h')), false);
  assert.equal(xiaoman.rewards.stickers.some((id) => id.startsWith('h')), false);
});

test('旧中文数据迁移：全部换 30 新字、旧进度/记录/贴纸清理、英文与星星/阶段保留、可重复加载', () => {
  const legacy = createSeed(NOW);
  delete legacy.knowledgeRevision;
  // 用旧 20 字（与 h01..h20 重叠）模拟用户现场旧词库。
  legacy.knowledge = legacy.knowledge.map((item) =>
    item.type === 'hanzi' ? { ...item, word: OLD_HANZI[Number(item.id.slice(1)) - 1], phonetic: 'jiù' } : item,
  );
  const tangtang = legacy.students.find((student) => student.id === 's_tangtang');
  const englishProgressBefore = JSON.stringify(legacy.progress.filter((entry) => entry.studentId === 's_tangtang' && entry.knowledgeId.startsWith('e')));
  const starsBefore = tangtang.rewards.stars;
  const stageBefore = tangtang.rewards.highestStageIndex;
  legacy.progress.push({
    studentId: 's_tangtang',
    knowledgeId: 'h01',
    level: 2,
    dueAt: new Date(NOW - 60_000).toISOString(),
    lastSeenAt: new Date(NOW - 86_400_000).toISOString(),
    learnedAt: new Date(NOW - 2 * 86_400_000).toISOString(),
    correctCount: 3,
    wrongCount: 1,
    streak: 1,
  });
  legacy.records.push({
    id: 'r_old_h01',
    studentId: 's_tangtang',
    knowledgeId: 'h01',
    word: '大',
    type: 'hanzi',
    correct: true,
    answeredAt: new Date(NOW - 86_400_000).toISOString(),
    mode: 'review',
    questionType: 'pinyin',
  });
  tangtang.rewards.stickers.push('h01');
  tangtang.rewards.daily.readRewarded = ['h01'];
  tangtang.rewards.log.push({
    id: 'log_old_h01',
    at: new Date(NOW - 86_400_000).toISOString(),
    type: 'correct',
    label: '答对知识果',
    stars: 0,
    knowledgeId: 'h01',
  });

  const changed = migrateDb(legacy, NOW);
  assert.equal(changed, true);
  assert.equal(legacy.knowledgeRevision, HANZI_DATASET_REVISION);
  assert.equal(legacy.knowledge.length, 51);
  assert.deepEqual(legacy.knowledge.filter((item) => item.type === 'hanzi').map((item) => item.word), NEW_HANZI);
  assert.equal(legacy.knowledge.some((item) => item.type === 'hanzi' && ['水', '人', '木', '火'].includes(item.word)), false);
  assert.equal(legacy.progress.some((entry) => entry.knowledgeId === 'h01'), false, '旧 h01 进度清理（新 h01 现在叫 豆）');
  assert.equal(legacy.records.some((entry) => entry.knowledgeId === 'h01' || entry.word === '大'), false);
  assert.equal(tangtang.rewards.stickers.includes('h01'), false);
  assert.equal(tangtang.rewards.daily.readRewarded.includes('h01'), false);
  assert.equal(tangtang.rewards.log.some((entry) => entry.knowledgeId === 'h01'), false);
  assert.equal(JSON.stringify(legacy.progress.filter((entry) => entry.studentId === 's_tangtang' && entry.knowledgeId.startsWith('e'))), englishProgressBefore);
  assert.equal(tangtang.rewards.stars, starsBefore, '星星保留');
  assert.equal(tangtang.rewards.highestStageIndex, stageBefore, 'highestStage 不回退');
  assert.equal(legacy.knowledge.filter((item) => item.type === 'english').length, 21);

  // 再次加载不会再清掉以后老师新加的汉字。
  legacy.knowledge.push({ ...legacy.knowledge[0], id: 'h_custom_1', word: '糖', phonetic: 'táng' });
  const secondChanged = migrateDb(legacy, NOW + 60_000);
  assert.equal(secondChanged, false);
  assert.ok(legacy.knowledge.some((item) => item.id === 'h_custom_1' && item.word === '糖'));
});


test('v4.1 新增九字迁移：只追加 六 七 牛 四 五 八 果 山 大，旧 21 字/进度/记录/奖励都不动；幂等、不覆盖已有或自建词', () => {
  // 模拟上一次（21 字）保存下来的 DB：去掉 9 个字，保留旧 revision 标记。
  const db = createSeed(NOW);
  db.knowledge = db.knowledge.filter((item) => !HANZI_EXPANSION_WORDS.includes(item.word));
  delete db.hanziExpansionRevision;
  assert.equal(db.knowledge.length, 42);
  db.progress.push({
    studentId: 's_tangtang', knowledgeId: 'h01', level: 4,
    dueAt: new Date(NOW + 1000).toISOString(), lastSeenAt: new Date(NOW - 1000).toISOString(),
    learnedAt: new Date(NOW - 100000).toISOString(), correctCount: 7, wrongCount: 0, streak: 2,
  });
  const progressBefore = JSON.stringify(db.progress);
  const recordsBefore = JSON.stringify(db.records);
  db.knowledge.push({ ...db.knowledge[0], id: 'h_custom_old', word: '旧', phonetic: 'jiù', meaning: '旧的', example: '一个旧字。' });
  const customBefore = JSON.stringify(db.knowledge.find((item) => item.id === 'h_custom_old'));
  migrateDb(db, NOW + 1000);
  assert.equal(db.hanziExpansionRevision, HANZI_EXPANSION_REVISION);
  assert.equal(db.knowledge.length, 52, '42（含旧 21 字 + 21 英文）+ 9 新字 + 1 自建词');
  const added = db.knowledge.filter((item) => HANZI_EXPANSION_WORDS.includes(item.word));
  assert.deepEqual(added.map((item) => item.word).sort(), [...HANZI_EXPANSION_WORDS].sort());
  assert.equal(new Set(db.knowledge.map((item) => item.id)).size, db.knowledge.length, 'id 不冲突');
  for (const item of added) {
    assert.equal(item.type, 'hanzi');
    assert.ok(item.phonetic && item.meaning && item.example, `${item.word} 拼音/释义/例句不为空`);
    assert.ok(item.example.includes(item.word), `${item.word} 例句含字`);
    assert.match(item.meaning, /数目字|家畜|果实|隆起|相对/);
  }
  assert.equal(JSON.stringify(db.progress), progressBefore, '旧进度原样保留');
  assert.equal(JSON.stringify(db.records), recordsBefore, '旧记录原样保留');
  assert.equal(JSON.stringify(db.knowledge.find((item) => item.id === 'h_custom_old')), customBefore);
  assert.equal(db.knowledge.filter((item) => item.word === '六').length, 1);
  const again = migrateDb(db, NOW + 2000);
  assert.equal(again, false, '再次 migrate 幂等');
  assert.equal(db.knowledge.filter((item) => item.word === '六').length, 1);
});
