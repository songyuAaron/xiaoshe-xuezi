import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useState,
} from 'react';
import { createSession } from '../api';
import { Brand } from '../components/Brand';
import { Homecoming } from '../components/Homecoming';
import { LearnQuizModal } from '../components/LearnQuizModal';
import { EmptyPlanCard, ErrorScene, LoadingScene } from '../components/PageStates';
import { SnakeBoard } from '../components/SnakeBoard';
import { SoundToggle } from '../components/SoundToggle';
import { VoiceToggle } from '../components/VoiceToggle';
import { AvatarFace } from '../components/StudentAvatar';
import { GuideBanner } from '../components/GuideBanner';
import { playSound } from '../lib/audio';
import {
  BOARD_COLS,
  BOARD_ROWS,
  TICK_MS,
  createInitialGame,
  gameReducer,
  type GameState,
} from '../lib/game';
import { buildQuestion } from '../lib/questions';
import { Link, useNavigate, useSearchParams } from '../lib/router';
import { stopSpeaking } from '../lib/speech';
import {
  createRewardsState,
  defaultRewardSettings,
  getGrowthView,
  getSnakeLevelView,
} from '../../shared/growth';
import type {
  Direction,
  Mastery,
  Plan,
  PlanItem,
  RewardsState,
  RewardSummary,
} from '../types';

const KEY_TO_DIRECTION: Record<string, Direction> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};

const DIRECTION_LABEL: Record<Direction, string> = {
  up: '向上',
  down: '向下',
  left: '向左',
  right: '向右',
};

function Dpad({
  disabled,
  onSteer,
}: {
  disabled: boolean;
  onSteer: (direction: Direction) => void;
}) {
  const directions: { direction: Direction; arrow: string; className: string }[] = [
    { direction: 'up', arrow: '↑', className: 'dpad__up' },
    { direction: 'left', arrow: '←', className: 'dpad__left' },
    { direction: 'down', arrow: '↓', className: 'dpad__down' },
    { direction: 'right', arrow: '→', className: 'dpad__right' },
  ];
  return (
    <div className="dpad" role="group" aria-label="小蛇方向按钮">
      {directions.map(({ direction, arrow, className }) => (
        <button
          key={direction}
          type="button"
          className={`dpad__button ${className}`}
          onClick={() => onSteer(direction)}
          disabled={disabled}
          aria-label={DIRECTION_LABEL[direction]}
          data-testid={`dir-${direction}`}
        >
          <span aria-hidden="true">{arrow}</span>
        </button>
      ))}
      <span className="dpad__center" aria-hidden="true">🐍</span>
    </div>
  );
}

function Toast({ state }: { state: GameState }) {
  if (!state.notice) return null;
  return (
    <div
      key={state.notice.id}
      className={`game-toast game-toast--${state.notice.tone}`}
      role="status"
      aria-live="polite"
      data-testid="game-toast"
    >
      <span aria-hidden="true">{state.notice.tone === 'self' ? '🌱' : '🌼'}</span>
      {state.notice.text}
    </div>
  );
}

interface GameSessionProps {
  plan: Plan;
  onAgain: () => void;
  againBusy: boolean;
  againMessage: string | null;
}

function GameSession({ plan, onAgain, againBusy, againMessage }: GameSessionProps) {
  const navigate = useNavigate();
  const [state, dispatch] = useReducer(gameReducer, plan, createInitialGame);
  const bank = useMemo(() => plan.knowledgeBank ?? [], [plan]);
  const activeItem: PlanItem | null = state.queue[0] ?? null;
  const student = plan.student;
  const rewardSettings = plan.rewardSettings ?? defaultRewardSettings();
  const [rewards, setRewards] = useState<RewardsState>(() =>
    student?.rewards ??
    createRewardsState({
      now: Date.now(),
      thresholds: rewardSettings.growthThresholds,
      timeZone: 'Asia/Shanghai',
    }),
  );
  const [masteredCount, setMasteredCount] = useState(student?.mastery.learned ?? 0);
  const [hintUsed, setHintUsed] = useState(false);
  const growth = useMemo(
    () => getGrowthView(rewards, masteredCount, rewardSettings),
    [rewards, masteredCount, rewardSettings],
  );
  const snakeLevel = getSnakeLevelView(rewards.strawberries ?? 0, rewardSettings.snakeLevels);
  const isRainbow = state.queue.length > 0 && (state.fullness + 1) % 3 === 0;
  const phaseLocked = state.phase !== 'ready' && state.phase !== 'moving';
  const steeringDisabled = Boolean(state.modalItem) || phaseLocked;

  const handleReward = useCallback(
    (update: { rewards: RewardsState; rewardSummary: RewardSummary; mastery?: Mastery }) => {
      setRewards(update.rewards);
      if (update.mastery) setMasteredCount(update.mastery.learned);
    },
    [],
  );

  useEffect(() => {
    document.title = `小蛇学字 · ${student?.name ?? '小朋友'}的学习时间`;
    return () => {
      stopSpeaking();
    };
  }, [student?.name]);

  useEffect(() => {
    if (state.phase !== 'moving' || !state.auto || state.modalItem) return;
    const timer = window.setInterval(() => dispatch({ type: 'TICK' }), TICK_MS);
    return () => window.clearInterval(timer);
  }, [state.phase, state.auto, state.modalItem]);

  useEffect(() => {
    if (!state.notice) return;
    const id = state.notice.id;
    const timer = window.setTimeout(() => dispatch({ type: 'CLEAR_NOTICE', id }), 3600);
    return () => window.clearTimeout(timer);
  }, [state.notice]);

  useEffect(() => {
    if (state.phase === 'homecoming') {
      playSound('full');
      const timer = window.setTimeout(() => dispatch({ type: 'HOMECOMING_SLEEP' }), 2000);
      return () => window.clearTimeout(timer);
    }
    if (state.phase === 'sleep') {
      playSound('home');
      const timer = window.setTimeout(() => dispatch({ type: 'HOMECOMING_SETTLE' }), 2300);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [state.phase]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const direction = KEY_TO_DIRECTION[event.key.toLowerCase()];
      if (!direction) return;
      if (state.modalItem || (state.phase !== 'ready' && state.phase !== 'moving')) return;
      event.preventDefault();
      playSound('click');
      dispatch({ type: 'STEER', direction });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.modalItem, state.phase]);

  useEffect(() => {
    // 仅供自动化测试读取的只读快照；所有游戏状态仍通过真实方向按钮/键盘改变。
    const snapshot = () => ({
      phase: state.phase,
      auto: state.auto,
      started: state.started,
      direction: state.direction,
      queued: state.queued,
      snake: state.snake.map((cell) => ({ ...cell })),
      fruit: state.fruit ? { ...state.fruit } : null,
      grid: { cols: BOARD_COLS, rows: BOARD_ROWS },
      tickMs: TICK_MS,
      modal: state.modalItem
        ? {
            knowledgeId: state.modalItem.knowledgeId,
            mode: state.modalItem.mode,
            reason: state.modalItem.reason,
            questionType: state.modalItem.questionType,
          }
        : null,
      current: activeItem
        ? {
            knowledgeId: activeItem.knowledgeId,
            mode: activeItem.mode,
            reason: activeItem.reason,
            questionType: activeItem.questionType,
            answer: buildQuestion(activeItem, bank).answer,
            word: activeItem.knowledge.word,
          }
        : null,
      queue: state.queue.map((item) => item.knowledgeId),
      fullness: state.fullness,
      targetTotal: state.targetTotal,
      stats: { ...state.stats },
      newWords: [...state.newWords],
      isRainbow,
      stageIndex: growth.stageIndex,
      stageName: growth.stage.name,
      stars: rewards.stars,
      hintUsed,
      equipped: { ...rewards.equipped },
      notice: state.notice?.text ?? null,
      studentId: plan.studentId,
    });
    (window as typeof window & { __XIAOSHE__?: { snapshot: () => unknown } }).__XIAOSHE__ = {
      snapshot,
    };
    return () => {
      delete (window as typeof window & { __XIAOSHE__?: unknown }).__XIAOSHE__;
    };
  }, [state, activeItem, bank, plan.studentId, isRainbow, growth.stageIndex, growth.stage.name, rewards.stars, rewards.equipped, hintUsed]);

  const start = useCallback(() => {
    playSound('click');
    dispatch({ type: 'START' });
  }, []);

  const steer = useCallback(
    (direction: Direction) => {
      if (state.modalItem || (state.phase !== 'ready' && state.phase !== 'moving')) return;
      playSound('click');
      dispatch({ type: 'STEER', direction });
    },
    [state.modalItem, state.phase],
  );

  if (!student) {
    return <ErrorScene message="没有找到这位小朋友的档案。" onRetry={() => navigate('/')} />;
  }

  const header = (
    <header className="game-header">
      <Brand compact />
      <div className="game-header__student">
        <span
          className="game-header__avatar"
          style={{ background: student.color ?? '#ffd98a' }}
          aria-hidden="true"
        >
          <AvatarFace student={student} />
        </span>
        <span className="game-header__who">
          <strong>{student.name} 的学习时间</strong>
          <small>
            {growth.stage.emoji} {growth.stage.name} · 今天要吃掉 {plan.counts.total} 颗知识果
          </small>
        </span>
      </div>
      <div className="game-header__actions">
        <span className="game-strawberries" data-testid="game-strawberries" aria-label={`现在有 ${rewards.strawberries} 颗草莓积分`}>
          <span aria-hidden="true">🍓</span> {rewards.strawberries}
        </span>
        <span className="game-level-chip" data-testid="game-snake-level">Lv.{snakeLevel.level}</span>
        <span className="game-stars game-stars--legacy" data-testid="game-stars" aria-label={`旧星星 ${rewards.stars} 颗`}>
          <span aria-hidden="true">⭐</span> {rewards.stars}
        </span>
        <VoiceToggle compact />
        <SoundToggle compact />
        <Link to="/" className="game-exit" aria-label="先回首页">回首页</Link>
      </div>
    </header>
  );

  if (state.phase === 'empty') {
    return (
      <div className="play-page">
        {header}
        <main className="play-empty-wrap">
          <EmptyPlanCard
            studentName={student.name}
            onAgain={onAgain}
            againBusy={againBusy}
            message={againMessage ?? undefined}
          />
        </main>
      </div>
    );
  }

  const currentLabel = activeItem
    ? activeItem.mode === 'new'
      ? '一位新朋友'
      : activeItem.reason === 'due'
        ? '一位到期复习的老朋友'
        : '一位需要巩固的老朋友'
    : '知识果';
  const progressDots = Array.from({ length: state.targetTotal }, (_, index) => index < state.fullness);
  const tipText =
    state.phase === 'homecoming' || state.phase === 'sleep' || state.phase === 'summary'
      ? '小蛇已经吃饱啦。'
      : state.auto
        ? '发光的那颗就是知识果。用方向按钮带小蛇去碰一碰它，碰到就能开始听一听、读一读。'
        : state.started
          ? '小蛇停下来也没关系。换一个方向，它就会继续往前走。'
          : '按下方向按钮或点击“带小蛇出发”，小蛇就会在草地上走起来。';

  return (
    <div className="play-page">
      {header}
      {!state.modalItem && (state.phase === 'ready' || state.phase === 'moving') && (
        <GuideBanner
          guideKey="play:scene"
          text="用方向键或下面的按钮，带小蛇去找发光的知识果"
          className="guide-banner--game"
        />
      )}
      <main className="play-main">
        <section className="play-stage" aria-label="草地课堂">
          <div className="stage-topline">
            <div className="stage-label">
              <span className="stage-label__leaf" aria-hidden="true">🌿</span>
              <span>
                <small>今天的草地课堂</small>
                <strong>带小蛇去找知识果</strong>
              </span>
            </div>
            <div className="fullness-pill" aria-label={`饱食度 ${state.fullness} / ${state.targetTotal}`}>
              <span>饱食度</span>
              <b>{state.fullness}<i> / {state.targetTotal}</i></b>
            </div>
          </div>

          <SnakeBoard
            state={state}
            activeItem={activeItem}
            growth={growth}
            equipped={rewards.equipped}
            appearance={rewards.snakeWardrobe?.equipped}
            level={snakeLevel.level}
            isRainbow={isRainbow}
            burstKey={state.fullness}
            onStart={start}
            onSteer={steer}
          />

          <div className="controls-card">
            <div className="controls-card__copy">
              <span className="eyebrow">小蛇的方向盘</span>
              <h2>点一点，转个弯</h2>
              <p>
                <span className="keycap">↑</span>
                <span className="keycap">↓</span>
                <span className="keycap">←</span>
                <span className="keycap">→</span>
                或 WASD，也可以
                <span className="swipe-word">滑动草地</span>
              </p>
            </div>
            <Dpad disabled={steeringDisabled} onSteer={steer} />
          </div>
        </section>

        <aside className="play-side">
          <section className="mission-card">
            <div className="mission-card__top">
              <span className="eyebrow">今日小任务</span>
              <span className="mission-card__counter">
                {state.fullness}<i> / {state.targetTotal}</i>
              </span>
            </div>
            <h2>吃饱饱，回小窝</h2>
            <p className="mission-card__desc">
              每答对一次，小蛇就长大一口。吃光今天的知识果，它就能回小窝睡觉啦。
            </p>
            <div className="fullness-pips" aria-hidden="true">
              {progressDots.map((eaten, index) => (
                <span key={index} className={`fullness-pip ${eaten ? 'is-eaten' : ''}`}>
                  🍓
                </span>
              ))}
            </div>
            <div className="mission-current">
              <span className="mission-current__fruit" aria-hidden="true">
                {activeItem?.knowledge.emoji ?? '🍓'}
              </span>
              <span className="mission-current__copy">
                <small>现在要去找</small>
                <strong>{currentLabel}</strong>
              </span>
              <span className={`pill pill--${activeItem?.mode === 'new' ? 'new' : 'review'} pill--tiny`}>
                {activeItem?.mode === 'new' ? '新学' : activeItem?.reason === 'due' ? '复习' : '巩固'}
              </span>
            </div>
            {isRainbow && (
              <p className="mission-rainbow-note" data-testid="rainbow-note">
                🌈 这颗是彩虹果！答对会多一颗草莓，小蛇也要闪亮一下。
              </p>
            )}
            {activeItem && (
              <p className="mission-card__question-hint">
                碰到知识果后：{activeItem.mode === 'new' ? '先认识新词，再做听音找字或看词读音。' : '遇到复习题：可能是听音找字，也可能是看词读音。'}
              </p>
            )}
          </section>

          <section className="tip-card">
            <div className="tip-card__head">
              <span className="tip-card__avatar" aria-hidden="true">🐍</span>
              <strong>小蛇的小提醒</strong>
            </div>
            <p>{tipText}</p>
            <div className="tip-card__legend">
              <span><i className="legend-dot legend-dot--new" /> 新朋友</span>
              <span><i className="legend-dot legend-dot--review" /> 复习老朋友</span>
            </div>
          </section>

          <div className="play-side__reassurance">
            <span aria-hidden="true">🌼</span>
            <p>撞到小花围栏也没关系。<br />没有惩罚，没有倒计时，慢慢来。</p>
          </div>
        </aside>
      </main>

      <Toast state={state} />
      {state.modalItem && (
        <LearnQuizModal
          key={`${state.modalItem.knowledgeId}-${state.fullness}-${state.targetTotal - state.queue.length}`}
          item={state.modalItem}
          bank={bank}
          studentId={plan.studentId}
          isRainbow={isRainbow}
          hintAvailable={!hintUsed}
          onUseHint={() => setHintUsed(true)}
          onReward={handleReward}
          onConsumed={() => dispatch({ type: 'CONSUME' })}
          onRequeued={() => dispatch({ type: 'REQUEUE' })}
        />
      )}
      {(state.phase === 'homecoming' || state.phase === 'sleep' || state.phase === 'summary') && (
        <Homecoming
          phase={state.phase}
          plan={plan}
          stats={state.stats}
          newWords={state.newWords}
          growth={growth}
          rewards={rewards}
          rewardSettings={rewardSettings}
          onAgain={onAgain}
          againBusy={againBusy}
          againMessage={againMessage}
        />
      )}
    </div>
  );
}

export function PlayPage() {
  const search = useSearchParams();
  const navigate = useNavigate();
  const studentId = search.get('student') || '';
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('小蛇没有找到这位小朋友。');
  const [gameKey, setGameKey] = useState(0);
  const [againBusy, setAgainBusy] = useState(false);
  const [againMessage, setAgainMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!studentId) {
      navigate('/', { replace: true });
      return;
    }
    setStatus('loading');
    try {
      const nextPlan = await createSession(studentId);
      setPlan(nextPlan);
      setAgainMessage(null);
      setGameKey((key) => key + 1);
      setStatus('ready');
      document.title = `小蛇学字 · ${nextPlan.student?.name ?? '小朋友'}的学习时间`;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '学习计划加载失败了');
      setStatus('error');
    }
  }, [navigate, studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const again = useCallback(async () => {
    if (!studentId || againBusy) return;
    setAgainBusy(true);
    setAgainMessage(null);
    try {
      const nextPlan = await createSession(studentId);
      if (nextPlan.items.length === 0) {
        setAgainMessage('今天的新朋友都认识啦，小蛇要睡到明天再学习。回首页看看明天的任务吧！');
      } else {
        setPlan(nextPlan);
        setGameKey((key) => key + 1);
      }
    } catch (reason) {
      setAgainMessage(
        reason instanceof Error ? reason.message : '小蛇没听清，等一下再试一次吧。',
      );
    } finally {
      setAgainBusy(false);
    }
  }, [againBusy, studentId]);

  if (status === 'error') {
    return <ErrorScene message={error} onRetry={() => void load()} />;
  }
  if (status !== 'ready' || !plan) return <LoadingScene label="小蛇正在准备今天的知识果…" />;

  return (
    <GameSession
      key={`${plan.studentId}-${gameKey}`}
      plan={plan}
      onAgain={() => void again()}
      againBusy={againBusy}
      againMessage={againMessage}
    />
  );
}
