import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createSession, submitAnswer } from '../api';
import { SubPageHeader } from '../components/SubPageHeader';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { GuideBanner, type GuideReplayTarget } from '../components/GuideBanner';
import { GrowthHeroSnake } from '../components/GrowthHeroSnake';
import { Link, useNavigate, useSearchParams } from '../lib/router';
import { playSound } from '../lib/audio';
import { celebrateGrowth } from '../lib/celebrate';
import { stopSpeaking } from '../lib/speech';
import {
  buildMemoryRound,
  isMemoryMatch,
  memoryProgress,
  type MemoryCard,
  type MemoryPair,
} from '../lib/minigames';
import {
  createRewardsState,
  defaultRewardSettings,
  getGrowthView,
  getSnakeLevelView,
} from '../../shared/growth';
import type { Plan, RewardsState } from '../types';

type Status = 'loading' | 'error' | 'blocked' | 'playing' | 'complete';

interface MemoryRoundState {
  pairs: MemoryPair[];
  cards: MemoryCard[];
  canStart: boolean;
}

export function MemoryPage() {
  const search = useSearchParams();
  const navigate = useNavigate();
  const studentId = search.get('student') || '';
  const [status, setStatus] = useState<Status>('loading');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [round, setRound] = useState<MemoryRoundState | null>(null);
  const [rewards, setRewards] = useState<RewardsState>(() => createRewardsState());
  const [masteredCount, setMasteredCount] = useState(0);
  const [flipped, setFlipped] = useState<string[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [mismatches, setMismatches] = useState(0);
  const [earnedStars, setEarnedStars] = useState(0);
  const [newStickers, setNewStickers] = useState<string[]>([]);
  const [pairMessage, setPairMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('今天的卡片没有发下来。');
  const timersRef = useRef<number[]>([]);
  const student = plan?.student;
  const rewardSettings = plan?.rewardSettings ?? defaultRewardSettings();
  const growth = useMemo(
    () => getGrowthView(rewards, masteredCount, rewardSettings),
    [rewards, masteredCount, rewardSettings],
  );
  const snakeLevel = getSnakeLevelView(rewards.strawberries ?? 0, rewardSettings.snakeLevels);

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
  }, []);

  const later = useCallback((callback: () => void, delay: number) => {
    const timer = window.setTimeout(callback, delay);
    timersRef.current.push(timer);
  }, []);

  const load = useCallback(async () => {
    if (!studentId) {
      navigate('/', { replace: true });
      return;
    }
    clearTimers();
    setStatus('loading');
    setError(null);
    try {
      const nextPlan = await createSession(studentId);
      const nextRound = buildMemoryRound(nextPlan.items);
      setPlan(nextPlan);
      setRound(nextRound);
      setRewards(nextPlan.student?.rewards ?? createRewardsState({ now: Date.now() }));
      setMasteredCount(nextPlan.student?.mastery.learned ?? 0);
      setFlipped([]);
      setMatched([]);
      setBusy(false);
      setMismatches(0);
      setEarnedStars(0);
      setNewStickers([]);
      setPairMessage('');
      setStatus(nextRound.canStart ? 'playing' : 'blocked');
      document.title = '记忆翻翻乐 · 小蛇学字';
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : '今天的卡片没有发下来。');
      setStatus('error');
    }
  }, [clearTimers, navigate, studentId]);

  useEffect(() => {
    void load();
    return () => {
      clearTimers();
      stopSpeaking();
      delete (window as typeof window & { __XIAOSHE_MEMORY__?: unknown }).__XIAOSHE_MEMORY__;
    };
  }, [clearTimers, load]);

  useEffect(() => {
    if (!round) return;
    (window as typeof window & { __XIAOSHE_MEMORY__?: { snapshot: () => unknown } }).__XIAOSHE_MEMORY__ = {
      snapshot: () => ({
        status,
        pairs: round.pairs.map((pair) => ({
          pairId: pair.pairId,
          knowledgeId: pair.knowledgeId,
          word: pair.word,
          meaning: pair.meaning,
          emoji: pair.emoji,
          mode: pair.mode,
        })),
        cards: round.cards.map((card) => ({
          id: card.id,
          pairId: card.pairId,
          knowledgeId: card.knowledgeId,
          kind: card.kind,
        })),
        flipped,
        matched,
        earnedStars,
        newStickers,
        stars: rewards.stars,
        masteredCount,
        stageIndex: growth.stageIndex,
        canStart: round.canStart,
      }),
    };
    return () => {
      delete (window as typeof window & { __XIAOSHE_MEMORY__?: unknown }).__XIAOSHE_MEMORY__;
    };
  }, [status, round, flipped, matched, earnedStars, newStickers, rewards.stars, rewards.strawberries, masteredCount, growth.stageIndex]);

  const handleCard = (card: MemoryCard) => {
    if (status !== 'playing' || busy || !round) return;
    if (flipped.includes(card.id) || matched.includes(card.id)) return;
    if (flipped.length === 0) {
      playSound('click');
      setError(null);
      setFlipped([card.id]);
      return;
    }
    const first = round.cards.find((entry) => entry.id === flipped[0]);
    if (!first) {
      setFlipped([card.id]);
      return;
    }
    setBusy(true);
    setError(null);
    setFlipped([first.id, card.id]);
    if (!isMemoryMatch(first, card)) {
      playSound('wrong');
      setMismatches((count) => count + 1);
      later(() => {
        setFlipped([]);
        setBusy(false);
        playSound('pop');
      }, 820);
      return;
    }

    playSound('correct');
    const pair = round.pairs.find((entry) => entry.pairId === card.pairId);
    later(async () => {
      try {
        const result = await submitAnswer({
          studentId,
          knowledgeId: card.knowledgeId,
          correct: true,
          mode: card.pairMode,
          questionType: pair?.questionType ?? 'meaning',
        });
        const nextMatched = [...matched, first.id, card.id];
        setMatched(nextMatched);
        setFlipped([]);
        setBusy(false);
        setRewards(result.rewards);
        setMasteredCount(result.mastery.learned);
        setEarnedStars((value) => value + result.rewardSummary.strawberriesEarned);
        if (result.rewardSummary.newStickers.length > 0) {
          setNewStickers((value) => Array.from(new Set([...value, ...result.rewardSummary.newStickers])));
        }
        setPairMessage(
          `配对成功！+${result.rewardSummary.strawberriesEarned}🍓${
            result.rewardSummary.newStickers.length > 0 ? ' · 新贴纸' : ''
          }`,
        );
        celebrateGrowth(result.rewardSummary);
        if (memoryProgress(round.cards, nextMatched).completed) {
          later(() => setStatus('complete'), 720);
        }
      } catch (reason) {
        setBusy(false);
        setFlipped([]);
        setError(reason instanceof Error ? reason.message : '小蛇没听清，再翻开这两张卡试试看。');
      }
    }, 620);
  };

  if (status === 'loading' && !round) return <LoadingScene label="小蛇正在把卡片摆上草地…" />;
  if (status === 'error') return <ErrorScene message={loadError} onRetry={() => void load()} />;
  if (!round || !student) return <LoadingScene label="小蛇正在把卡片摆上草地…" />;

  const progress = memoryProgress(round.cards, matched);
  const newPairs = round.pairs.filter((pair) => pair.mode === 'new');
  // 「再听一次」复读此刻翻开的第一张牌所属那对的目标词；没有翻开任何牌时不显示。
  const flippedCard = flipped.length > 0
    ? round.cards.find((card) => card.id === flipped[0]) ?? null
    : null;
  const flippedPair = flippedCard
    ? round.pairs.find((pair) => pair.pairId === flippedCard.pairId) ?? null
    : null;
  const replayTarget: GuideReplayTarget | null = flippedPair
    ? {
        text: flippedPair.word,
        lang: flippedPair.language === 'hanzi' ? 'zh-CN' : 'en-US',
        kind: 'word',
        key: 'memory:replay-word',
      }
    : null;
  const snapshot = (window as typeof window & { __XIAOSHE_MEMORY__?: { snapshot: () => unknown } }).__XIAOSHE_MEMORY__;
  const _debugSnapshot = snapshot?.snapshot;
  void _debugSnapshot;

  return (
    <div className="sub-page memory-page">
      <SubPageHeader
        title="记忆翻翻乐"
        subtitle="翻开两张卡片，把词语和它的意思或图片配成一对"
        studentName={student.name}
        studentAvatar={student.avatar}
        studentAvatarImage={student.avatarImage}
        studentColor={student.color}
        stars={rewards.stars}
        strawberries={rewards.strawberries}
      />
      <GuideBanner
        guideKey={status === 'complete' ? 'memory:complete' : 'memory:intro'}
        text={
          status === 'complete'
            ? '全部配对成功，你真棒！'
            : '翻开两张卡片，把词语和它的意思或图片配成一对'
        }
        className="guide-banner--sub"
        replay={replayTarget}
      />
      <main className="memory-main">
        <section className="memory-board-card" aria-label="记忆翻翻乐棋盘">
          <div className="memory-board-head">
            <div>
              <p className="eyebrow">今天的卡片 · {round.pairs.length} 对</p>
              <h2>
                {progress.completed
                  ? '全部配对成功啦！'
                  : progress.matchedPairs > 0
                    ? `已经配好 ${progress.matchedPairs} 对`
                    : '先记住新朋友，再翻开卡片吧'}
              </h2>
            </div>
            <span className="memory-progress-pill" data-testid="memory-progress">
              {progress.matchedPairs} <i>/ {progress.totalPairs}</i>
            </span>
          </div>

          {newPairs.length > 0 && (
            <div className="memory-new-peek" data-testid="memory-new-peek">
              <span className="memory-new-peek__label">🌱 先认一认今天的新朋友</span>
              <div className="memory-new-peek__list">
                {newPairs.map((pair) => (
                  <span key={pair.knowledgeId} className="memory-new-chip">
                    <i aria-hidden="true">{pair.emoji}</i>
                    <b>{pair.word}</b>
                    <small>{pair.meaning}</small>
                  </span>
                ))}
              </div>
            </div>
          )}

          {status === 'blocked' ? (
            <div className="memory-blocked" data-testid="memory-blocked">
              <span aria-hidden="true">🃏🌙</span>
              <strong>今天的知识果不够 3 对啦</strong>
              <p>
                现在只剩 {round.pairs.length} 颗知识果。先去经典小蛇把它们吃完，或者明天再来凑够
                3–4 对一起翻牌吧。
              </p>
              <div className="memory-complete__actions">
                <Link to={`/play?student=${encodeURIComponent(studentId)}`} className="btn btn--primary">
                  去玩经典小蛇
                </Link>
                <Link to="/" className="btn btn--soft">回首页</Link>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`memory-grid ${round.pairs.length === 3 ? 'memory-grid--three' : ''}`}
                data-testid="memory-grid"
              >
                {round.cards.map((card) => {
                  const isFlipped = flipped.includes(card.id) || matched.includes(card.id);
                  const isMatched = matched.includes(card.id);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      className={`memory-card ${isFlipped ? 'is-flipped' : ''} ${isMatched ? 'is-matched' : ''}`}
                      onClick={() => handleCard(card)}
                      disabled={busy || isMatched}
                      aria-label={isFlipped ? `${card.display}` : '翻开这张知识卡'}
                      data-testid={`memory-card-${round.cards.indexOf(card)}`}
                      data-pair-id={card.pairId}
                      data-kind={card.kind}
                      data-matched={isMatched ? 'true' : 'false'}
                      data-flipped={isFlipped ? 'true' : 'false'}
                    >
                      <span className="memory-card__inner">
                        <span className="memory-card__back" aria-hidden="true">
                          <span className="memory-card__paw">🐾</span>
                          <i>?</i>
                        </span>
                        <span className={`memory-card__front memory-card__front--${card.kind}`}>
                          {card.kind === 'word' ? (
                            <>
                              <strong className="memory-card__word">{card.display}</strong>
                              {card.subLabel && <small>{card.subLabel}</small>}
                            </>
                          ) : card.matchField === 'emoji' ? (
                            <span className="memory-card__emoji" aria-hidden="true">{card.display}</span>
                          ) : (
                            <strong className="memory-card__meaning">{card.display}</strong>
                          )}
                          {isMatched && <span className="memory-card__check" aria-hidden="true">✓</span>}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="memory-board-foot">
                <span className="memory-message" role="status" aria-live="polite" data-testid="memory-message">
                  {pairMessage || error || (mismatches > 0 && !busy ? '没配上也没关系，小蜜蜂说再翻一次试试看～' : '翻到同样的词语和它的意思 / 图片，就配对成功啦。')}
                </span>
                <span className="memory-mismatch">轻轻翻开，不着急 · 没配上 {mismatches} 次也没关系</span>
              </div>
            </>
          )}
        </section>

        <aside className="memory-side">
          <section className="side-snake-look" data-testid="memory-snake-look" data-snake-level={snakeLevel.level}>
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
          <section className="memory-side-card memory-side-card--mint">
            <p className="eyebrow">今天的成长</p>
            <h2>{growth.stage.emoji} {growth.stage.name}</h2>
            <p className="memory-side__lead">
              {growth.maxed ? '已经长大成知识小龙啦！' : `再认识 ${growth.remaining} 个新朋友，小蛇就再长大一点。`}
            </p>
            <div className="mini-growth-track" aria-hidden="true">
              <i style={{ width: `${growth.maxed ? 100 : Math.max(4, growth.progressPercent)}%` }} />
            </div>
            <div className="memory-side__stats">
              <span><small>本次 +🍓 草莓</small><b data-testid="memory-earned-strawberries">+{earnedStars}</b></span>
              <span><small>新贴纸</small><b>{newStickers.length}</b></span>
              <span><small>配对成功</small><b>{progress.matchedPairs}</b></span>
            </div>
          </section>
          <section className="memory-side-card memory-side-card--cream">
            <h3>给小朋友的小提示</h3>
            <p>记住卡片的位置，也把词语和它的意思、图片在心里配成一对。配错不会扣草莓，小蛇会等你再试一次。</p>
            <div className="memory-legend">
              <span><i className="legend-dot legend-dot--new" /> 新朋友</span>
              <span><i className="legend-dot legend-dot--review" /> 复习老朋友</span>
            </div>
          </section>
          <Link to="/" className="memory-back-link">← 回首页，换一种玩法</Link>
        </aside>
      </main>

      {status === 'complete' && (
        <div className="memory-complete-backdrop">
          <section className="memory-complete" role="dialog" aria-modal="true" data-testid="memory-complete">
            <div className="memory-complete__sparkles" aria-hidden="true">✨ 🃏 ✨</div>
            <p className="eyebrow">全部配对成功</p>
            <h1>翻翻乐，通关啦！</h1>
            <p className="memory-complete__copy">
              {student.name} 把 {round.pairs.length} 对知识果都配好了。
              <br />
              小蛇开心地摇了摇尾巴。
            </p>
            <div className="memory-complete__stats">
              <span><small>本次得到</small><b>+{earnedStars} 🍓</b></span>
              <span><small>新贴纸</small><b>{newStickers.length} 张</b></span>
              <span><small>配对成功</small><b>{round.pairs.length} 对</b></span>
            </div>
            <div className="memory-complete__stage">
              {growth.stage.emoji} {growth.stage.name}
              {growth.maxed ? ' · 最高阶段' : ` · 再认识 ${growth.remaining} 个新朋友就长大`}
            </div>
            <div className="memory-complete__actions">
              <button type="button" className="btn btn--primary" onClick={() => void load()} data-testid="memory-again">
                再玩一关
              </button>
              <Link to={`/listen?student=${encodeURIComponent(studentId)}`} className="btn btn--soft" data-testid="memory-to-listen">
                去听音摘果
              </Link>
              <Link to="/" className="btn btn--soft" data-testid="memory-home">
                回首页
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
