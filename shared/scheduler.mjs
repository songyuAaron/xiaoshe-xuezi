/**
 * 小蛇学字 · 间隔复习调度器（纯 ESM，无 I/O、无框架、无隐式时钟）
 *
 * 对外核心:
 *   gradeAnswer(record, correct, ctx)     为一次作答打分并推进记忆等级
 *   buildSession(studentId, ctx)          生成一次完整学习计划（同一入口供首页/游戏/后台调用）
 *   dayKey(timestamp, timeZone)           把时刻换算成指定时区的自然日
 *
 * ctx 里的知识、进度、设置都由调用方传入，函数不读写文件、不修改入参。
 */

export const DEFAULT_INTERVALS = Object.freeze([1, 2, 4, 7, 15, 30]);
export const DEFAULT_TIME_ZONE = 'Asia/Shanghai';
export const DEFAULT_WRONG_DELAY_MINUTES = 10;
export const DEFAULT_DAILY_NEW = 3;
export const DEFAULT_REVIEW_LIMIT = 4;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** 可复现的 32 位 PRNG（mulberry32）。服务端每次进入用新 seed，测试传固定 seed。 */
export function seededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(input) {
  let hash = 2166136261;
  const text = String(input);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 允许 Date / 毫秒数 / ISO 字符串。非法值直接报错，避免悄悄生成 NaN 到期日。 */
export function toMillis(value) {
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value
        : typeof value === 'string'
          ? Date.parse(value)
          : NaN;
  if (!Number.isFinite(ms)) throw new TypeError(`无效时间: ${String(value)}`);
  return ms;
}

/** 指定 IANA 时区的自然日，形如 2026-12-22。跨时区边界不依赖运行机器本地时区。 */
export function dayKey(timestamp, timeZone = DEFAULT_TIME_ZONE) {
  const ms = toMillis(timestamp);
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(ms));
  } catch {
    throw new RangeError(`无法识别的时区: ${String(timeZone)}`);
  }
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(timestamp, days) {
  return new Date(toMillis(timestamp) + Number(days) * DAY_MS).toISOString();
}

function dayStartForYmd(year, month, day, timeZone) {
  const anchor = Date.UTC(year, month - 1, day);
  let guess = anchor;
  for (let i = 0; i < 4; i += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const get = (type) => Number(parts.find((part) => part.type === type)?.value);
    const wallAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    const next = anchor - (wallAsUtc - guess);
    if (next === guess) break;
    guess = next;
  }
  return guess;
}

/** 指定时区的自然日 00:00（返回 UTC 毫秒数；跨 DST/时区边界不依赖机器本地时区）。 */
export function startOfDayInTimeZone(timestamp, timeZone = DEFAULT_TIME_ZONE) {
  const [year, month, day] = dayKey(timestamp, timeZone).split('-').map(Number);
  return dayStartForYmd(year, month, day, timeZone);
}

/**
 * 答对后的到期时刻：指定时区「今天 00:00」+ N 个自然日。
 * 例如上海 12-22 20:00 答对 L1 → 12-23 00:00（UTC 12-22T16:00Z），明早任何时间都算 due。
 */
export function dueAtAfterLocalDays(timestamp, days, timeZone = DEFAULT_TIME_ZONE) {
  const [year, month, day] = dayKey(timestamp, timeZone).split('-').map(Number);
  return new Date(dayStartForYmd(year, month, day + Number(days), timeZone)).toISOString();
}

export function addMinutes(timestamp, minutes) {
  return new Date(toMillis(timestamp) + Number(minutes) * 60 * 1000).toISOString();
}

/** 新知识点的空白记录。尚未通过学习卡时 level=0、learnedAt=null。 */
export function createRecord(studentId, knowledgeId) {
  return {
    studentId,
    knowledgeId,
    level: 0,
    dueAt: null,
    lastSeenAt: null,
    learnedAt: null,
    correctCount: 0,
    wrongCount: 0,
    streak: 0,
  };
}

function normalizeIntervals(intervalsDays) {
  if (!Array.isArray(intervalsDays) || intervalsDays.length === 0) {
    throw new TypeError('复习间隔必须是非空数组');
  }
  const values = intervalsDays.map(Number);
  if (values.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new RangeError('复习间隔必须都是正数（单位：天）');
  }
  return values;
}

/**
 * 记录一次作答。
 *
 * 新词答对: level 0 -> 1，写入 learnedAt，dueAt = 本地今天 00:00 起的第 intervals[0] 个自然日。
 * 复习答对: level = min(maxLevel, level + 1)，dueAt = 本地今天 00:00 起的第 intervals[新level - 1] 个自然日。
 * 答错: 已学过的词降一级（最低 level 1），新词保持 level 0；dueAt = now + 10 分钟。
 *       正确率、连续答对等只用于排优先级，不用于排名或惩罚展示。
 *
 * @param {object|null|undefined} record
 * @param {boolean} correct
 * @param {object} ctx
 * @returns {object} 全新记录，不修改入参
 */
export function gradeAnswer(record, correct, ctx = {}) {
  if (typeof correct !== 'boolean') throw new TypeError('correct 必须是 boolean');
  const now = toMillis(ctx.now ?? Date.now());
  const intervals = normalizeIntervals(ctx.intervalsDays ?? DEFAULT_INTERVALS);
  const maxLevel = Math.max(1, Math.floor(Number(ctx.maxLevel ?? intervals.length)));
  const wrongDelayMinutes = Math.max(0, Number(ctx.wrongDelayMinutes ?? DEFAULT_WRONG_DELAY_MINUTES));
  const timeZone = ctx.timeZone ?? DEFAULT_TIME_ZONE;
  const base =
    record && typeof record === 'object'
      ? { ...record }
      : createRecord(ctx.studentId ?? '', ctx.knowledgeId ?? '');
  const nowIso = new Date(now).toISOString();
  const before = Math.max(0, Math.min(maxLevel, Math.floor(Number(base.level) || 0)));

  base.studentId = base.studentId ?? ctx.studentId ?? '';
  base.knowledgeId = base.knowledgeId ?? ctx.knowledgeId ?? '';
  base.correctCount = Number(base.correctCount) || 0;
  base.wrongCount = Number(base.wrongCount) || 0;
  base.streak = Number(base.streak) || 0;
  base.learnedAt = base.learnedAt ?? null;
  base.lastSeenAt = nowIso;

  if (correct) {
    const nextLevel = before === 0 ? 1 : Math.min(maxLevel, before + 1);
    base.level = nextLevel;
    base.dueAt = dueAtAfterLocalDays(
      now,
      intervals[Math.min(nextLevel - 1, intervals.length - 1)],
      timeZone,
    );
    if (!base.learnedAt) base.learnedAt = nowIso;
    base.correctCount += 1;
    base.streak += 1;
  } else {
    base.level = before === 0 ? 0 : Math.max(1, before - 1);
    base.dueAt = addMinutes(now, wrongDelayMinutes);
    base.wrongCount += 1;
    base.streak = 0;
  }
  return base;
}

export function isLearned(record) {
  return Boolean(record && Number(record.level) >= 1);
}

export function isDue(record, now = Date.now()) {
  return (
    isLearned(record) &&
    record.dueAt !== null &&
    record.dueAt !== undefined &&
    Date.parse(record.dueAt) <= toMillis(now)
  );
}

function dueTime(record) {
  const ms = Date.parse(record.dueAt ?? '');
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

function compareDue(a, b, now) {
  const overdueA = now - dueTime(a);
  const overdueB = now - dueTime(b);
  if (overdueA !== overdueB) return overdueB - overdueA;
  if ((b.wrongCount ?? 0) !== (a.wrongCount ?? 0)) return (b.wrongCount ?? 0) - (a.wrongCount ?? 0);
  if ((a.level ?? 0) !== (b.level ?? 0)) return (a.level ?? 0) - (b.level ?? 0);
  return String(a.knowledgeId).localeCompare(String(b.knowledgeId));
}

function compareWeak(a, b) {
  const score = (r) =>
    (Number(r.wrongCount) || 0) * 4 +
    Math.max(0, 3 - (Number(r.level) || 0)) * 2 +
    (Number(r.streak) === 0 ? 1 : 0);
  const diff = score(b) - score(a);
  if (diff !== 0) return diff;
  const lastA = Date.parse(a.lastSeenAt ?? '') || 0;
  const lastB = Date.parse(b.lastSeenAt ?? '') || 0;
  if (lastA !== lastB) return lastA - lastB;
  return String(a.knowledgeId).localeCompare(String(b.knowledgeId));
}

function compareNew(a, b) {
  const diffA = Number(a.difficulty) || 3;
  const diffB = Number(b.difficulty) || 3;
  if (diffA !== diffB) return diffA - diffB;
  // 同难度下老师刚添加的词优先，方便“今天新加的词今天就能排到”。
  const createdA = Date.parse(a.createdAt ?? '') || 0;
  const createdB = Date.parse(b.createdAt ?? '') || 0;
  if (createdA !== createdB) return createdB - createdA;
  return String(a.id).localeCompare(String(b.id));
}

/**
 * 新词先按难度、再按老师添加时间排序，同时尽量让汉字/英文交替。
 * 这样刚添加的简单词能排进今天，孩子也不会连续看到同一种语言。
 */
export function selectNewBalanced(sortedCandidates, limit) {
  const max = Math.max(0, Math.floor(Number(limit) || 0));
  if (max === 0) return [];
  const lanes = {
    hanzi: sortedCandidates.filter((item) => item.type !== 'english'),
    english: sortedCandidates.filter((item) => item.type === 'english'),
  };
  const chosen = [];
  let last = null;
  while (chosen.length < max) {
    const available = ['hanzi', 'english'].filter((language) => lanes[language].length > 0);
    if (available.length === 0) break;
    let language;
    if (last && available.includes(last) && available.length > 1) {
      language = available.find((name) => name !== last);
    } else if (!last && available.length > 1) {
      language = compareNew(lanes.hanzi[0], lanes.english[0]) <= 0 ? 'hanzi' : 'english';
    } else {
      language = available[0];
    }
    chosen.push(lanes[language].shift());
    last = language;
  }
  return chosen;
}

export function shuffle(items, rng = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const QUESTION_TYPES = Object.freeze({
  hanzi: ['listen', 'speak'],
  english: ['listen', 'speak'],
});

export function questionTypesFor(language) {
  return QUESTION_TYPES[language] ?? QUESTION_TYPES.hanzi;
}

/**
 * 先洗牌，再用带回溯的约束搜索避开相邻相同的题型与语言。
 * 优先同时满足“题型不同 + 语言不同”；做不到时退到“题型不同”；仍做不到才允许相邻相同。
 * 新/复习模式作为软偏好，不影响可行性。这样比单次贪心稳定，不会走进死路。
 */
export function arrangeMixed(items, rng = Math.random) {
  if (items.length <= 1) return [...items];

  const countsBy = (remaining, attribute) => {
    const counts = {};
    for (const item of remaining) counts[item[attribute]] = (counts[item[attribute]] ?? 0) + 1;
    return counts;
  };

  // 判断“在 prev 之后继续排剩余项，能否避免相邻相同”的必要条件。
  const feasibleFor = (remaining, prev, attribute) => {
    if (!prev || remaining.length === 0) return true;
    const counts = countsBy(remaining, attribute);
    const total = remaining.length;
    for (const [value, count] of Object.entries(counts)) {
      const mustBeginWithOther = value === String(prev[attribute]);
      // 与 prev 相同的值不能再放开头，所以它的数量不能超过其它值之和；
      // 其它值可以放开头，最多比其他值之和多 1。
      if (mustBeginWithOther ? count > total - count : count > total - count + 1) return false;
    }
    return true;
  };

  function search(requireLanguage) {
    let nodes = 0;
    const nodeBudget = Math.max(20000, items.length * items.length * 200);
    const walk = (remaining, out, strict) => {
      if (remaining.length === 0) return true;
      if (++nodes > nodeBudget) return false;
      let bestScore = -Infinity;
      let candidates = [];
      const prev = out[out.length - 1];
      for (let i = 0; i < remaining.length; i += 1) {
        const candidate = remaining[i];
        if (prev && candidate.questionType === prev.questionType) continue;
        if (strict && prev && candidate.language === prev.language) continue;
        const nextRemaining = remaining.slice(0, i).concat(remaining.slice(i + 1));
        const newPrev = candidate;
        if (!feasibleFor(nextRemaining, newPrev, 'questionType')) continue;
        if (strict && !feasibleFor(nextRemaining, newPrev, 'language')) continue;
        // 先排剩下数量最多的题型/语言（最难插空的先安排），软偏好错开新/复习。
        const typeCount = remaining.filter((entry) => entry.questionType === candidate.questionType).length;
        const languageCount = remaining.filter((entry) => entry.language === candidate.language).length;
        const score =
          typeCount * 3 +
          languageCount * 2 +
          (prev && prev.mode !== candidate.mode ? 4 : 0);
        if (score > bestScore) {
          bestScore = score;
          candidates = [i];
        } else if (score === bestScore) {
          candidates.push(i);
        }
      }
      for (const i of candidates) {
        const candidate = remaining[i];
        out.push(candidate);
        const next = remaining.slice(0, i).concat(remaining.slice(i + 1));
        if (walk(next, out, strict)) return true;
        out.pop();
      }
      return false;
    };
    const remaining = shuffle(items, rng);
    const out = [];
    return walk(remaining, out, requireLanguage) ? out : null;
  }

  return search(true) ?? search(false) ?? shuffle(items, rng);
}

/**
 * 同一个组卷入口：首页概要、进入游戏、后台预览都调用它。
 *
 * @param {string} studentId
 * @param {object} ctx
 * @param {object[]} ctx.knowledge
 * @param {object[]} ctx.progress
 * @param {object} ctx.settings {dailyNew, reviewLimit, intervalsDays, maxLevel, wrongDelayMinutes, timeZone}
 * @param {Date|number|string} [ctx.now]
 * @param {() => number} [ctx.rng]
 */
export function buildSession(studentId, ctx = {}) {
  const knowledge = Array.isArray(ctx.knowledge) ? ctx.knowledge : [];
  const progress = Array.isArray(ctx.progress) ? ctx.progress : [];
  const settings = ctx.settings ?? {};
  const nowMs = toMillis(ctx.now ?? Date.now());
  const timeZone = settings.timeZone ?? DEFAULT_TIME_ZONE;
  const rng = typeof ctx.rng === 'function' ? ctx.rng : Math.random;
  const intervals = normalizeIntervals(settings.intervalsDays ?? DEFAULT_INTERVALS);
  const maxLevel = Math.max(1, Math.floor(Number(settings.maxLevel ?? intervals.length)));
  const dailyNew = Math.max(0, Math.floor(Number(settings.dailyNew ?? DEFAULT_DAILY_NEW)));
  const reviewLimit = Math.max(0, Math.floor(Number(settings.reviewLimit ?? DEFAULT_REVIEW_LIMIT)));
  const today = dayKey(nowMs, timeZone);

  const knowledgeById = new Map(knowledge.map((item) => [item.id, item]));
  const mine = progress.filter(
    (record) => record.studentId === studentId && knowledgeById.has(record.knowledgeId),
  );
  const byKnowledge = new Map(mine.map((record) => [record.knowledgeId, record]));
  const learned = mine.filter((record) => Number(record.level) >= 1);

  // ① 到期复习：逾期越久越先；逾期相同看累计错误次数，再看低等级与 id 保证稳定。
  const dueAll = learned.filter((record) => isDue(record, nowMs)).sort((a, b) => compareDue(a, b, nowMs));
  const dueSelected = dueAll.slice(0, reviewLimit);
  const allDueIds = new Set(dueAll.map((record) => record.knowledgeId));
  const selectedIds = new Set(dueSelected.map((record) => record.knowledgeId));

  // ③ 余量补弱项：只有复习上限没填满时，才用未到期的已学词补；不挤掉到期词。
  const weakSelected = [];
  if (dueSelected.length < reviewLimit) {
    const weakPool = learned
      .filter((record) => !allDueIds.has(record.knowledgeId))
      .sort(compareWeak);
    for (const record of weakPool) {
      if (dueSelected.length + weakSelected.length >= reviewLimit) break;
      weakSelected.push(record);
      selectedIds.add(record.knowledgeId);
    }
  }

  // ② 新学：每日新词数扣除“今天已经学会”的数量，重复进入不会再次灌满。
  const learnedToday = learned.filter(
    (record) => record.learnedAt && dayKey(record.learnedAt, timeZone) === today,
  ).length;
  const newQuota = Math.max(0, dailyNew - learnedToday);
  const newCandidates = knowledge
    .filter((item) => {
      const record = byKnowledge.get(item.id);
      return !record || Number(record.level) === 0;
    })
    .sort(compareNew);
  const newSelected = selectNewBalanced(newCandidates, newQuota);

  const raw = [];
  const makeItem = (recordOrKnowledge, mode, reason, language) => {
    const knowledgeId = mode === 'new' ? recordOrKnowledge.id : recordOrKnowledge.knowledgeId;
    const k = knowledgeById.get(knowledgeId);
    const languageName = k?.type === 'english' ? 'english' : 'hanzi';
    // 只保留 listen（听音找字/词）与 speak（看词读音）两类；每个 item 独立随机。
    // arrangeMixed 仍会用 rng 重排，所以同 seed 可复现，不同 seed 会变。
    const questionType = rng() < 0.5 ? 'listen' : 'speak';
    raw.push({
      knowledgeId,
      mode,
      reason,
      language: languageName,
      questionType,
    });
  };
  for (const record of dueSelected) makeItem(record, 'review', 'due');
  for (const record of weakSelected) makeItem(record, 'review', 'weak');
  for (const item of newSelected) makeItem(item, 'new', 'new');

  const items = arrangeMixed(raw, rng);
  const reviewCount = dueSelected.length + weakSelected.length;

  return {
    studentId,
    generatedAt: new Date(nowMs).toISOString(),
    dayKey: today,
    timeZone,
    items,
    counts: {
      total: items.length,
      new: newSelected.length,
      review: reviewCount,
      due: dueSelected.length,
      weak: weakSelected.length,
      dueAvailable: dueAll.length,
      newAvailable: newQuota,
      learnedToday,
      dailyNew,
      reviewLimit,
    },
    policy: { intervalsDays: intervals, maxLevel, wrongDelayMinutes: settings.wrongDelayMinutes ?? DEFAULT_WRONG_DELAY_MINUTES },
  };
}

/** 给 test 与后台调试用：按复习间隔累计出每个等级“答对后第几天再复习”。 */
export function cumulativeReviewDays(intervalsDays = DEFAULT_INTERVALS) {
  let total = 0;
  return normalizeIntervals(intervalsDays).map((days, index) => {
    total += days;
    return { level: index + 1, intervalDays: days, cumulativeDays: total };
  });
}
