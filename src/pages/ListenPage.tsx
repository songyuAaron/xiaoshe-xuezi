import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createSession, submitAnswer } from '../api';
import { SubPageHeader } from '../components/SubPageHeader';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { SpeakerIcon } from '../components/Illustrations';
import { GuideBanner } from '../components/GuideBanner';
import { GrowthHeroSnake } from '../components/GrowthHeroSnake';
import { Link, useNavigate, useSearchParams } from '../lib/router';
import { playSound } from '../lib/audio';
import { celebrateGrowth } from '../lib/celebrate';
import { speak, stopSpeaking } from '../lib/speech';
import {
  buildListenRound,
  listenRoundCount,
  type ListenRound,
} from '../lib/minigames';
import {
  createRewardsState,
  defaultRewardSettings,
  getGrowthView,
  getSnakeLevelView,
} from '../../shared/growth';
import type { Plan, RewardsState } from '../types';

type Status = 'loading' | 'error' | 'blocked' | 'playing' | 'complete';
type Feedback = 'none' | 'correct' | 'wrong';

export function ListenPage() {
  const search = useSearchParams();
  const navigate = useNavigate();
  const studentId = search.get('student') || '';
  const [status, setStatus] = useState<Status>('loading');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [rounds, setRounds] = useState<ListenRound[]>([]);
  const [roundIndex, setRoundIndex] = useState(0);
  const [rewards, setRewards] = useState<RewardsState>(() => createRewardsState());
  const [masteredCount, setMasteredCount] = useState(0);
  const [earnedStars, setEarnedStars] = useState(0);
  const [newStickers, setNewStickers] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<Feedback>('none');
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [wrongIds, setWrongIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('今天的听音果没有准备好。');
  const nextTimer = useRef<number | null>(null);
  const student = plan?.student;
  const rewardSettings = plan?.rewardSettings ?? defaultRewardSettings();
  const growth = useMemo(
    () => getGrowthView(rewards, masteredCount, rewardSettings),
    [rewards, masteredCount, rewardSettings],
  );
  const snakeLevel = getSnakeLevelView(rewards.strawberries ?? 0, rewardSettings.snakeLevels);
  const round = rounds[roundIndex] ?? null;

  const clearNextTimer = useCallback(() => {
    if (nextTimer.current !== null) {
      window.clearTimeout(nextTimer.current);
      nextTimer.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    if (!studentId) {
      navigate('/', { replace: true });
      return;
    }
    clearNextTimer();
    setStatus('loading');
    setError(null);
    try {
      const nextPlan = await createSession(studentId);
      const bank = nextPlan.knowledgeBank ?? [];
      const count = listenRoundCount(nextPlan.items.length);
      const nextRounds = nextPlan.items
        .slice(0, count)
        .map((item, index) => buildListenRound(item, bank, index));
      setPlan(nextPlan);
      setRounds(nextRounds);
      setRoundIndex(0);
      setRewards(nextPlan.student?.rewards ?? createRewardsState({ now: Date.now() }));
      setMasteredCount(nextPlan.student?.mastery.learned ?? 0);
      setEarnedStars(0);
      setNewStickers([]);
      setFeedback('none');
      setChosenId(null);
      setWrongIds([]);
      setBusy(false);
      setStatus(nextRounds.length > 0 ? 'playing' : 'blocked');
      document.title = '听音摘果 · 小蛇学字';
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : '今天的听音果没有准备好。');
      setStatus('error');
    }
  }, [clearNextTimer, navigate, studentId]);

  useEffect(() => {
    void load();
    return () => {
      clearNextTimer();
      stopSpeaking();
      delete (window as typeof window & { __XIAOSHE_LISTEN__?: unknown }).__XIAOSHE_LISTEN__;
    };
  }, [clearNextTimer, load]);

  useEffect(() => {
    if (status !== 'playing' || !round) return;
    speak(round.speakText, round.speechLang, {
      kind: 'listen',
      source: 'auto',
      key: 'listen:auto',
    });
  }, [status, roundIndex, round?.speakText, round?.speechLang]);

  useEffect(() => {
    if (!round) return;
    (window as typeof window & { __XIAOSHE_LISTEN__?: { snapshot: () => unknown } }).__XIAOSHE_LISTEN__ = {
      snapshot: () => ({
        status,
        roundIndex,
        roundsLength: rounds.length,
        targetKnowledgeId: round.targetKnowledgeId,
        targetMode: round.targetMode,
        displayMode: round.displayMode,
        choices: round.choices.map((choice) => ({
          ...choice,
          isCorrect: choice.knowledgeId === round.answerKnowledgeId,
        })),
        wrongIds,
        feedback,
        earnedStars,
        newStickers,
        stars: rewards.stars,
        masteredCount,
        stageIndex: growth.stageIndex,
      }),
    };
    return () => {
      delete (window as typeof window & { __XIAOSHE_LISTEN__?: unknown }).__XIAOSHE_LISTEN__;
    };
  }, [status, round, roundIndex, rounds.length, wrongIds, feedback, earnedStars, newStickers, rewards.stars, rewards.strawberries, masteredCount, growth.stageIndex]);

  const choose = async (choice: ListenRound['choices'][number]) => {
    if (!round || status !== 'playing' || busy || feedback === 'correct') return;
    if (wrongIds.includes(choice.knowledgeId)) return;
    const correct = choice.knowledgeId === round.answerKnowledgeId;
    setBusy(true);
    setChosenId(choice.knowledgeId);
    setError(null);
    try {
      const result = await submitAnswer({
        studentId,
        knowledgeId: round.targetKnowledgeId,
        correct,
        mode: round.targetMode,
        questionType: 'listen',
      });
      setRewards(result.rewards);
      setMasteredCount(result.mastery.learned);
      celebrateGrowth(result.rewardSummary);
      if (!correct) {
        setWrongIds((ids) => (ids.includes(choice.knowledgeId) ? ids : [...ids, choice.knowledgeId]));
        setFeedback('wrong');
        setChosenId(null);
        setBusy(false);
        playSound('wrong');
        return;
      }
      setFeedback('correct');
      setEarnedStars((value) => value + result.rewardSummary.strawberriesEarned);
      if (result.rewardSummary.newStickers.length > 0) {
        setNewStickers((value) => Array.from(new Set([...value, ...result.rewardSummary.newStickers])));
      }
      playSound('correct');
      clearNextTimer();
      nextTimer.current = window.setTimeout(() => {
        nextTimer.current = null;
        if (roundIndex + 1 >= rounds.length) {
          setBusy(false);
          setStatus('complete');
          return;
        }
        setRoundIndex((index) => index + 1);
        setFeedback('none');
        setChosenId(null);
        setWrongIds([]);
        setBusy(false);
      }, 1150);
    } catch (reason) {
      setBusy(false);
      setChosenId(null);
      setError(reason instanceof Error ? reason.message : '小蛇没听清，再点一次试试看。');
    }
  };

  if (status === 'loading' && rounds.length === 0) {
    return <LoadingScene label="小蛇正在把听音果摆上草地…" />;
  }
  if (status === 'error') return <ErrorScene message={loadError} onRetry={() => void load()} />;
  if (!student) return <LoadingScene label="小蛇正在把听音果摆上草地…" />;

  return (
    <div className="sub-page listen-page">
      <SubPageHeader
        title="听音摘果"
        subtitle="听小蛇读一读，从四个文字选项里选出正确的那一个"
        studentName={student.name}
        studentAvatar={student.avatar}
        studentAvatarImage={student.avatarImage}
        studentColor={student.color}
        stars={rewards.stars}
        strawberries={rewards.strawberries}
      />
      <GuideBanner
        guideKey={status === 'complete' ? 'listen:complete' : 'listen:intro'}
        text={
          status === 'complete'
            ? '全部摘对啦，小耳朵真灵！'
            : '听一听小蛇读的词，摘走正确的那颗知识果'
        }
        className="guide-banner--sub"
        replay={
          status === 'playing' && round
            ? {
                text: round.speakText,
                lang: round.speechLang,
                kind: 'listen',
                key: 'listen:replay-current',
              }
            : null
        }
      />
      <main className="listen-main">
        {status === 'blocked' || !round ? (
          <section className="listen-blocked">
            <span aria-hidden="true">🍓🌙</span>
            <h1>今天的听音果都吃完啦</h1>
            <p>没有剩下的知识果可以摘了。回首页看看明天的新任务，或者去玩翻翻乐复习一下吧。</p>
            <div className="memory-complete__actions">
              <Link to="/" className="btn btn--primary">回首页</Link>
              <Link to={`/memory?student=${encodeURIComponent(studentId)}`} className="btn btn--soft">去玩记忆翻翻乐</Link>
            </div>
          </section>
        ) : (
          <>
            <section className="listen-stage-card" aria-label="听音摘果">
              <div className="listen-head">
                <div>
                  <p className="eyebrow">第 {roundIndex + 1} / {rounds.length} 颗</p>
                  <h2>{round.targetMode === 'review' ? '听一听老朋友' : '听一听新朋友'}</h2>
                </div>
                <span className="listen-mode-pill">
                  {round.speechLang === 'zh-CN' ? '👂 听音选字' : '👂 听音选词'}
                </span>
              </div>

              <div className="listen-prompt">
                <button
                  type="button"
                  className="listen-big-orb"
                  onClick={() => {
                    playSound('click');
                    speak(round.speakText, round.speechLang, {
                      kind: 'listen',
                      source: 'manual',
                      key: 'listen:speak',
                    });
                  }}
                  data-testid="listen-speak"
                  aria-label="再听一遍读音"
                >
                  <span className="listen-big-orb__ring" aria-hidden="true" />
                  <span className="listen-big-orb__icon" aria-hidden="true"><SpeakerIcon /></span>
                  <span>点我听一听</span>
                </button>
                <p className="listen-prompt__title">
                  {feedback === 'correct'
                    ? '摘到啦！真棒！'
                    : feedback === 'wrong'
                      ? '慢一点，再听一听再摘吧～'
                      : '小蛇读的是哪个词呢？'}
                </p>
                <p className="listen-prompt__hint">听多少遍都可以，没有倒计时，慢慢来。</p>
              </div>

              <div className="listen-choices" role="group" aria-label="四个文字选项">
                {round.choices.map((choice, index) => {
                  const isCorrect = choice.knowledgeId === round.answerKnowledgeId;
                  const wasWrong = wrongIds.includes(choice.knowledgeId);
                  const isChosen = chosenId === choice.knowledgeId;
                  const showCorrect = feedback === 'correct' && isCorrect;
                  return (
                    <button
                      key={choice.knowledgeId}
                      type="button"
                      className={`listen-choice ${showCorrect ? 'is-correct' : ''} ${
                        wasWrong ? 'is-wrong' : ''
                      } ${isChosen && feedback === 'wrong' ? 'is-chosen-wrong' : ''}`}
                      onClick={() => void choose(choice)}
                      disabled={busy || feedback === 'correct' || wasWrong}
                      data-testid={`listen-option-${index}`}
                      data-correct={isCorrect ? 'true' : 'false'}
                      data-knowledge-id={choice.knowledgeId}
                      data-display-mode="word"
                      aria-label={`选项 ${index + 1}：${choice.label}`}
                    >
                      <span className="listen-choice__halo" aria-hidden="true" />
                      <span className="listen-choice__content" aria-hidden="true">
                        {choice.display}
                      </span>
                      <span className="listen-choice__mark" aria-hidden="true">
                        {showCorrect ? '✓' : wasWrong ? '·' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div
                className={`listen-feedback ${feedback === 'correct' ? 'is-correct' : ''}`}
                role="status"
                aria-live="polite"
                data-testid="listen-feedback"
              >
                {feedback === 'correct'
                  ? `摘到啦！这次得到 +${earnedStars} 🍓`
                  : feedback === 'wrong'
                    ? '差一点点，再听一次小喇叭，换一个文字选项试试看。'
                    : error || '听清楚了吗？选一个你觉得对的文字选项吧。'}
              </div>
              {error && <p className="listen-error" role="alert">{error}</p>}
            </section>

            <aside className="listen-side">
              <section className="side-snake-look" data-testid="listen-snake-look" data-snake-level={snakeLevel.level}>
                <div className="side-snake-look__art" aria-hidden="true">
                  <GrowthHeroSnake
                    stageIndex={growth.stageIndex}
                    equipped={rewards.equipped}
                    look={rewards.snakeWardrobe?.equipped}
                    level={snakeLevel.level}
                  />
                </div>
                <div className="side-snake-look__copy">
                  <b>🐍 小蛇 Lv.{snakeLevel.level}</b>
                  <span>🍓 {rewards.strawberries ?? 0} · 今日 +{rewards.dailyStrawberries ?? 0}</span>
                </div>
              </section>
              <section className="listen-side-card listen-side-card--mint">
                <p className="eyebrow">今天的小进步</p>
                <h2>{growth.stage.emoji} {growth.stage.name}</h2>
                <p>
                  {growth.maxed ? '已经是知识小龙啦！' : `再认识 ${growth.remaining} 个新朋友，小蛇就再长大一点。`}
                </p>
                <div className="mini-growth-track" aria-hidden="true">
                  <i style={{ width: `${growth.maxed ? 100 : Math.max(4, growth.progressPercent)}%` }} />
                </div>
                <div className="listen-side__stats">
                  <span><small>本次 +🍓 草莓</small><b data-testid="listen-earned-strawberries">+{earnedStars}</b></span>
                  <span><small>新贴纸</small><b>{newStickers.length}</b></span>
                  <span><small>已听</small><b>{feedback === 'correct' ? Math.min(roundIndex + 1, rounds.length) : roundIndex} / {rounds.length}</b></span>
                </div>
              </section>
              <section className="listen-side-card listen-side-card--cream">
                <h3>小蛇的小提醒</h3>
                <p>听清楚再选；选错了也没有关系，小蛇会等你再听一遍。每次答对都会记进今天的复习和成长里，还会变成甜甜的草莓积分。</p>
                <div className="listen-progress-dots" aria-hidden="true">
                  {rounds.map((entry, index) => (
                    <i
                      key={entry.targetKnowledgeId}
                      className={index < roundIndex || (index === roundIndex && feedback === 'correct') ? 'is-done' : index === roundIndex ? 'is-current' : ''}
                    />
                  ))}
                </div>
              </section>
              <Link to="/" className="memory-back-link">← 回首页，换一种玩法</Link>
            </aside>
          </>
        )}
      </main>

      {status === 'complete' && (
        <div className="memory-complete-backdrop">
          <section className="memory-complete" role="dialog" aria-modal="true" data-testid="listen-complete">
            <div className="memory-complete__sparkles" aria-hidden="true">👂 🍓 ✨</div>
            <p className="eyebrow">小耳朵真灵</p>
            <h1>听音摘果，摘完啦！</h1>
            <p className="memory-complete__copy">
              {student.name} 听清了 {rounds.length} 个词，<br />
              小蛇把甜甜的果子都收进了小篮子。
            </p>
            <div className="memory-complete__stats">
              <span><small>本次得到</small><b>+{earnedStars} 🍓</b></span>
              <span><small>新贴纸</small><b>{newStickers.length} 张</b></span>
              <span><small>摘到果子</small><b>{rounds.length} 颗</b></span>
            </div>
            <div className="memory-complete__stage">
              {growth.stage.emoji} {growth.stage.name}
              {growth.maxed ? ' · 最高阶段' : ` · 再认识 ${growth.remaining} 个新朋友就长大`}
            </div>
            <div className="memory-complete__actions">
              <button type="button" className="btn btn--primary" onClick={() => void load()} data-testid="listen-again">
                再摘一轮
              </button>
              <Link to={`/memory?student=${encodeURIComponent(studentId)}`} className="btn btn--soft" data-testid="listen-to-memory">
                去玩翻翻乐
              </Link>
              <Link to="/" className="btn btn--soft" data-testid="listen-home">
                回首页
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
