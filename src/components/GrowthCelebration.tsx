import { useEffect, useState } from 'react';
import { STAGES } from '../../shared/growth';
import type { RewardSummary } from '../../shared/growth';
import { playSound } from '../lib/audio';
import {
  dismissCelebration,
  subscribeCelebration,
} from '../lib/celebrate';
import { GrowthHeroSnake } from './GrowthHeroSnake';

export function GrowthCelebrationHost() {
  const [entries, setEntries] = useState<RewardSummary[]>([]);

  useEffect(() => subscribeCelebration(setEntries), []);

  const entry = entries[0];
  useEffect(() => {
    if (entry) playSound('grow');
  }, [entry]);

  if (!entry) return null;
  const { stageUp, snakeLevelUp } = entry;

  if (snakeLevelUp && !stageUp) {
    const newLook = entry.snakeWardrobe?.equipped;
    return (
      <div
        className="growth-celebration growth-celebration--snake-level"
        role="dialog"
        aria-modal="true"
        aria-labelledby="snake-level-celebration-title"
        data-testid="snake-level-celebration"
        data-level={snakeLevelUp.toLevel}
      >
        <div className="growth-celebration__rays" aria-hidden="true" />
        <div className="growth-celebration__confetti" aria-hidden="true">
          {Array.from({ length: 18 }, (_, index) => (
            <i key={index} className={`celebration-confetti celebration-confetti--${index % 5}`} />
          ))}
        </div>
        <section className="growth-celebration__card">
          <p className="growth-celebration__kicker">🍓 草莓能量满格，小蛇升级啦 🍓</p>
          <h1 id="snake-level-celebration-title">
            小蛇 Lv.{snakeLevelUp.fromLevel} <span aria-hidden="true">→</span> Lv.{snakeLevelUp.toLevel}
          </h1>
          <div className="growth-celebration__art" aria-hidden="true">
            <GrowthHeroSnake
              stageIndex={entry.growth.stageIndex}
              equipped={entry.equipped}
              look={newLook}
              level={snakeLevelUp.toLevel}
            />
          </div>
          <p className="growth-celebration__tagline">
            穿着新解锁的样子，继续去草地上探险吧！
          </p>
          <div className="growth-celebration__growth">
            <span>累计 <b>{entry.strawberriesAfter}</b> 颗草莓</span>
            <span>今天已经吃到 <b>+{entry.dailyStrawberries}</b></span>
          </div>
          {snakeLevelUp.unlockedItems.length > 0 && (
            <div className="growth-celebration__unlock" data-testid="snake-level-unlocks">
              <span className="growth-celebration__unlock-label">新解锁的小蛇装扮</span>
              <span className="growth-celebration__unlock-list">
                {snakeLevelUp.unlockedItems.map((item) => (
                  <span key={item.id} className="growth-unlock-chip">
                    <i aria-hidden="true">{item.emoji}</i> {item.name}
                  </span>
                ))}
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn btn--primary growth-celebration__close"
            onClick={dismissCelebration}
            data-testid="celebration-close"
            autoFocus
          >
            太棒啦，去衣橱看看新装扮
          </button>
          {entries.length > 1 && (
            <p className="growth-celebration__more">还有 {entries.length - 1} 次成长要庆祝～</p>
          )}
        </section>
      </div>
    );
  }

  if (!stageUp) return null;
  const stage = STAGES[stageUp.toIndex];

  return (
    <div
      className="growth-celebration"
      role="dialog"
      aria-modal="true"
      aria-labelledby="growth-celebration-title"
      data-testid="stage-celebration"
      data-stage={stageUp.toIndex}
    >
      <div className="growth-celebration__rays" aria-hidden="true" />
      <div className="growth-celebration__confetti" aria-hidden="true">
        {Array.from({ length: 18 }, (_, index) => (
          <i key={index} className={`celebration-confetti celebration-confetti--${index % 5}`} />
        ))}
      </div>
      <section className="growth-celebration__card">
        <p className="growth-celebration__kicker">✨ 成长值满满，小蛇长大啦 ✨</p>
        <h1 id="growth-celebration-title">
          {stageUp.fromName} <span aria-hidden="true">→</span> {stageUp.toName}
        </h1>
        <div className="growth-celebration__art" aria-hidden="true">
          <GrowthHeroSnake
            stageIndex={stageUp.toIndex}
            equipped={entry.equipped}
            look={entry.snakeWardrobe?.equipped}
            level={snakeLevelUp?.toLevel ?? 1}
          />
        </div>
        <p className="growth-celebration__tagline">
          {stageUp.toEmoji} {stage.tagline}
        </p>
        {snakeLevelUp && (
          <p className="growth-celebration__snake-note" data-testid="snake-level-celebration" data-level={snakeLevelUp.toLevel}>
            🍓 草莓小蛇也升级到 Lv.{snakeLevelUp.toLevel} 啦！
          </p>
        )}
        <div className="growth-celebration__growth">
          <span>已经认识 <b>{entry.growth.masteredCount}</b> 个知识果</span>
          {entry.growth.remaining > 0 ? (
            <span>再认识 <b>{entry.growth.remaining}</b> 个，就能再长大一点</span>
          ) : (
            <span>已经是最高阶段啦，真了不起！</span>
          )}
        </div>
        {stageUp.unlockedHomeItems.length > 0 && (
          <div className="growth-celebration__unlock">
            <span className="growth-celebration__unlock-label">小窝也新添了</span>
            <span className="growth-celebration__unlock-list">
              {stageUp.unlockedHomeItems.map((item) => (
                <span key={item.id} className="growth-unlock-chip">
                  <i aria-hidden="true">{item.emoji}</i> {item.name}
                </span>
              ))}
            </span>
          </div>
        )}
        <button
          type="button"
          className="btn btn--primary growth-celebration__close"
          onClick={dismissCelebration}
          data-testid="celebration-close"
          autoFocus
        >
          太棒啦，继续和小蛇玩
        </button>
        {entries.length > 1 && (
          <p className="growth-celebration__more">还有 {entries.length - 1} 次成长要庆祝～</p>
        )}
      </section>
    </div>
  );
}
