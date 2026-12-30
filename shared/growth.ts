/**
 * 小蛇学字 · 成长 / 星星 / 装扮 / 贴纸 / 每日足迹（v2 纯模块）
 *
 * 这里不读文件、不取随机数、不依赖浏览器；所有奖励都有确定规则。
 * 成长阶段的“已掌握”= 该学生 progress 中 level >= 1 的知识点（第一次答对就永久算数）。
 */

export type CostumeSlot = 'hat' | 'face' | 'neck' | 'back' | 'color';

export interface SnakePalette {
  light: string;
  body: string;
  dark: string;
  outline: string;
  belly: string;
  accent: string;
}


/** v4.1 草莓等级：从 8 级扩到 14 级；第 8 级起明显拉长间隔，后半程是 2026-12-25 新增装饰。 */
export const DEFAULT_SNAKE_LEVELS = [0, 8, 20, 36, 56, 80, 110, 200, 320, 480, 700, 1000, 1400, 1900];
/** 旧版 8 级默认阈值：只用于升级已有 DB 时识别“从未改过的旧阈值”。 */
export const LEGACY_SNAKE_LEVELS_V3 = [0, 8, 20, 36, 56, 80, 110, 150];
export const SNAKE_LEVEL_PLAN_REVISION = 'snake-14-levels-2026-12-25';

export type SnakePattern = 'dots' | 'stripes' | 'hearts' | 'scales' | 'stars' | 'clouds' | 'leaves' | 'rainbow' | 'sunburst' | 'bubbles' | 'confetti' | 'crystals' | 'aurora' | 'glitter';
export type SnakeAppearanceSlot = 'color' | 'head' | 'body' | 'tail';

export interface SnakeColorDef {
  id: string;
  name: string;
  emoji: string;
  unlockLevel: number;
  description: string;
  pattern: SnakePattern;
  highlight: string;
  glow: string;
  palette: SnakePalette;
}

export interface SnakeAccessoryDef {
  id: string;
  name: string;
  slot: Exclude<SnakeAppearanceSlot, 'color'>;
  emoji: string;
  unlockLevel: number;
  description: string;
}

export const SNAKE_COLORS: SnakeColorDef[] = [
  { id: 'mint', name: '薄荷青', emoji: '🌿', unlockLevel: 1, pattern: 'dots', highlight: '#fffbd0', glow: '#d4f39a', description: '凉丝丝的薄荷青，像刚洗过的小玉碗。', palette: { light: '#d3f78c', body: '#7fd049', dark: '#3f8f2a', outline: '#24581d', belly: '#f4dea2', accent: '#ffca5f' } },
  { id: 'peach', name: '蜜桃粉', emoji: '🍑', unlockLevel: 2, pattern: 'hearts', highlight: '#fff9f5', glow: '#ffd4c9', description: '像水蜜桃一样软乎乎，腮边带着甜甜的粉色。', palette: { light: '#fff1e8', body: '#ffbfae', dark: '#f49a8c', outline: '#b7655a', belly: '#fff8f2', accent: '#ffd166' } },
  { id: 'sakura', name: '樱花', emoji: '🌸', unlockLevel: 3, pattern: 'scales', highlight: '#ffffff', glow: '#ffd7ea', description: '粉樱鳞片在风里轻轻闪，是春天带来的颜色。', palette: { light: '#fff3f8', body: '#ffb8d5', dark: '#ec8fbb', outline: '#a8587d', belly: '#fff8fc', accent: '#ffe58f' } },
  { id: 'starlight', name: '星空紫', emoji: '🌌', unlockLevel: 4, pattern: 'stars', highlight: '#ffe9a8', glow: '#c9b6ff', description: '披着星星的夜空紫，每片鳞片都藏着一颗小星。', palette: { light: '#efe8ff', body: '#b7a2ff', dark: '#8a72dd', outline: '#554193', belly: '#fbf7ff', accent: '#ffe07a' } },
  { id: 'lemon', name: '柠檬黄', emoji: '🍋', unlockLevel: 5, pattern: 'stripes', highlight: '#ffffff', glow: '#fff3a8', description: '咕噜咕噜的柠檬汽水黄，明亮得让人想笑。', palette: { light: '#fffde0', body: '#ffe57c', dark: '#efcd45', outline: '#9d822f', belly: '#fffef3', accent: '#ff9f6b' } },
  { id: 'cloud', name: '云朵白', emoji: '☁️', unlockLevel: 6, pattern: 'clouds', highlight: '#ffffff', glow: '#d9e8ff', description: '软绵绵的云朵白，身上飘着淡蓝的小云影。', palette: { light: '#ffffff', body: '#eef3ff', dark: '#d1def3', outline: '#73849c', belly: '#ffffff', accent: '#ffc6d5' } },
  { id: 'forest', name: '森林绿', emoji: '🌲', unlockLevel: 7, pattern: 'leaves', highlight: '#e9ffd8', glow: '#b5f0b2', description: '像森林深处的一束光，带着叶子的清香。', palette: { light: '#e4fae0', body: '#81d196', dark: '#55ac72', outline: '#2a6547', belly: '#f0fff1', accent: '#ffd36d' } },
  { id: 'rainbow', name: '彩虹', emoji: '🌈', unlockLevel: 8, pattern: 'rainbow', highlight: '#fff8d9', glow: '#ffc4ec', description: '每一段身体都带一点彩虹，是成长到最远的礼物。', palette: { light: '#fff1cf', body: '#ffb3ca', dark: '#c7a2ff', outline: '#7560ad', belly: '#fff8fb', accent: '#70e0c5' } },
  { id: 'sunrise', name: '晨光橙', emoji: '🌅', unlockLevel: 9, pattern: 'sunburst', highlight: '#fffbe8', glow: '#ffd796', description: '像清晨第一缕阳光，暖洋洋地照在每一片鳞上。', palette: { light: '#fff6db', body: '#ffc078', dark: '#eb8d56', outline: '#9a5b36', belly: '#fffaf0', accent: '#ffd86b' } },
  { id: 'tide', name: '海水蓝', emoji: '🌊', unlockLevel: 10, pattern: 'bubbles', highlight: '#f2ffff', glow: '#9fe9ff', description: '一滴会发光的海水蓝，鳞片里藏着小浪花。', palette: { light: '#e5fbff', body: '#74d2e9', dark: '#3eafd0', outline: '#236f8a', belly: '#f7ffff', accent: '#ffd979' } },
  { id: 'berry', name: '莓果红', emoji: '🍓', unlockLevel: 11, pattern: 'confetti', highlight: '#fff4d0', glow: '#ffb9c9', description: '像甜甜的莓果，身上撒满彩糖纸。', palette: { light: '#ffe9ed', body: '#ff91a9', dark: '#e25a82', outline: '#983454', belly: '#fff7f9', accent: '#ffe37a' } },
  { id: 'crystal', name: '水晶紫', emoji: '💎', unlockLevel: 12, pattern: 'crystals', highlight: '#ffffff', glow: '#cdd8ff', description: '透亮的紫水晶色，每片鳞都像一颗小宝石。', palette: { light: '#eef2ff', body: '#b4c6ff', dark: '#8499e6', outline: '#4e5e9f', belly: '#fbfcff', accent: '#ffc2ea' } },
  { id: 'aurora', name: '极光绿', emoji: '🌠', unlockLevel: 13, pattern: 'aurora', highlight: '#f7fff4', glow: '#a6ffe3', description: '会流动的极光色，像夜空在鳞片上跳舞。', palette: { light: '#e5fff7', body: '#6de5c4', dark: '#3cbcb2', outline: '#206d73', belly: '#f5fffc', accent: '#ffb4e6' } },
  { id: 'royal', name: '星耀金', emoji: '👑', unlockLevel: 14, pattern: 'glitter', highlight: '#ffffff', glow: '#fff0a1', description: '最高一级的星耀金，每个鳞片都闪着小星光。', palette: { light: '#fff8d2', body: '#ffd466', dark: '#e6a83e', outline: '#94651d', belly: '#fffdf2', accent: '#ff9c9c' } },
];

export const SNAKE_HEADWEAR: SnakeAccessoryDef[] = [
  { id: 'flower-crown', name: '花环', slot: 'head', emoji: '🌼', unlockLevel: 1, description: '一朵朵小花围成一顶软软的花环。' },
  { id: 'peach-bow', name: '蝴蝶结', slot: 'head', emoji: '🎀', unlockLevel: 2, description: '蜜桃色的大蝴蝶结，风一吹就轻轻摇。' },
  { id: 'mini-crown', name: '小皇冠', slot: 'head', emoji: '👑', unlockLevel: 3, description: '亮闪闪的小皇冠，中间嵌着一颗草莓红宝石。' },
  { id: 'star-clip', name: '星星发卡', slot: 'head', emoji: '🌟', unlockLevel: 4, description: '别在额头旁的一颗会发光的小星星。' },
  { id: 'aviator-goggles', name: '飞行员护目镜', slot: 'head', emoji: '🥽', unlockLevel: 5, description: '准备和云朵一起飞过天空吧。' },
  { id: 'scholar-cap', name: '博士帽', slot: 'head', emoji: '🎓', unlockLevel: 6, description: '认识了好多知识果的小小博士帽。' },
  { id: 'deer-antlers', name: '小鹿角', slot: 'head', emoji: '🦌', unlockLevel: 7, description: '一对毛茸茸的小鹿角，像森林里的小精灵。' },
  { id: 'headphones', name: '耳机', slot: 'head', emoji: '🎧', unlockLevel: 8, description: '戴上耳机，听一听世界温柔的声音。' },
  { id: 'star-antenna', name: '小天线', slot: 'head', emoji: '📡', unlockLevel: 8, description: '头顶一根摇摇晃晃的小天线，正在接收快乐信号。' },
  { id: 'adventure-hat', name: '探险遮阳帽', slot: 'head', emoji: '👒', unlockLevel: 9, description: '帽檐大大的遮阳帽，戴着它去发现新知识。' },
  { id: 'shell-clip', name: '贝壳发卡', slot: 'head', emoji: '🐚', unlockLevel: 10, description: '一片会反光的小贝壳，别在脑袋旁边。' },
  { id: 'party-hat', name: '彩带派对帽', slot: 'head', emoji: '🥳', unlockLevel: 11, description: '尖尖的小派对帽，顶上还有一颗绒球。' },
  { id: 'crystal-halo', name: '水晶光环', slot: 'head', emoji: '💫', unlockLevel: 12, description: '一圈亮晶晶的光环，轻轻飘在头顶。' },
  { id: 'moon-clip', name: '月牙发饰', slot: 'head', emoji: '🌙', unlockLevel: 13, description: '一弯会发光的月牙，挂在小蛇的额边。' },
  { id: 'star-crown', name: '星耀王冠', slot: 'head', emoji: '👑', unlockLevel: 14, description: '最高级的星耀王冠，镶着六颗小星星。' },
];

export const SNAKE_BODYWEAR: SnakeAccessoryDef[] = [
  { id: 'mint-scarf', name: '围巾', slot: 'body', emoji: '🧣', unlockLevel: 1, description: '薄荷色的小围巾，尾巴尖都暖乎乎的。' },
  { id: 'little-harness', name: '小背带', slot: 'body', emoji: '🎒', unlockLevel: 2, description: '两条软软的小背带，出门探险不怕丢。' },
  { id: 'star-spots', name: '星星斑点', slot: 'body', emoji: '✨', unlockLevel: 3, description: '身上长出温柔的星光斑点。' },
  { id: 'moon-cape', name: '小披风', slot: 'body', emoji: '🌙', unlockLevel: 4, description: '会在身后轻轻飘起的小披风。' },
  { id: 'fairy-wings', name: '小翅膀', slot: 'body', emoji: '🦋', unlockLevel: 5, description: '一对半透明的小翅膀，闪着蝴蝶的光。' },
  { id: 'cloud-saddle', name: '小鞍', slot: 'body', emoji: '☁️', unlockLevel: 6, description: '一朵软绵绵的云做的小鞍。' },
  { id: 'berry-backpack', name: '小书包', slot: 'body', emoji: '🎒', unlockLevel: 7, description: '装满知识果的小书包，沉甸甸甜丝丝。' },
  { id: 'rainbow-vest', name: '小背心', slot: 'body', emoji: '🌈', unlockLevel: 8, description: '彩虹色的小背心，每一格都是新学会的本领。' },
  { id: 'sun-cape', name: '晨光披风', slot: 'body', emoji: '🧡', unlockLevel: 9, description: '被晨光染暖的小披风，走起路来轻轻飘。' },
  { id: 'bubble-backpack', name: '泡泡背包', slot: 'body', emoji: '🫧', unlockLevel: 10, description: '装着一串小泡泡的透明背包，走一步亮一下。' },
  { id: 'festival-sash', name: '彩糖披肩', slot: 'body', emoji: '🎉', unlockLevel: 11, description: '甜甜的彩糖披肩，围在脖子上像一串小灯。' },
  { id: 'crystal-plates', name: '水晶鳞甲', slot: 'body', emoji: '💎', unlockLevel: 12, description: '亮晶晶的水晶鳞甲，每一片都会折出彩虹光。' },
  { id: 'aurora-wings', name: '极光翅膀', slot: 'body', emoji: '🦋', unlockLevel: 13, description: '一对会流动的极光翅膀，轻轻一扇就是一片星光。' },
  { id: 'star-medal', name: '星耀勋章', slot: 'body', emoji: '🏅', unlockLevel: 14, description: '挂在胸前最亮的星耀勋章，是坚持学习的证明。' },
];

export const SNAKE_TAILWEAR: SnakeAccessoryDef[] = [
  { id: 'petal-tail', name: '花瓣尾', slot: 'tail', emoji: '🌸', unlockLevel: 1, description: '尾巴上开出一朵软软的小花瓣。' },
  { id: 'bell-tail', name: '尾巴铃铛', slot: 'tail', emoji: '🔔', unlockLevel: 2, description: '轻轻一摇就叮铃铃响的小铃铛。' },
  { id: 'star-tail', name: '星星尾', slot: 'tail', emoji: '⭐', unlockLevel: 3, description: '尾巴弯成一颗亮亮的小星星。' },
  { id: 'rainbow-tail', name: '彩虹尾', slot: 'tail', emoji: '🌈', unlockLevel: 4, description: '拖着一条小小的彩虹尾巴。' },
  { id: 'cloud-tail', name: '云朵尾', slot: 'tail', emoji: '☁️', unlockLevel: 5, description: '尾巴尖是一朵软乎乎的小云。' },
  { id: 'leaf-tail', name: '星星叶尾', slot: 'tail', emoji: '🍃', unlockLevel: 6, description: '叶脉上缀着金色星星的小叶子。' },
  { id: 'candy-tail', name: '糖果尾', slot: 'tail', emoji: '🍬', unlockLevel: 7, description: '走一步就晃一下的糖果小尾巴。' },
  { id: 'galaxy-tail', name: '银河尾', slot: 'tail', emoji: '🌠', unlockLevel: 8, description: '整条银河都在你的尾巴尖上。' },
  { id: 'sunrise-tail', name: '晨光尾', slot: 'tail', emoji: '🌞', unlockLevel: 9, description: '尾巴尖托着一个小太阳，暖烘烘亮晶晶。' },
  { id: 'wave-tail', name: '浪花尾', slot: 'tail', emoji: '🌊', unlockLevel: 10, description: '一条翻着白浪花的小尾巴，摇一摇就有海的声音。' },
  { id: 'confetti-tail', name: '彩糖尾', slot: 'tail', emoji: '🎊', unlockLevel: 11, description: '尾巴尖撒出一把彩糖纸，走到哪里都像在过节。' },
  { id: 'crystal-tail', name: '水晶尾', slot: 'tail', emoji: '💎', unlockLevel: 12, description: '一簇剔透的水晶尾巴，会折射出七种颜色的光。' },
  { id: 'comet-tail', name: '极光彗星尾', slot: 'tail', emoji: '☄️', unlockLevel: 13, description: '拖着一条极光彗星尾巴，飞过夜空留下亮亮的线。' },
  { id: 'starburst-tail', name: '星耀尾', slot: 'tail', emoji: '✨', unlockLevel: 14, description: '最高级的星耀尾，尾尖爆出一朵闪亮的星芒。' },
];

export const SNAKE_WARDROBE_SLOTS: SnakeAppearanceSlot[] = ['color', 'head', 'body', 'tail'];
export const SNAKE_WARDROBE_SLOT_LABEL: Record<SnakeAppearanceSlot, string> = { color: '颜色', head: '头饰', body: '身体', tail: '尾巴' };

export interface SnakeLevelView {
  level: number;
  index: number;
  current: number;
  nextThreshold: number | null;
  remaining: number;
  progressPercent: number;
  maxed: boolean;
}

export function getSnakeLevelView(
  strawberries: number,
  thresholds: number[] = DEFAULT_SNAKE_LEVELS,
): SnakeLevelView {
  const safe = Math.max(0, Math.floor(Number(strawberries) || 0));
  let index = 0;
  for (let i = 0; i < thresholds.length; i += 1) if (safe >= thresholds[i]) index = i;
  const next = index < thresholds.length - 1 ? thresholds[index + 1] : null;
  const current = thresholds[index] ?? 0;
  const progressPercent = next === null ? 100 : Math.max(0, Math.min(100, Math.round(((safe - current) / Math.max(1, next - current)) * 100)));
  return { level: index + 1, index, current, nextThreshold: next, remaining: next === null ? 0 : Math.max(0, next - safe), progressPercent, maxed: next === null };
}

export function getSnakeColor(id?: string | null): SnakeColorDef | undefined {
  return SNAKE_COLORS.find((item) => item.id === id);
}

export function getSnakeAccessory(id?: string | null): SnakeAccessoryDef | undefined {
  return [...SNAKE_HEADWEAR, ...SNAKE_BODYWEAR, ...SNAKE_TAILWEAR].find((item) => item.id === id);
}

export function allSnakeAccessories(): SnakeAccessoryDef[] {
  return [...SNAKE_HEADWEAR, ...SNAKE_BODYWEAR, ...SNAKE_TAILWEAR];
}

export function snakeUnlockedIds(level: number): string[] {
  return [
    ...SNAKE_COLORS.filter((item) => item.unlockLevel <= level).map((item) => item.id),
    ...allSnakeAccessories().filter((item) => item.unlockLevel <= level).map((item) => item.id),
  ];
}

export function defaultSnakeLook(level: number): SnakeWardrobe {
  const choose = <T extends { id: string; unlockLevel: number }>(items: T[]) => [...items].filter((item) => item.unlockLevel <= level).sort((a, b) => a.unlockLevel - b.unlockLevel).at(-1)?.id ?? null;
  return {
    owned: snakeUnlockedIds(level),
    equipped: {
      color: choose(SNAKE_COLORS) ?? 'mint',
      head: choose(SNAKE_HEADWEAR),
      body: choose(SNAKE_BODYWEAR),
      tail: choose(SNAKE_TAILWEAR),
    },
  };
}

export function emptySnakeLook(): SnakeWardrobeEquipped {
  return { color: null, head: null, body: null, tail: null };
}

export interface SnakeWardrobeEquipped {
  color: string | null;
  head: string | null;
  body: string | null;
  tail: string | null;
}

export interface SnakeWardrobe {
  owned: string[];
  equipped: SnakeWardrobeEquipped;
}

export interface ChallengeLevelConfig {
  id: string;
  name: string;
  emoji: string;
  theme: string;
  reward: number;
}

export const DEFAULT_CHALLENGE_LEVELS: ChallengeLevelConfig[] = [
  { id: 'meadow', name: '草地热身', emoji: '🌼', theme: '晨光草地', reward: 3 },
  { id: 'garden', name: '花园小径', emoji: '🌷', theme: '花香小径', reward: 3 },
  { id: 'brook', name: '小溪石桥', emoji: '🌉', theme: '叮咚小溪', reward: 4 },
  { id: 'firefly', name: '萤火虫林', emoji: '✨', theme: '萤火微光', reward: 4 },
  { id: 'cloud', name: '云端小屋', emoji: '☁️', theme: '软软云朵', reward: 5 },
  { id: 'starlit', name: '星空之巅', emoji: '🌌', theme: '银河之巅', reward: 5 },
];

export interface ChallengeRules {
  questionCount: number;
  replayReward: number;
  levels: ChallengeLevelConfig[];
}

export const DEFAULT_CHALLENGE_RULES: ChallengeRules = {
  questionCount: 5,
  replayReward: 0,
  levels: DEFAULT_CHALLENGE_LEVELS.map((level) => ({ ...level })),
};

export interface ChallengeProgress {
  cleared: boolean;
  stars: number;
  attempts: number;
  bestStars: number;
  clearedAt?: string | null;
}

export interface ChallengeState {
  levels: Record<string, ChallengeProgress>;
}

export interface HomeUnlock {
  id: string;
  name: string;
  emoji: string;
}

export interface StageDef {
  id: string;
  name: string;
  tagline: string;
  emoji: string;
  palette: SnakePalette;
  homeUnlocks: HomeUnlock[];
}

export const STAGES: StageDef[] = [
  {
    id: 'sprout',
    name: '绿芽小蛇',
    tagline: '刚刚冒出小绿芽，今天也来吃一颗知识果。',
    emoji: '🌱',
    palette: {
      light: '#b5ecc4',
      body: '#93d9a6',
      dark: '#76c48d',
      outline: '#4d9668',
      belly: '#cef5d7',
      accent: '#76c169',
    },
    homeUnlocks: [],
  },
  {
    id: 'bloom',
    name: '花环小蛇',
    tagline: '头顶小花环，认识了好多新朋友。',
    emoji: '🌼',
    palette: {
      light: '#d3f4be',
      body: '#aae09a',
      dark: '#87cd81',
      outline: '#57996a',
      belly: '#e6fad9',
      accent: '#f4a9b8',
    },
    homeUnlocks: [
      { id: 'flower-bed', name: '小花圃', emoji: '🌼' },
      { id: 'warm-lamp', name: '暖光小灯', emoji: '🏮' },
    ],
  },
  {
    id: 'scholar',
    name: '学者小蛇',
    tagline: '戴上圆眼镜，越来越会读，也越来越会想。',
    emoji: '📖',
    palette: {
      light: '#b9f2e8',
      body: '#87dacf',
      dark: '#65beb4',
      outline: '#438f8b',
      belly: '#dbfaf5',
      accent: '#ffd26b',
    },
    homeUnlocks: [
      { id: 'little-tree', name: '小树苗', emoji: '🌳' },
      { id: 'reading-mat', name: '读书小垫', emoji: '🧶' },
    ],
  },
  {
    id: 'starlight',
    name: '星光小蛇',
    tagline: '披上星星披风，把学过的知识都点亮。',
    emoji: '✨',
    palette: {
      light: '#dcd1ff',
      body: '#baa9f5',
      dark: '#9986e0',
      outline: '#6e5fbb',
      belly: '#eee8ff',
      accent: '#ffd77a',
    },
    homeUnlocks: [
      { id: 'star-blanket', name: '星星毯', emoji: '⭐' },
      { id: 'bookshelf', name: '小书架', emoji: '📚' },
    ],
  },
  {
    id: 'dragon',
    name: '知识小龙',
    tagline: '长出小角啦！你已经是自己的知识小龙。',
    emoji: '🐲',
    palette: {
      light: '#fff0b7',
      body: '#ffd986',
      dark: '#f0ba5f',
      outline: '#b5803d',
      belly: '#fff9e0',
      accent: '#58bdb2',
    },
    homeUnlocks: [
      { id: 'golden-bell', name: '金风铃', emoji: '🔔' },
      { id: 'knowledge-flag', name: '知识小旗', emoji: '🚩' },
    ],
  },
];

export const COSTUME_SLOTS: CostumeSlot[] = ['hat', 'face', 'neck', 'back', 'color'];

export const SLOT_LABEL: Record<CostumeSlot, string> = {
  hat: '帽子',
  face: '眼镜',
  neck: '围巾 / 蝴蝶结',
  back: '背包 / 披风',
  color: '新衣颜色',
};

export interface CostumeDef {
  id: string;
  name: string;
  slot: CostumeSlot;
  cost: number;
  emoji: string;
  description: string;
  palette?: SnakePalette;
}

export const COSTUMES: CostumeDef[] = [
  {
    id: 'peach-ribbon',
    name: '蜜桃蝴蝶结',
    slot: 'neck',
    cost: 3,
    emoji: '🎀',
    description: '系在脖子上的蜜桃色小蝴蝶结，软乎乎的。',
  },
  {
    id: 'sunny-hat',
    name: '太阳小帽',
    slot: 'hat',
    cost: 4,
    emoji: '👒',
    description: '一顶带着小飘带的草帽，去草地最合适。',
  },
  {
    id: 'heart-glasses',
    name: '爱心圆眼镜',
    slot: 'face',
    cost: 5,
    emoji: '💗',
    description: '粉粉的圆框眼镜，看知识果都变成爱心。',
  },
  {
    id: 'bee-hairband',
    name: '小蜜蜂发箍',
    slot: 'hat',
    cost: 6,
    emoji: '🐝',
    description: '两根小触角摇呀摇，像小蜜蜂一样勤劳。',
  },
  {
    id: 'star-scarf',
    name: '星星围巾',
    slot: 'neck',
    cost: 6,
    emoji: '🌟',
    description: '一圈会发光的小星星，走到哪里都亮亮的。',
  },
  {
    id: 'berry-backpack',
    name: '莓果小书包',
    slot: 'back',
    cost: 7,
    emoji: '🎒',
    description: '装着今天新认识的知识果，沉甸甸、甜丝丝。',
  },
  {
    id: 'mint-paint',
    name: '薄荷新衣',
    slot: 'color',
    cost: 9,
    emoji: '🎨',
    description: '换一身薄荷色新皮肤，像刚洗过澡一样清爽。',
    palette: {
      light: '#d4f7e9',
      body: '#a8ead8',
      dark: '#84d3bf',
      outline: '#4e9b89',
      belly: '#f0fffa',
      accent: '#ffb8c4',
    },
  },
  {
    id: 'cloud-cape',
    name: '云朵小披风',
    slot: 'back',
    cost: 12,
    emoji: '☁️',
    description: '一朵软绵绵的云跟在身后，走路都轻飘飘。',
  },
];

export interface StarRules {
  correct: number;
  read: number;
  dailyGoal: number;
  sevenDayBonus: number;
  rainbow: number;
  combo: number;
  login: number;
}

export interface RewardSettings {
  growthThresholds: number[];
  dailyGoal: number;
  starRules: StarRules;
  /** v3：草莓等级阈值（8 级，0 起步）与闯关配置。 */
  snakeLevels: number[];
  challenge: ChallengeRules;
}

export const DEFAULT_REWARD_SETTINGS: RewardSettings = {
  growthThresholds: [0, 5, 15, 25, 35],
  dailyGoal: 3,
  starRules: {
    correct: 1,
    read: 1,
    dailyGoal: 2,
    sevenDayBonus: 3,
    rainbow: 1,
    combo: 1,
    login: 1,
  },
  snakeLevels: [...DEFAULT_SNAKE_LEVELS],
  challenge: {
    questionCount: DEFAULT_CHALLENGE_RULES.questionCount,
    replayReward: DEFAULT_CHALLENGE_RULES.replayReward,
    levels: DEFAULT_CHALLENGE_RULES.levels.map((level) => ({ ...level })),
  },
};

export function defaultRewardSettings(): RewardSettings {
  return {
    growthThresholds: [...DEFAULT_REWARD_SETTINGS.growthThresholds],
    dailyGoal: DEFAULT_REWARD_SETTINGS.dailyGoal,
    starRules: { ...DEFAULT_REWARD_SETTINGS.starRules },
    snakeLevels: [...DEFAULT_REWARD_SETTINGS.snakeLevels],
    challenge: {
      ...DEFAULT_REWARD_SETTINGS.challenge,
      levels: DEFAULT_REWARD_SETTINGS.challenge.levels.map((level) => ({ ...level })),
    },
  };
}

export const DEFAULT_TIME_ZONE = 'Asia/Shanghai';
export const STAMP_EMOJIS = ['🌼', '🍀', '⭐', '🐝', '🌈', '🍓', '🐣'];

export interface LoginSurprise {
  id: string;
  name: string;
  emoji: string;
  note: string;
}

export const LOGIN_SURPRISES: LoginSurprise[] = [
  { id: 'clover', name: '四叶小幸运', emoji: '🍀', note: '今天也有一点点好运气。' },
  { id: 'sun', name: '暖暖小太阳', emoji: '☀️', note: '把今天照得暖洋洋。' },
  { id: 'star', name: '亮亮小星星', emoji: '⭐', note: '认真过的每一天都会发光。' },
  { id: 'bee', name: '勤劳小蜜蜂', emoji: '🐝', note: '嗡——来闻一闻知识果的香味。' },
  { id: 'rainbow', name: '小小彩虹', emoji: '🌈', note: '雨停啦，草地上的颜色真好看。' },
  { id: 'flower', name: '香香小桂花', emoji: '🌼', note: '一阵香香的风吹过小窝。' },
];

export interface SevenStamp {
  date: string;
  emoji: string;
}

export interface DailyState {
  date: string;
  completed: number;
  rewarded: boolean;
  readRewarded: string[];
  loginSeen: boolean;
  loginSurpriseId: string | null;
  sevenStamps: SevenStamp[];
  sevenCycles: number;
  lastGoalDate: string | null;
  streakDays: number;
  bestStreak: number;
}

export interface ComboState {
  count: number;
  best: number;
}

export interface RewardLogEntry {
  id: string;
  at: string;
  type: string;
  label: string;
  stars: number;
  strawberries?: number;
  knowledgeId?: string;
  costumeId?: string;
  challengeLevel?: string;
  firstClear?: boolean;
}

export interface RewardsState {
  stars: number;
  totalStarsEarned: number;
  /** v3 主积分：累计永不扣、不清零；与旧星星按 1:1 同值迁移，旧星星不再用作消费货币。 */
  strawberries: number;
  totalStrawberriesEarned: number;
  dailyStrawberries: number;
  snakeWardrobe: SnakeWardrobe;
  challenge: ChallengeState;
  stickers: string[];
  ownedCostumes: string[];
  equipped: Record<CostumeSlot, string | null>;
  highestStageIndex: number;
  daily: DailyState;
  combo: ComboState;
  log: RewardLogEntry[];
}

export interface GrowthView {
  masteredCount: number;
  stageIndex: number;
  stage: StageDef;
  nextStage: StageDef | null;
  nextThreshold: number | null;
  remaining: number;
  progressPercent: number;
  maxed: boolean;
}

export interface StageUpInfo {
  fromIndex: number;
  toIndex: number;
  fromName: string;
  toName: string;
  toEmoji: string;
  unlockedHomeItems: HomeUnlock[];
}

export interface RewardSummary {
  starsBefore: number;
  starsAfter: number;
  starsEarned: number;
  totalStarsEarned: number;
  strawberriesBefore: number;
  strawberriesAfter: number;
  strawberriesEarned: number;
  dailyStrawberries: number;
  /** v3 草莓等级升级信息（与 v2 知识掌握「成长阶段」分开）。 */
  snakeLevelUp?: {
    fromLevel: number;
    toLevel: number;
    unlockedItems: { id: string; name: string; emoji: string; slot: 'color' | 'head' | 'body' | 'tail' }[];
  } | null;
  snakeWardrobe?: SnakeWardrobe;
  challengeResult?: {
    levelId: string;
    levelName: string;
    stars: number;
    firstClear: boolean;
    reward: number;
    clearedCount: number;
  } | null;
  stageBefore: number;
  stageAfter: number;
  stageUp: StageUpInfo | null;
  newStickers: string[];
  comboTriggered: boolean;
  comboCount: number;
  rainbowTriggered: boolean;
  dailyGoalReached: boolean;
  sevenDayBonus: boolean;
  dailyProgress: number;
  dailyGoal: number;
  dailyRewarded: boolean;
  growth: GrowthView;
  equipped: Record<CostumeSlot, string | null>;
  events: { type: string; label: string; stars: number }[];
  readAwarded?: boolean;
  alreadyClaimed?: boolean;
  loginSurprise?: LoginSurprise;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function uniqueStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))];
}

function toMillis(value: Date | number | string): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

export function dayKeyInTimeZone(value: Date | number | string = Date.now(), timeZone = DEFAULT_TIME_ZONE): string {
  const ms = toMillis(value);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function dayOrdinal(dayKey: string): number {
  const [year, month, day] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function previousDayKey(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) - DAY_MS).toISOString().slice(0, 10);
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 固定轮转：同一个孩子、同一个自然日永远得到同一个小惊喜，不掷骰子。 */
export function surpriseForDay(dayKey: string, studentId: string): LoginSurprise {
  const index = (dayOrdinal(dayKey) + hashString(studentId)) % LOGIN_SURPRISES.length;
  return LOGIN_SURPRISES[index];
}

export function validateRewardSettings(
  input: unknown,
  base: RewardSettings = defaultRewardSettings(),
): { ok: true; settings: RewardSettings } | { ok: false; error: string } {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const current = clone(base);
  const thresholdsInput = raw.growthThresholds === undefined ? current.growthThresholds : raw.growthThresholds;
  if (!Array.isArray(thresholdsInput) || thresholdsInput.length !== STAGES.length) {
    return { ok: false, error: `成长阈值需要正好 ${STAGES.length} 个数字（对应 ${STAGES.length} 个阶段）` };
  }
  const thresholds = thresholdsInput.map(Number);
  if (thresholds[0] !== 0) return { ok: false, error: '第一个成长阈值必须是 0' };
  for (let index = 0; index < thresholds.length; index += 1) {
    if (!Number.isInteger(thresholds[index]) || thresholds[index] < 0 || thresholds[index] > 999) {
      return { ok: false, error: '成长阈值必须是 0–999 的整数' };
    }
    if (index > 0 && thresholds[index] <= thresholds[index - 1]) {
      return { ok: false, error: '成长阈值需要从小到大，每一级都要比前一级高' };
    }
  }
  const dailyGoal = Number(raw.dailyGoal === undefined ? current.dailyGoal : raw.dailyGoal);
  if (!Number.isInteger(dailyGoal) || dailyGoal < 1 || dailyGoal > 20) {
    return { ok: false, error: '每日目标需要是 1–20 的整数' };
  }
  const rawRules = raw.starRules && typeof raw.starRules === 'object' ? (raw.starRules as Record<string, unknown>) : {};
  const starRules = { ...current.starRules };
  for (const key of Object.keys(starRules) as (keyof StarRules)[]) {
    if (rawRules[key] !== undefined) {
      const amount = Number(rawRules[key]);
      if (!Number.isInteger(amount) || amount < 0 || amount > 20) {
        return { ok: false, error: '星星规则需要是 0–20 的整数' };
      }
      starRules[key] = amount;
    }
  }
  const levelsInput = raw.snakeLevels === undefined ? current.snakeLevels : raw.snakeLevels;
  if (!Array.isArray(levelsInput) || levelsInput.length < 8 || levelsInput.length > 24) {
    return { ok: false, error: '草莓等级阈值需要 8–24 个数字（从 Lv.1 起）' };
  }
  const snakeLevels = levelsInput.map(Number);
  if (snakeLevels[0] !== 0) return { ok: false, error: '第一个草莓等级阈值必须是 0' };
  for (let index = 0; index < snakeLevels.length; index += 1) {
    if (!Number.isInteger(snakeLevels[index]) || snakeLevels[index] < 0 || snakeLevels[index] > 9999) {
      return { ok: false, error: '草莓等级阈值必须是 0–9999 的整数' };
    }
    if (index > 0 && snakeLevels[index] <= snakeLevels[index - 1]) {
      return { ok: false, error: '草莓等级阈值需要从小到大，每一级都要比前一级高' };
    }
  }
  const rawChallenge = raw.challenge && typeof raw.challenge === 'object' ? (raw.challenge as Record<string, unknown>) : {};
  const currentChallenge = current.challenge ?? DEFAULT_REWARD_SETTINGS.challenge;
  const questionCount = Number(rawChallenge.questionCount ?? currentChallenge.questionCount);
  if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > 10) {
    return { ok: false, error: '每关题量需要是 1–10 的整数' };
  }
  const replayReward = Number(rawChallenge.replayReward ?? currentChallenge.replayReward);
  if (!Number.isInteger(replayReward) || replayReward < 0 || replayReward > 20) {
    return { ok: false, error: '闯关重玩奖励需要是 0–20 的整数' };
  }
  const levels: ChallengeLevelConfig[] = [];
  for (let index = 0; index < currentChallenge.levels.length; index += 1) {
    const level = currentChallenge.levels[index];
    const patch = Array.isArray(rawChallenge.levels) ? rawChallenge.levels[index] : undefined;
    const rawReward = patch && typeof patch === 'object' ? (patch as Record<string, unknown>).reward : undefined;
    const reward = Number(rawReward === undefined ? level.reward : rawReward);
    if (!Number.isInteger(reward) || reward < 0 || reward > 20) {
      return { ok: false, error: '闯关首次通关奖励需要是 0–20 的整数' };
    }
    levels.push({ ...level, reward });
  }
  return {
    ok: true,
    settings: {
      growthThresholds: thresholds,
      dailyGoal,
      starRules,
      snakeLevels,
      challenge: { questionCount, replayReward, levels },
    },
  };
}

/** 阈值从小到大；返回不超过 masteredCount 的最高阶段（0–4）。 */
export function computeStageIndex(masteredCount: number, thresholds: number[]): number {
  let index = 0;
  for (let i = 0; i < STAGES.length; i += 1) {
    if (masteredCount >= (thresholds[i] ?? Number.POSITIVE_INFINITY)) index = i;
  }
  return index;
}

/** 成长只升不降：除非管理员调高阈值、且存下的最高阶段更高，否则按已掌握数计算。 */
export function getGrowthView(
  rewards: Pick<RewardsState, 'highestStageIndex'>,
  masteredCount: number,
  settings: RewardSettings,
): GrowthView {
  const safeCount = Math.max(0, Math.floor(Number(masteredCount) || 0));
  const thresholdIndex = computeStageIndex(safeCount, settings.growthThresholds);
  const stageIndex = Math.max(
    Math.min(STAGES.length - 1, Math.max(0, Math.floor(Number(rewards.highestStageIndex) || 0))),
    thresholdIndex,
  );
  const stage = STAGES[stageIndex];
  const nextStage = stageIndex < STAGES.length - 1 ? STAGES[stageIndex + 1] : null;
  const nextThreshold = nextStage ? settings.growthThresholds[stageIndex + 1] : null;
  const progressPercent =
    nextThreshold === null
      ? 100
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((safeCount - settings.growthThresholds[stageIndex]) /
                Math.max(1, nextThreshold - settings.growthThresholds[stageIndex])) *
                100,
            ),
          ),
        );
  return {
    masteredCount: safeCount,
    stageIndex,
    stage,
    nextStage,
    nextThreshold,
    remaining: nextThreshold === null ? 0 : Math.max(0, nextThreshold - safeCount),
    progressPercent,
    maxed: nextThreshold === null,
  };
}

export function getSnakePalette(stageIndex: number, colorCostumeId?: string | null): SnakePalette {
  const stage = STAGES[Math.max(0, Math.min(STAGES.length - 1, stageIndex))];
  if (colorCostumeId) {
    const costume = COSTUMES.find((item) => item.id === colorCostumeId && item.slot === 'color');
    if (costume?.palette) return { ...costume.palette };
  }
  return { ...stage.palette };
}

export function getCostume(costumeId: string): CostumeDef | undefined {
  return COSTUMES.find((costume) => costume.id === costumeId);
}

export function emptyEquipped(): Record<CostumeSlot, string | null> {
  return { hat: null, face: null, neck: null, back: null, color: null };
}

function emptyDaily(day: string): DailyState {
  return {
    date: day,
    completed: 0,
    rewarded: false,
    readRewarded: [],
    loginSeen: false,
    loginSurpriseId: null,
    sevenStamps: [],
    sevenCycles: 0,
    lastGoalDate: null,
    streakDays: 0,
    bestStreak: 0,
  };
}

/** 老记录补字段；不改任何 v1 的学习进度。 */
export function createRewardsState(options: {
  stickers?: string[];
  thresholds?: number[];
  snakeLevels?: number[];
  now?: number;
  timeZone?: string;
  grantStickerStars?: boolean;
} = {}): RewardsState {
  const now = options.now ?? Date.now();
  const stickers = uniqueStrings(options.stickers);
  const thresholds = options.thresholds ?? DEFAULT_REWARD_SETTINGS.growthThresholds;
  const snakeLevels = options.snakeLevels ?? DEFAULT_REWARD_SETTINGS.snakeLevels;
  const welcomeStars = options.grantStickerStars === false ? 0 : stickers.length;
  const snakeWardrobe = defaultSnakeLook(getSnakeLevelView(welcomeStars, snakeLevels).level);
  const output: RewardsState = {
    stars: welcomeStars,
    totalStarsEarned: welcomeStars,
    strawberries: welcomeStars,
    totalStrawberriesEarned: welcomeStars,
    dailyStrawberries: 0,
    snakeWardrobe,
    challenge: { levels: {} },
    stickers,
    ownedCostumes: [],
    equipped: emptyEquipped(),
    highestStageIndex: computeStageIndex(stickers.length, thresholds),
    daily: emptyDaily(dayKeyInTimeZone(now, options.timeZone ?? DEFAULT_TIME_ZONE)),
    combo: { count: 0, best: 0 },
    log: [],
  };
  if (welcomeStars > 0) {
    output.log.push({
      id: `welcome_${now}`,
      at: new Date(now).toISOString(),
      type: 'welcome',
      label: `给已经认识的 ${stickers.length} 位老朋友发欢迎星`,
      stars: welcomeStars,
      strawberries: welcomeStars,
    });
  }
  return output;
}

function normaliseDaily(raw: Record<string, unknown> | undefined, fallbackDate: string): DailyState {
  const daily = raw && typeof raw === 'object' ? raw : {};
  const stamps = Array.isArray(daily.sevenStamps)
    ? (daily.sevenStamps as { date?: unknown; emoji?: unknown }[])
        .filter((stamp) => stamp && typeof stamp.date === 'string')
        .slice(-7)
        .map((stamp) => ({
          date: String(stamp.date),
          emoji: typeof stamp.emoji === 'string' ? stamp.emoji : '🌼',
        }))
    : [];
  const dailyDate = typeof daily.date === 'string' ? daily.date : fallbackDate;
  return {
    date: dailyDate,
    completed: Math.max(0, Math.floor(Number(daily.completed) || 0)),
    rewarded: Boolean(daily.rewarded),
    readRewarded: uniqueStrings(daily.readRewarded),
    loginSeen: Boolean(daily.loginSeen),
    loginSurpriseId: typeof daily.loginSurpriseId === 'string' ? daily.loginSurpriseId : null,
    sevenStamps: stamps,
    sevenCycles: Math.max(0, Math.floor(Number(daily.sevenCycles) || 0)),
    lastGoalDate: typeof daily.lastGoalDate === 'string' ? daily.lastGoalDate : null,
    streakDays: Math.max(0, Math.floor(Number(daily.streakDays) || 0)),
    bestStreak: Math.max(0, Math.floor(Number(daily.bestStreak) || 0)),
  };
}

/** 结构修复 + 把新学会的知识点补成贴纸；不会因为已有奖励而重复发欢迎星。 */
export function normalizeRewards(
  raw: Partial<RewardsState> | undefined | null,
  options: {
    masteredIds?: string[];
    thresholds?: number[];
    snakeLevels?: number[];
    now?: number;
    timeZone?: string;
  } = {},
): RewardsState {
  const now = options.now ?? Date.now();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const thresholds = options.thresholds ?? DEFAULT_REWARD_SETTINGS.growthThresholds;
  const snakeLevels = options.snakeLevels ?? DEFAULT_REWARD_SETTINGS.snakeLevels;
  if (!raw || typeof raw !== 'object') {
    return createRewardsState({ stickers: options.masteredIds, thresholds, snakeLevels, now, timeZone });
  }
  const stickers = uniqueStrings([...(Array.isArray(raw.stickers) ? raw.stickers : []), ...(options.masteredIds ?? [])]);
  const ownedCostumes = uniqueStrings(raw.ownedCostumes).filter((id) => COSTUMES.some((item) => item.id === id));
  const rawEquipped = (
    raw.equipped && typeof raw.equipped === 'object' ? raw.equipped : {}
  ) as Partial<Record<CostumeSlot, unknown>>;
  const equipped = emptyEquipped();
  for (const slot of COSTUME_SLOTS) {
    const value = rawEquipped[slot];
    if (typeof value === 'string' && ownedCostumes.includes(value)) {
      const costume = getCostume(value);
      if (costume && costume.slot === slot) equipped[slot] = value;
    }
  }
  const highestStageIndex = Math.max(
    Math.max(0, Math.min(STAGES.length - 1, Math.floor(Number(raw.highestStageIndex) || 0))),
    computeStageIndex(stickers.length, thresholds),
  );
  const stars = Math.max(0, Math.floor(Number(raw.stars) || 0));
  const strawberries = Math.max(stars, Math.floor(Number(raw.strawberries) || 0));
  const level = getSnakeLevelView(strawberries, snakeLevels).level;
  const rawWardrobe = raw.snakeWardrobe && typeof raw.snakeWardrobe === 'object' ? raw.snakeWardrobe : null;
  const ownedWardrobe = uniqueStrings(rawWardrobe?.owned).filter((id) => {
    const item = getSnakeColor(id) ?? getSnakeAccessory(id);
    return Boolean(item);
  });
  const ownedWardrobeReady = [...new Set([...ownedWardrobe, ...snakeUnlockedIds(level)])];
  const defaultWardrobe = defaultSnakeLook(level);
  const rawWardrobeEquipped = rawWardrobe?.equipped && typeof rawWardrobe.equipped === 'object' ? rawWardrobe.equipped : null;
  const wardrobeEquipped: SnakeWardrobeEquipped = rawWardrobeEquipped
    ? {
        color: null,
        head: null,
        body: null,
        tail: null,
      }
    : { ...defaultWardrobe.equipped };
  if (rawWardrobeEquipped) {
    for (const slot of SNAKE_WARDROBE_SLOTS) {
      const value = rawWardrobeEquipped[slot];
      if (typeof value !== 'string' || !ownedWardrobeReady.includes(value)) continue;
      if (slot === 'color' && SNAKE_COLORS.some((item) => item.id === value)) wardrobeEquipped.color = value;
      const accessory = getSnakeAccessory(value);
      if (slot !== 'color' && accessory?.slot === slot) wardrobeEquipped[slot] = value;
    }
  }
  const rawChallengeLevels = raw.challenge?.levels && typeof raw.challenge.levels === 'object' ? raw.challenge.levels : {};
  const challengeLevelsState: ChallengeState['levels'] = {};
  for (const [levelId, entry] of Object.entries(rawChallengeLevels)) {
    if (!entry || typeof entry !== 'object') continue;
    const state = entry as Partial<ChallengeProgress>;
    challengeLevelsState[levelId] = {
      cleared: Boolean(state.cleared),
      stars: Math.max(0, Math.min(3, Math.floor(Number(state.stars) || 0))),
      attempts: Math.max(0, Math.floor(Number(state.attempts) || 0)),
      bestStars: Math.max(0, Math.min(3, Math.floor(Number(state.bestStars) || 0))),
      clearedAt: typeof state.clearedAt === 'string' ? state.clearedAt : null,
    };
  }
  const log = Array.isArray(raw.log)
    ? raw.log.filter((entry) => entry && typeof entry === 'object').map((entry) => ({ ...entry }))
    : [];
  return {
    stars,
    totalStarsEarned: Math.max(stars, Math.floor(Number(raw.totalStarsEarned) || 0)),
    strawberries,
    totalStrawberriesEarned: Math.max(
      strawberries,
      Math.floor(Number(raw.totalStrawberriesEarned) || 0),
      Math.floor(Number(raw.totalStarsEarned) || 0),
    ),
    dailyStrawberries: Math.max(0, Math.floor(Number(raw.dailyStrawberries) || 0)),
    snakeWardrobe: { owned: ownedWardrobeReady, equipped: wardrobeEquipped },
    challenge: { levels: challengeLevelsState },
    stickers,
    ownedCostumes,
    equipped,
    highestStageIndex,
    daily: normaliseDaily(raw.daily as Record<string, unknown> | undefined, dayKeyInTimeZone(now, timeZone)),
    combo: {
      count: Math.max(0, Math.floor(Number(raw.combo?.count) || 0)),
      best: Math.max(0, Math.floor(Number(raw.combo?.best) || 0)),
    },
    log,
  };
}

export function normalizeDaily(rewards: RewardsState, now: number, timeZone = DEFAULT_TIME_ZONE): RewardsState {
  const today = dayKeyInTimeZone(now, timeZone);
  if (rewards.daily.date === today) return rewards;
  return {
    ...rewards,
    dailyStrawberries: 0,
    daily: {
      ...rewards.daily,
      date: today,
      completed: 0,
      rewarded: false,
      readRewarded: [],
      loginSeen: false,
      loginSurpriseId: null,
      // 贴纸历与连续记录是“攒下来的东西”，换一天不清空。
    },
  };
}

function appendLog(
  rewards: RewardsState,
  type: string,
  label: string,
  stars: number,
  extras: Partial<RewardLogEntry> = {},
  now = Date.now(),
): void {
  rewards.log.push({
    id: `log_${now}_${rewards.log.length}_${type}`,
    at: new Date(now).toISOString(),
    type,
    label,
    stars,
    strawberries: stars >= 0 ? stars : 0,
    ...extras,
  });
  if (rewards.log.length > 240) rewards.log.splice(0, rewards.log.length - 240);
}

function addStars(rewards: RewardsState, amount: number): void {
  if (amount <= 0) return;
  rewards.stars += amount;
  rewards.totalStarsEarned += amount;
  rewards.strawberries += amount;
  rewards.totalStrawberriesEarned += amount;
  rewards.dailyStrawberries += amount;
}

function syncSnakeWardrobe(rewards: RewardsState, settings: RewardSettings): void {
  const level = getSnakeLevelView(rewards.strawberries, settings.snakeLevels ?? DEFAULT_SNAKE_LEVELS).level;
  const unlocked = snakeUnlockedIds(level);
  if (!rewards.snakeWardrobe || typeof rewards.snakeWardrobe !== 'object') {
    rewards.snakeWardrobe = defaultSnakeLook(level);
    return;
  }
  rewards.snakeWardrobe.owned = [...new Set([...(rewards.snakeWardrobe.owned ?? []), ...unlocked])];
  rewards.snakeWardrobe.equipped = {
    ...emptySnakeLook(),
    ...(rewards.snakeWardrobe.equipped ?? {}),
  };
}

function buildSummary(
  before: RewardsState,
  after: RewardsState,
  settings: RewardSettings,
  masteredCount: number,
  details: Partial<RewardSummary> & { events?: RewardSummary['events'] } = {},
): RewardSummary {
  const snakeLevels = settings.snakeLevels ?? DEFAULT_SNAKE_LEVELS;
  const snakeBefore = getSnakeLevelView(before.strawberries ?? before.stars ?? 0, snakeLevels);
  const snakeAfter = getSnakeLevelView(after.strawberries ?? after.stars ?? 0, snakeLevels);
  let snakeLevelUp: RewardSummary['snakeLevelUp'] = null;
  if (snakeAfter.level > snakeBefore.level) {
    const unlockedItems = [
      ...SNAKE_COLORS.map((item) => ({ ...item, slot: 'color' as const })),
      ...allSnakeAccessories(),
    ]
      .filter((item) => item.unlockLevel > snakeBefore.level && item.unlockLevel <= snakeAfter.level)
      .map((item) => ({ id: item.id, name: item.name, emoji: item.emoji, slot: item.slot }));
    snakeLevelUp = {
      fromLevel: snakeBefore.level,
      toLevel: snakeAfter.level,
      unlockedItems,
    };
  }
  const stageBefore = before.highestStageIndex;
  const stageAfter = after.highestStageIndex;
  let stageUp: StageUpInfo | null = null;
  if (stageAfter > stageBefore) {
    const unlocked: HomeUnlock[] = [];
    for (let index = stageBefore + 1; index <= stageAfter; index += 1) {
      unlocked.push(...(STAGES[index]?.homeUnlocks ?? []));
    }
    stageUp = {
      fromIndex: stageBefore,
      toIndex: stageAfter,
      fromName: STAGES[stageBefore]?.name ?? '',
      toName: STAGES[stageAfter]?.name ?? '',
      toEmoji: STAGES[stageAfter]?.emoji ?? '✨',
      unlockedHomeItems: unlocked,
    };
  }
  return {
    starsBefore: before.stars,
    starsAfter: after.stars,
    starsEarned: Math.max(0, after.stars - before.stars),
    totalStarsEarned: after.totalStarsEarned,
    strawberriesBefore: before.strawberries ?? before.stars ?? 0,
    strawberriesAfter: after.strawberries ?? after.stars ?? 0,
    strawberriesEarned: Math.max(
      0,
      (after.strawberries ?? after.stars ?? 0) - (before.strawberries ?? before.stars ?? 0),
    ),
    dailyStrawberries: after.dailyStrawberries ?? 0,
    snakeLevelUp,
    snakeWardrobe: after.snakeWardrobe ? { owned: [...after.snakeWardrobe.owned], equipped: { ...after.snakeWardrobe.equipped } } : undefined,
    challengeResult: null,
    stageBefore,
    stageAfter,
    stageUp,
    newStickers: [],
    comboTriggered: false,
    comboCount: after.combo.count,
    rainbowTriggered: false,
    dailyGoalReached: false,
    sevenDayBonus: false,
    dailyProgress: after.daily.completed,
    dailyGoal: settings.dailyGoal,
    dailyRewarded: after.daily.rewarded,
    growth: getGrowthView(after, masteredCount, settings),
    equipped: { ...after.equipped },
    events: [],
    ...details,
  };
}

/**
 * 每次正常答题后调用：答对给星、记贴纸、推进每日目标与 7 天贴纸历、维护连对。
 * 答错只把连对清零，不扣星、不扣贴纸、不扣成长。
 */
export function applyAnswerRewards(
  current: RewardsState,
  options: {
    correct: boolean;
    knowledgeId: string;
    masteredCount: number;
    settings: RewardSettings;
    now?: number;
    timeZone?: string;
    rainbow?: boolean;
  },
): { rewards: RewardsState; summary: RewardSummary } {
  const now = options.now ?? Date.now();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const { correct, knowledgeId, masteredCount, settings } = options;
  const before = normalizeDaily(clone(current), now, timeZone);
  const next = clone(before);
  const events: RewardSummary['events'] = [];
  const newStickers: string[] = [];
  let comboTriggered = false;
  let rainbowTriggered = false;
  let dailyGoalReached = false;
  let sevenDayBonus = false;

  if (!correct) {
    next.combo = { ...next.combo, count: 0 };
    return {
      rewards: next,
      summary: buildSummary(before, next, settings, masteredCount, { events }),
    };
  }

  addStars(next, settings.starRules.correct);
  events.push({ type: 'correct', label: '答对知识果', stars: settings.starRules.correct });
  appendLog(next, 'correct', '答对知识果', settings.starRules.correct, { knowledgeId }, now);

  next.combo.count += 1;
  next.combo.best = Math.max(next.combo.best, next.combo.count);
  if (next.combo.count > 0 && next.combo.count % 3 === 0) {
    comboTriggered = true;
    addStars(next, settings.starRules.combo);
    events.push({ type: 'combo', label: `连对 ${next.combo.count} 次 · 彩带`, stars: settings.starRules.combo });
    appendLog(next, 'combo', `连对 ${next.combo.count} 次 · 彩带`, settings.starRules.combo, {}, now);
  }

  if (options.rainbow) {
    rainbowTriggered = true;
    addStars(next, settings.starRules.rainbow);
    events.push({ type: 'rainbow', label: '彩虹知识果', stars: settings.starRules.rainbow });
    appendLog(next, 'rainbow', '彩虹知识果', settings.starRules.rainbow, { knowledgeId }, now);
  }

  if (!next.stickers.includes(knowledgeId)) {
    next.stickers.push(knowledgeId);
    newStickers.push(knowledgeId);
  }

  next.daily.completed += 1;
  if (!next.daily.rewarded && next.daily.completed >= settings.dailyGoal) {
    next.daily.rewarded = true;
    dailyGoalReached = true;
    addStars(next, settings.starRules.dailyGoal);
    events.push({ type: 'dailyGoal', label: '完成今日小目标', stars: settings.starRules.dailyGoal });
    appendLog(next, 'dailyGoal', '完成今日小目标', settings.starRules.dailyGoal, {}, now);

    if (next.daily.lastGoalDate !== next.daily.date) {
      next.daily.streakDays =
        next.daily.lastGoalDate === previousDayKey(next.daily.date) ? next.daily.streakDays + 1 : 1;
      next.daily.bestStreak = Math.max(next.daily.bestStreak, next.daily.streakDays);
      next.daily.lastGoalDate = next.daily.date;
    }

    // 一轮 7 颗已集满：先保留 7 个贴纸，下一次完成每日目标才开启新一轮（不会因为断签清空）。
    if (next.daily.sevenStamps.length >= 7) next.daily.sevenStamps = [];
    next.daily.sevenStamps.push({
      date: next.daily.date,
      emoji: STAMP_EMOJIS[next.daily.sevenStamps.length % STAMP_EMOJIS.length],
    });
    if (next.daily.sevenStamps.length === 7) {
      sevenDayBonus = true;
      next.daily.sevenCycles += 1;
      addStars(next, settings.starRules.sevenDayBonus);
      events.push({ type: 'sevenDayBonus', label: '七日贴纸历集满', stars: settings.starRules.sevenDayBonus });
      appendLog(next, 'sevenDayBonus', '七日贴纸历集满', settings.starRules.sevenDayBonus, {}, now);
    }
  }

  next.highestStageIndex = Math.max(
    next.highestStageIndex,
    computeStageIndex(next.stickers.length, settings.growthThresholds),
    computeStageIndex(masteredCount, settings.growthThresholds),
  );
  syncSnakeWardrobe(next, settings);

  return {
    rewards: next,
    summary: buildSummary(before, next, settings, masteredCount, {
      newStickers,
      comboTriggered,
      rainbowTriggered,
      dailyGoalReached,
      sevenDayBonus,
      events,
    }),
  };
}

/** 新学卡点“我读好啦”：每个知识点每天第一次读词给一次读词星；被静音/不支持也不影响。 */
export function applyReadReward(
  current: RewardsState,
  options: {
    knowledgeId: string;
    masteredCount: number;
    settings: RewardSettings;
    now?: number;
    timeZone?: string;
  },
): { rewards: RewardsState; summary: RewardSummary } {
  const now = options.now ?? Date.now();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const before = normalizeDaily(clone(current), now, timeZone);
  const next = clone(before);
  const events: RewardSummary['events'] = [];
  let readAwarded = false;
  if (!next.daily.readRewarded.includes(options.knowledgeId)) {
    next.daily.readRewarded.push(options.knowledgeId);
    readAwarded = true;
    addStars(next, options.settings.starRules.read);
    events.push({ type: 'read', label: '大声读知识卡', stars: options.settings.starRules.read });
    appendLog(next, 'read', '大声读知识卡', options.settings.starRules.read, { knowledgeId: options.knowledgeId }, now);
  }
  syncSnakeWardrobe(next, options.settings);
  return {
    rewards: next,
    summary: buildSummary(before, next, options.settings, options.masteredCount, { events, readAwarded }),
  };
}

/** 每日登录小惊喜：固定轮转，每天只发一次；不消耗星星、不看概率。 */
export function applyLoginReward(
  current: RewardsState,
  options: {
    studentId: string;
    masteredCount: number;
    settings: RewardSettings;
    now?: number;
    timeZone?: string;
  },
): { rewards: RewardsState; summary: RewardSummary; alreadyClaimed: boolean; surprise: LoginSurprise } {
  const now = options.now ?? Date.now();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const before = normalizeDaily(clone(current), now, timeZone);
  const next = clone(before);
  const surprise = surpriseForDay(next.daily.date, options.studentId);
  let alreadyClaimed = false;
  if (next.daily.loginSeen) {
    alreadyClaimed = true;
  } else {
    next.daily.loginSeen = true;
    next.daily.loginSurpriseId = surprise.id;
    addStars(next, options.settings.starRules.login);
    appendLog(next, 'login', `今日小惊喜：${surprise.name}`, options.settings.starRules.login, {}, now);
  }
  syncSnakeWardrobe(next, options.settings);
  return {
    rewards: next,
    alreadyClaimed,
    surprise,
    summary: buildSummary(before, next, options.settings, options.masteredCount, {
      alreadyClaimed,
      loginSurprise: surprise,
      events: alreadyClaimed
        ? []
        : [{ type: 'login', label: `今日小惊喜：${surprise.name}`, stars: options.settings.starRules.login }],
    }),
  };
}

/** 解锁并自动装备一件装扮；星星不足时返回 ok:false，不改变任何数据。 */
export function buyCostume(
  current: RewardsState,
  costumeId: string,
  now = Date.now(),
):
  | { ok: true; rewards: RewardsState; costume: CostumeDef }
  | { ok: false; error: 'unknown' | 'owned' | 'stars'; rewards: RewardsState } {
  const next = clone(current);
  const costume = getCostume(costumeId);
  if (!costume) return { ok: false, error: 'unknown', rewards: next };
  if (next.ownedCostumes.includes(costumeId)) return { ok: false, error: 'owned', rewards: next };
  if (next.stars < costume.cost) return { ok: false, error: 'stars', rewards: next };
  next.stars -= costume.cost;
  next.ownedCostumes.push(costumeId);
  next.equipped[costume.slot] = costumeId;
  appendLog(next, 'costumeUnlock', `解锁并装备「${costume.name}」`, -costume.cost, { costumeId }, now);
  return { ok: true, rewards: next, costume };
}

/** 只允许装备已拥有的装扮；传 null 则卸下该部位。 */
export function setEquipped(
  current: RewardsState,
  slot: CostumeSlot,
  costumeId: string | null,
): { ok: true; rewards: RewardsState } | { ok: false; error: 'unknown' | 'not-owned' | 'slot' } {
  const next = clone(current);
  if (costumeId === null) {
    next.equipped[slot] = null;
    return { ok: true, rewards: next };
  }
  const costume = getCostume(costumeId);
  if (!costume) return { ok: false, error: 'unknown' };
  if (costume.slot !== slot) return { ok: false, error: 'slot' };
  if (!next.ownedCostumes.includes(costumeId)) return { ok: false, error: 'not-owned' };
  next.equipped[slot] = costumeId;
  return { ok: true, rewards: next };
}

/** 衣橱：保存整套已解锁的外观（颜色/头饰/身体/尾巴）。不花草莓、不降级、可脱。 */
export function setSnakeLook(
  current: RewardsState,
  look: Partial<SnakeWardrobeEquipped>,
  settings?: RewardSettings,
): { ok: true; rewards: RewardsState } | { ok: false; error: 'unknown' | 'not-owned' | 'slot'; rewards: RewardsState } {
  const next = clone(current);
  const wardrobe = next.snakeWardrobe ?? defaultSnakeLook(getSnakeLevelView(next.strawberries, settings?.snakeLevels).level);
  const equipped = { ...emptySnakeLook() };
  for (const slot of SNAKE_WARDROBE_SLOTS) {
    const value = look[slot] ?? null;
    if (value === null) {
      equipped[slot] = null;
      continue;
    }
    if (typeof value !== 'string') return { ok: false, error: 'slot', rewards: next };
    if (slot === 'color') {
      if (!getSnakeColor(value)) return { ok: false, error: 'unknown', rewards: next };
    } else {
      const item = getSnakeAccessory(value);
      if (!item) return { ok: false, error: 'unknown', rewards: next };
      if (item.slot !== slot) return { ok: false, error: 'slot', rewards: next };
    }
    if (!wardrobe.owned.includes(value)) return { ok: false, error: 'not-owned', rewards: next };
    equipped[slot] = value;
  }
  next.snakeWardrobe = { owned: [...wardrobe.owned], equipped };
  return { ok: true, rewards: next };
}

export function beginChallengeAttempt(
  current: RewardsState,
  levelId: string,
  settings: RewardSettings,
): { ok: true; rewards: RewardsState } | { ok: false; error: 'unknown'; rewards: RewardsState } {
  const level = settings.challenge.levels.find((item) => item.id === levelId);
  const next = clone(current);
  if (!level) return { ok: false, error: 'unknown', rewards: next };
  next.challenge ??= { levels: {} };
  next.challenge.levels ??= {};
  const state = next.challenge.levels[levelId] ?? {
    cleared: false,
    stars: 0,
    attempts: 0,
    bestStars: 0,
    clearedAt: null,
  };
  state.attempts += 1;
  next.challenge.levels[levelId] = state;
  return { ok: true, rewards: next };
}

/**
 * 闯关结算：不写入 progress/答题记录，不影响记忆曲线、dueAt、dailyNew。
 * 首次通关 = 每答对 1 题 × starRules.correct + 该关首通奖励；重玩只发配置的 replayReward（默认 0）。
 */
export function applyChallengeComplete(
  current: RewardsState,
  options: {
    levelId: string;
    correctCount: number;
    mistakes: number;
    totalQuestions: number;
    masteredCount?: number;
    settings: RewardSettings;
    now?: number;
    timeZone?: string;
  },
): { ok: true; rewards: RewardsState; summary: RewardSummary; levelName: string; stars: number } | { ok: false; error: 'unknown'; rewards: RewardsState } {
  const now = options.now ?? Date.now();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const level = options.settings.challenge.levels.find((item) => item.id === options.levelId);
  if (!level) return { ok: false, error: 'unknown', rewards: clone(current) };
  const before = normalizeDaily(clone(current), now, timeZone);
  const next = clone(before);
  next.challenge ??= { levels: {} };
  next.challenge.levels ??= {};
  const previous = next.challenge.levels[options.levelId] ?? {
    cleared: false,
    stars: 0,
    attempts: 0,
    bestStars: 0,
    clearedAt: null,
  };
  const firstClear = !previous.cleared;
  const stars = options.mistakes <= 0 ? 3 : options.mistakes === 1 ? 2 : 1;
  const correctCount = Math.max(0, Math.min(options.totalQuestions, Math.floor(Number(options.correctCount) || 0)));
  const reward = firstClear
    ? correctCount * options.settings.starRules.correct + level.reward
    : options.settings.challenge.replayReward;
  addStars(next, reward);
  appendLog(
    next,
    'challenge',
    firstClear ? `首次通关「${level.name}」` : `重玩「${level.name}」`,
    reward,
    { challengeLevel: level.id, firstClear },
    now,
  );
  next.challenge.levels[options.levelId] = {
    ...previous,
    cleared: true,
    stars: Math.max(previous.stars, stars),
    bestStars: Math.max(previous.bestStars, stars),
    clearedAt: previous.clearedAt ?? new Date(now).toISOString(),
  };
  syncSnakeWardrobe(next, options.settings);
  const summary = buildSummary(before, next, options.settings, options.masteredCount ?? 0, {
    events: [{ type: 'challenge', label: firstClear ? `首次通关「${level.name}」` : `重玩「${level.name}」`, stars: reward }],
    challengeResult: {
      levelId: level.id,
      levelName: level.name,
      stars,
      firstClear,
      reward,
      clearedCount: Object.values(next.challenge.levels).filter((item) => item.cleared).length,
    },
  });
  return { ok: true, rewards: next, summary, levelName: level.name, stars };
}

export interface StickerAlbumItem {
  id: string;
  type: string;
  word: string;
  emoji: string;
  meaning: string;
  category: string;
  difficulty: number;
  owned: boolean;
}

/** 收藏图鉴：分母永远按当前词库算；未学到的显示成剪影，学过的永久点亮。 */
export function buildStickerAlbum(
  knowledge: Omit<StickerAlbumItem, 'owned'>[],
  stickers: string[],
): {
  items: StickerAlbumItem[];
  total: number;
  owned: number;
  percent: number;
  byType: Record<string, { owned: number; total: number }>;
  byCategory: { category: string; owned: number; total: number }[];
} {
  const ownedSet = new Set(stickers);
  const items = knowledge.map((item) => ({ ...item, owned: ownedSet.has(item.id) }));
  const byType: Record<string, { owned: number; total: number }> = {};
  const categoryMap = new Map<string, { owned: number; total: number }>();
  for (const item of items) {
    byType[item.type] ??= { owned: 0, total: 0 };
    byType[item.type].total += 1;
    if (item.owned) byType[item.type].owned += 1;
    const category = categoryMap.get(item.category) ?? { owned: 0, total: 0 };
    category.total += 1;
    if (item.owned) category.owned += 1;
    categoryMap.set(item.category, category);
  }
  const owned = items.filter((item) => item.owned).length;
  return {
    items,
    total: items.length,
    owned,
    percent: items.length ? Math.round((owned / items.length) * 100) : 0,
    byType,
    byCategory: [...categoryMap.entries()]
      .map(([category, counts]) => ({ category, ...counts }))
      .sort((a, b) => a.category.localeCompare(b.category, 'zh-CN')),
  };
}

export function dayKeyOf(now: number | Date = Date.now(), timeZone = DEFAULT_TIME_ZONE): string {
  return dayKeyInTimeZone(now, timeZone);
}

/** 最近 7 个自然日（含今天）里，有草莓进账的日子取平均；没有历史时退回“每日小目标”的保守估算。 */
export interface StrawberryPace {
  basis: 'recent' | 'daily-goal' | 'unknown';
  pace: number;
  activeDays: number;
}

export function getRecentStrawberryPace(
  rewards: Pick<RewardsState, 'log'>,
  settings: Pick<RewardSettings, 'dailyGoal' | 'starRules'>,
  now: number = Date.now(),
  timeZone = DEFAULT_TIME_ZONE,
): StrawberryPace {
  const dayMap = new Map<string, number>();
  const today = dayKeyInTimeZone(now, timeZone);
  const recentDays = new Set<string>();
  let cursor = today;
  for (let i = 0; i < 7; i += 1) {
    recentDays.add(cursor);
    cursor = previousDayKey(cursor);
  }
  for (const entry of Array.isArray(rewards.log) ? rewards.log : []) {
    const amount = Number(entry.strawberries ?? entry.stars ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const key = dayKeyInTimeZone(entry.at, timeZone);
    if (!recentDays.has(key)) continue;
    dayMap.set(key, (dayMap.get(key) ?? 0) + amount);
  }
  if (dayMap.size > 0) {
    const total = [...dayMap.values()].reduce((sum, value) => sum + value, 0);
    return { basis: 'recent', pace: Math.max(0, total / dayMap.size), activeDays: dayMap.size };
  }
  const goal = Math.max(1, Math.floor(Number(settings.dailyGoal) || 3));
  const planned = goal * Math.max(0, Number(settings.starRules.correct) || 0) + Math.max(0, Number(settings.starRules.dailyGoal) || 0);
  return planned > 0
    ? { basis: 'daily-goal', pace: planned, activeDays: goal }
    : { basis: 'unknown', pace: 0, activeDays: goal };
}

export interface SnakeUnlockEta {
  targetLevel: number;
  threshold: number;
  remaining: number;
  days: number | null;
  pace: number;
  basis: StrawberryPace['basis'] | 'unlocked';
  activeDays: number;
  shortText: string;
}

/** 给衣橱里每个未解锁装饰边上的“按最近学习计划还要几天”。 */
export function estimateSnakeUnlockEta(
  targetLevel: number,
  strawberries: number,
  snakeLevels: number[],
  rewards: Pick<RewardsState, 'log'>,
  settings: Pick<RewardSettings, 'dailyGoal' | 'starRules'>,
  now = Date.now(),
  timeZone = DEFAULT_TIME_ZONE,
): SnakeUnlockEta {
  const threshold = snakeLevels[Math.min(Math.max(0, targetLevel - 1), snakeLevels.length - 1)] ?? 0;
  const current = Math.max(0, Math.floor(Number(strawberries) || 0));
  const remaining = Math.max(0, threshold - current);
  if (remaining <= 0) {
    return { targetLevel, threshold, remaining: 0, days: 0, pace: 0, basis: 'unlocked', activeDays: 0, shortText: '已经解锁' };
  }
  const { basis, pace, activeDays } = getRecentStrawberryPace(rewards, settings, now, timeZone);
  if (basis === 'unknown' || pace <= 0) {
    return { targetLevel, threshold, remaining, days: null, pace, basis, activeDays, shortText: '继续按计划学习，就能解锁' };
  }
  const days = Math.max(1, Math.ceil(remaining / pace));
  const shortText = basis === 'recent'
    ? `按最近 ${activeDays} 天平均，约 ${days} 天后`
    : `按每天 ${settings.dailyGoal} 个知识果的小目标，约 ${days} 天后`;
  return { targetLevel, threshold, remaining, days, pace, basis, activeDays, shortText };
}
