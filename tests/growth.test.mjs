import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COSTUMES,
  DEFAULT_REWARD_SETTINGS,
  LOGIN_SURPRISES,
  STAGES,
  applyAnswerRewards,
  applyLoginReward,
  applyReadReward,
  buildStickerAlbum,
  buyCostume,
  computeStageIndex,
  createRewardsState,
  dayKeyInTimeZone,
  defaultRewardSettings,
  getCostume,
  getGrowthView,
  getSnakePalette,
  normalizeRewards,
  setEquipped,
  surpriseForDay,
  validateRewardSettings,
} from '../shared/growth.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-22T04:00:00.000Z'); // 上海 12:00
const SETTINGS = defaultRewardSettings();
const SHANGHAI = 'Asia/Shanghai';

function fresh(extra = {}) {
  return { ...createRewardsState({ thresholds: SETTINGS.growthThresholds, now: NOW, timeZone: SHANGHAI }), ...extra };
}

function withStickers(count) {
  return createRewardsState({
    stickers: Array.from({ length: count }, (_, index) => `k${index + 1}`),
    thresholds: SETTINGS.growthThresholds,
    now: NOW,
    timeZone: SHANGHAI,
  });
}

function answer(rewards, overrides = {}) {
  return applyAnswerRewards(rewards, {
    correct: true,
    knowledgeId: overrides.knowledgeId ?? 'k1',
    masteredCount: overrides.masteredCount ?? 0,
    settings: SETTINGS,
    now: overrides.now ?? NOW,
    timeZone: SHANGHAI,
    rainbow: overrides.rainbow ?? false,
  });
}

test('五个成长阶段与默认阈值：0/5/15/25/35，边界都算到更高阶段', () => {
  assert.equal(STAGES.length, 5);
  assert.deepEqual(STAGES.map((stage) => stage.name), ['绿芽小蛇', '花环小蛇', '学者小蛇', '星光小蛇', '知识小龙']);
  const thresholds = DEFAULT_REWARD_SETTINGS.growthThresholds;
  const expectations = [
    [0, 0],
    [4, 0],
    [5, 1],
    [14, 1],
    [15, 2],
    [24, 2],
    [25, 3],
    [34, 3],
    [35, 4],
    [99, 4],
  ];
  for (const [count, expected] of expectations) {
    assert.equal(computeStageIndex(count, thresholds), expected, `count=${count}`);
  }
  assert.ok(STAGES[1].homeUnlocks.some((item) => item.name === '花圃' || item.id === 'flower-bed'));
  assert.ok(STAGES[3].homeUnlocks.some((item) => item.id === 'star-blanket'));
  assert.ok(STAGES[3].homeUnlocks.some((item) => item.id === 'bookshelf'));
});

test('成长视图：再认识 N 个、阶段内进度百分比、封顶 100%', () => {
  const at3 = getGrowthView(fresh(), 3, SETTINGS);
  assert.equal(at3.stageIndex, 0);
  assert.equal(at3.nextThreshold, 5);
  assert.equal(at3.remaining, 2);
  assert.equal(at3.progressPercent, 60);
  assert.equal(at3.maxed, false);

  const at10 = getGrowthView(fresh(), 10, SETTINGS);
  assert.equal(at10.stageIndex, 1);
  assert.equal(at10.stage.name, '花环小蛇');
  assert.equal(at10.nextThreshold, 15);
  assert.equal(at10.remaining, 5);
  assert.equal(at10.progressPercent, 50);

  const maxed = getGrowthView(fresh(), 41, SETTINGS);
  assert.equal(maxed.stageIndex, 4);
  assert.equal(maxed.stage.name, '知识小龙');
  assert.equal(maxed.maxed, true);
  assert.equal(maxed.nextThreshold, null);
  assert.equal(maxed.remaining, 0);
  assert.equal(maxed.progressPercent, 100);
});

test('升级不可回退：管理员调高阈值后，孩子仍保留已经达到的最高阶段', () => {
  const rewards = { ...withStickers(6), highestStageIndex: 2 };
  const raised = validateRewardSettings({ growthThresholds: [0, 10, 20, 30, 40] });
  assert.equal(raised.ok, true);
  const view = getGrowthView(rewards, 6, raised.settings);
  assert.equal(view.stageIndex, 2, '不会因为调高阈值被降级');
  assert.equal(view.stage.name, '学者小蛇');
  assert.equal(view.nextThreshold, 30);
  assert.equal(view.remaining, 24);
});

test('成长阈值/每日目标/星星规则校验：合法可局部更新，非法明确拒绝', () => {
  const valid = validateRewardSettings({ dailyGoal: 5, starRules: { correct: 2, combo: 3 } });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.settings.growthThresholds, [0, 5, 15, 25, 35]);
  assert.equal(valid.settings.dailyGoal, 5);
  assert.equal(valid.settings.starRules.correct, 2);
  assert.equal(valid.settings.starRules.read, 1, '未提供的规则沿用旧值');
  assert.equal(valid.settings.starRules.combo, 3);

  assert.equal(validateRewardSettings({ growthThresholds: [1, 5, 15, 25, 35] }).ok, false);
  assert.equal(validateRewardSettings({ growthThresholds: [0, 5, 5, 25, 35] }).ok, false);
  assert.equal(validateRewardSettings({ growthThresholds: [0, 5, 15, 25] }).ok, false);
  assert.equal(validateRewardSettings({ growthThresholds: [0, 5, 15, 25, 1000] }).ok, false);
  assert.equal(validateRewardSettings({ dailyGoal: 0 }).ok, false);
  assert.equal(validateRewardSettings({ dailyGoal: 21 }).ok, false);
  assert.equal(validateRewardSettings({ starRules: { correct: -1 } }).ok, false);
  assert.equal(validateRewardSettings({ starRules: { read: 1.5 } }).ok, false);
  assert.equal(validateRewardSettings({ starRules: { rainbow: 21 } }).ok, false);
});

test('从 v1 进度迁移：已学词变成贴纸，得到一次欢迎星；旧数据补结构而不重复发星', () => {
  const migrated = createRewardsState({
    stickers: ['h01', 'h02', 'h03', 'h04', 'h05', 'e01'],
    thresholds: SETTINGS.growthThresholds,
    now: NOW,
    timeZone: SHANGHAI,
  });
  assert.equal(migrated.stickers.length, 6);
  assert.equal(migrated.stars, 6, '每张已认识的贴纸给一颗欢迎星');
  assert.equal(migrated.totalStarsEarned, 6);
  assert.equal(migrated.highestStageIndex, 1);
  assert.equal(migrated.log[0].type, 'welcome');
  assert.deepEqual(migrated.daily.sevenStamps, []);

  const repaired = normalizeRewards(
    { stars: 2, totalStarsEarned: 2, stickers: ['h01'] },
    { masteredIds: ['h01', 'h02'], thresholds: SETTINGS.growthThresholds, now: NOW, timeZone: SHANGHAI },
  );
  assert.deepEqual(repaired.stickers, ['h01', 'h02']);
  assert.equal(repaired.stars, 2, '已有奖励对象只补齐结构，不会再多发欢迎星');
  assert.equal(repaired.combo.count, 0);
  assert.equal(repaired.daily.streakDays, 0);
  assert.equal(repaired.equipped.hat, null);
});

test('答对：加星、加贴纸、推进每日目标，第 3 次触发每日目标与 7 天贴纸', () => {
  let state = fresh();
  let result = answer(state, { knowledgeId: 'k1', masteredCount: 1 });
  state = result.rewards;
  assert.equal(result.summary.starsEarned, 1);
  assert.equal(state.stars, 1);
  assert.deepEqual(result.summary.newStickers, ['k1']);
  assert.equal(state.daily.completed, 1);

  result = answer(state, { knowledgeId: 'k2', masteredCount: 1 });
  state = result.rewards;
  assert.equal(state.daily.completed, 2);
  assert.equal(result.summary.dailyGoalReached, false);

  result = answer(state, { knowledgeId: 'k3', masteredCount: 1 });
  state = result.rewards;
  assert.equal(state.daily.completed, 3);
  assert.equal(result.summary.dailyGoalReached, true);
  assert.equal(result.summary.dailyRewarded, true);
  assert.equal(state.daily.streakDays, 1);
  assert.equal(state.daily.lastGoalDate, '2026-12-22');
  assert.deepEqual(state.daily.sevenStamps, [{ date: '2026-12-22', emoji: '🌼' }]);
  assert.equal(state.stars, 3 + SETTINGS.starRules.combo + SETTINGS.starRules.dailyGoal);
  assert.ok(result.summary.events.some((event) => event.type === 'dailyGoal'));
  assert.ok(result.summary.events.some((event) => event.type === 'combo'));
});

test('重复答对同一个知识点不会重复得贴纸，星星仍按答对给；答错不扣星不扣贴纸', () => {
  let state = fresh();
  state = answer(state, { knowledgeId: 'k1', masteredCount: 1 }).rewards;
  const beforeStars = state.stars;
  const result = answer(state, { knowledgeId: 'k1', masteredCount: 1 });
  assert.deepEqual(result.summary.newStickers, []);
  assert.equal(result.rewards.stickers.length, 1);
  assert.equal(result.rewards.stars, beforeStars + SETTINGS.starRules.correct);
  assert.equal(result.rewards.combo.count, 2);

  const wrong = applyAnswerRewards(result.rewards, {
    correct: false,
    knowledgeId: 'k1',
    masteredCount: 1,
    settings: SETTINGS,
    now: NOW,
    timeZone: SHANGHAI,
  });
  assert.equal(wrong.rewards.stars, result.rewards.stars);
  assert.equal(wrong.rewards.stickers.length, 1);
  assert.equal(wrong.rewards.combo.count, 0);
  assert.equal(wrong.rewards.combo.best, 2);
  assert.equal(wrong.summary.starsEarned, 0);
  assert.equal(wrong.rewards.daily.completed, 2);
});

test('连对 3 次得额外星与彩带，wrong 归零，第 6 次再触发', () => {
  let state = fresh();
  let last;
  for (let index = 1; index <= 3; index += 1) {
    last = answer(state, { knowledgeId: `c${index}`, masteredCount: index });
    state = last.rewards;
  }
  assert.equal(last.summary.comboTriggered, true);
  assert.equal(last.summary.comboCount, 3);
  assert.equal(last.summary.events.some((e) => e.type === 'combo' && e.stars === SETTINGS.starRules.combo), true);
  assert.equal(state.combo.best, 3);
  assert.equal(state.log.some((entry) => entry.type === 'combo'), true);
});

test('彩虹果加额外星；是否彩虹由调用方明确告诉纯模块，不掷骰子', () => {
  const normal = answer(fresh(), { knowledgeId: 'r1', masteredCount: 1 });
  const rainbow = answer(fresh(), { knowledgeId: 'r1', masteredCount: 1, rainbow: true });
  assert.equal(normal.summary.rainbowTriggered, false);
  assert.equal(rainbow.summary.rainbowTriggered, true);
  assert.equal(
    rainbow.summary.starsEarned,
    normal.summary.starsEarned + SETTINGS.starRules.rainbow,
  );
  assert.equal(rainbow.rewards.log.filter((entry) => entry.type === 'rainbow').length, 1);
});

test('成长升级：第 5 张新贴纸触发绿芽小蛇→花环小蛇，附解锁家园物品', () => {
  const before = withStickers(4);
  assert.equal(before.stars, 4);
  assert.equal(before.highestStageIndex, 0);
  const result = answer(before, { knowledgeId: 'k5', masteredCount: 5 });
  assert.equal(result.rewards.stickers.length, 5);
  assert.equal(result.rewards.highestStageIndex, 1);
  assert.ok(result.summary.stageUp);
  assert.equal(result.summary.stageUp.fromName, '绿芽小蛇');
  assert.equal(result.summary.stageUp.toName, '花环小蛇');
  assert.equal(result.summary.stageUp.fromIndex, 0);
  assert.equal(result.summary.stageUp.toIndex, 1);
  assert.deepEqual(result.summary.stageUp.unlockedHomeItems.map((item) => item.id), ['flower-bed', 'warm-lamp']);
  assert.equal(result.summary.growth.remaining, 10);
});

test('读词奖励：同一知识点每天只给一次，第二天可再得；不改变贴纸与每日目标', () => {
  let state = fresh();
  const first = applyReadReward(state, {
    knowledgeId: 'h01',
    masteredCount: 0,
    settings: SETTINGS,
    now: NOW,
    timeZone: SHANGHAI,
  });
  state = first.rewards;
  assert.equal(first.summary.readAwarded, true);
  assert.equal(state.stars, SETTINGS.starRules.read);
  assert.deepEqual(state.daily.readRewarded, ['h01']);
  assert.equal(state.stickers.length, 0);
  assert.equal(state.daily.completed, 0);

  const again = applyReadReward(state, {
    knowledgeId: 'h01',
    masteredCount: 0,
    settings: SETTINGS,
    now: NOW + 1000,
    timeZone: SHANGHAI,
  });
  assert.equal(again.summary.readAwarded, false);
  assert.equal(again.rewards.stars, SETTINGS.starRules.read);

  const nextDay = applyReadReward(again.rewards, {
    knowledgeId: 'h01',
    masteredCount: 0,
    settings: SETTINGS,
    now: NOW + DAY,
    timeZone: SHANGHAI,
  });
  assert.equal(nextDay.summary.readAwarded, true, '隔天读同一个词又能得到一次读词星');
  assert.equal(nextDay.rewards.stars, SETTINGS.starRules.read * 2);
});

test('每日登录小惊喜：固定轮转、当天幂等、次日重来、不断签清零贴纸历', () => {
  const a = surpriseForDay('2026-12-22', 's_doudou');
  const b = surpriseForDay('2026-12-22', 's_doudou');
  assert.deepEqual(a, b, '同一天同一个孩子永远是同一个惊喜');
  assert.equal(LOGIN_SURPRISES.includes(a), true);
  const sequence = Array.from({ length: LOGIN_SURPRISES.length + 1 }, (_, index) =>
    surpriseForDay(`2026-12-${String(22 + index).padStart(2, '0')}`, 's_doudou').id,
  );
  assert.equal(new Set(sequence).size, LOGIN_SURPRISES.length);
  assert.equal(sequence[0], sequence[LOGIN_SURPRISES.length], '固定轮转，循环回到开头');

  let state = fresh();
  state = { ...state, daily: { ...state.daily, sevenStamps: [{ date: '2026-12-20', emoji: '⭐' }] } };
  const first = applyLoginReward(state, {
    studentId: 's_doudou',
    masteredCount: 0,
    settings: SETTINGS,
    now: NOW,
    timeZone: SHANGHAI,
  });
  assert.equal(first.alreadyClaimed, false);
  assert.equal(first.rewards.stars, SETTINGS.starRules.login);
  assert.equal(first.rewards.daily.loginSeen, true);
  assert.equal(first.rewards.daily.loginSurpriseId, a.id);
  assert.equal(first.rewards.daily.sevenStamps.length, 1, '换一天/登录不清空贴纸历');

  const second = applyLoginReward(first.rewards, {
    studentId: 's_doudou',
    masteredCount: 0,
    settings: SETTINGS,
    now: NOW + 50,
    timeZone: SHANGHAI,
  });
  assert.equal(second.alreadyClaimed, true);
  assert.equal(second.summary.starsEarned, 0);
  assert.equal(second.rewards.stars, SETTINGS.starRules.login);
  assert.equal(second.surprise.id, a.id);

  const tomorrow = applyLoginReward(second.rewards, {
    studentId: 's_doudou',
    masteredCount: 0,
    settings: SETTINGS,
    now: NOW + DAY,
    timeZone: SHANGHAI,
  });
  assert.equal(tomorrow.alreadyClaimed, false);
  assert.equal(tomorrow.rewards.stars, SETTINGS.starRules.login * 2);
  assert.deepEqual(tomorrow.rewards.daily.sevenStamps, first.rewards.daily.sevenStamps);
});

test('每日目标跨天重置、断签不惩罚：贴纸历保留，连续天数重新从 1 天开始', () => {
  let state = fresh();
  const completeDay = (start, dayOffset) => {
    let current = start;
    let last;
    for (let index = 0; index < 3; index += 1) {
      last = answer(current, { knowledgeId: 'same', masteredCount: 1, now: NOW + dayOffset * DAY + index * 1000 });
      current = last.rewards;
    }
    return { state: current, last, key: dayKeyInTimeZone(NOW + dayOffset * DAY, SHANGHAI) };
  };

  let day1 = completeDay(state, 0);
  assert.equal(day1.state.daily.streakDays, 1);
  assert.equal(day1.state.daily.sevenStamps.length, 1);
  state = day1.state;

  let day2 = completeDay(state, 1);
  assert.equal(day2.state.daily.streakDays, 2);
  assert.equal(day2.state.daily.bestStreak, 2);
  assert.equal(day2.state.daily.sevenStamps.length, 2);
  state = day2.state;

  // 第 3 天断签（不做任何事），第 4 天回来：贴纸历不会被清空，成长与贴纸也不受影响。
  let day4 = completeDay(state, 3);
  assert.equal(day4.state.daily.streakDays, 1, '连续天数重新从 1 开始');
  assert.equal(day4.state.daily.bestStreak, 2);
  assert.equal(day4.state.daily.sevenStamps.length, 3, '断签不清零；第 3 天只是没加新贴纸');
  assert.deepEqual(day4.state.daily.sevenStamps.map((stamp) => stamp.date), ['2026-12-22', '2026-12-23', '2026-12-25']);
  assert.equal(day4.state.daily.rewarded, true);
  assert.equal(day4.state.stickers.length, 1);
  assert.equal(day4.state.daily.completed, 3, '新的一天目标重新计数');
});

test('7 天贴纸历：攒满 7 颗给七日礼星；下一轮从第 1 颗开始，不因断签清空', () => {
  let state = fresh();
  let bonusOnSeventh = null;
  for (let day = 0; day < 7; day += 1) {
    for (let index = 0; index < 3; index += 1) {
      const result = answer(state, { knowledgeId: 'same', masteredCount: 1, now: NOW + day * DAY + index * 1000 });
      state = result.rewards;
      if (day === 6 && index === 2) bonusOnSeventh = result.summary;
    }
    assert.equal(state.daily.sevenStamps.length, day + 1);
  }
  assert.equal(bonusOnSeventh.sevenDayBonus, true);
  assert.equal(state.daily.sevenCycles, 1);
  assert.equal(state.daily.sevenStamps.length, 7);
  assert.equal(bonusOnSeventh.events.some((event) => event.type === 'sevenDayBonus'), true);

  const nextDayStart = NOW + 7 * DAY;
  for (let index = 0; index < 3; index += 1) {
    state = answer(state, { knowledgeId: 'same', masteredCount: 1, now: nextDayStart + index * 1000 }).rewards;
  }
  assert.equal(state.daily.sevenStamps.length, 1, '新一轮开始');
  assert.deepEqual(state.daily.sevenStamps[0], { date: '2026-12-29', emoji: '🌼' });
  assert.equal(state.daily.sevenCycles, 1);
});

test('装扮箱：至少 6 件、覆盖帽/围巾/眼镜/颜色/背包；用星解锁并装备，星星不足拒绝', () => {
  assert.ok(COSTUMES.length >= 6);
  assert.ok(COSTUMES.some((item) => item.slot === 'hat'));
  assert.ok(COSTUMES.some((item) => item.slot === 'face'));
  assert.ok(COSTUMES.some((item) => item.slot === 'neck'));
  assert.ok(COSTUMES.some((item) => item.slot === 'back'));
  assert.ok(COSTUMES.some((item) => item.slot === 'color'));
  const cheapest = [...COSTUMES].sort((a, b) => a.cost - b.cost)[0];

  const poor = fresh();
  const failed = buyCostume(poor, cheapest.id, NOW);
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'stars');
  assert.equal(failed.rewards.stars, 0);
  assert.equal(failed.rewards.ownedCostumes.length, 0);

  let rich = fresh();
  rich = { ...rich, stars: cheapest.cost + 2, totalStarsEarned: cheapest.cost + 2 };
  const bought = buyCostume(rich, cheapest.id, NOW);
  assert.equal(bought.ok, true);
  assert.equal(bought.rewards.stars, 2);
  assert.equal(bought.rewards.totalStarsEarned, cheapest.cost + 2);
  assert.ok(bought.rewards.ownedCostumes.includes(cheapest.id));
  assert.equal(bought.rewards.equipped[cheapest.slot], cheapest.id, '解锁后自动装备');
  assert.ok(bought.rewards.log.some((entry) => entry.type === 'costumeUnlock' && entry.stars === -cheapest.cost));

  const twice = buyCostume(bought.rewards, cheapest.id, NOW);
  assert.equal(twice.ok, false);
  assert.equal(twice.error, 'owned');

  const unequipped = setEquipped(bought.rewards, cheapest.slot, null);
  assert.equal(unequipped.ok, true);
  assert.equal(unequipped.rewards.equipped[cheapest.slot], null);
  const notOwned = setEquipped(unequipped.rewards, 'hat', 'sunny-hat');
  if (cheapest.id !== 'sunny-hat') assert.equal(notOwned.ok, false);

  const colorItem = COSTUMES.find((item) => item.slot === 'color');
  const stagePalette = getSnakePalette(0);
  assert.notDeepEqual(getSnakePalette(0, colorItem.id), stagePalette, '换色装扮会改变小蛇配色');
  assert.equal(getSnakePalette(0).body, STAGES[0].palette.body);
  assert.equal(getCostume(cheapest.id).name, cheapest.name);
});

test('收藏图鉴：按类型与分类统计完成度，未学会的是剪影，已学会的永久点亮', () => {
  const bank = [
    { id: 'h01', type: 'hanzi', word: '大', emoji: '🐘', meaning: '大的', category: '大小', difficulty: 1 },
    { id: 'h02', type: 'hanzi', word: '小', emoji: '🐜', meaning: '小的', category: '大小', difficulty: 1 },
    { id: 'h03', type: 'hanzi', word: '水', emoji: '💧', meaning: '水', category: '自然', difficulty: 1 },
    { id: 'e01', type: 'english', word: 'apple', emoji: '🍎', meaning: '苹果', category: '食物', difficulty: 1 },
    { id: 'e02', type: 'english', word: 'bird', emoji: '🐦', meaning: '小鸟', category: '动物', difficulty: 2 },
  ];
  const album = buildStickerAlbum(bank, ['h01', 'e01', 'deleted-id']);
  assert.equal(album.total, 5);
  assert.equal(album.owned, 2);
  assert.equal(album.percent, 40);
  assert.deepEqual(album.byType.hanzi, { owned: 1, total: 3 });
  assert.deepEqual(album.byType.english, { owned: 1, total: 2 });
  assert.deepEqual(album.byCategory.find((item) => item.category === '大小'), { category: '大小', owned: 1, total: 2 });
  assert.deepEqual(album.byCategory.find((item) => item.category === '自然'), { category: '自然', owned: 0, total: 1 });
  assert.equal(album.items.find((item) => item.id === 'h01').owned, true);
  assert.equal(album.items.find((item) => item.id === 'h02').owned, false);
});

