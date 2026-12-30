import {
  DEFAULT_REWARD_SETTINGS,
  DEFAULT_SNAKE_LEVELS,
  LEGACY_SNAKE_LEVELS_V3,
  SNAKE_LEVEL_PLAN_REVISION,
  defaultRewardSettings,
  normalizeRewards,
  validateRewardSettings,
} from '../shared/growth.ts';
import { DUE_DAY_REVISION, HANZI_DATASET_REVISION, HANZI_EXPANSION_REVISION, HANZI_EXPANSION_WORDS, knowledgeSeeds } from './seed.mjs';
import { fillMissingPronunciations } from './pronounce.mjs';
import { dueAtAfterLocalDays } from '../shared/scheduler.mjs';

/**
 * 词库数据修订（可破坏性换掉全部旧汉字，英文与其它数据保留）：
 *  - 旧 hanzi（含已学/未学/老师自建）全部移除；新 21 个汉字按用户指定顺序加入；
 *  - 旧汉字的 progress / 答题记录 / 奖励贴纸引用全部清掉（英文进度保留）；
 *  - 星星、装扮、owned、streak、highestStageIndex 保留；highestStage 不因贴纸变少回退；
 *  - knowledgeRevision 标记保证只做一次，之后老师再添加汉字不会被下次启动清掉。
 */
export function migrateChineseKnowledgeRevision(db, nowMs = Date.now()) {
  if (db.knowledgeRevision === HANZI_DATASET_REVISION) return false;
  if (!Array.isArray(db.knowledge)) db.knowledge = [];
  const oldHanziIds = new Set(
    db.knowledge.filter((item) => item.type === 'hanzi').map((item) => item.id),
  );
  const nonHanzi = db.knowledge.filter((item) => item.type !== 'hanzi');
  const stamp = new Date(nowMs).toISOString();
  const newHanzi = knowledgeSeeds().map((item) => ({
    ...item,
    createdAt: stamp,
    updatedAt: stamp,
  }));
  db.knowledge = [...newHanzi, ...nonHanzi];
  const validIds = new Set(db.knowledge.map((item) => item.id));
  if (Array.isArray(db.progress)) {
    db.progress = db.progress.filter(
      (entry) => validIds.has(entry.knowledgeId) && !oldHanziIds.has(entry.knowledgeId),
    );
  }
  if (Array.isArray(db.records)) {
    db.records = db.records.filter(
      (entry) => validIds.has(entry.knowledgeId) && !oldHanziIds.has(entry.knowledgeId),
    );
  }
  for (const student of db.students ?? []) {
    const rewards = student.rewards;
    if (!rewards || typeof rewards !== 'object') continue;
    if (Array.isArray(rewards.stickers)) {
      rewards.stickers = rewards.stickers.filter(
        (id) => validIds.has(id) && !oldHanziIds.has(id),
      );
    }
    if (rewards.daily && Array.isArray(rewards.daily.readRewarded)) {
      rewards.daily.readRewarded = rewards.daily.readRewarded.filter(
        (id) => !oldHanziIds.has(id),
      );
    }
    if (Array.isArray(rewards.log)) {
      rewards.log = rewards.log.filter(
        (entry) => !entry.knowledgeId || !oldHanziIds.has(entry.knowledgeId),
      );
    }
  }
  db.knowledgeRevision = HANZI_DATASET_REVISION;
  return true;
}

/**
 * 2026-12-25 的用户新增词（六 七 牛 四 五 八 果 山 大）：只追加缺的汉字，不删除/重置任何
 * 旧汉字、progress、records 或奖励；用独立 revision 幂等，旧重置迁移仍保留原 revision 语义。
 */
export function migrateHanziExpansion(db, nowMs = Date.now()) {
  if (!Array.isArray(db.knowledge)) db.knowledge = [];
  let changed = false;
  const haveWords = new Set(db.knowledge.filter((item) => item.type === 'hanzi').map((item) => item.word));
  const haveIds = new Set(db.knowledge.map((item) => item.id));
  const stamp = new Date(nowMs).toISOString();
  for (const seed of knowledgeSeeds()) {
    if (!HANZI_EXPANSION_WORDS.includes(seed.word)) continue;
    if (haveWords.has(seed.word)) continue;
    let id = seed.id;
    if (haveIds.has(id)) id = `h_expand_${seed.id}`;
    while (haveIds.has(id)) id = `${id}_2`;
    db.knowledge.push({ ...seed, id, createdAt: stamp, updatedAt: stamp });
    haveWords.add(seed.word);
    haveIds.add(id);
    changed = true;
  }
  if (db.hanziExpansionRevision !== HANZI_EXPANSION_REVISION) {
    db.hanziExpansionRevision = HANZI_EXPANSION_REVISION;
    changed = true;
  }
  return changed;
}


/** 2026-12-25：8 级 → 14 级。只在阈值仍是旧默认值时升级，不覆盖老师自定义；已解锁的 owned 永不删。 */
export function migrateSnakeLevelPlan(db) {
  if (db.snakeLevelPlanRevision === SNAKE_LEVEL_PLAN_REVISION) return false;
  const levels = db.settings?.rewards?.snakeLevels;
  if (
    Array.isArray(levels) &&
    levels.length === LEGACY_SNAKE_LEVELS_V3.length &&
    levels.every((value, index) => Number(value) === LEGACY_SNAKE_LEVELS_V3[index])
  ) {
    db.settings.rewards.snakeLevels = [...DEFAULT_SNAKE_LEVELS];
  }
  db.snakeLevelPlanRevision = SNAKE_LEVEL_PLAN_REVISION;
  return true;
}

/**
 * 一次性把旧的「答对时刻 + N×24h」到期日，规整成 Asia/Shanghai 自然日 00:00 起的第 N 天。
 * 只认旧公式算出的答对到期：答错的 dueAt = lastSeenAt + 10 分钟不会匹配，因此保持精确时刻。
 * dueDayRevision 标记保证迁移只做一次（幂等）；调用方在迁移前必须已经备份数据库。
 */
export function migrateDueDatesToLocalDays(db, nowMs = Date.now()) {
  const report = { changed: false, migratedCount: 0 };
  if (db.dueDayRevision === DUE_DAY_REVISION) return report;
  const intervals = Array.isArray(db.settings?.intervalsDays)
    ? db.settings.intervalsDays.map(Number)
    : [1, 2, 4, 7, 15, 30];
  const timeZone = db.settings?.timeZone ?? 'Asia/Shanghai';
  let migratedCount = 0;
  for (const record of Array.isArray(db.progress) ? db.progress : []) {
    const level = Math.floor(Number(record.level) || 0);
    if (level < 1) continue;
    const lastMs = Date.parse(record.lastSeenAt ?? '');
    const dueMs = Date.parse(record.dueAt ?? '');
    if (!Number.isFinite(lastMs) || !Number.isFinite(dueMs)) continue;
    const interval = intervals[Math.min(level - 1, intervals.length - 1)];
    if (!Number.isFinite(interval) || interval <= 0) continue;
    const oldTimeBasedDue = lastMs + interval * 24 * 60 * 60 * 1000;
    // 只有「old correct-answer formula」的到期日才迁移；答错 10 分钟的不动。
    if (Math.abs(dueMs - oldTimeBasedDue) > 1000) continue;
    const nextDue = dueAtAfterLocalDays(lastMs, interval, timeZone);
    if (Date.parse(nextDue) !== dueMs) {
      record.dueAt = nextDue;
      migratedCount += 1;
    }
  }
  db.dueDayRevision = DUE_DAY_REVISION;
  db.dueDayMigratedAt = new Date(nowMs).toISOString();
  return { changed: true, migratedCount };
}

/**
 * v1 -> v2 的原地、幂等升级：
 *  - 只补 rewards / settings.rewards 等新字段；
 *  - v1 的 students / knowledge / progress / records 原样保留；
 *  - 已学过的词（progress.level >= 1）自动成为贴纸，并得到一次欢迎星；
 *  - 不改 version:1 这个数据封套版本（旧测试与旧读取方仍兼容）。
 */
export function migrateDb(db, nowMs = Date.now()) {
  let changed = false;
  if (!db.settings || typeof db.settings !== 'object') {
    db.settings = { intervalsDays: [1, 2, 4, 7, 15, 30], timeZone: 'Asia/Shanghai', wrongDelayMinutes: 10 };
    changed = true;
  }
  if (!db.settings.rewards) {
    db.settings.rewards = defaultRewardSettings();
    changed = true;
  } else {
    const checked = validateRewardSettings(db.settings.rewards, DEFAULT_REWARD_SETTINGS);
    const next = checked.ok ? checked.settings : defaultRewardSettings();
    if (JSON.stringify(next) !== JSON.stringify(db.settings.rewards)) {
      db.settings.rewards = next;
      changed = true;
    }
  }
  if (!Array.isArray(db.students)) db.students = [];
  if (!Array.isArray(db.progress)) db.progress = [];
  if (migrateChineseKnowledgeRevision(db, nowMs)) changed = true;
  if (migrateHanziExpansion(db, nowMs)) changed = true;
  if (migrateSnakeLevelPlan(db)) changed = true;
  if (fillMissingPronunciations(db)) changed = true;
  if (migrateDueDatesToLocalDays(db, nowMs).changed) changed = true;
  const timeZone = db.settings.timeZone ?? 'Asia/Shanghai';
  const rewardSettings = db.settings.rewards;
  for (const student of db.students) {
    if (typeof student.avatarImage !== 'string' || !student.avatarImage) {
      if (student.avatarImage !== null) {
        student.avatarImage = null;
        changed = true;
      }
    }
    const masteredIds = db.progress
      .filter((entry) => entry.studentId === student.id && Number(entry.level) >= 1)
      .map((entry) => entry.knowledgeId);
    if (!student.rewards || typeof student.rewards !== 'object') {
      student.rewards = normalizeRewards(undefined, {
        masteredIds,
        thresholds: rewardSettings.growthThresholds,
        snakeLevels: rewardSettings.snakeLevels,
        now: nowMs,
        timeZone,
      });
      changed = true;
    } else {
      const repaired = normalizeRewards(student.rewards, {
        masteredIds,
        thresholds: rewardSettings.growthThresholds,
        snakeLevels: rewardSettings.snakeLevels,
        now: nowMs,
        timeZone,
      });
      if (JSON.stringify(repaired) !== JSON.stringify(student.rewards)) {
        student.rewards = repaired;
        changed = true;
      }
    }
  }
  return changed;
}
