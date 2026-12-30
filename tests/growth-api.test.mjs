import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';
import { createStore } from '../server/store.mjs';
import { createSeed } from '../server/seed.mjs';
import { DEFAULT_REWARD_SETTINGS } from '../shared/growth.ts';

const NOW = Date.parse('2026-12-22T04:00:00.000Z');
let tempDir;
let server;
let base;
let dataFile;

async function api(route, { method = 'GET', body } = {}) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data };
}

async function answer(studentId, knowledgeId, patch = {}) {
  return api('/api/answer', {
    method: 'POST',
    body: {
      studentId,
      knowledgeId,
      correct: true,
      mode: 'new',
      questionType: 'meaning',
      ...patch,
    },
  });
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-growth-api-'));
  dataFile = path.join(tempDir, 'db.json');
  const app = createApp({ dataFile, distDir: path.join(tempDir, 'dist'), now: () => NOW });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  const { status } = await api('/api/admin/reset', { method: 'POST' });
  assert.equal(status, 200);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('预置 v2 数据：每个学生带成长/星星/贴纸/装扮/每日进度，老进度变成欢迎星', async () => {
  const overview = await api('/api/admin/overview');
  const byName = Object.fromEntries(overview.data.students.map((student) => [student.name, student]));
  assert.equal(byName['豆豆'].rewards.stars, 0);
  assert.equal(byName['豆豆'].rewards.stickers.length, 0);
  assert.equal(byName['糖糖'].rewards.stars, 6);
  assert.equal(byName['糖糖'].rewards.stickers.length, 4);
  assert.equal(byName['糖糖'].rewards.highestStageIndex, 1);
  assert.equal(byName['小满'].rewards.stars, 12);
  assert.equal(byName['小满'].rewards.stickers.length, 7);
  assert.deepEqual(overview.data.settings.rewards, DEFAULT_REWARD_SETTINGS);
  assert.deepEqual(overview.data.settings.rewards.snakeLevels, [0, 8, 20, 36, 56, 80, 110, 200, 320, 480, 700, 1000, 1400, 1900]);
  assert.equal(overview.data.settings.rewards.challenge.questionCount, 5);
  assert.equal(overview.data.settings.rewards.challenge.levels.length, 6);
  for (const student of overview.data.students) {
    assert.equal(student.rewards.stickers.length, student.mastery.learned);
    assert.ok(student.rewards.daily);
    assert.equal(student.rewards.equipped.hat, null);
    assert.equal(student.rewards.daily.completed, 0);
    assert.equal(student.rewards.daily.sevenStamps.length, 0);
    assert.ok(Array.isArray(student.rewards.log));
  }
  assert.ok(Array.isArray(overview.data.rewardLog));
  assert.ok(overview.data.rewardLog.some((entry) => entry.type === 'welcome' && entry.studentName === '糖糖'));
});

test('v1 db 自动迁移：保留原词库/进度/记录/设置，新增 rewards 与默认奖励设置并落盘', () => {
  const legacy = createSeed(NOW);
  delete legacy.settings.rewards;
  for (const student of legacy.students) delete student.rewards;
  legacy.progress = legacy.progress.filter((entry) => entry.studentId !== 's_doudou');
  legacy.version = 1;
  const progressBefore = JSON.stringify(legacy.progress);
  const recordsBefore = JSON.stringify(legacy.records);
  const legacyFile = path.join(tempDir, 'legacy-v1.json');
  fs.writeFileSync(legacyFile, JSON.stringify(legacy));

  const store = createStore({ dataFile: legacyFile, now: () => NOW });
  const upgraded = store.read();
  assert.equal(upgraded.version, 1);
  assert.equal(JSON.stringify(upgraded.progress), progressBefore, 'v1 进度原样保留');
  assert.equal(JSON.stringify(upgraded.records), recordsBefore, 'v1 记录原样保留');
  assert.deepEqual(upgraded.settings.rewards.growthThresholds, [0, 5, 15, 25, 35]);
  const tangtang = upgraded.students.find((student) => student.id === 's_tangtang');
  assert.equal(tangtang.rewards.stickers.length, 4);
  assert.equal(tangtang.rewards.stars, 4);
  assert.equal(tangtang.rewards.highestStageIndex, 0);
  assert.equal(upgraded.students.find((student) => student.id === 's_doudou').rewards.stickers.length, 0);

  const upgradedOnDisk = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
  assert.equal(upgradedOnDisk.students.find((student) => student.id === 's_tangtang').rewards.stars, 4);
  // 再读一次（迁移幂等）：不重复发欢迎星。
  const reopened = createStore({ dataFile: legacyFile, now: () => NOW + 60_000 }).read();
  assert.equal(reopened.students.find((student) => student.id === 's_tangtang').rewards.stars, 4);
  assert.equal(reopened.students.find((student) => student.id === 's_tangtang').rewards.stickers.length, 4);
});

test('POST /api/daily/login：当天固定小惊喜只发一次；再点不重复加星', async () => {
  const first = await api('/api/daily/login', { method: 'POST', body: { studentId: 's_doudou' } });
  assert.equal(first.status, 200);
  assert.equal(first.data.alreadyClaimed, false);
  assert.ok(first.data.surprise.name);
  assert.ok(first.data.surprise.emoji);
  assert.equal(first.data.rewards.stars, 1);
  assert.equal(first.data.rewards.daily.loginSeen, true);
  assert.equal(first.data.rewards.daily.loginSurpriseId, first.data.surprise.id);
  assert.equal(first.data.rewardSummary.starsEarned, 1);

  const second = await api('/api/daily/login', { method: 'POST', body: { studentId: 's_doudou' } });
  assert.equal(second.data.alreadyClaimed, true);
  assert.equal(second.data.rewards.stars, 1);
  assert.equal(second.data.surprise.id, first.data.surprise.id);
  assert.equal(second.data.rewardSummary.starsEarned, 0);
  const overview = await api('/api/overview');
  assert.equal(overview.data.students.find((student) => student.id === 's_doudou').rewards.stars, 1);
});

test('POST /api/reward/read：读词每天每词一次星，不改变进度/贴纸/每日目标', async () => {
  const first = await api('/api/reward/read', { method: 'POST', body: { studentId: 's_doudou', knowledgeId: 'h01' } });
  assert.equal(first.status, 200);
  assert.equal(first.data.rewardSummary.readAwarded, true);
  assert.equal(first.data.rewardSummary.starsEarned, 1);
  assert.equal(first.data.rewards.stars, 1);
  assert.deepEqual(first.data.rewards.stickers, []);
  assert.equal(first.data.rewards.daily.completed, 0);
  const overview = await api('/api/overview');
  assert.equal(overview.data.students.find((student) => student.id === 's_doudou').mastery.learned, 0);

  const again = await api('/api/reward/read', { method: 'POST', body: { studentId: 's_doudou', knowledgeId: 'h01' } });
  assert.equal(again.data.rewardSummary.readAwarded, false);
  assert.equal(again.data.rewards.stars, 1);
  const admin = await api('/api/admin/overview');
  assert.equal(admin.data.records.length, 16, '读词奖励不应写进答题记录');
});

test('答题奖励：第 3 次答对完成每日目标；连对 3 次与彩虹都加星；第 5 张触发成长升级', async () => {
  let last;
  for (const knowledgeId of ['h01', 'h02', 'h03']) {
    last = await answer('s_doudou', knowledgeId);
    assert.equal(last.status, 200);
  }
  assert.equal(last.data.rewardSummary.dailyGoalReached, true);
  assert.equal(last.data.rewardSummary.comboTriggered, true);
  assert.equal(last.data.rewards.daily.completed, 3);
  assert.equal(last.data.rewards.daily.rewarded, true);
  assert.equal(last.data.rewards.daily.sevenStamps.length, 1);
  assert.equal(last.data.rewards.stickers.length, 3);
  assert.equal(last.data.rewardSummary.stageUp, null);
  assert.equal(last.data.rewards.stars, 6, '3 答对 +1 连对 +2 每日目标');

  const fourth = await answer('s_doudou', 'h04');
  assert.equal(fourth.data.rewards.stickers.length, 4);
  assert.equal(fourth.data.rewardSummary.growth.remaining, 1);
  assert.equal(fourth.data.rewardSummary.stageUp, null);

  const fifth = await answer('s_doudou', 'h05', { rainbow: true });
  assert.equal(fifth.data.rewards.stickers.length, 5);
  assert.equal(fifth.data.rewards.highestStageIndex, 1);
  assert.equal(fifth.data.rewardSummary.rainbowTriggered, true);
  assert.ok(fifth.data.rewardSummary.stageUp);
  assert.equal(fifth.data.rewardSummary.stageUp.fromName, '绿芽小蛇');
  assert.equal(fifth.data.rewardSummary.stageUp.toName, '花环小蛇');
  assert.deepEqual(fifth.data.rewardSummary.stageUp.unlockedHomeItems.map((item) => item.id), ['flower-bed', 'warm-lamp']);
  assert.equal(fifth.data.rewards.stars, 9);

  const overview = await api('/api/overview');
  const doudou = overview.data.students.find((student) => student.id === 's_doudou');
  assert.equal(doudou.mastery.learned, 5);
  assert.equal(doudou.rewards.stars, 9);
  assert.equal(doudou.rewards.stickers.length, 5);
  assert.equal(doudou.rewards.daily.sevenStamps.length, 1);

  const wrong = await answer('s_doudou', 'h06', { correct: false });
  assert.equal(wrong.data.rewards.stars, 9, '答错不扣星');
  assert.equal(wrong.data.rewards.combo.count, 0, '答错清空当前连对');
  assert.equal(wrong.data.rewardSummary.starsEarned, 0);
});

test('小蛇衣橱 API：草莓经验升级解锁、不花草莓、可脱可换；未解锁拒绝；旧星星小铺已停用', async () => {
  for (const [index, knowledgeId] of ['h01', 'h02', 'h03', 'h04', 'h05'].entries()) {
    await answer('s_doudou', knowledgeId, index === 4 ? { rainbow: true } : {});
  }
  let overview = await api('/api/overview');
  let doudou = overview.data.students.find((student) => student.id === 's_doudou');
  assert.equal(doudou.rewards.strawberries, 9, '5 次答对 + 连对 + 每日目标 + 彩虹果都同步进草莓积分');
  assert.equal(doudou.rewards.stars, 9, '旧星星保留同值，不再作为消费货币');
  assert.equal(doudou.rewards.snakeWardrobe.owned.includes('peach'), true);
  assert.equal(doudou.rewards.snakeWardrobe.owned.includes('starlight'), false);

  const look = { color: 'peach', head: 'peach-bow', body: 'little-harness', tail: 'bell-tail' };
  const saved = await api('/api/snake/look', { method: 'POST', body: { studentId: 's_doudou', look } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.rewards.snakeWardrobe.equipped, look);
  assert.equal(saved.data.rewards.strawberries, 9, '换装不扣草莓');
  assert.equal(saved.data.rewards.legacyStars ?? saved.data.rewards.stars, 9);

  const removed = await api('/api/snake/look', {
    method: 'POST',
    body: { studentId: 's_doudou', look: { ...look, head: null } },
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.rewards.snakeWardrobe.equipped.head, null);
  assert.equal(removed.data.rewards.snakeWardrobe.equipped.color, 'peach');

  const locked = await api('/api/snake/look', {
    method: 'POST',
    body: { studentId: 's_doudou', look: { ...look, color: 'starlight' } },
  });
  assert.equal(locked.status, 400);
  assert.match(locked.data.error, /还没有解锁/);
  const afterLocked = await api('/api/overview');
  assert.equal(afterLocked.data.students.find((student) => student.id === 's_doudou').rewards.snakeWardrobe.equipped.color, 'peach');

  const oldShop = await api('/api/rewards/costume', {
    method: 'POST',
    body: { studentId: 's_doudou', action: 'buy', costumeId: 'peach-ribbon' },
  });
  assert.equal(oldShop.status, 410);
  assert.match(oldShop.data.error, /小蛇衣橱/);
  const unchanged = await api('/api/overview');
  assert.equal(unchanged.data.students.find((student) => student.id === 's_doudou').rewards.strawberries, 9);
});

test('后台可调成长阈值/每日目标/星星规则；升级不回退；校验非法设置', async () => {
  for (const knowledgeId of ['h01', 'h02', 'h03', 'h04', 'h05']) await answer('s_doudou', knowledgeId);
  const bad = await api('/api/admin/settings', {
    method: 'PATCH',
    body: { rewards: { growthThresholds: [1, 5, 15, 25, 35], starRules: { correct: -1 } } },
  });
  assert.equal(bad.status, 400);
  const badGoal = await api('/api/admin/settings', {
    method: 'PATCH',
    body: { rewards: { dailyGoal: 0 } },
  });
  assert.equal(badGoal.status, 400);

  const patched = await api('/api/admin/settings', {
    method: 'PATCH',
    body: {
      rewards: {
        growthThresholds: [0, 6, 15, 25, 35],
        dailyGoal: 2,
        starRules: { correct: 3 },
      },
    },
  });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.data.settings.rewards.growthThresholds, [0, 6, 15, 25, 35]);
  assert.equal(patched.data.settings.rewards.dailyGoal, 2);
  assert.equal(patched.data.settings.rewards.starRules.correct, 3);
  assert.equal(patched.data.settings.rewards.starRules.read, 1, '未给出的规则沿用原值');

  let admin = await api('/api/admin/overview');
  let doudou = admin.data.students.find((student) => student.id === 's_doudou');
  assert.equal(doudou.rewards.highestStageIndex, 1, '调高阈值不会把已经达到的阶段降回去');

  const sixth = await answer('s_doudou', 'h06');
  assert.equal(sixth.data.rewardSummary.starsEarned, 4, '新的答对规则（3 星）+ 第 6 次连对（1 星）立即生效');
  assert.equal(sixth.data.rewards.highestStageIndex, 1);
  admin = await api('/api/admin/overview');
  doudou = admin.data.students.find((student) => student.id === 's_doudou');
  assert.equal(doudou.rewards.highestStageIndex, 1);

  const updatedStudent = await api('/api/admin/students/s_doudou', {
    method: 'PUT',
    body: { settings: { dailyNew: 5, reviewLimit: 3 } },
  });
  assert.equal(updatedStudent.status, 200);
  const overview = await api('/api/admin/overview');
  assert.equal(overview.data.students.find((student) => student.id === 's_doudou').settings.dailyNew, 5);
});

test('删除知识点会清掉贴纸/进度但保留成长阶段不降级；重置带完整 v2 字段', async () => {
  const before = await api('/api/admin/overview');
  const tangtang = before.data.students.find((student) => student.id === 's_tangtang');
  assert.ok(tangtang.rewards.stickers.includes('e01'));
  const deleted = await api('/api/admin/knowledge/e01', { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  const afterDelete = await api('/api/admin/overview');
  const tangtangAfter = afterDelete.data.students.find((student) => student.id === 's_tangtang');
  assert.ok(!tangtangAfter.rewards.stickers.includes('e01'));
  assert.equal(tangtangAfter.rewards.highestStageIndex, 1, '贴纸少了也不倒扣已经达到的阶段');
  assert.ok(!afterDelete.data.progress.some((entry) => entry.knowledgeId === 'e01'));

  const reset = await api('/api/admin/reset', { method: 'POST' });
  assert.equal(reset.status, 200);
  assert.deepEqual(reset.data.settings.rewards.growthThresholds, [0, 5, 15, 25, 35]);
  assert.ok(reset.data.students.every((student) => student.rewards && Array.isArray(student.rewards.stickers)));
  assert.equal(reset.data.students.find((student) => student.id === 's_tangtang').rewards.stickers.length, 4);
  assert.equal(reset.data.students.find((student) => student.id === 's_doudou').rewards.stars, 0);
});
