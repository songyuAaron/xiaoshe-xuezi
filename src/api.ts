import type {
  AdminOverview,
  AnswerResult,
  Knowledge,
  KnowledgeType,
  Overview,
  Plan,
  QuestionType,
  StudentSettings,
} from './types';
import type {
  ChallengeLevelConfig,
  ChallengeState,
  SnakeWardrobeEquipped,
  LoginSurprise,
  RewardSettings,
  RewardSummary,
  RewardsState,
} from '../shared/growth';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('网络开小差了，请稍后再试一次。', 0);
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `请求没有成功（${response.status}）`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

function post<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export function getOverview(): Promise<Overview> {
  return request<Overview>('/api/overview');
}

export function createSession(studentId: string): Promise<Plan> {
  return post<Plan>('/api/session', { studentId });
}

export interface AnswerPayload {
  studentId: string;
  knowledgeId: string;
  correct: boolean;
  mode: 'new' | 'review';
  questionType: QuestionType;
  rainbow?: boolean;
  /** speak 题在无麦克风/权限拒绝时老师点“老师确认读对”的明确降级。 */
  speechFallback?: 'teacher-confirmed';
}

export function submitAnswer(payload: AnswerPayload): Promise<AnswerResult> {
  return post<AnswerResult>('/api/answer', payload);
}

export function getAdminOverview(): Promise<AdminOverview> {
  return request<AdminOverview>('/api/admin/overview');
}

export type KnowledgeDraft = Omit<Knowledge, 'id' | 'createdAt' | 'updatedAt'>;

export function addKnowledge(draft: KnowledgeDraft): Promise<{ ok: true; knowledge: Knowledge }> {
  return post('/api/admin/knowledge', draft);
}

export function updateKnowledge(
  id: string,
  patch: Partial<KnowledgeDraft>,
): Promise<{ ok: true; knowledge: Knowledge }> {
  return request(`/api/admin/knowledge/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function deleteKnowledge(id: string): Promise<{ ok: true }> {
  return request(`/api/admin/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface StudentDraft {
  name: string;
  avatar: string;
  color: string;
  tagline: string;
  settings: StudentSettings;
}

export function addStudent(draft: StudentDraft): Promise<{ ok: true }> {
  return post('/api/admin/students', draft);
}

export function updateStudent(
  id: string,
  patch: Partial<Omit<StudentDraft, 'settings'>> & { settings?: Partial<StudentSettings> },
): Promise<{ ok: true }> {
  return request(`/api/admin/students/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function deleteStudent(id: string): Promise<{ ok: true }> {
  return request(`/api/admin/students/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function uploadStudentAvatar(
  studentId: string,
  dataUrl: string,
): Promise<{ ok: true; avatarImage: string; student: { id: string; avatarImage: string | null } }> {
  return post(`/api/admin/students/${encodeURIComponent(studentId)}/avatar`, { dataUrl });
}

export function resetStudentAvatar(
  studentId: string,
): Promise<{ ok: true; avatarImage: null; student: { id: string; avatarImage: null } }> {
  return request(`/api/admin/students/${encodeURIComponent(studentId)}/avatar`, { method: 'DELETE' });
}

export function saveSettings(patch: {
  intervalsDays?: number[];
  wrongDelayMinutes?: number;
  timeZone?: string;
  rewards?: RewardSettings;
}): Promise<{ ok: true }> {
  return request('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(patch) });
}

export interface RewardEnvelope {
  rewards: RewardsState;
  rewardSummary: RewardSummary;
}

export function claimReadReward(studentId: string, knowledgeId: string): Promise<{ ok: true } & RewardEnvelope> {
  return post('/api/reward/read', { studentId, knowledgeId });
}

export interface DailyLoginResult extends RewardEnvelope {
  ok: true;
  alreadyClaimed: boolean;
  surprise: LoginSurprise;
}

export function claimDailyLogin(studentId: string): Promise<DailyLoginResult> {
  return post('/api/daily/login', { studentId });
}

export type CostumeAction = 'buy' | 'equip' | 'unequip';

export function costumeAction(
  studentId: string,
  action: CostumeAction,
  payload: { costumeId?: string; slot?: string },
): Promise<{ ok: true; action: CostumeAction; rewards: RewardsState; costume?: unknown }> {
  return post('/api/rewards/costume', { studentId, action, ...payload });
}

export interface ChallengeLevelView extends ChallengeLevelConfig {
  unlocked: boolean;
  progress: ChallengeState['levels'][string];
}

export interface ChallengeInfo {
  ok: true;
  levels: ChallengeLevelView[];
  questionCount: number;
  eligibleIds: string[];
  eligibleCount: number;
  challenge: ChallengeState['levels'];
}

export function getChallengeInfo(studentId: string): Promise<ChallengeInfo> {
  return request<ChallengeInfo>(`/api/challenge?studentId=${encodeURIComponent(studentId)}`);
}

export function startChallenge(
  studentId: string,
  levelId: string,
): Promise<{ ok: true; rewards: RewardsState; level: ChallengeLevelView; questionCount: number }> {
  return post('/api/challenge/start', { studentId, levelId });
}

export function completeChallenge(payload: {
  studentId: string;
  levelId: string;
  correctCount: number;
  mistakes: number;
  totalQuestions: number;
}): Promise<{
  ok: true;
  rewards: RewardsState;
  rewardSummary: RewardSummary;
  levelName: string;
  stars: number;
}> {
  return post('/api/challenge/complete', payload);
}

export function saveSnakeLook(
  studentId: string,
  look: SnakeWardrobeEquipped,
): Promise<{ ok: true; rewards: RewardsState }> {
  return post('/api/snake/look', { studentId, look });
}

export function resetDemo(): Promise<{ ok: true } & AdminOverview> {
  return post('/api/admin/reset', {});
}

export interface PronunciationLookup {
  ok: boolean;
  type: KnowledgeType;
  word: string;
  phonetic: string;
  meaning?: string;
  example?: string;
  exampleTranslation?: string;
  lexiconOk?: boolean;
  lexiconError?: string;
  meaningSource?: string | null;
  exampleSource?: string | null;
  lexiconSource?: string | null;
  sources?: { phonetic?: string | null; meaning?: string | null; example?: string | null };
  source?: 'pinyin-pro' | 'local-ipa' | 'dictionaryapi' | 'cache' | 'local-lexicon' | string;
  error?: string;
}

export function lookupPronunciation(
  type: KnowledgeType,
  word: string,
): Promise<PronunciationLookup> {
  const params = new URLSearchParams({ type, word });
  return request<PronunciationLookup>(`/api/lookup?${params.toString()}`);
}

export const TYPE_TRANSLATION: Record<KnowledgeType, string> = {
  hanzi: '汉字',
  english: '英文',
};
