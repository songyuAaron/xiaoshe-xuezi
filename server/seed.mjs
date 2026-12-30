import { DEFAULT_INTERVALS, dueAtAfterLocalDays } from '../shared/scheduler.mjs';
import { SNAKE_LEVEL_PLAN_REVISION, computeStageIndex, defaultRewardSettings, normalizeRewards } from '../shared/growth.ts';
import { XINHUA_CURATED_MEANINGS } from './xinhua.mjs';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export const HANZI_DATASET_REVISION = 'hanzi-dou-2026-12-22';
export const HANZI_EXPANSION_REVISION = 'hanzi-add-nine-2026-12-25';
export const HANZI_EXPANSION_WORDS = ['六', '七', '牛', '四', '五', '八', '果', '山', '大'];
export const DUE_DAY_REVISION = 'local-day-start-2026-12-22';

/** 用户指定词表：30 个汉字（原 21 + 2026-12-25 新增 9：六 七 牛 四 五 八 果 山 大）+ 21 个英文词（全部保留）。 */
export function knowledgeSeeds() {
  const rows = [
    ['豆', 'dòu', '豆子，小小的、圆圆的', '小豆子圆圆的，真可爱。', '🫘', '食物', 1],
    ['小', 'xiǎo', '小的；不大', '小蚂蚁搬着一粒米。', '🐜', '大小', 1],
    ['点', 'diǎn', '轻轻碰一下；也指小小的点', '我用手指点了点小鼓，咚咚响。', '👉', '动作', 1],
    ['勺', 'sháo', '舀汤、舀饭用的小勺子', '用勺子喝汤，真香呀。', '🥄', '食物', 1],
    ['工', 'gōng', '做工；工作', '工人叔叔在盖房子。', '🔧', '生活', 1],
    ['厂', 'chǎng', '工厂，做工的地方', '爸爸带我去看大大的工厂。', '🏭', '生活', 2],
    ['问', 'wèn', '向别人请教；问问题', '我要问老师一个问题。', '❓', '学习', 1],
    ['高', 'gāo', '从下到上距离长；很高', '长颈鹿的脖子高高的。', '🦒', '大小', 1],
    ['气', 'qì', '空气；气体', '气球里装满了气，鼓鼓的。', '💨', '自然', 1],
    ['面', 'miàn', '面条；也指脸', '我早上吃了一碗热面条。', '🍜', '食物', 1],
    ['刀', 'dāo', '切东西用的小刀', '妈妈用刀把水果切开。', '🔪', '生活', 1],
    ['分', 'fēn', '把一样东西分开；分给', '我把苹果分给好朋友。', '🍎', '动作', 1],
    ['开', 'kāi', '打开；开始', '请把门打开，让风吹进来。', '🔓', '动作', 1],
    ['出', 'chū', '从里面到外面；出去', '小朋友走出教室，去操场玩。', '🚶', '动作', 1],
    ['长', 'cháng', '长度大；很长。多音字：长大读 zhǎng dà', '小蛇的身体长长的。', '📏', '大小', 2],
    ['多', 'duō', '数量大；很多', '天上的星星真多呀。', '🌟', '数量', 1],
    ['少', 'shǎo', '数量不多；很少', '碗里的汤很少了。', '🤏', '数量', 1],
    ['半', 'bàn', '一半；二分之一', '我把西瓜切成两半。', '🍉', '数量', 1],
    ['关', 'guān', '把门、灯等合上；关掉', '离开房间要记得关灯。', '🔒', '动作', 1],
    ['入', 'rù', '进入；进去', '我们从入口走进公园。', '🚪', '动作', 2],
    ['弓', 'gōng', '能射箭的弓', '小弓箭手拉开了弓。', '🏹', '生活', 2],
    ['六', 'liù', '数目字，五加一', '我有六本图画书。', '6️⃣', '数字', 1],
    ['七', 'qī', '数目字，六加一', '一星期有七天。', '7️⃣', '数字', 1],
    ['牛', 'niú', '一种力气很大的家畜，会耕地，也能产牛奶', '老牛在田里慢慢地走。', '🐮', '动物', 1],
    ['四', 'sì', '数目字，三加一', '小桌子有四条腿。', '4️⃣', '数字', 1],
    ['五', 'wǔ', '数目字，四加一', '我的右手有五根手指。', '5️⃣', '数字', 1],
    ['八', 'bā', '数目字，七加一', '小蜘蛛有八条腿。', '8️⃣', '数字', 1],
    ['果', 'guǒ', '果实；植物结出的果子', '树上结满了红红的果子。', '🍎', '食物', 1],
    ['山', 'shān', '地面上高高隆起的部分', '远处有一座高高的山。', '⛰️', '自然', 1],
    ['大', 'dà', '跟“小”相对，指面积、范围、数量等比较大', '大象的耳朵大大的。', '🐘', '大小', 1],
  ];
  return rows.map(([word, phonetic, meaning, example, emoji, category, difficulty], index) => ({
    id: `h${String(index + 1).padStart(2, '0')}`,
    type: 'hanzi',
    word,
    phonetic,
    meaning: XINHUA_CURATED_MEANINGS[word] ?? meaning,
    example,
    emoji,
    category,
    difficulty,
  }));
}

function englishSeeds() {
  const rows = [
    ['apple', '/ˈæpəl/', '苹果', 'I eat a red apple.', '🍎', '食物', 1],
    ['banana', '/bəˈnɑːnə/', '香蕉', 'A banana is yellow.', '🍌', '食物', 1],
    ['cat', '/kæt/', '小猫', 'The cat says meow.', '🐱', '动物', 1],
    ['dog', '/dɔːɡ/', '小狗', 'My dog can run.', '🐶', '动物', 1],
    ['egg', '/eɡ/', '鸡蛋', 'I have an egg for breakfast.', '🥚', '食物', 1],
    ['fish', '/fɪʃ/', '鱼', 'Fish can swim.', '🐟', '动物', 2],
    ['girl', '/ɡɜːrl/', '女孩', 'The girl is happy.', '👧', '人物', 2],
    ['boy', '/bɔɪ/', '男孩', 'The boy can run fast.', '👦', '人物', 2],
    ['milk', '/mɪlk/', '牛奶', 'I drink milk every morning.', '🥛', '食物', 1],
    ['red', '/red/', '红色', 'The apple is red.', '🔴', '颜色', 1],
    ['blue', '/bluː/', '蓝色', 'The sky is blue.', '🔵', '颜色', 1],
    ['sun', '/sʌn/', '太阳', 'The sun is bright.', '☀️', '自然', 1],
    ['moon', '/muːn/', '月亮', 'The moon is up.', '🌙', '自然', 1],
    ['star', '/stɑːr/', '星星', 'I see a little star.', '⭐', '自然', 1],
    ['tree', '/triː/', '大树', 'The tree is tall and green.', '🌳', '自然', 2],
    ['book', '/bʊk/', '书', 'I read a book at night.', '📚', '学习', 1],
    ['hand', '/hænd/', '手', 'Wave your hand.', '✋', '身体', 2],
    ['happy', '/ˈhæpi/', '开心的', 'I am happy today.', '😊', '情绪', 2],
    ['water', '/ˈwɔːtər/', '水', 'Drink some water.', '💧', '自然', 2],
    ['bird', '/bɜːrd/', '小鸟', 'The bird can fly.', '🐦', '动物', 2],
    ['dance', '/dæns/', '跳舞', "Let's dance together!", '💃', '动作', 2],
  ];
  return rows.map(([word, phonetic, meaning, example, emoji, category, difficulty], index) => ({
    id: `e${String(index + 1).padStart(2, '0')}`,
    type: 'english',
    word,
    phonetic,
    meaning,
    example,
    emoji,
    category,
    difficulty,
  }));
}

function progressSeed(studentId, knowledgeId, level, now, patch = {}) {
  const learnedAt = new Date(now - (9 + level) * DAY).toISOString();
  const lastSeenAt = new Date(now - 2 * DAY).toISOString();
  const interval = DEFAULT_INTERVALS[Math.min(level - 1, DEFAULT_INTERVALS.length - 1)];
  const correctCount = 2 + level + (patch.correctCount ?? 0);
  return {
    studentId,
    knowledgeId,
    level,
    dueAt: dueAtAfterLocalDays(lastSeenAt, interval),
    lastSeenAt,
    learnedAt,
    correctCount,
    wrongCount: patch.wrongCount ?? 0,
    streak: patch.streak ?? Math.min(level, 2),
  };
}

export function createSeed(nowInput = Date.now()) {
  const now = typeof nowInput === 'number' ? nowInput : Date.parse(nowInput);
  const baseCreated = now - 32 * DAY;
  const knowledge = [...knowledgeSeeds(), ...englishSeeds()].map((item, index) => ({
    ...item,
    createdAt: new Date(baseCreated + index * 37 * MINUTE).toISOString(),
    updatedAt: new Date(baseCreated + index * 37 * MINUTE).toISOString(),
  }));

  const students = [
    {
      id: 's_doudou',
      name: '豆豆',
      avatar: '🐣',
      color: '#ffd98a',
      tagline: '第一次来，和小蛇见个面吧',
      settings: { dailyNew: 3, reviewLimit: 4 },
      createdAt: new Date(now - 2 * DAY).toISOString(),
    },
    {
      id: 's_tangtang',
      name: '糖糖',
      avatar: '🍬',
      color: '#ffc4d2',
      tagline: '已经认识几个新朋友啦',
      settings: { dailyNew: 3, reviewLimit: 4 },
      createdAt: new Date(now - 9 * DAY).toISOString(),
    },
    {
      id: 's_xiaoman',
      name: '小满',
      avatar: '🌱',
      color: '#bfe7c8',
      tagline: '坚持复习的小能手',
      settings: { dailyNew: 3, reviewLimit: 4 },
      createdAt: new Date(now - 18 * DAY).toISOString(),
    },
  ];

  const progress = [
    // 英文进度保留；旧中文进度已随中文词库更换清理，21 个新汉字全部作为新学候选。
    // 糖糖：2 个自然日到期 + 2 个补弱老朋友；今日新学额度未用。
    progressSeed('s_tangtang', 'e01', 3, now, { wrongCount: 1, streak: 0 }),
    progressSeed('s_tangtang', 'e04', 4, now, { wrongCount: 2, streak: 0 }),
    progressSeed('s_tangtang', 'e02', 2, now, { wrongCount: 0, streak: 2 }),
    progressSeed('s_tangtang', 'e03', 1, now, { wrongCount: 0, streak: 1 }),

    // 小满：等级 1–6 都有；英文 3 个自然日到期、复习上限 4。
    progressSeed('s_xiaoman', 'e06', 3, now, { wrongCount: 2, streak: 0 }),
    progressSeed('s_xiaoman', 'e07', 2, now, { wrongCount: 1, streak: 0 }),
    progressSeed('s_xiaoman', 'e10', 1, now, { wrongCount: 0, streak: 1 }),
    progressSeed('s_xiaoman', 'e12', 5, now, { wrongCount: 1, streak: 0 }),
    progressSeed('s_xiaoman', 'e11', 4, now, { wrongCount: 0, streak: 2 }),
    progressSeed('s_xiaoman', 'e14', 3, now, { wrongCount: 0, streak: 3 }),
    progressSeed('s_xiaoman', 'e21', 2, now, { wrongCount: 0, streak: 1 }),
  ];

  const byId = new Map(knowledge.map((item) => [item.id, item]));
  const records = [];
  let recordIndex = 0;
  const addRecord = (studentId, knowledgeId, correct, msAgo, mode, questionType) => {
    const item = byId.get(knowledgeId);
    records.push({
      id: `r_seed_${String(++recordIndex).padStart(3, '0')}`,
      studentId,
      knowledgeId,
      word: item.word,
      type: item.type,
      correct,
      answeredAt: new Date(now - msAgo).toISOString(),
      mode,
      questionType,
    });
  };
  const typeFor = (item, index) =>
    item.type === 'english'
      ? ['meaning', 'emoji', 'listen'][index % 3]
      : ['pinyin', 'meaning'][index % 2];
  progress.forEach((record, index) => {
    const item = byId.get(record.knowledgeId);
    addRecord(record.studentId, record.knowledgeId, true, (2 + index) * 5 * HOUR, 'new', typeFor(item, index));
    if (record.wrongCount > 0) {
      addRecord(
        record.studentId,
        record.knowledgeId,
        false,
        (2 + index) * 5 * HOUR + 17 * MINUTE,
        'review',
        typeFor(item, index + 1),
      );
    }
  });
  records.sort((a, b) => Date.parse(b.answeredAt) - Date.parse(a.answeredAt));

  const rewardSettings = defaultRewardSettings();
  // 换词表前 seed 中糖糖/小满分别认识 6 / 12 个知识果；删掉中文后不把星星和阶段“回退”。
  const preservedSeedAchievements = { s_tangtang: 6, s_xiaoman: 12 };
  for (const student of students) {
    student.avatarImage = null;
    const masteredIds = progress
      .filter((entry) => entry.studentId === student.id && Number(entry.level) >= 1)
      .map((entry) => entry.knowledgeId);
    student.rewards = normalizeRewards(undefined, {
      masteredIds,
      thresholds: rewardSettings.growthThresholds,
      snakeLevels: rewardSettings.snakeLevels,
      now,
      timeZone: 'Asia/Shanghai',
    });
    const preserved = preservedSeedAchievements[student.id] ?? 0;
    if (preserved > 0) {
      student.rewards.highestStageIndex = Math.max(
        student.rewards.highestStageIndex,
        computeStageIndex(preserved, rewardSettings.growthThresholds),
      );
      student.rewards.stars = Math.max(student.rewards.stars, preserved);
      student.rewards.totalStarsEarned = Math.max(student.rewards.totalStarsEarned, preserved);
    }
  }

  return {
    version: 1,
    knowledgeRevision: HANZI_DATASET_REVISION,
    hanziExpansionRevision: HANZI_EXPANSION_REVISION,
    snakeLevelPlanRevision: SNAKE_LEVEL_PLAN_REVISION,
    dueDayRevision: DUE_DAY_REVISION,
    seededAt: new Date(now).toISOString(),
    settings: {
      intervalsDays: [...DEFAULT_INTERVALS],
      timeZone: 'Asia/Shanghai',
      wrongDelayMinutes: 10,
      rewards: rewardSettings,
    },
    students,
    knowledge,
    progress,
    records,
  };
}
