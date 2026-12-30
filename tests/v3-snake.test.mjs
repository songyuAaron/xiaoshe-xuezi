import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyFixture } from './fixtures/legacy-db.mjs';
import { migrateDb } from '../server/migrate.mjs';
import { createSeed } from '../server/seed.mjs';
import {
  DEFAULT_REWARD_SETTINGS,
  DEFAULT_SNAKE_LEVELS,
  LEGACY_SNAKE_LEVELS_V3,
  SNAKE_LEVEL_PLAN_REVISION,
  SNAKE_BODYWEAR,
  SNAKE_COLORS,
  SNAKE_HEADWEAR,
  SNAKE_TAILWEAR,
  applyAnswerRewards,
  applyChallengeComplete,
  beginChallengeAttempt,
  createRewardsState,
  defaultRewardSettings,
  defaultSnakeLook,
  getSnakeAccessory,
  getSnakeLevelView,
  normalizeDaily,
  normalizeRewards,
  setSnakeLook,
  snakeUnlockedIds,
  validateRewardSettings,
} from '../shared/growth.ts';

const NOW = Date.parse('2026-12-22T12:22:16.000Z');
const DAY = 24 * 60 * 60 * 1000;
const SETTINGS = defaultRewardSettings();

function fresh(extra = {}) {
  return { ...createRewardsState({ thresholds: SETTINGS.growthThresholds, snakeLevels: SETTINGS.snakeLevels, now: NOW, timeZone: 'Asia/Shanghai' }), ...extra };
}

test('v4.1 外观目录：14 色、15 头饰、14 身体、14 尾巴；1–14 级都有整套解锁；44→Lv.4/56/还差12', () => {
  assert.equal(SNAKE_COLORS.length, 14);
  assert.equal(SNAKE_HEADWEAR.length, 15);
  assert.equal(SNAKE_BODYWEAR.length, 14);
  assert.equal(SNAKE_TAILWEAR.length, 14);
  assert.ok(SNAKE_COLORS.every((item) => item.palette && item.pattern && item.highlight && item.glow));
  assert.deepEqual(
    SNAKE_COLORS.map((item) => item.name),
    ['薄荷青', '蜜桃粉', '樱花', '星空紫', '柠檬黄', '云朵白', '森林绿', '彩虹', '晨光橙', '海水蓝', '莓果红', '水晶紫', '极光绿', '星耀金'],
  );
  const thresholds = DEFAULT_REWARD_SETTINGS.snakeLevels;
  assert.deepEqual(thresholds, [0, 8, 20, 36, 56, 80, 110, 200, 320, 480, 700, 1000, 1400, 1900]);
  assert.deepEqual(thresholds, DEFAULT_SNAKE_LEVELS);
  assert.equal(thresholds.length, 14);
  assert.equal(getSnakeLevelView(0, thresholds).level, 1);
  assert.equal(getSnakeLevelView(8, thresholds).level, 2);
  assert.equal(getSnakeLevelView(44, thresholds).level, 4);
  const at44 = getSnakeLevelView(44, thresholds);
  assert.equal(at44.nextThreshold, 56);
  assert.equal(at44.remaining, 12);
  assert.equal(getSnakeLevelView(150, thresholds).level, 7, '第 8 级门槛提高到 200：150 草莓仍是 Lv.7');
  assert.equal(getSnakeLevelView(150, thresholds).nextThreshold, 200);
  assert.equal(getSnakeLevelView(1899, thresholds).level, 13);
  assert.equal(getSnakeLevelView(1900, thresholds).level, 14);
  assert.equal(getSnakeLevelView(1900, thresholds).maxed, true);
  for (let level = 1; level <= 14; level += 1) {
    const look = defaultSnakeLook(level);
    assert.ok(look.equipped.color);
    assert.ok(look.equipped.head);
    assert.ok(look.equipped.body);
    assert.ok(look.equipped.tail);
    assert.ok(look.owned.includes(look.equipped.color));
  }
  assert.equal(snakeUnlockedIds(4).includes('starlight'), true);
  assert.equal(snakeUnlockedIds(4).includes('lemon'), false);
  assert.equal(snakeUnlockedIds(8).includes('sunrise'), false);
  assert.equal(snakeUnlockedIds(9).includes('sunrise'), true);
  assert.equal(snakeUnlockedIds(14).length, 57, '14 级全解锁 = 14 色 + 15 头饰 + 14 身体 + 14 尾巴');
  assert.equal(getSnakeAccessory(SNAKE_HEADWEAR[0].id)?.slot, 'head');
});

test('草莓积分：答对 +1，答错不扣，累计/当日；当日跨天清零而累计不清零；读词/登录也走同值星星兼容', () => {
  let state = fresh();
  const first = applyAnswerRewards(state, { correct: true, knowledgeId: 'k1', masteredCount: 1, settings: SETTINGS, now: NOW, timeZone: 'Asia/Shanghai' });
  state = first.rewards;
  assert.equal(state.strawberries, 1);
  assert.equal(state.totalStrawberriesEarned, 1);
  assert.equal(state.dailyStrawberries, 1);
  assert.equal(first.summary.strawberriesBefore, 0);
  assert.equal(first.summary.strawberriesAfter, 1);
  assert.equal(first.summary.strawberriesEarned, 1);
  assert.equal(first.summary.dailyStrawberries, 1);
  const wrong = applyAnswerRewards(state, { correct: false, knowledgeId: 'k1', masteredCount: 1, settings: SETTINGS, now: NOW + 1000, timeZone: 'Asia/Shanghai' });
  assert.equal(wrong.rewards.strawberries, 1, '答错不扣');
  assert.equal(wrong.rewards.totalStrawberriesEarned, 1);
  assert.equal(wrong.rewards.dailyStrawberries, 1);
  assert.equal(wrong.summary.strawberriesEarned, 0);
  const nextDay = normalizeDaily(wrong.rewards, NOW + DAY, 'Asia/Shanghai');
  assert.equal(nextDay.dailyStrawberries, 0);
  assert.equal(nextDay.strawberries, 1);
  assert.equal(nextDay.totalStrawberriesEarned, 1);
});

test('升级解锁与衣橱：8 颗草莓从 Lv.1→Lv.2 解锁蜜桃粉一套；换装不扣草莓，未解锁不可穿，可脱可换', () => {
  const before = fresh({
    strawberries: 7,
    totalStrawberriesEarned: 7,
    stars: 7,
    totalStarsEarned: 7,
    snakeWardrobe: defaultSnakeLook(1),
  });
  assert.equal(getSnakeLevelView(before.strawberries, SETTINGS.snakeLevels).level, 1);
  const up = applyAnswerRewards(before, { correct: true, knowledgeId: 'k1', masteredCount: 1, settings: SETTINGS, now: NOW, timeZone: 'Asia/Shanghai' });
  assert.equal(up.rewards.strawberries, 8);
  assert.equal(up.summary.snakeLevelUp?.fromLevel, 1);
  assert.equal(up.summary.snakeLevelUp?.toLevel, 2);
  assert.ok(up.rewards.snakeWardrobe.owned.includes('peach'));
  assert.ok(up.rewards.snakeWardrobe.owned.includes('peach-bow'));
  assert.equal(up.summary.stageUp, null, '草莓升级和掌握学识称号相互独立');
  assert.ok(up.summary.snakeLevelUp.unlockedItems.some((item) => item.name === '蜜桃粉'));
  assert.ok(up.summary.snakeLevelUp.unlockedItems.some((item) => item.name === '蝴蝶结'));

  const look = { color: 'peach', head: 'peach-bow', body: 'little-harness', tail: 'bell-tail' };
  const saved = setSnakeLook(up.rewards, look, SETTINGS);
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.ok && saved.rewards.snakeWardrobe.equipped, look);
  assert.equal(saved.ok && saved.rewards.strawberries, 8, '换装不花草莓，永不扣');
  assert.equal(saved.ok && saved.rewards.stars, up.rewards.stars, '旧星星也不扣');
  const removed = setSnakeLook(saved.rewards, { ...look, head: null }, SETTINGS);
  assert.equal(removed.ok && removed.rewards.snakeWardrobe.equipped.head, null);
  const locked = setSnakeLook(saved.rewards, { ...look, color: 'starlight' }, SETTINGS);
  assert.equal(locked.ok, false);
  assert.equal(locked.ok === false && locked.error, 'not-owned');
});

test('旧数据迁移：测试样本 44 星 1:1 变成 44 草莓且旧星星/贴纸不丢；旧奖励结构补齐衣橱和闯关字段', () => {
  const fixture = legacyFixture();
  const raw = fixture.students.find((student) => student.id === 's_synthetic').rewards;
  const migrated = normalizeRewards(raw, {
    masteredIds: fixture.progress.filter((entry) => entry.studentId === 's_synthetic').map((entry) => entry.knowledgeId),
    thresholds: fixture.settings.growthThresholds,
    snakeLevels: fixture.settings.snakeLevels,
    now: NOW,
    timeZone: fixture.settings.timeZone,
  });
  assert.equal(migrated.strawberries, 44);
  assert.equal(migrated.totalStrawberriesEarned, 44);
  assert.equal(migrated.stars, 44);
  assert.equal(migrated.stickers.length, 8);
  assert.equal(migrated.strawberries, migrated.stars, '1:1 初始迁移');
  assert.equal(getSnakeLevelView(migrated.strawberries, fixture.settings.snakeLevels).level, 4);
  assert.ok(migrated.snakeWardrobe.owned.includes('starlight'));
  assert.ok(migrated.snakeWardrobe.equipped.color);
  assert.deepEqual(Object.keys(migrated.challenge.levels), []);
  assert.equal(migrated.dailyStrawberries, 0);
  const again = normalizeRewards(migrated, {
    masteredIds: [], thresholds: fixture.settings.growthThresholds, snakeLevels: fixture.settings.snakeLevels, now: NOW, timeZone: fixture.settings.timeZone,
  });
  assert.equal(again.strawberries, 44);
  assert.equal(again.stars, 44);
});

test('闯关：首次通关 5 题 + 首通 3 草 = 8 草莓，记 cleared/stars/attempts；重玩默认不加草莓；不改掌握阶段', () => {
  let state = fresh();
  const started = beginChallengeAttempt(state, 'meadow', SETTINGS);
  assert.equal(started.ok, true);
  state = started.rewards;
  assert.equal(state.challenge.levels.meadow.attempts, 1);
  const first = applyChallengeComplete(state, {
    levelId: 'meadow', correctCount: 5, mistakes: 0, totalQuestions: 5, masteredCount: 0, settings: SETTINGS, now: NOW, timeZone: 'Asia/Shanghai',
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.rewards.strawberries, 8);
  assert.equal(first.rewards.challenge.levels.meadow.cleared, true);
  assert.equal(first.rewards.challenge.levels.meadow.stars, 3);
  assert.equal(first.rewards.challenge.levels.meadow.attempts, 1);
  assert.equal(first.summary.challengeResult?.firstClear, true);
  assert.equal(first.summary.challengeResult?.reward, 8);
  assert.equal(first.summary.stageUp, null);
  assert.equal(first.summary.growth.masteredCount, 0, '闯关不写进度/掌握');
  assert.equal(first.rewards.stickers.length, 0, '闯关不发贴纸');

  state = beginChallengeAttempt(first.rewards, 'meadow', SETTINGS).rewards;
  assert.equal(state.challenge.levels.meadow.attempts, 2);
  const replay = applyChallengeComplete(state, {
    levelId: 'meadow', correctCount: 5, mistakes: 1, totalQuestions: 5, masteredCount: 0, settings: SETTINGS, now: NOW + 1000, timeZone: 'Asia/Shanghai',
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.rewards.strawberries, 8, '重玩默认不再发草莓，防无限刷');
  assert.equal(replay.summary.challengeResult?.firstClear, false);
  assert.equal(replay.summary.challengeResult?.reward, 0);
  assert.equal(replay.rewards.challenge.levels.meadow.stars, 3, '保留最好成绩');
  assert.equal(replay.rewards.challenge.levels.meadow.attempts, 2);
  assert.equal(replay.rewards.snakeWardrobe.owned.length >= first.rewards.snakeWardrobe.owned.length, true);
});

test('后台校验：8 级阈值与每关奖励/题量纳入 RewardSettings，可局部更新且非法拒绝', () => {
  const custom = validateRewardSettings({
    snakeLevels: [0, 10, 25, 45, 70, 100, 140, 200],
    challenge: { questionCount: 4, replayReward: 1, levels: [{ reward: 6 }, {}, {}, {}, {}, {}] },
  });
  assert.equal(custom.ok, true);
  if (!custom.ok) return;
  assert.deepEqual(custom.settings.snakeLevels, [0, 10, 25, 45, 70, 100, 140, 200]);
  assert.equal(custom.settings.challenge.questionCount, 4);
  assert.equal(custom.settings.challenge.replayReward, 1);
  assert.equal(custom.settings.challenge.levels[0].reward, 6);
  assert.equal(custom.settings.challenge.levels[1].reward, 3);
  assert.equal(validateRewardSettings({ snakeLevels: [0, 5, 5, 10, 20, 30, 40, 50] }).ok, false);
  assert.equal(validateRewardSettings({ snakeLevels: [0, 1, 2] }).ok, false);
  assert.equal(validateRewardSettings({ challenge: { questionCount: 0 } }).ok, false);
  assert.equal(validateRewardSettings({ challenge: { levels: [{ reward: -1 }] } }).ok, false);
});


test('v4.1 等级计划迁移：只把旧默认 8 级阈值升成 14 级，保留 owned/equipped/草莓；自定义不被覆盖；重复 migrate 幂等', () => {
  const old = createSeed(NOW);
  old.settings.rewards.snakeLevels = [...LEGACY_SNAKE_LEVELS_V3];
  delete old.snakeLevelPlanRevision;
  const student = old.students.find((entry) => entry.id === 's_tangtang');
  student.rewards.strawberries = 141;
  student.rewards.stars = 141;
  student.rewards.totalStrawberriesEarned = 141;
  student.rewards.snakeWardrobe = {
    owned: snakeUnlockedIds(7),
    equipped: { color: 'forest', head: 'deer-antlers', body: 'berry-backpack', tail: 'candy-tail' },
  };
  const ownedBefore = [...student.rewards.snakeWardrobe.owned];
  const progressBefore = JSON.stringify(old.progress);
  const recordsBefore = JSON.stringify(old.records);
  const changed = migrateDb(old, NOW + 1000);
  assert.equal(changed, true);
  assert.equal(old.snakeLevelPlanRevision, SNAKE_LEVEL_PLAN_REVISION);
  assert.deepEqual(old.settings.rewards.snakeLevels, DEFAULT_SNAKE_LEVELS);
  assert.equal(old.settings.rewards.snakeLevels[7], 200);
  assert.deepEqual(student.rewards.snakeWardrobe.owned, ownedBefore, '已解锁绝不丢');
  assert.deepEqual(student.rewards.snakeWardrobe.equipped, { color: 'forest', head: 'deer-antlers', body: 'berry-backpack', tail: 'candy-tail' }, '已装备绝不丢');
  assert.equal(student.rewards.strawberries, 141, '草莓不扣');
  assert.equal(getSnakeLevelView(student.rewards.strawberries, old.settings.rewards.snakeLevels).level, 7, '141 草莓仍在 Lv.7，不能因升级阈值回退已解锁');
  assert.equal(JSON.stringify(old.progress), progressBefore);
  assert.equal(JSON.stringify(old.records), recordsBefore);
  assert.equal(migrateDb(old, NOW + 2000), false, '再次 migrate 幂等');
  const custom = createSeed(NOW);
  custom.settings.rewards.snakeLevels = [0, 5, 10, 20, 30, 40, 50, 60, 75, 90, 110, 130, 160, 200];
  delete custom.snakeLevelPlanRevision;
  migrateDb(custom, NOW + 3000);
  assert.deepEqual(custom.settings.rewards.snakeLevels, [0, 5, 10, 20, 30, 40, 50, 60, 75, 90, 110, 130, 160, 200], '老师自定义阈值不覆盖');
});
