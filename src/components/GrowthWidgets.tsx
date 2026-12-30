import { STAGES, type DailyState } from '../../shared/growth';

export function SevenDayStickerCalendar({ daily }: { daily: DailyState }) {
  return (
    <div className="seven-stamps" data-testid="seven-stamps" data-filled={daily.sevenStamps.length}>
      {Array.from({ length: 7 }, (_, index) => {
        const stamp = daily.sevenStamps[index];
        return (
          <span
            key={index}
            className={`seven-stamp ${stamp ? 'is-filled' : ''}`}
            title={stamp ? `${stamp.date} 贴上的小贴纸` : '完成今天的每日目标就能贴一颗'}
            data-testid={`seven-stamp-${index}`}
            data-filled={stamp ? 'true' : 'false'}
          >
            <span className="seven-stamp__emoji" aria-hidden="true">{stamp ? stamp.emoji : '＋'}</span>
            <small>第 {index + 1} 颗</small>
          </span>
        );
      })}
    </div>
  );
}

export function DailyGoalMeter({
  daily,
  goal,
}: {
  daily: DailyState;
  goal: number;
}) {
  const completed = Math.min(goal, daily.completed);
  return (
    <div
      className={`daily-goal ${daily.rewarded ? 'is-complete' : ''}`}
      data-testid="daily-goal-progress"
      data-completed={daily.completed}
      data-goal={goal}
      data-rewarded={daily.rewarded ? 'true' : 'false'}
    >
      <div className="daily-goal__top">
        <span className="daily-goal__label">
          <span aria-hidden="true">🌞</span> 今天的小目标
        </span>
        <span className="daily-goal__count">
          {completed} <i>/ {goal}</i>
        </span>
      </div>
      <div className="daily-goal__fruits" aria-hidden="true">
        {Array.from({ length: goal }, (_, index) => (
          <span key={index} className={`daily-goal__fruit ${index < completed ? 'is-eaten' : ''}`}>
            🍓
          </span>
        ))}
      </div>
      <p className="daily-goal__note">
        {daily.rewarded
          ? '今天的小目标达成啦，真棒！'
          : `再吃 ${Math.max(0, goal - completed)} 颗知识果，就完成今天的小目标。`}
      </p>
    </div>
  );
}

const ITEM_POSITIONS: Record<string, { left?: string; right?: string; top?: string; bottom?: string; size?: number }> = {
  'flower-bed': { left: '7%', bottom: '14%', size: 34 },
  'warm-lamp': { right: '8%', bottom: '39%', size: 31 },
  'little-tree': { left: '3%', bottom: '37%', size: 61 },
  'reading-mat': { left: '37%', bottom: '7%', size: 26 },
  'star-blanket': { left: '31%', bottom: '29%', size: 33 },
  bookshelf: { right: '3%', bottom: '14%', size: 46 },
  'golden-bell': { left: '25%', top: '5%', size: 26 },
  'knowledge-flag': { right: '24%', top: '8%', size: 27 },
};

export function HomeNestScene({ stageIndex }: { stageIndex: number }) {
  const safeStage = Math.max(0, Math.min(STAGES.length - 1, stageIndex));
  const unlocked = STAGES.slice(1, safeStage + 1).flatMap((stage) => stage.homeUnlocks);
  return (
    <div
      className={`home-nest-scene home-nest-scene--stage-${safeStage}`}
      data-testid="home-nest-scene"
      data-stage={safeStage}
      role="img"
      aria-label={`${STAGES[safeStage].name}的小窝，已经长出了：${unlocked.map((item) => item.name).join('、') || '软软的小窝'}`}
    >
      <span className="home-nest-scene__sun" aria-hidden="true" />
      <span className="home-nest-scene__hill home-nest-scene__hill--one" aria-hidden="true" />
      <span className="home-nest-scene__hill home-nest-scene__hill--two" aria-hidden="true" />
      <span className="home-nest-scene__nest" aria-hidden="true">🪺</span>
      <span className="home-nest-scene__snake" aria-hidden="true">🐍</span>
      <span className="home-nest-scene__zzz" aria-hidden="true">z Z</span>
      {unlocked.map((item) => {
        const position = ITEM_POSITIONS[item.id] ?? { left: '50%', bottom: '40%' };
        return (
          <span
            key={item.id}
            className={`home-nest-item home-nest-item--${item.id}`}
            style={{
              left: position.left,
              right: position.right,
              top: position.top,
              bottom: position.bottom,
              fontSize: position.size,
            }}
            title={item.name}
            data-item-id={item.id}
          >
            <span aria-hidden="true">{item.emoji}</span>
            <small>{item.name}</small>
          </span>
        );
      })}
    </div>
  );
}

