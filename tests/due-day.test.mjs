import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { legacyFixture } from './fixtures/legacy-db.mjs';
import { createApp } from '../server/app.mjs';
import { migrateDueDatesToLocalDays } from '../server/migrate.mjs';
import { DUE_DAY_REVISION } from '../server/seed.mjs';
import { buildSession, dayKey, seededRng } from '../shared/scheduler.mjs';

const TEST_ID = 's_synthetic';
const NIGHT = Date.parse('2026-12-22T12:22:16.000Z'); // 上海 2026-12-22 20:22:16
const NEXT_MORNING = Date.parse('2026-12-23T00:00:00.000Z'); // 上海 2026-12-23 08:00
const DUE_IDS = ['h11', 'h12', 'e04', 'e05', 'e06'];
const dueByLevel = {
  h11: '2026-12-22T16:00:00.000Z',
  h12: '2026-12-22T16:00:00.000Z',
  e04: '2026-12-22T16:00:00.000Z',
  e05: '2026-12-22T16:00:00.000Z',
  e06: '2026-12-22T16:00:00.000Z',
  h13: '2026-12-28T16:00:00.000Z',
  h14: '2027-01-05T16:00:00.000Z',
  h15: '2027-01-20T16:00:00.000Z',
};

function withSampleReviewLimit(db) {
  const sample = db.students.find((student) => student.id === TEST_ID);
  sample.settings.reviewLimit = 5;
  return db;
}

test('迁移：测试样本 8 条旧「lastSeenAt+N 天」到期日规整到上海自然日 00:00；答错精确时刻不动；幂等', () => {
  const db = legacyFixture();
  db.progress.push({
    studentId: 's_other',
    knowledgeId: 'e01',
    level: 2,
    dueAt: '2026-12-22T12:00:00.000Z',
    lastSeenAt: '2026-12-20T12:00:00.000Z',
    learnedAt: '2026-12-01T00:00:00.000Z',
    correctCount: 2,
    wrongCount: 0,
    streak: 2,
  });
  const first = migrateDueDatesToLocalDays(db, NIGHT);
  assert.deepEqual(first, { changed: true, migratedCount: 9 });
  assert.equal(db.dueDayRevision, DUE_DAY_REVISION);
  assert.equal(db.dueDayMigratedAt, '2026-12-22T12:22:16.000Z');
  assert.equal(
    db.progress.find((record) => record.studentId === 's_other').dueAt,
    '2026-12-21T16:00:00.000Z',
    '其他学生的同类旧记录也一并迁移',
  );
  const sample = db.progress.filter((record) => record.studentId === TEST_ID);
  assert.equal(sample.length, 8);
  for (const record of sample) assert.equal(record.dueAt, dueByLevel[record.knowledgeId], record.knowledgeId);
  assert.deepEqual(
    sample.filter((record) => record.dueAt === '2026-12-22T16:00:00.000Z').map((record) => record.knowledgeId).sort(),
    ['e04', 'e05', 'e06', 'h11', 'h12'],
  );
  assert.deepEqual(
    sample
      .filter((record) => record.level === 1)
      .sort((a, b) => a.knowledgeId.localeCompare(b.knowledgeId))
      .map((record) => [record.knowledgeId, dayKey(record.dueAt)]),
    DUE_IDS.slice().sort().map((id) => [id, '2026-12-23']),
  );

  // 答错的 dueAt 是 lastSeenAt + 10 分钟，不能匹配旧答对公式，迁移后必须原样不动。
  const wrong = db.progress[0];
  const wrongAt = new Date(NIGHT + 10 * 60 * 1000).toISOString();
  wrong.dueAt = wrongAt;
  const snapshot = JSON.stringify(db);
  const second = migrateDueDatesToLocalDays(db, NIGHT + 60_000);
  assert.deepEqual(second, { changed: false, migratedCount: 0 });
  assert.equal(JSON.stringify(db), snapshot, '幂等：第二次调用不改任何 dueAt / 标记');
});

test('固定时钟集成：测试样本 12-23 08:00 的 buildSession 含 5 个到期；当天 20:22 仍有复习', () => {
  const db = legacyFixture();
  migrateDueDatesToLocalDays(db, NIGHT);
  withSampleReviewLimit(db);
  const sample = db.students.find((student) => student.id === TEST_ID);
  const settings = {
    dailyNew: sample.settings.dailyNew,
    reviewLimit: sample.settings.reviewLimit,
    intervalsDays: db.settings.intervalsDays,
    maxLevel: db.settings.intervalsDays.length,
    wrongDelayMinutes: db.settings.wrongDelayMinutes,
    timeZone: db.settings.timeZone,
  };

  const morning = buildSession(TEST_ID, {
    knowledge: db.knowledge,
    progress: db.progress,
    settings,
    now: NEXT_MORNING,
    rng: seededRng(20261223),
  });
  assert.equal(dayKey(NEXT_MORNING), '2026-12-23');
  assert.equal(morning.counts.review, 5);
  assert.ok(morning.counts.review >= 5);
  assert.ok(morning.counts.due >= 5);
  const dueIds = morning.items.filter((item) => item.reason === 'due').map((item) => item.knowledgeId).sort();
  assert.deepEqual(dueIds, DUE_IDS.slice().sort());
  assert.equal(morning.counts.dueAvailable, 5);

  const night = buildSession(TEST_ID, {
    knowledge: db.knowledge,
    progress: db.progress,
    settings,
    now: NIGHT,
    rng: seededRng(20261222),
  });
  assert.equal(dayKey(NIGHT), '2026-12-22');
  assert.ok(night.counts.review >= 4, '今天 20:22 仍有弱项复习，不能出现没有复习');
  assert.equal(night.counts.due, 0, '迁移后 12-23 00:00 才到期，今天 20:22 还没有 due');
  assert.ok(night.items.some((item) => item.reason === 'weak'));
  assert.equal(night.counts.new, 0, '今天已学 8 个，dailyNew=8 的当天口径不变');
});

test('API：迁移后 /api/overview 与后台今日计划显示明天的 5 个到期；今晚仍有 5 个复习', async () => {
  const copies = [];
  async function start(now) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-sample-day-'));
    const dataFile = path.join(dir, 'db.json');
    fs.writeFileSync(dataFile, JSON.stringify(withSampleReviewLimit(legacyFixture())));
    const app = createApp({ dataFile, distDir: path.join(dir, 'dist'), now: () => now });
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    copies.push({ app, dir });
    const base = `http://127.0.0.1:${app.server.address().port}`;
    return { app, base };
  }
  try {
    const tonight = await start(NIGHT);
    const tonightOverview = await (await fetch(`${tonight.base}/api/overview`)).json();
    const tonightSample = tonightOverview.students.find((student) => student.id === TEST_ID);
    assert.equal(tonightSample.summary.review, 5);
    assert.ok(tonightSample.summary.review >= 4);
    const tonightAdmin = await (await fetch(`${tonight.base}/api/admin/overview`)).json();
    assert.equal(tonightAdmin.plans[TEST_ID].counts.review, 5);
    assert.equal(tonightAdmin.plans[TEST_ID].counts.due, 0);

    const morning = await start(NEXT_MORNING);
    const morningOverview = await (await fetch(`${morning.base}/api/overview`)).json();
    const morningSample = morningOverview.students.find((student) => student.id === TEST_ID);
    assert.equal(morningSample.summary.review, 5);
    const morningAdmin = await (await fetch(`${morning.base}/api/admin/overview`)).json();
    const plan = morningAdmin.plans[TEST_ID];
    assert.equal(plan.counts.review, 5);
    assert.equal(plan.counts.due, 5);
    assert.deepEqual(
      plan.items.filter((item) => item.reason === 'due').map((item) => item.knowledgeId).sort(),
      DUE_IDS.slice().sort(),
    );
    assert.ok(morningAdmin.storage.dataFile.endsWith(path.sep + 'db.json'));
    assert.ok(morningAdmin.storage.backupCount >= 1, '启动/migration 前自动备份');
  } finally {
    for (const copy of copies) {
      await new Promise((resolve) => copy.app.server.close(resolve));
      fs.rmSync(copy.dir, { recursive: true, force: true });
    }
  }
});
