import type {
  RewardLogEntry,
  RewardSettings,
  RewardSummary,
  RewardsState,
} from '../shared/growth';

export type {
  CostumeSlot,
  DailyState,
  GrowthView,
  HomeUnlock,
  LoginSurprise,
  RewardLogEntry,
  RewardSettings,
  RewardSummary,
  RewardsState,
  StageDef,
} from '../shared/growth';

export type KnowledgeType = 'hanzi' | 'english';
export type QuestionType = 'listen' | 'speak' | 'pinyin' | 'meaning' | 'emoji';
export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Knowledge {
  id: string;
  type: KnowledgeType;
  word: string;
  phonetic: string;
  meaning: string;
  example: string;
  emoji: string;
  category: string;
  difficulty: number;
  createdAt: string;
  updatedAt: string;
}

export interface Mastery {
  learned: number;
  mastered: number;
  total: number;
  percent: number;
}

export interface StudentSettings {
  dailyNew: number;
  reviewLimit: number;
}

export interface Student {
  id: string;
  name: string;
  avatar: string;
  avatarImage: string | null;
  color: string;
  tagline: string;
  settings: StudentSettings;
  createdAt: string;
  mastery: Mastery;
  rewards: RewardsState;
  summary?: TaskSummary;
}

export interface TaskSummary {
  new: number;
  review: number;
  total: number;
}

export interface Progress {
  studentId: string;
  knowledgeId: string;
  level: number;
  dueAt: string | null;
  lastSeenAt: string | null;
  learnedAt: string | null;
  correctCount: number;
  wrongCount: number;
  streak: number;
}

export interface AnswerRecord {
  id: string;
  studentId: string;
  knowledgeId: string;
  word: string;
  type: KnowledgeType;
  correct: boolean;
  answeredAt: string;
  mode: 'new' | 'review';
  questionType: QuestionType;
  /** 仅当 speak 题使用老师确认降级时出现；由服务端写入。 */
  speechFallback?: 'teacher-confirmed';
}

export interface PlanItem {
  knowledgeId: string;
  mode: 'new' | 'review';
  reason: 'new' | 'due' | 'weak';
  language: KnowledgeType;
  questionType: QuestionType;
  knowledge: Knowledge;
}

export interface PlanCounts {
  total: number;
  new: number;
  review: number;
  due: number;
  weak: number;
  dueAvailable: number;
  newAvailable: number;
  learnedToday: number;
  dailyNew: number;
  reviewLimit: number;
}

export interface EffectiveSettings {
  dailyNew: number;
  reviewLimit: number;
  intervalsDays: number[];
  maxLevel: number;
  wrongDelayMinutes: number;
  timeZone: string;
}

export interface Plan {
  studentId: string;
  generatedAt: string;
  dayKey: string;
  timeZone: string;
  items: PlanItem[];
  counts: PlanCounts;
  policy: {
    intervalsDays: number[];
    maxLevel: number;
    wrongDelayMinutes: number;
  };
  settings?: EffectiveSettings;
  student?: Pick<Student, 'id' | 'name' | 'avatar' | 'avatarImage' | 'color' | 'rewards' | 'mastery'>;
  knowledgeBank?: Knowledge[];
  rewardSettings?: RewardSettings;
}

export interface Overview {
  serverTime: string;
  dayKey: string;
  knowledgeCount: number;
  students: Student[];
  knowledge: Knowledge[];
  settings: {
    intervalsDays: number[];
    timeZone: string;
    wrongDelayMinutes: number;
    maxLevel?: number;
    rewards: RewardSettings;
  };
}

export interface AdminStudent extends Student {
  settings: EffectiveSettings;
  summary: TaskSummary;
}

export interface AdminOverview {
  serverTime: string;
  dayKey: string;
  storage: StorageInfo;
  knowledgeCount: number;
  knowledge: Knowledge[];
  students: AdminStudent[];
  settings: {
    intervalsDays: number[];
    timeZone: string;
    wrongDelayMinutes: number;
    maxLevel: number;
    rewards: RewardSettings;
  };
  progress: Progress[];
  records: AnswerRecord[];
  rewardLog: (RewardLogEntry & { studentId: string; studentName: string; studentAvatar: string })[];
  plans: Record<string, Plan>;
  stats: {
    knowledge: number;
    hanzi: number;
    english: number;
    students: number;
    learned: number;
    dueNow: number;
    recordCount: number;
    rewardLogCount: number;
    totalStars: number;
    totalStickers: number;
  };
}

export interface StorageInfo {
  dataFile: string;
  dataFileLabel: string;
  backupsDir: string;
  backupsDirLabel: string;
  lastSavedAt: string | null;
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  lastBackupReason: string | null;
  backupCount: number;
  backupRetention: number;
  isDefaultDataFile: boolean;
}

export interface AnswerResult {
  ok: boolean;
  record: AnswerRecord;
  progress: Progress;
  mastery: Mastery;
  rewards: RewardsState;
  rewardSummary: RewardSummary;
}

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  listen: '听音找字/词',
  speak: '看词读音',
  // 旧记录兼容：这些题型已经不再出题，只历史记录/旧数据仍显示。
  pinyin: '旧·选拼音',
  meaning: '旧·选意思',
  emoji: '旧·看图选词',
};

export const TYPE_LABEL: Record<KnowledgeType, string> = {
  hanzi: '汉字',
  english: '英文',
};

export const DIFFICULTY_LABEL: Record<number, string> = {
  1: '入门',
  2: '进阶',
  3: '挑战',
};
