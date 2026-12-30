import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';

const NOW = Date.parse('2026-12-22T04:00:00.000Z');
let tempDir;
let server;
let base;

async function api(route, { method = 'GET', body } = {}) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-v3-api-'));
  const app = createApp({ dataFile: path.join(tempDir, 'db.json'), distDir: path.join(tempDir, 'dist'), now: () => NOW });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  const { status } = await api('/api/admin/reset', { method: 'POST', body: {} });
  assert.equal(status, 200);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('草莓积分 API：每答对知识果 +1；答错不扣；同时更新今日与累计；奖励摘要给草莓', async () => {
  const start = await api('/api/overview');
  const before = start.data.students.find((student) => student.id === 's_tangtang').rewards;
  assert.equal(before.strawberries, 6);
  assert.equal(before.dailyStrawberries, 0);
  const right = await api('/api/answer', {
    method: 'POST', body: { studentId: 's_tangtang', knowledgeId: 'e01', correct: true, mode: 'review' },
  });
  assert.equal(right.status, 200);
  assert.equal(right.data.rewards.strawberries, 7);
  assert.equal(right.data.rewards.dailyStrawberries, 1);
  assert.equal(right.data.rewardSummary.strawberriesEarned, 1);
  const wrong = await api('/api/answer', {
    method: 'POST', body: { studentId: 's_tangtang', knowledgeId: 'e01', correct: false, mode: 'review' },
  });
  assert.equal(wrong.data.rewards.strawberries, 7, '答错不扣草莓');
  assert.equal(wrong.data.rewards.dailyStrawberries, 1);
  assert.equal(wrong.data.rewardSummary.strawberriesEarned, 0);
  assert.equal(wrong.data.rewards.totalStrawberriesEarned >= 7, true);
});

test('闯关 API：要已学、逐关解锁；首次 8 草莓（5 题 + 3 首通）、重玩 0；不写答题记录/进度/记忆曲线', async () => {
  assert.equal((await api('/api/challenge/start', { method: 'POST', body: { studentId: 's_doudou', levelId: 'meadow' } })).status, 409, '没学过的孩子不能闯关');
  const info = await api('/api/challenge?studentId=s_tangtang');
  assert.equal(info.status, 200);
  assert.equal(info.data.levels.length, 6);
  assert.equal(info.data.levels[0].unlocked, true);
  assert.equal(info.data.levels[1].unlocked, false);
  assert.equal(info.data.eligibleCount, 4);
  assert.equal((await api('/api/challenge/start', { method: 'POST', body: { studentId: 's_tangtang', levelId: 'garden' } })).status, 403);
  const before = await api('/api/admin/overview');
  const beforeRecords = before.data.records.length;
  const beforeProgress = JSON.stringify(before.data.progress.filter((item) => item.studentId === 's_tangtang'));
  const started = await api('/api/challenge/start', { method: 'POST', body: { studentId: 's_tangtang', levelId: 'meadow' } });
  assert.equal(started.status, 200);
  assert.equal(started.data.rewards.challenge.levels.meadow.attempts, 1);
  const completed = await api('/api/challenge/complete', {
    method: 'POST', body: { studentId: 's_tangtang', levelId: 'meadow', correctCount: 5, mistakes: 0, totalQuestions: 5 },
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.data.rewards.strawberries, 14, '6 + 5 题 + 首通 3 = 14');
  assert.equal(completed.data.rewards.dailyStrawberries >= 8, true);
  assert.equal(completed.data.rewardSummary.challengeResult.firstClear, true);
  assert.equal(completed.data.rewardSummary.challengeResult.reward, 8);
  assert.equal(completed.data.rewardSummary.stageUp, null);
  assert.equal(completed.data.rewards.challenge.levels.meadow.cleared, true);
  assert.equal(completed.data.rewards.challenge.levels.meadow.stars, 3);
  assert.equal(completed.data.rewards.snakeWardrobe.owned.includes('peach'), true, '8 颗升级解锁蜜桃粉');
  const after = await api('/api/admin/overview');
  assert.equal(after.data.records.length, beforeRecords, '闯关不写答题记录');
  assert.equal(JSON.stringify(after.data.progress.filter((item) => item.studentId === 's_tangtang')), beforeProgress, '不改 progress / dueAt / memory');
  assert.equal((await fetch(`${base}/api/challenge?studentId=s_tangtang`).then((r) => r.json())).levels[1].unlocked, true, '通关解锁下一关');

  const replayStart = await api('/api/challenge/start', { method: 'POST', body: { studentId: 's_tangtang', levelId: 'meadow' } });
  assert.equal(replayStart.data.rewards.challenge.levels.meadow.attempts, 2);
  const replay = await api('/api/challenge/complete', {
    method: 'POST', body: { studentId: 's_tangtang', levelId: 'meadow', correctCount: 5, mistakes: 1, totalQuestions: 5 },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.rewards.strawberries, 14, '重玩默认不再发草莓');
  assert.equal(replay.data.rewardSummary.challengeResult.firstClear, false);
  assert.equal(replay.data.rewardSummary.challengeResult.reward, 0);
  assert.equal(replay.data.rewards.challenge.levels.meadow.stars, 3);
});
