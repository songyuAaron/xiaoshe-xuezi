import { Link } from '../lib/router';
import type { GrowthView, Plan, RewardsState, RewardSettings } from '../types';
import { CrawlingSnake, SleepingSnake, StarIcon } from './Illustrations';
import { GrowthHeroSnake } from './GrowthHeroSnake';
import { AvatarFace } from './StudentAvatar';
import { GuideBanner } from './GuideBanner';
import { STAGES, defaultRewardSettings, getSnakeLevelView } from '../../shared/growth';

interface HomecomingProps {
  phase: 'homecoming' | 'sleep' | 'summary';
  plan: Plan;
  stats: { new: number; review: number };
  newWords: string[];
  growth: GrowthView;
  rewards: RewardsState;
  rewardSettings?: RewardSettings;
  onAgain: () => void;
  againBusy: boolean;
  againMessage: string | null;
}

function Confetti() {
  const colors = ['#ffcc72', '#ffaabb', '#9cdcb5', '#b6d5ff', '#f6c2e5', '#ffe6a1'];
  return (
    <div className="settle-confetti" aria-hidden="true">
      {Array.from({ length: 22 }, (_, index) => (
        <i
          key={index}
          className={`confetti confetti--${index % 6}`}
          style={{
            left: `${(index * 37 + 7) % 96}%`,
            top: `${(index * 23 + 4) % 88}%`,
            background: colors[index % colors.length],
            transform: `rotate(${(index * 47) % 180}deg)`,
            animationDelay: `${(index % 7) * 0.35}s`,
          }}
        />
      ))}
    </div>
  );
}

export function Homecoming({
  phase,
  plan,
  stats,
  newWords,
  growth,
  rewards,
  rewardSettings,
  onAgain,
  againBusy,
  againMessage,
}: HomecomingProps) {
  const studentName = plan.student?.name ?? '小朋友';
  const starsEarned = Math.max(
    0,
    rewards.totalStarsEarned - (plan.student?.rewards?.totalStarsEarned ?? 0),
  );
  const rewardRules = rewardSettings ?? defaultRewardSettings();
  const snakeLevelView = getSnakeLevelView(rewards.strawberries ?? 0, rewardRules.snakeLevels);
  const strawberriesEarned = Math.max(
    0,
    (rewards.totalStrawberriesEarned ?? 0) -
      (plan.student?.rewards?.totalStrawberriesEarned ??
        plan.student?.rewards?.totalStarsEarned ??
        0),
  );
  const endingGuideKey = phase === 'summary' ? 'ending:summary' : 'ending:walk';
  const endingGuideText =
    phase === 'summary' ? '今天真棒！小蛇又长大了一点' : '小蛇吃饱啦，要回小窝睡觉咯';
  const stageAtStart = plan.student?.rewards?.highestStageIndex ?? growth.stageIndex;
  const newHomeUnlocks = STAGES.slice(stageAtStart + 1, growth.stageIndex + 1).flatMap(
    (stage) => stage.homeUnlocks,
  );

  if (phase === 'homecoming') {
    return (
      <div
        className="ending-overlay ending-overlay--walk"
        role="dialog"
        aria-modal="true"
        aria-label="吃饱啦，小蛇要回小窝了"
        data-testid="homecoming-walk"
      >
        <GuideBanner guideKey={endingGuideKey} text={endingGuideText} className="guide-banner--ending" />
        <div className="ending-sun" aria-hidden="true" />
        <span className="ending-cloud ending-cloud--one" aria-hidden="true" />
        <span className="ending-cloud ending-cloud--two" aria-hidden="true" />
        <div className="ending-walk">
          <p className="ending-kicker">今天的知识果，全部吃光光！</p>
          <h1>吃饱啦！</h1>
          <p className="ending-copy">
            {studentName} 和小蛇一起吃饱了，<br />
            现在，小蛇要摇摇摆摆回小窝休息啦～
          </p>
          <div className="ending-walk__scene">
            <span className="ending-walk__heart ending-walk__heart--one" aria-hidden="true">💚</span>
            <span className="ending-walk__heart ending-walk__heart--two" aria-hidden="true">✨</span>
            <span className="ending-walk__dotted" aria-hidden="true" />
            <div className="ending-walk__crawler">
              <CrawlingSnake />
            </div>
            <div className="ending-walk__nest" aria-hidden="true">
              <span className="ending-walk__nest-emoji">🪺</span>
              <span className="ending-walk__nest-label">小窝</span>
            </div>
            <span className="ending-walk__grass ending-walk__grass--one" aria-hidden="true">🌿</span>
            <span className="ending-walk__grass ending-walk__grass--two" aria-hidden="true">🌷</span>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'sleep') {
    return (
      <div
        className="ending-overlay ending-overlay--sleep"
        role="dialog"
        aria-modal="true"
        aria-label="小蛇蜷在小窝里睡着了"
        data-testid="homecoming-sleep"
      >
        <GuideBanner guideKey={endingGuideKey} text={endingGuideText} className="guide-banner--ending" />
        <div className="ending-moon" aria-hidden="true">🌙</div>
        <span className="ending-star ending-star--one" aria-hidden="true">✦</span>
        <span className="ending-star ending-star--two" aria-hidden="true">✧</span>
        <span className="ending-star ending-star--three" aria-hidden="true">·</span>
        <div className="ending-sleep">
          <p className="ending-kicker">吃饱饱，睡香香</p>
          <h1>呼噜呼噜…</h1>
          <div className="ending-sleep__art">
            <SleepingSnake />
          </div>
          <p className="ending-copy">小蛇蜷在小窝里，做一个甜甜的梦。</p>
          <div className="ending-sleep__bubbles" aria-hidden="true">
            <span>今天的知识果</span>
            <span>都变成小蛇的力气啦</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="ending-overlay ending-overlay--summary"
      role="dialog"
      aria-modal="true"
      aria-label="今日学习结算"
      data-testid="homecoming-summary"
    >
      <GuideBanner guideKey={endingGuideKey} text={endingGuideText} className="guide-banner--ending" />
      <Confetti />
      <div className="settle-card" data-testid="settle-card">
        <div className="settle-card__ribbon">
          <span aria-hidden="true">🌙</span> 今日学习完成
        </div>
        <div className="settle-card__top">
          <div>
            <p className="ending-kicker">小蛇在小窝里睡得正香</p>
            <h1>今天吃得饱饱的！</h1>
            <p className="settle-card__sub">
              {studentName}，你今天带小蛇认识了好多新朋友，真了不起。
            </p>
            {plan.student && (
              <span className="settle-child-avatar-row">
                <span className="settle-child-avatar" style={{ background: plan.student.color }} aria-hidden="true">
                  <AvatarFace student={plan.student} />
                </span>
                <span>{plan.student.name} 的今日成长</span>
              </span>
            )}
          </div>
          <div
            className="settle-card__portrait"
            data-testid="settle-portrait"
            data-stage={growth.stageIndex}
            data-snake-level={snakeLevelView.level}
          >
            <GrowthHeroSnake
              stageIndex={growth.stageIndex}
              equipped={rewards.equipped}
              look={rewards.snakeWardrobe?.equipped}
              level={snakeLevelView.level}
            />
          </div>
        </div>
        <div className="settle-stars" role="img" aria-label="获得三颗小星星">
          <span className="settle-star settle-star--one"><StarIcon /></span>
          <span className="settle-star settle-star--two"><StarIcon /></span>
          <span className="settle-star settle-star--three"><StarIcon /></span>
        </div>
        <div className="settle-stats">
          <div className="settle-stat settle-stat--new">
            <span className="settle-stat__icon" aria-hidden="true">🌱</span>
            <span className="settle-stat__text">
              <small>新学</small>
              <strong>{stats.new}</strong>
              <em>个新朋友</em>
            </span>
          </div>
          <div className="settle-stat settle-stat--review">
            <span className="settle-stat__icon" aria-hidden="true">💪</span>
            <span className="settle-stat__text">
              <small>复习</small>
              <strong>{stats.review}</strong>
              <em>个老朋友</em>
            </span>
          </div>
        </div>
        {strawberriesEarned > 0 && (
          <span className="settle-berry-pop" data-testid="settle-strawberry-pop" aria-hidden="true">
            🍓 +{strawberriesEarned > 1 ? strawberriesEarned : 1}
          </span>
        )}
        <div className="settle-reward-strip" data-testid="settle-rewards">
          <span className="settle-reward-chip settle-reward-chip--berries" data-testid="settle-strawberries">
            <span aria-hidden="true">🍓</span> 草莓积分 <b>+{strawberriesEarned}</b>
          </span>
          <span className="settle-reward-chip settle-reward-chip--level" data-testid="settle-snake-level">
            <span aria-hidden="true">🐍</span> 小蛇 Lv.{snakeLevelView.level} · 一共 {rewards.strawberries ?? 0} 颗草莓
          </span>
          <span className="settle-reward-chip settle-reward-chip--stars">
            <span aria-hidden="true">⭐</span> 这次得到 <b>+{starsEarned}</b> 颗星
          </span>
          <span className="settle-reward-chip settle-reward-chip--growth">
            <span aria-hidden="true">🌿</span> 成长值 <b>+{stats.new}</b>
          </span>
          <span className="settle-reward-chip settle-reward-chip--stage">
            <span aria-hidden="true">{growth.stage.emoji}</span> {growth.stage.name}
          </span>
        </div>
        {newHomeUnlocks.length > 0 && (
          <div className="settle-unlocks" data-testid="settle-unlocks">
            <span>🏡 小窝新解锁</span>
            {newHomeUnlocks.map((item) => (
              <b key={item.id}><i aria-hidden="true">{item.emoji}</i> {item.name}</b>
            ))}
          </div>
        )}
        <div className="settle-growth" data-testid="settle-growth">
          <div className="settle-growth__head">
            <span>
              {growth.maxed
                ? '已经是最高阶段的知识小龙啦！'
                : `再认识 ${growth.remaining} 个新朋友，小蛇就再长大一点`}
            </span>
            <b>{growth.maxed ? 'MAX' : `${growth.masteredCount} / ${growth.nextThreshold}`}</b>
          </div>
          <div className="settle-growth__track" aria-hidden="true">
            <i
              style={{
                width: `${growth.maxed ? 100 : Math.max(4, Math.min(100, growth.progressPercent))}%`,
              }}
            />
          </div>
        </div>
        {newWords.length > 0 && (
          <div className="settle-words">
            <span className="settle-words__label">
              今天新认识的朋友 <b className="settle-new-sticker">🆕 新贴纸</b>
            </span>
            <span className="settle-words__list">
              {newWords.map((word, index) => (
                <span key={`${word}-${index}`} className="settle-word-chip">{word}</span>
              ))}
            </span>
          </div>
        )}
        <p className="settle-encourage">
          <span aria-hidden="true">🌟</span>
          不着急，不比较，今天比昨天多认识一点点，就是最棒的进步。
        </p>
        {againMessage && (
          <p className="settle-again-message" role="status">
            {againMessage}
          </p>
        )}
        <div className="settle-actions">
          <button
            type="button"
            className="btn btn--primary btn--settle"
            onClick={onAgain}
            disabled={againBusy}
            data-testid="settle-again"
          >
            {againBusy ? '小蛇揉揉眼睛…' : '再学一次'}
          </button>
          <Link to="/" className="btn btn--soft btn--settle" data-testid="settle-home">
            回首页
          </Link>
        </div>
        <p className="settle-footnote">今天的进度已经为 {studentName} 保存好啦。</p>
      </div>
    </div>
  );
}
