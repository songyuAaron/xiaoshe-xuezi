import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_REWARD_SETTINGS, estimateSnakeUnlockEta, getRecentStrawberryPace } from '../shared/growth.ts';

const NOW = Date.parse('2026-12-25T04:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const logAtDaysAgo = (days, stars) => ({
  id: `log-${days}-${stars}`,
  at: new Date(NOW - days * DAY).toISOString(),
  type: 'correct', label: '答对知识果', stars, strawberries: stars,
});

test('解锁天数 ETA：用最近 7 天活跃日平均草莓；没有历史退回每日小目标；到期即显示已解锁', () => {
  const settings = DEFAULT_REWARD_SETTINGS;
  const rewards = { log: [logAtDaysAgo(0, 30), logAtDaysAgo(1, 20), logAtDaysAgo(2, 10), logAtDaysAgo(9, 999)] };
  const pace = getRecentStrawberryPace(rewards, settings, NOW, 'Asia/Shanghai');
  assert.equal(pace.basis, 'recent');
  assert.equal(pace.activeDays, 3);
  assert.equal(pace.pace, 20);
  const eta = estimateSnakeUnlockEta(8, 141, DEFAULT_REWARD_SETTINGS.snakeLevels, rewards, settings, NOW, 'Asia/Shanghai');
  assert.equal(eta.threshold, 200);
  assert.equal(eta.remaining, 59);
  assert.equal(eta.days, 3);
  assert.equal(eta.basis, 'recent');
  assert.match(eta.shortText, /按最近 3 天平均，约 3 天后/);
  assert.equal(estimateSnakeUnlockEta(14, 1900, settings.snakeLevels, rewards, settings, NOW, 'Asia/Shanghai').days, 0);
  assert.equal(estimateSnakeUnlockEta(14, 1900, settings.snakeLevels, rewards, settings, NOW, 'Asia/Shanghai').basis, 'unlocked');

  const fresh = getRecentStrawberryPace({ log: [] }, settings, NOW, 'Asia/Shanghai');
  assert.equal(fresh.basis, 'daily-goal');
  assert.equal(fresh.pace, settings.dailyGoal * settings.starRules.correct + settings.starRules.dailyGoal);
  const fallback = estimateSnakeUnlockEta(8, 0, settings.snakeLevels, { log: [] }, settings, NOW, 'Asia/Shanghai');
  assert.equal(fallback.basis, 'daily-goal');
  assert.equal(fallback.days, Math.ceil(200 / 5));
  assert.match(fallback.shortText, /按每天 3 个知识果的小目标/);
});
