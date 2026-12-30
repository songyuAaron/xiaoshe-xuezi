import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  arrangeMixed,
  buildSession,
  createRecord,
  cumulativeReviewDays,
  dayKey,
  DEFAULT_INTERVALS,
  dueAtAfterLocalDays,
  gradeAnswer,
  hashString,
  isDue,
  seededRng,
  selectNewBalanced,
  startOfDayInTimeZone,
} from '../shared/scheduler.mjs';

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const NOW = Date.parse('2026-12-22T04:00:00.000Z'); // 上海时间 2026-12-22 12:00
const TZ = 'Asia/Shanghai';

function knowledgeRow(id, type = 'hanzi', patch = {}) {
  const base = {
    id,
    type,
    word: id,
    phonetic: type === 'hanzi' ? 'pīn yīn' : '/test/',
    meaning: `意思 ${id}`,
    example: `例句 ${id}`,
    emoji: '🍎',
    category: '测试',
    difficulty: 2,
    createdAt: new Date(NOW - 5 * DAY).toISOString(),
  };
  return { ...base, ...patch };
}

const K = [
  knowledgeRow('h1', 'hanzi', { createdAt: new Date(NOW - 8 * DAY).toISOString() }),
  knowledgeRow('h2', 'hanzi', { createdAt: new Date(NOW - 7 * DAY).toISOString() }),
  knowledgeRow('h3', 'hanzi', { createdAt: new Date(NOW - 6 * DAY).toISOString() }),
  knowledgeRow('h4', 'hanzi', { difficulty: 3, createdAt: new Date(NOW - 3 * DAY).toISOString() }),
  knowledgeRow('e1', 'english', { createdAt: new Date(NOW - 9 * DAY).toISOString() }),
  knowledgeRow('e2', 'english', { createdAt: new Date(NOW - 8 * DAY).toISOString() }),
  knowledgeRow('e3', 'english', { createdAt: new Date(NOW - 7 * DAY).toISOString() }),
  knowledgeRow('e4', 'english', { difficulty: 3, createdAt: new Date(NOW - 4 * DAY).toISOString() }),
];

function record(knowledgeId, patch = {}) {
  return {
    ...createRecord('s1', knowledgeId),
    level: 2,
    learnedAt: new Date(NOW - 8 * DAY).toISOString(),
    lastSeenAt: new Date(NOW - 4 * DAY).toISOString(),
    dueAt: new Date(NOW - DAY).toISOString(),
    correctCount: 2,
    wrongCount: 0,
    streak: 1,
    ...patch,
  };
}

function settings(patch = {}) {
  return {
    dailyNew: 0,
    reviewLimit: 4,
    intervalsDays: DEFAULT_INTERVALS,
    maxLevel: 6,
    wrongDelayMinutes: 10,
    timeZone: TZ,
    ...patch,
  };
}

test('时区/日期边界：上海午夜按 Asia/Shanghai 切日，不受机器时区影响', () => {
  assert.equal(dayKey('2026-01-01T15:59:59.999Z', TZ), '2026-01-01');
  assert.equal(dayKey('2026-01-01T16:00:00.000Z', TZ), '2026-01-02');
  assert.equal(dayKey('2026-12-22T04:00:00Z', TZ), '2026-12-22');
  assert.equal(dayKey('2026-12-21T16:00:00Z', TZ), '2026-12-22');
  assert.equal(dayKey('2026-12-22T04:00:00Z', 'UTC'), '2026-12-22');
  assert.throws(() => dayKey(NOW, 'Mars/Olympus'), /时区/);
  assert.throws(() => dayKey('not-a-date', TZ), /无效时间/);
  assert.equal(new Date(startOfDayInTimeZone(NOW, TZ)).toISOString(), '2026-12-21T16:00:00.000Z');
  assert.equal(new Date(startOfDayInTimeZone('2026-12-22T15:59:59.999Z', TZ)).toISOString(), '2026-12-21T16:00:00.000Z');
  assert.equal(new Date(startOfDayInTimeZone('2026-12-22T16:00:00.000Z', TZ)).toISOString(), '2026-12-22T16:00:00.000Z');
  assert.equal(dueAtAfterLocalDays(NOW, 1, TZ), '2026-12-22T16:00:00.000Z');
});

test('新词第一次答对：level 0→1，learnedAt 写入，dueAt = 本地今天 00:00 + intervals[0] 个自然日', () => {
  const before = createRecord('s1', 'h1');
  const after = gradeAnswer(before, true, { now: NOW, studentId: 's1', knowledgeId: 'h1' });
  assert.equal(after.level, 1);
  assert.equal(after.dueAt, dueAtAfterLocalDays(NOW, DEFAULT_INTERVALS[0], TZ));
  assert.equal(after.dueAt, '2026-12-22T16:00:00.000Z');
  assert.equal(after.learnedAt, new Date(NOW).toISOString());
  assert.equal(after.lastSeenAt, new Date(NOW).toISOString());
  assert.equal(after.correctCount, 1);
  assert.equal(after.wrongCount, 0);
  assert.equal(after.streak, 1);
  assert.equal(before.level, 0, '不修改传入记录');
});

test('自然日到期固定时钟：20:15 答对 L1→次日 00:00，明早 08:00 isDue；L2/L3 递推；答错仍是精确 10 分钟', () => {
  const NIGHT = Date.parse('2026-12-22T12:15:00.000Z'); // 上海 2026-12-22 20:15
  const NEXT_MORNING = Date.parse('2026-12-23T00:00:00.000Z'); // 上海 2026-12-23 08:00
  const l1 = gradeAnswer(createRecord('s1', 'h1'), true, { now: NIGHT, timeZone: TZ });
  assert.equal(l1.dueAt, '2026-12-22T16:00:00.000Z', '上海 12-23 00:00（前一日 16:00Z）');
  assert.equal(isDue(l1, Date.parse('2026-12-22T15:59:59.999Z')), false);
  assert.equal(isDue(l1, NEXT_MORNING), true);
  assert.equal(isDue(l1, Date.parse('2026-12-23T01:00:00.000Z')), true);

  const l2 = gradeAnswer({ ...l1, level: 1 }, true, { now: NIGHT, timeZone: TZ });
  assert.equal(l2.level, 2);
  assert.equal(l2.dueAt, '2026-12-23T16:00:00.000Z', '12-22 00:00 +2 个自然日 = 12-24 00:00 上海');
  const l3 = gradeAnswer({ ...l2, level: 2 }, true, { now: NIGHT, timeZone: TZ });
  assert.equal(l3.level, 3);
  assert.equal(l3.dueAt, '2026-12-25T16:00:00.000Z', '12-22 00:00 +4 个自然日 = 12-26 00:00 上海');

  const wrong = gradeAnswer(l2, false, { now: NIGHT, timeZone: TZ });
  assert.equal(wrong.level, 1);
  assert.equal(wrong.dueAt, new Date(NIGHT + 10 * MIN).toISOString(), '答错仍精确 10 分钟，不能自然日化');
  assert.equal(wrong.dueAt, '2026-12-22T12:25:00.000Z');
  assert.equal(isDue(wrong, NIGHT + 9 * MIN), false);
  assert.equal(isDue(wrong, NIGHT + 10 * MIN), true);
});

test('答对按配置间隔推进：1→2 用 2 天，5→6 用 30 天，封顶后仍按 30 天', () => {
  const l1 = record('h1', { level: 1 });
  const l2 = gradeAnswer(l1, true, { now: NOW });
  assert.equal(l2.level, 2);
  assert.equal(l2.dueAt, dueAtAfterLocalDays(NOW, 2, TZ));
  const l5 = record('h1', { level: 5 });
  const l6 = gradeAnswer(l5, true, { now: NOW });
  assert.equal(l6.level, 6);
  assert.equal(l6.dueAt, dueAtAfterLocalDays(NOW, 30, TZ));
  const capped = gradeAnswer(l6, true, { now: NOW + 31 * DAY });
  assert.equal(capped.level, 6);
  assert.equal(capped.dueAt, dueAtAfterLocalDays(NOW + 31 * DAY, 30, TZ));
  assert.equal(capped.correctCount, l6.correctCount + 1);
});

test('答对使用自定义间隔，并随新等级取对应索引', () => {
  const custom = [2, 3, 5, 9, 20, 50];
  const after = gradeAnswer(record('h1', { level: 3 }), true, { now: NOW, intervalsDays: custom });
  assert.equal(after.level, 4);
  assert.equal(after.dueAt, dueAtAfterLocalDays(NOW, 9, TZ));
  const newAfter = gradeAnswer(null, true, {
    now: NOW,
    intervalsDays: custom,
    studentId: 's1',
    knowledgeId: 'e1',
  });
  assert.equal(newAfter.dueAt, dueAtAfterLocalDays(NOW, 2, TZ));
});

test('答错降级：level 4→3、连续清零、dueAt 为 10 分钟后，最低已学 level 保持 1', () => {
  const before = record('e2', { level: 4, streak: 5, wrongCount: 1, correctCount: 9 });
  const wrong = gradeAnswer(before, false, { now: NOW });
  assert.equal(wrong.level, 3);
  assert.equal(wrong.streak, 0);
  assert.equal(wrong.wrongCount, 2);
  assert.equal(wrong.correctCount, 9);
  assert.equal(wrong.dueAt, new Date(NOW + 10 * MIN).toISOString());
  assert.equal(wrong.lastSeenAt, new Date(NOW).toISOString());
  assert.ok(wrong.learnedAt, '已经学会过的词不会失去 learnedAt');
  const floor = gradeAnswer(record('e3', { level: 1 }), false, { now: NOW });
  assert.equal(floor.level, 1);
});

test('未学新词答错：保持 level 0 / learnedAt null，只记错误与 10 分钟重试', () => {
  const wrong = gradeAnswer(createRecord('s1', 'h2'), false, { now: NOW });
  assert.equal(wrong.level, 0);
  assert.equal(wrong.learnedAt, null);
  assert.equal(wrong.dueAt, new Date(NOW + 10 * MIN).toISOString());
  assert.equal(wrong.wrongCount, 1);
  assert.equal(isDue(wrong, NOW + 60 * MIN), false, 'level 0 不进入到期复习');
  const later = gradeAnswer(wrong, true, { now: NOW + 2 * MIN });
  assert.equal(later.level, 1);
  assert.equal(later.learnedAt, new Date(NOW + 2 * MIN).toISOString());
  assert.equal(later.wrongCount, 1);
});

test('gradeAnswer 参数校验：非法 correct、空间隔、非正间隔都会明确报错', () => {
  assert.throws(() => gradeAnswer(null, 'yes', { now: NOW }), /boolean/);
  assert.throws(() => gradeAnswer(null, true, { now: NOW, intervalsDays: [] }), /非空/);
  assert.throws(() => gradeAnswer(null, true, { now: NOW, intervalsDays: [1, 0] }), /正数/);
  assert.throws(() => gradeAnswer(null, true, { now: 'oops' }), /无效时间/);
});

test('到期筛选：只选 level≥1 且 due≤now；逾期久的优先，同逾期错误多的优先', () => {
  const progress = [
    record('h1', { dueAt: new Date(NOW - 5 * DAY).toISOString(), wrongCount: 1 }),
    record('h2', { dueAt: new Date(NOW - 5 * DAY).toISOString(), wrongCount: 3 }),
    record('h3', { dueAt: new Date(NOW - DAY).toISOString(), wrongCount: 99 }),
    record('h4', { level: 0, learnedAt: null, dueAt: new Date(NOW - 50 * DAY).toISOString() }),
    record('e1', { dueAt: new Date(NOW + 1).toISOString() }),
    record('e2', { level: 3, dueAt: new Date(NOW).toISOString(), wrongCount: 2 }),
  ];
  const plan = buildSession('s1', {
    knowledge: K,
    progress,
    settings: settings({ reviewLimit: 3, dailyNew: 0 }),
    now: NOW,
    rng: seededRng(1),
  });
  assert.deepEqual(
    plan.items.map((item) => item.knowledgeId).sort(),
    ['h1', 'h2', 'h3'],
  );
  assert.ok(!plan.items.some((item) => ['e1', 'e2', 'h4'].includes(item.knowledgeId)));
  assert.ok(plan.items.every((item) => item.mode === 'review' && item.reason === 'due'));
  assert.equal(plan.counts.dueAvailable, 4, 'h4 是未学，e1 未到期，都不算到期');
  // 顺序被混排洗过；用只给 1 个复习名额的调用验证优先级：最逾期且同逾期错误多者先。
  const topOne = buildSession('s1', {
    knowledge: K,
    progress,
    settings: settings({ reviewLimit: 1, dailyNew: 0 }),
    now: NOW,
    rng: seededRng(1),
  });
  assert.deepEqual(topOne.items.map((item) => item.knowledgeId), ['h2']);
  const topTwo = buildSession('s1', {
    knowledge: K,
    progress,
    settings: settings({ reviewLimit: 2, dailyNew: 0 }),
    now: NOW,
    rng: seededRng(1),
  });
  assert.deepEqual(topTwo.items.map((item) => item.knowledgeId).sort(), ['h1', 'h2']);
});

test('到期恰好在 now 时算到期；晚 1 毫秒不算', () => {
  const exactly = record('h1', { dueAt: new Date(NOW).toISOString() });
  const future = record('h2', { dueAt: new Date(NOW + 1).toISOString() });
  assert.equal(isDue(exactly, NOW), true);
  assert.equal(isDue(future, NOW), false);
  const plan = buildSession('s1', {
    knowledge: K,
    progress: [exactly, future],
    settings: settings({ reviewLimit: 2, dailyNew: 0 }),
    now: NOW,
    rng: seededRng(2),
  });
  assert.ok(plan.items.some((item) => item.knowledgeId === 'h1' && item.reason === 'due'));
});

test('复习上限和每日新词数同时生效，总题数不超过二者之和', () => {
  const progress = K.slice(0, 5).map((item, index) =>
    record(item.id, { dueAt: new Date(NOW - (index + 1) * DAY).toISOString(), level: 2 }),
  );
  const plan = buildSession('s1', {
    knowledge: K,
    progress,
    settings: settings({ reviewLimit: 2, dailyNew: 1 }),
    now: NOW,
    rng: seededRng(3),
  });
  assert.equal(plan.items.length, 3);
  assert.equal(plan.counts.new, 1);
  assert.equal(plan.counts.review, 2);
  assert.equal(plan.counts.due, 2);
  assert.equal(plan.counts.dueAvailable, 5);
});

test('余量补弱项：只在到期不足上限时补未到期已学词，优先错得多/等级低/断签的', () => {
  const progress = [
    record('h1', { dueAt: new Date(NOW - DAY).toISOString(), level: 2 }),
    record('h2', { dueAt: new Date(NOW + DAY).toISOString(), level: 3, wrongCount: 5, streak: 0 }),
    record('h3', { dueAt: new Date(NOW + DAY).toISOString(), level: 1, wrongCount: 1, streak: 2 }),
    record('e1', { dueAt: new Date(NOW + DAY).toISOString(), level: 2, wrongCount: 2, streak: 0 }),
    record('e2', { dueAt: new Date(NOW + DAY).toISOString(), level: 6, wrongCount: 0, streak: 8 }),
  ];
  const plan = buildSession('s1', {
    knowledge: K,
    progress,
    settings: settings({ reviewLimit: 4, dailyNew: 0 }),
    now: NOW,
    rng: seededRng(4),
  });
  assert.equal(plan.counts.review, 4);
  assert.equal(plan.counts.due, 1);
  assert.equal(plan.counts.weak, 3);
  assert.deepEqual(
    plan.items.filter((item) => item.reason === 'weak').map((item) => item.knowledgeId).sort(),
    ['e1', 'h2', 'h3'],
  );
  assert.ok(!plan.items.some((item) => item.knowledgeId === 'e2'), '强项不占用补弱名额');
});

test('余量补弱不重复到期词，也不会超过复习上限', () => {
  const due = K.slice(0, 3).map((item) =>
    record(item.id, { dueAt: new Date(NOW - DAY).toISOString(), level: 2 }),
  );
  const other = K.slice(3).map((item) =>
    record(item.id, { dueAt: new Date(NOW + DAY).toISOString(), level: 2 }),
  );
  const plan = buildSession('s1', {
    knowledge: K,
    progress: [...due, ...other],
    settings: settings({ reviewLimit: 3, dailyNew: 0 }),
    now: NOW,
    rng: seededRng(5),
  });
  assert.equal(plan.items.length, 3);
  assert.equal(plan.counts.weak, 0);
  assert.equal(new Set(plan.items.map((item) => item.knowledgeId)).size, 3);
});

test('每日新词上限：今天已学过的不再灌新词，下个自然日额度恢复', () => {
  const first = buildSession('s1', {
    knowledge: K,
    progress: [],
    settings: settings({ dailyNew: 2, reviewLimit: 0 }),
    now: NOW,
    rng: seededRng(6),
  });
  assert.equal(first.counts.new, 2);
  const learned = first.items.map((item) =>
    gradeAnswer(null, true, { now: NOW, studentId: 's1', knowledgeId: item.knowledgeId }),
  );
  const second = buildSession('s1', {
    knowledge: K,
    progress: learned,
    settings: settings({ dailyNew: 2, reviewLimit: 0 }),
    now: NOW + 2 * 60 * MIN,
    rng: seededRng(7),
  });
  assert.equal(second.counts.new, 0);
  assert.equal(second.items.length, 0);
  assert.equal(second.counts.learnedToday, 2);

  const atBoundary = Date.parse('2026-01-01T15:59:59.000Z'); // 上海 1/1 23:59:59
  const boundaryLearned = [K[0], K[1]].map((item) =>
    gradeAnswer(null, true, { now: atBoundary, studentId: 's1', knowledgeId: item.id }),
  );
  const sameDay = buildSession('s1', {
    knowledge: K,
    progress: boundaryLearned,
    settings: settings({ dailyNew: 2, reviewLimit: 0 }),
    now: atBoundary + 500,
    rng: seededRng(8),
  });
  assert.equal(sameDay.counts.new, 0);
  const nextDay = buildSession('s1', {
    knowledge: K,
    progress: boundaryLearned,
    settings: settings({ dailyNew: 2, reviewLimit: 0 }),
    now: Date.parse('2026-01-01T16:00:00.000Z'), // 上海 1/2 00:00:00
    rng: seededRng(9),
  });
  assert.equal(nextDay.counts.new, 2);
  assert.ok(!nextDay.items.some((item) => ['h1', 'h2'].includes(item.knowledgeId)));
});

test('每日新词为 0、全学完、空词库时返回空计划而不报错', () => {
  const zero = buildSession('s1', {
    knowledge: K,
    progress: [],
    settings: settings({ dailyNew: 0, reviewLimit: 4 }),
    now: NOW,
  });
  assert.equal(zero.items.length, 0);
  const empty = buildSession('s1', { knowledge: [], progress: [], settings: settings(), now: NOW });
  assert.equal(empty.items.length, 0);
  assert.equal(empty.counts.total, 0);
});

test('新词选择：难度优先、同难度新添加优先、汉字/英文尽量交替', () => {
  const rows = [
    knowledgeRow('old-easy', 'hanzi', { difficulty: 1, createdAt: new Date(NOW - 9 * DAY).toISOString() }),
    knowledgeRow('new-easy', 'hanzi', { difficulty: 1, createdAt: new Date(NOW - 5 * 60 * 1000).toISOString() }),
    knowledgeRow('hard', 'hanzi', { difficulty: 3, createdAt: new Date(NOW).toISOString() }),
    knowledgeRow('en-easy-1', 'english', { difficulty: 1, createdAt: new Date(NOW - 8 * DAY).toISOString() }),
    knowledgeRow('en-easy-2', 'english', { difficulty: 1, createdAt: new Date(NOW - 2 * DAY).toISOString() }),
    knowledgeRow('en-hard', 'english', { difficulty: 3, createdAt: new Date(NOW).toISOString() }),
  ];
  const chosen = selectNewBalanced([...rows].sort((a, b) => {
    if (a.difficulty !== b.difficulty) return a.difficulty - b.difficulty;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  }), 3);
  assert.deepEqual(
    chosen.map((item) => item.id),
    ['new-easy', 'en-easy-2', 'old-easy'],
  );
  const chosenFour = selectNewBalanced([...rows].sort((a, b) => a.difficulty - b.difficulty || Date.parse(b.createdAt) - Date.parse(a.createdAt)), 4);
  assert.deepEqual(chosenFour.map((item) => item.type), ['hanzi', 'english', 'hanzi', 'english']);
  assert.equal(selectNewBalanced(rows, 0).length, 0);
});

test('刚添加的简单词会排进当天新学（同难度按 createdAt 新者优先）', () => {
  const rows = [
    knowledgeRow('h1', 'hanzi', { difficulty: 1, createdAt: new Date(NOW - 9 * DAY).toISOString() }),
    knowledgeRow('e1', 'english', { difficulty: 1, createdAt: new Date(NOW - 8 * DAY).toISOString() }),
    knowledgeRow('h2', 'hanzi', { difficulty: 1, createdAt: new Date(NOW - 7 * DAY).toISOString() }),
    knowledgeRow('fresh', 'hanzi', { difficulty: 1, createdAt: new Date(NOW).toISOString() }),
  ];
  const plan = buildSession('s1', {
    knowledge: rows,
    progress: [],
    settings: settings({ dailyNew: 2, reviewLimit: 0 }),
    now: NOW,
    rng: seededRng(10),
  });
  assert.ok(plan.items.some((item) => item.knowledgeId === 'fresh'));
  assert.equal(plan.items.length, 2);
  assert.ok(plan.items.some((item) => item.language === 'english'), '仍兼顾英文');
});

test('去重/混排：无重复知识点、无重复题；新题型只 listen/speak，两种语言都保留', () => {
  const source = [K[3], K[6], K[7], K[2]].map((item) =>
    record(item.id, {
      dueAt: new Date(NOW - (item.difficulty === 2 ? 2 : 4) * DAY).toISOString(),
      wrongCount: item.type === 'english' ? 2 : 1,
    }),
  );
  const plan = buildSession('s1', {
    knowledge: K,
    progress: source,
    settings: settings({ reviewLimit: 3, dailyNew: 3 }),
    now: NOW,
    rng: seededRng(123),
  });
  assert.equal(plan.items.length, 6);
  assert.equal(new Set(plan.items.map((item) => item.knowledgeId)).size, 6);
  // 新题型只有 listen / speak，两种语言都用同一套；不再按语言分派 pinyin/meaning/emoji。
  assert.ok(plan.items.every((item) => ['listen', 'speak'].includes(item.questionType)));
  assert.ok(plan.items.some((item) => item.language === 'hanzi'));
  assert.ok(plan.items.some((item) => item.language === 'english'));
  // 题型改为独立随机后，arrangeMixed 仍尽量错开相邻语言，但不再把“严格交替语言”当硬断言。
  const sameLanguageNeighbors = plan.items.slice(1).filter((item, i) => item.language === plan.items[i].language).length;
  assert.ok(sameLanguageNeighbors <= 2);
});

test('arrangeMixed：题型/语言需要相邻回避时可重排，不可避时仍不丢题', () => {
  const items = ['listen', 'listen', 'speak', 'listen', 'speak'].map((questionType, index) => ({
    knowledgeId: `k${index}`,
    language: index < 3 ? 'english' : 'hanzi',
    mode: index < 2 ? 'new' : 'review',
    questionType,
  }));
  const arranged = arrangeMixed(items, seededRng(44));
  assert.equal(arranged.length, items.length);
  assert.deepEqual(new Set(arranged.map((i) => i.knowledgeId)), new Set(items.map((i) => i.knowledgeId)));
  for (let i = 1; i < arranged.length; i += 1) {
    assert.notEqual(arranged[i].questionType, arranged[i - 1].questionType);
  }
  const impossible = ['listen', 'listen', 'listen'].map((questionType, index) => ({
    knowledgeId: `x${index}`,
    language: 'english',
    mode: 'new',
    questionType,
  }));
  const forced = arrangeMixed(impossible, seededRng(1));
  assert.equal(forced.length, 3);
});

test('同一 buildSession 纯函数：不改入参、同 seed 幂等、不同 seed 顺序可变但集合一致', () => {
  const progress = K.slice(0, 4).map((item) =>
    record(item.id, { dueAt: new Date(NOW - DAY).toISOString() }),
  );
  const ctx = {
    knowledge: K,
    progress,
    settings: settings({ reviewLimit: 2, dailyNew: 3 }),
    now: NOW,
  };
  const snapshotK = JSON.stringify(K);
  const snapshotP = JSON.stringify(progress);
  const a = buildSession('s1', { ...ctx, rng: seededRng(99) });
  const b = buildSession('s1', { ...ctx, rng: seededRng(99) });
  const c = buildSession('s1', { ...ctx, rng: seededRng(100) });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(K), snapshotK);
  assert.equal(JSON.stringify(progress), snapshotP);
  assert.deepEqual(
    new Set(a.items.map((item) => item.knowledgeId)),
    new Set(c.items.map((item) => item.knowledgeId)),
  );
  assert.notDeepEqual(
    a.items.map((item) => item.knowledgeId),
    c.items.map((item) => item.knowledgeId),
    '换 seed 应能排列组合顺序',
  );
});

test('答对到期词后它不再是到期复习；答错后落入 10 分钟后再考', () => {
  const before = record('h1', { level: 3, dueAt: new Date(NOW - DAY).toISOString() });
  const right = gradeAnswer(before, true, { now: NOW });
  const afterRight = buildSession('s1', {
    knowledge: K,
    progress: [right],
    settings: settings({ reviewLimit: 4, dailyNew: 0 }),
    now: NOW + 1000,
    rng: seededRng(11),
  });
  assert.ok(!afterRight.items.some((item) => item.reason === 'due'));
  assert.ok(afterRight.items.some((item) => item.reason === 'weak' && item.knowledgeId === 'h1'));
  const wrong = gradeAnswer(before, false, { now: NOW });
  assert.equal(wrong.level, 2);
  const afterWrong = buildSession('s1', {
    knowledge: K,
    progress: [wrong],
    settings: settings({ reviewLimit: 4, dailyNew: 0 }),
    now: NOW + 1000,
    rng: seededRng(12),
  });
  assert.ok(afterWrong.items.some((item) => item.knowledgeId === 'h1'));
  const stillDue = buildSession('s1', {
    knowledge: K,
    progress: [wrong],
    settings: settings({ reviewLimit: 4, dailyNew: 0 }),
    now: NOW + 11 * MIN,
    rng: seededRng(12),
  });
  const entry = stillDue.items.find((item) => item.knowledgeId === 'h1');
  assert.ok(entry);
  assert.equal(entry.reason, 'due');
});

test('新题型只有 listen/speak：所有新学词只用这两类；换 seed 随机出现两类（不再出旧题型）', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 24; seed += 1) {
    const plan = buildSession('s1', {
      knowledge: K,
      progress: [],
      settings: settings({ dailyNew: 8, reviewLimit: 0 }),
      now: NOW,
      rng: seededRng(seed),
    });
    assert.equal(plan.items.length, 8);
    for (const item of plan.items) {
      assert.ok(['listen', 'speak'].includes(item.questionType), `seed ${seed}: ${item.questionType}`);
      assert.ok(!['pinyin', 'meaning', 'emoji'].includes(item.questionType));
      seen.add(item.questionType);
    }
  }
  assert.deepEqual([...seen].sort(), ['listen', 'speak'], '多 seed 覆盖听音和看词读音两类随机题');
});

test('累计复习天数与哈希/PRNG 辅助函数稳定', () => {
  assert.deepEqual(
    cumulativeReviewDays([1, 2, 4, 7, 15, 30]).map((row) => row.cumulativeDays),
    [1, 3, 7, 14, 29, 59],
  );
  assert.equal(hashString('小蛇'), hashString('小蛇'));
  assert.notEqual(hashString('小蛇'), hashString('小蛇学字'));
  const rng = seededRng(7);
  const sequence = [rng(), rng(), rng()];
  const rngAgain = seededRng(7);
  assert.deepEqual(sequence, [rngAgain(), rngAgain(), rngAgain()]);
  assert.ok(sequence.every((value) => value >= 0 && value < 1));
  assert.equal(addDays(NOW, 1), new Date(NOW + DAY).toISOString());
});
