import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { completeChallenge, getChallengeInfo, getOverview, startChallenge } from '../api';
import type { ChallengeInfo, ChallengeLevelView } from '../api';
import { SubPageHeader } from '../components/SubPageHeader';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { GrowthHeroSnake } from '../components/GrowthHeroSnake';
import { GuideBanner } from '../components/GuideBanner';
import { Link, useNavigate, useSearchParams } from '../lib/router';
import { playSound } from '../lib/audio';
import { celebrateGrowth } from '../lib/celebrate';
import { speak, stopSpeaking } from '../lib/speech';
import { buildQuestion } from '../lib/questions';
import { seededMiniRng, shuffleWithRng } from '../lib/minigames';
import { SpeakPrompt } from '../components/SpeakPrompt';
import type { Question } from '../lib/questions';
import {
  defaultRewardSettings,
  getSnakeLevelView,
} from '../../shared/growth';
import type { Knowledge, Overview, PlanItem, RewardsState } from '../types';

type Status = 'loading' | 'map' | 'playing' | 'complete' | 'error';

interface ChallengeQuestion {
  item: PlanItem;
  question: Question;
}

interface ChallengeSession {
  level: ChallengeLevelView;
  questions: ChallengeQuestion[];
  index: number;
  mistakes: number;
  correct: number;
}

interface ChallengeResult {
  levelName: string;
  stars: number;
  reward: number;
  rewardSummary: import('../../shared/growth').RewardSummary;
}

const LEVEL_BACKGROUNDS: Record<string, string> = {
  meadow: 'linear-gradient(145deg, #d8f6df, #fff4bd 58%, #ffe7b5)',
  garden: 'linear-gradient(145deg, #ffe3ed, #f3f5c7 55%, #dcf5e0)',
  brook: 'linear-gradient(145deg, #d5f3ff, #d8f4ea 56%, #fff0ce)',
  firefly: 'linear-gradient(145deg, #1f3357, #3d4f7a 56%, #4d3e70)',
  cloud: 'linear-gradient(145deg, #e4edff, #ffffff 52%, #ffe7f1)',
  starlit: 'linear-gradient(145deg, #28244f, #584482 54%, #21395f)',
};

function buildChallengeQuestions(info: ChallengeInfo, bank: Knowledge[], seed: number): ChallengeQuestion[] {
  const rng = seededMiniRng(0x51a7 ^ (seed * 2654435761));
  const learned = info.eligibleIds
    .map((id) => bank.find((item) => item.id === id))
    .filter((item): item is Knowledge => Boolean(item))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (learned.length === 0) return [];
  const order = shuffleWithRng(learned, rng);
  const questions: ChallengeQuestion[] = [];
  for (let index = 0; index < info.questionCount; index += 1) {
    const knowledge = order[index % order.length];
    // 每关每题独立随机成 listen / speak；不再使用旧 meaning/emoji/pinyin 循环。
    const questionType: 'listen' | 'speak' = rng() < 0.5 ? 'listen' : 'speak';
    const item: PlanItem = {
      knowledgeId: knowledge.id,
      mode: 'review',
      reason: 'weak',
      language: knowledge.type,
      questionType,
      knowledge,
    };
    questions.push({ item, question: buildQuestion(item, bank, rng) });
  }
  return questions;
}

export function ChallengePage() {
  const search = useSearchParams();
  const navigate = useNavigate();
  const studentId = search.get('student') || '';
  const [status, setStatus] = useState<Status>('loading');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [info, setInfo] = useState<ChallengeInfo | null>(null);
  const [session, setSession] = useState<ChallengeSession | null>(null);
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null);
  const [wrongLabels, setWrongLabels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChallengeResult | null>(null);
  const [flashBerry, setFlashBerry] = useState(false);
  const nextTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!studentId) {
      navigate('/', { replace: true });
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const [nextOverview, nextInfo] = await Promise.all([
        getOverview(),
        getChallengeInfo(studentId),
      ]);
      setOverview(nextOverview);
      setInfo(nextInfo);
      setStatus('map');
      document.title = '小蛇闯关 · 小蛇学字';
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '闯关地图没有打开。');
      setStatus('error');
    }
  }, [navigate, studentId]);

  useEffect(() => {
    void load();
    return () => {
      if (nextTimer.current !== null) window.clearTimeout(nextTimer.current);
      stopSpeaking();
    };
  }, [load]);

  const student = overview?.students.find((entry) => entry.id === studentId) ?? null;
  const rewardSettings = overview?.settings.rewards ?? defaultRewardSettings();
  const rewards = student?.rewards;
  const snakeLevel = rewards
    ? getSnakeLevelView(rewards.strawberries ?? 0, rewardSettings.snakeLevels)
    : null;

  const startLevel = async (levelId: string) => {
    if (busy || !overview || !info) return;
    setBusy(true);
    setError(null);
    try {
      const started = await startChallenge(studentId, levelId);
      const levelIndex = info.levels.findIndex((level) => level.id === levelId);
      const questions = buildChallengeQuestions(info, overview.knowledge, levelIndex + 1);
      if (questions.length === 0) throw new Error('还没有学过的知识果，先去和小蛇认一认字吧。');
      setOverview((current) =>
        current
          ? { ...current, students: current.students.map((entry) => entry.id === studentId ? { ...entry, rewards: started.rewards } : entry) }
          : current,
      );
      setSession({ level: started.level, questions, index: 0, mistakes: 0, correct: 0 });
      setFeedback(null);
      setWrongLabels([]);
      setResult(null);
      setStatus('playing');
      playSound('click');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '这一关还没准备好，再试一次吧。');
    } finally {
      setBusy(false);
    }
  };

  const backToMap = () => {
    setSession(null);
    setFeedback(null);
    setResult(null);
    setStatus('map');
    void load();
  };

  const finishCorrect = async () => {
    if (!session) return;
    setBusy(true);
    setFeedback('correct');
    setWrongLabels([]);
    setFlashBerry(true);
    window.setTimeout(() => setFlashBerry(false), 600);
    const nextCorrect = session.correct + 1;
    const nextMistakes = session.mistakes;
    if (nextCorrect >= session.questions.length) {
      try {
        const finished = await completeChallenge({
          studentId,
          levelId: session.level.id,
          correctCount: nextCorrect,
          mistakes: nextMistakes,
          totalQuestions: session.questions.length,
        });
        setOverview((currentValue) =>
          currentValue
            ? { ...currentValue, students: currentValue.students.map((entry) => entry.id === studentId ? { ...entry, rewards: finished.rewards } : entry) }
            : currentValue,
        );
        setResult({
          levelName: finished.levelName,
          stars: finished.stars,
          reward: finished.rewardSummary.challengeResult?.reward ?? 0,
          rewardSummary: finished.rewardSummary,
        });
        setStatus('complete');
        setSession((value) => (value ? { ...value, index: nextCorrect, correct: nextCorrect } : value));
        celebrateGrowth(finished.rewardSummary);
        playSound('grow');
        void getChallengeInfo(studentId).then(setInfo).catch(() => {});
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '通关奖励暂时没送到，再按一次试试看。');
        setFeedback(null);
        setBusy(false);
      }
      return;
    }
    setBusy(false);
    setSession((value) => (value ? { ...value, index: value.index + 1, correct: nextCorrect } : value));
  };

  const choose = async (label: string) => {
    if (busy || !session || !overview || feedback === 'correct') return;
    const current = session.questions[session.index];
    if (!current) return;
    if (label !== current.question.answer) {
      playSound('click');
      setFeedback('wrong');
      setWrongLabels((labels) => [...new Set([...labels, label])]);
      setSession((value) => (value ? { ...value, mistakes: value.mistakes + 1 } : value));
      return;
    }
    await finishCorrect();
  };

  /** speak 题：只有 ASR（或老师明确确认的降级）通过后才走和答对选项一样的路。读错不调用这里。 */
  const handleSpeakPass = async () => {
    if (busy || !session || feedback === 'correct') return;
    await finishCorrect();
  };

  const handleSpeakMistake = () => {
    if (!session) return;
    setSession((value) => (value ? { ...value, mistakes: value.mistakes + 1 } : value));
  };

  useEffect(() => {
    if (status !== 'playing' || !session) return;
    const q = session.questions[session.index]?.question;
    if (q?.type === 'listen') {
      speak(q.speakText, q.speechLang, { kind: 'listen', source: 'auto', key: `challenge:auto:${session.index}` });
    }
    return () => stopSpeaking();
    // 只按题号/关卡切换：同一题里反馈 re-render 不应再次自动读题。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, session?.index, session?.level.id]);

  useEffect(() => {
    if (status !== 'playing') return;
    setFeedback(null);
    setWrongLabels([]);
  }, [status]);

  useEffect(() => {
    if (status !== 'playing' || feedback !== 'correct') return;
    const timer = window.setTimeout(() => {
      setFeedback(null);
      setWrongLabels([]);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [feedback, session?.index, status]);

  if (status === 'loading') return <LoadingScene label="小蛇正在展开闯关地图…" />;
  if (status === 'error' && !info) return <ErrorScene message={error ?? '闯关地图没有打开。'} onRetry={() => void load()} title="小蛇闯关" />;
  if (!student || !overview || !info || !rewards || !snakeLevel) {
    return <ErrorScene message="还没有小朋友的档案。" onRetry={() => void load()} title="小蛇闯关" />;
  }

  return (
    <div className={`sub-page challenge-page ${status === 'playing' ? 'challenge-page--playing' : ''}`}>
      <SubPageHeader
        title="小蛇闯关"
        subtitle="带着自己搭配的小蛇沿着小路前进。没有倒计时，答错也没关系，再试一次就好。"
        studentName={student.name}
        studentAvatar={student.avatar}
        studentAvatarImage={student.avatarImage}
        studentColor={student.color}
        strawberries={rewards.strawberries ?? 0}
        stars={rewards.stars}
      />

      {status === 'map' && (
        <>
          <GuideBanner
            guideKey="challenge:map"
            text="挑一关去探险吧，已经学过的知识果会变成小路上的五道题。"
            className="guide-banner--sub"
          />
          <main className="challenge-map" data-testid="challenge-map">
            <section className="challenge-map__hero">
              <div className="challenge-map__snake" aria-hidden="true">
                <GrowthHeroSnake
                  stageIndex={0}
                  equipped={{}}
                  look={rewards.snakeWardrobe?.equipped}
                  level={snakeLevel.level}
                />
              </div>
              <div>
                <p className="eyebrow">带着你的小蛇出发</p>
                <h1>六条小路，六场知识冒险</h1>
                <p>
                  🍓 当前 <b>{rewards.strawberries ?? 0}</b> 颗草莓 · 小蛇 Lv.{snakeLevel.level} ·
                  已通关 {info.levels.filter((level) => level.progress?.cleared).length} / {info.levels.length}
                </p>
                <p className="challenge-map__hint">
                  每关 5 道题，来自你已经学过的知识果。第一次通关会得到关卡草莓奖励；重玩不发重复奖励，也不会改写复习到期时间。
                </p>
              </div>
            </section>
            {error && <p className="challenge-error" role="alert">{error}</p>}
            <section className="challenge-levels" aria-label="闯关地图关卡">
              {info.levels.map((level, index) => {
                const cleared = Boolean(level.progress?.cleared);
                const unlocked = level.unlocked;
                return (
                  <article
                    key={level.id}
                    className={`challenge-level-card ${unlocked ? '' : 'is-locked'} ${cleared ? 'is-cleared' : ''} ${['firefly', 'starlit'].includes(level.id) ? 'is-dark' : ''}`}
                    style={{ background: LEVEL_BACKGROUNDS[level.id] ?? undefined }}
                    data-testid={`challenge-level-${level.id}`}
                    data-unlocked={unlocked ? 'true' : 'false'}
                    data-cleared={cleared ? 'true' : 'false'}
                  >
                    <span className="challenge-level-card__number">{index + 1}</span>
                    <span className="challenge-level-card__emoji" aria-hidden="true">{level.emoji}</span>
                    <div className="challenge-level-card__copy">
                      <small>{level.theme}</small>
                      <h2>{level.name}</h2>
                      <p>
                        {cleared
                          ? `已通关 · 最佳 ${'★'.repeat(level.progress.bestStars)}${'☆'.repeat(3 - level.progress.bestStars)}`
                          : unlocked
                            ? `第一次通关 +${level.reward} 🍓`
                            : '先通过上一关，就能来这里探险啦'}
                      </p>
                      {level.progress.attempts > 0 && <small>试过 {level.progress.attempts} 次</small>}
                    </div>
                    {unlocked ? (
                      <button
                        type="button"
                        className="btn btn--primary challenge-level-card__button"
                        onClick={() => void startLevel(level.id)}
                        disabled={busy || info.eligibleCount < 1}
                        data-testid={`challenge-start-${level.id}`}
                      >
                        {cleared ? '再挑战' : '出发闯关'}
                      </button>
                    ) : (
                      <span className="challenge-level-card__locked" data-testid={`challenge-locked-${level.id}`}>🔒 先过上一关</span>
                    )}
                  </article>
                );
              })}
            </section>
            {info.eligibleCount < 1 && (
              <p className="challenge-empty-note">还没有学过的知识果，先去认识几颗，再回来闯关吧。</p>
            )}
          </main>
        </>
      )}

      {status === 'playing' && session && (
        <main
          className={`challenge-play challenge-play--${session.level.id}`}
          style={{ background: LEVEL_BACKGROUNDS[session.level.id] ?? undefined }}
          data-testid="challenge-screen"
          data-level-id={session.level.id}
        >
          <GuideBanner
            guideKey={`challenge:${session.level.id}:${session.index}:${session.questions[session.index]?.question.type ?? 'listen'}`}
            text={session.questions[session.index]?.question.type === 'speak' ? '看这个词，大声读出来' : '听一听，选出你听到的词'}
            className="guide-banner--sub challenge-guide"
            replay={null}
          />
          <div className="challenge-play__top">
            <button type="button" className="challenge-back" onClick={backToMap}>← 回地图</button>
            <div>
              <p className="eyebrow">{session.level.theme}</p>
              <h1>{session.level.emoji} {session.level.name}</h1>
            </div>
            <span className="challenge-progress-pill" data-testid="challenge-progress">
              {session.correct} / {session.questions.length}
            </span>
          </div>

          <div className="challenge-trail" aria-label="闯关进度">
            {session.questions.map((entry, index) => (
              <div
                key={`${entry.item.knowledgeId}-${index}`}
                className={`challenge-trail__stop ${index < session.correct ? 'is-passed' : index === session.index ? 'is-current' : ''}`}
                data-testid={`challenge-step-${index}`}
              >
                <span>{index < session.correct ? '🍓' : index + 1}</span>
              </div>
            ))}
            <div
              className="challenge-trail__snake"
              style={{ left: `${Math.max(0, Math.min(96, ((session.correct - 0.45) / session.questions.length) * 100))}%` }}
              aria-hidden="true"
            >
              <GrowthHeroSnake stageIndex={0} equipped={{}} look={rewards.snakeWardrobe?.equipped} level={snakeLevel.level} />
            </div>
          </div>

          <section className="challenge-question-card" key={`${session.level.id}-${session.index}`} data-testid={`challenge-question-${session.index}`} data-question-type={session.questions[session.index]?.question.type}>
            <div className="challenge-question-card__head">
              <span className="eyebrow">第 {session.index + 1} 题 · {session.level.name}</span>
              <span className="challenge-question-kind">{session.questions[session.index]?.question.eyebrow}</span>
            </div>
            <h2>{session.questions[session.index]?.question.title}</h2>
            {session.questions[session.index]?.question.type === 'listen' ? (
              <>
                <button
                  type="button"
                  className="challenge-listen-button"
                  onClick={() => {
                    const q = session.questions[session.index].question;
                    playSound('click');
                    void speak(q.speakText, q.speechLang, { kind: 'listen', source: 'manual', key: 'challenge:speak' });
                  }}
                  data-testid="challenge-listen"
                >
                  👂 再听一遍
                </button>
                <div className="challenge-options">
                  {session.questions[session.index]?.question.choices.map((choice, index) => {
                    const correct = choice === session.questions[session.index].question.answer;
                    return (
                      <button
                        key={choice}
                        type="button"
                        className={`challenge-option ${feedback === 'correct' && correct ? 'is-correct' : ''} ${wrongLabels.includes(choice) ? 'is-wrong' : ''}`}
                        onClick={() => void choose(choice)}
                        disabled={busy || feedback === 'correct' || wrongLabels.includes(choice)}
                        data-testid={`challenge-option-${index}`}
                        data-correct={correct ? 'true' : 'false'}
                        data-label={choice}
                      >
                        <span className="challenge-option__letter" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
                        <span>{choice}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <SpeakPrompt
                key={`challenge-speak-${session.level.id}-${session.index}`}
                question={session.questions[session.index].question}
                type={session.questions[session.index].item.knowledge.type}
                passed={feedback === 'correct'}
                busy={busy}
                otherWords={overview?.knowledge.map((entry) => entry.word) ?? []}
                onPass={() => handleSpeakPass()}
                onMistake={handleSpeakMistake}
              />
            )}
            <div className={`challenge-feedback ${feedback === 'correct' ? 'is-correct' : feedback === 'wrong' ? 'is-wrong' : ''}`} role="status" data-testid="challenge-feedback">
              {feedback === 'correct'
                ? '🍓 吃到了！小蛇向前走了一格。'
                : feedback === 'wrong'
                  ? '没关系，再想一想。答错不会失败，小蛇会等你。'
                  : session.questions[session.index]?.question.type === 'speak'
                    ? '看这个词，大声读出来。读错也没关系，可以再读一次。'
                    : '选一个你觉得对的答案吧，没有倒计时。'}
            </div>
            {flashBerry && <span className="challenge-berry-pop" data-testid="challenge-berry-pop" aria-hidden="true">🍓 +1</span>}
          </section>
        </main>
      )}

      {status === 'complete' && result && (
        <main className="challenge-complete" data-testid="challenge-complete">
          <div className="challenge-complete__rays" aria-hidden="true" />
          <p className="eyebrow">✦ 闯关成功 ✦</p>
          <h1>{result.levelName}，通关啦！</h1>
          <div className="challenge-complete__stars" aria-label={`得到 ${result.stars} 颗星`} data-testid="challenge-stars">
            {'★'.repeat(result.stars)}{'☆'.repeat(3 - result.stars)}
          </div>
          <p className="challenge-complete__reward" data-testid="challenge-reward">
            {result.reward > 0 ? `首次通关 +${result.reward} 🍓` : '重玩也很快乐 · 本次不再重复发草莓奖励'}
          </p>
          <div className="challenge-complete__snake" aria-hidden="true">
            <GrowthHeroSnake stageIndex={0} equipped={{}} look={rewards.snakeWardrobe?.equipped} level={snakeLevel.level} />
          </div>
          <p>现在小蛇一共有 <b>{rewards.strawberries ?? 0}</b> 颗草莓 · Lv.{snakeLevel.level}</p>
          <div className="challenge-complete__actions">
            <button type="button" className="btn btn--primary" onClick={() => void startLevel(session?.level.id ?? info.levels[0].id)} disabled={busy} data-testid="challenge-again">
              再闯一次
            </button>
            <button type="button" className="btn btn--soft" onClick={backToMap} data-testid="challenge-map-back">
              回闯关地图
            </button>
            <Link to="/" className="btn btn--soft" data-testid="challenge-home">回首页</Link>
          </div>
        </main>
      )}
    </div>
  );
}
