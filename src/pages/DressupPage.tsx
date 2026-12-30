import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { getOverview, saveSnakeLook } from '../api';
import { SubPageHeader } from '../components/SubPageHeader';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { GrowthHeroSnake } from '../components/GrowthHeroSnake';
import { Link, useSearchParams } from '../lib/router';
import { playSound } from '../lib/audio';
import { AvatarFace } from '../components/StudentAvatar';
import {
  SNAKE_BODYWEAR,
  SNAKE_COLORS,
  SNAKE_HEADWEAR,
  SNAKE_TAILWEAR,
  SNAKE_WARDROBE_SLOTS,
  SNAKE_WARDROBE_SLOT_LABEL,
  defaultSnakeLook,
  estimateSnakeUnlockEta,
  getRecentStrawberryPace,
  getSnakeLevelView,
  type SnakeAppearanceSlot,
  type SnakeWardrobeEquipped,
} from '../../shared/growth';
import type { Overview, RewardsState } from '../types';

interface WardrobeItem {
  id: string;
  name: string;
  emoji: string;
  unlockLevel: number;
  description: string;
}

const CATALOG: Record<SnakeAppearanceSlot, WardrobeItem[]> = {
  color: SNAKE_COLORS,
  head: SNAKE_HEADWEAR,
  body: SNAKE_BODYWEAR,
  tail: SNAKE_TAILWEAR,
};

export function DressupPage() {
  const search = useSearchParams();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [draft, setDraft] = useState<SnakeWardrobeEquipped | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [twirlTick, setTwirlTick] = useState(0);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setOverview(await getOverview());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '小蛇衣橱暂时打不开。');
    }
  }, []);

  useEffect(() => {
    document.title = '小蛇衣橱 · 小蛇学字';
    void load();
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 3200);
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [toast]);

  const requested = search.get('student');
  const student =
    overview?.students.find((entry) => entry.id === requested) ?? overview?.students[0] ?? null;
  const rewardSettings = overview?.settings.rewards;
  const levelView = student && rewardSettings
    ? getSnakeLevelView(student.rewards.strawberries ?? 0, rewardSettings.snakeLevels)
    : null;
  const pace = student && rewardSettings
    ? getRecentStrawberryPace(student.rewards, rewardSettings, Date.now(), overview?.settings.timeZone)
    : null;
  const nextLevelEta = student && rewardSettings && levelView && !levelView.maxed
    ? estimateSnakeUnlockEta(levelView.level + 1, student.rewards.strawberries ?? 0, rewardSettings.snakeLevels, student.rewards, rewardSettings, Date.now(), overview?.settings.timeZone)
    : null;
  const savedLook: SnakeWardrobeEquipped | null = student
    ? student.rewards.snakeWardrobe?.equipped ?? defaultSnakeLook(levelView?.level ?? 1).equipped
    : null;

  useEffect(() => {
    if (savedLook) setDraft({ ...savedLook, });
  }, [student?.id, savedLook?.color, savedLook?.head, savedLook?.body, savedLook?.tail]);

  const applyRewards = useCallback((studentId: string, rewards: RewardsState) => {
    setOverview((current) =>
      current
        ? {
            ...current,
            students: current.students.map((entry) =>
              entry.id === studentId ? { ...entry, rewards } : entry,
            ),
          }
        : current,
    );
  }, []);

  if (error) return <ErrorScene message={error} onRetry={() => void load()} title="小蛇衣橱暂时打不开" />;
  if (!overview) return <LoadingScene label="小蛇正在打开它的小衣橱…" />;
  if (!student || !draft || !savedLook || !levelView || !rewardSettings) {
    return <ErrorScene message="还没有小朋友的档案。" onRetry={() => void load()} title="小蛇衣橱还空着" />;
  }

  const owned = new Set(student.rewards.snakeWardrobe?.owned ?? []);
  const dirty = SNAKE_WARDROBE_SLOTS.some((slot) => draft[slot] !== savedLook[slot]);
  const dirtyName = dirty ? '还有新搭配没保存' : '已经保存好了';

  const previewLevel = levelView.level;

  const save = async () => {
    if (saving || !dirty) return;
    setSaving(true);
    setToast(null);
    try {
      const result = await saveSnakeLook(student.id, draft);
      applyRewards(student.id, result.rewards);
      setDraft({ ...result.rewards.snakeWardrobe.equipped });
      playSound('full');
      setToast({ tone: 'ok', text: '套装已经保存，小蛇换好新模样啦！' });
    } catch (reason) {
      setToast({
        tone: 'error',
        text: reason instanceof Error ? reason.message : '没有保存成功，再试一次吧。',
      });
    } finally {
      setSaving(false);
    }
  };

  const choose = (slot: SnakeAppearanceSlot, itemId: string) => {
    playSound('click');
    setDraft((current) => (current ? { ...current, [slot]: itemId } : current));
  };

  const remove = (slot: SnakeAppearanceSlot) => {
    playSound('click');
    setDraft((current) => (current ? { ...current, [slot]: null } : current));
  };

  return (
    <div className="sub-page dressup-page wardrobe-page">
      <SubPageHeader
        title="小蛇衣橱"
        subtitle="吃草莓升级，解锁颜色、头饰、身体和尾巴装饰；点一点立刻试穿，再一起保存。"
        studentName={student.name}
        studentAvatar={student.avatar}
        studentAvatarImage={student.avatarImage}
        studentColor={student.color}
        strawberries={student.rewards.strawberries ?? 0}
        stars={student.rewards.stars}
      />
      <main className="dressup-main wardrobe-main">
        <div className="album-student-switcher" aria-label="切换小朋友">
          {overview.students.map((entry) => (
            <Link
              key={entry.id}
              to={`/dressup?student=${encodeURIComponent(entry.id)}`}
              className={`album-student-pill ${entry.id === student.id ? 'is-active' : ''}`}
              onClick={() => playSound('pop')}
            >
              <span className="album-student-pill__avatar" style={{ background: entry.color }} aria-hidden="true">
                <AvatarFace student={entry} />
              </span>
              {entry.name}
              <small>🍓{entry.rewards.strawberries ?? 0}</small>
            </Link>
          ))}
        </div>

        <section className="wardrobe-hero" aria-label="小蛇衣橱大预览">
          <div className="wardrobe-preview-card">
            <div
              className={`wardrobe-preview ${twirlTick ? 'is-twirling' : ''}`}
              key={twirlTick}
              data-testid="wardrobe-preview"
              data-stage={levelView.level}
              data-snake-level={previewLevel}
              data-look-color={draft.color ?? ''}
              data-look-head={draft.head ?? ''}
              data-look-body={draft.body ?? ''}
              data-look-tail={draft.tail ?? ''}
            >
              <span className="wardrobe-preview__tag">小蛇衣橱 · Lv.{previewLevel}</span>
              <div className="wardrobe-preview__art">
                <GrowthHeroSnake
                  stageIndex={Math.min(4, Math.floor((previewLevel - 1) / 2))}
                  equipped={{}}
                  look={draft}
                  level={previewLevel}
                />
              </div>
              <button
                type="button"
                className="wardrobe-twirl"
                onClick={() => { playSound('pop'); setTwirlTick((tick) => tick + 1); }}
                data-testid="wardrobe-twirl"
              >
                ✨ 转个圈
              </button>
              <span className="dressup-preview__mirror-star dressup-preview__mirror-star--one" aria-hidden="true">✦</span>
              <span className="dressup-preview__mirror-star dressup-preview__mirror-star--two" aria-hidden="true">✧</span>
            </div>
            <div className="wardrobe-preview-copy">
              <p className="eyebrow">把喜欢的样子穿上吧</p>
              <h2 data-testid="wardrobe-level-title">小蛇 Lv.{previewLevel} · 🍓 {student.rewards.strawberries ?? 0}</h2>
              <p className="wardrobe-level-sub">
                {levelView.maxed
                  ? '已经是满级小蛇啦，每一种颜色都可以慢慢搭。'
                  : `再吃 ${levelView.remaining} 颗草莓，就能升级到 Lv.${previewLevel + 1}。`}
                {nextLevelEta && nextLevelEta.days !== null && (
                  <span className="wardrobe-level-eta" data-testid="wardrobe-next-eta" data-days={nextLevelEta.days}>
                    {' '}⏳ {nextLevelEta.shortText}
                  </span>
                )}
              </p>
              <div className="growth-meter" data-testid="wardrobe-level-progress">
                <div className="growth-meter__head">
                  <span>草莓能量</span>
                  <b>{levelView.maxed ? 'MAX' : `${student.rewards.strawberries ?? 0} / ${levelView.nextThreshold}`}</b>
                </div>
                <div className="growth-meter__track" aria-hidden="true">
                  <i style={{ width: `${Math.max(4, levelView.progressPercent)}%` }} />
                </div>
              </div>
              <div className="wardrobe-status" data-testid="wardrobe-dirty" data-dirty={dirty ? 'true' : 'false'}>
                <span className="wardrobe-status__dot" aria-hidden="true" />
                {dirtyName}
              </div>
              <div className="wardrobe-actions">
                <button
                  type="button"
                  className="btn btn--primary wardrobe-save"
                  onClick={() => void save()}
                  disabled={saving || !dirty}
                  data-testid="wardrobe-save"
                >
                  {saving ? '正在系好蝴蝶结…' : '一键保存这套搭配'}
                </button>
                <button
                  type="button"
                  className="btn btn--soft"
                  onClick={() => { playSound('click'); setDraft({ ...savedLook }); setToast({ tone: 'ok', text: '已经回到上次保存的搭配啦。' }); }}
                  disabled={!dirty}
                  data-testid="wardrobe-reset-draft"
                >
                  回到已保存
                </button>
                <button
                  type="button"
                  className="btn btn--soft"
                  onClick={() => { playSound('click'); setCompareOpen((open) => !open); }}
                  aria-expanded={compareOpen}
                  data-testid="wardrobe-compare-toggle"
                >
                  {compareOpen ? '收起对比' : '🔎 对比已保存'}
                </button>
              </div>
              <div className="wardrobe-equipped-list" data-testid="equipped-outfits">
                {SNAKE_WARDROBE_SLOTS.map((slot) => {
                  const item = CATALOG[slot].find((entry) => entry.id === draft[slot]);
                  return (
                    <span key={slot} className={item ? 'is-equipped' : ''}>
                      <small>{SNAKE_WARDROBE_SLOT_LABEL[slot]}</small>
                      <b>{item ? `${item.emoji} ${item.name}` : '还没穿戴'}</b>
                      {draft[slot] && (
                        <button
                          type="button"
                          className="wardrobe-remove"
                          onClick={() => remove(slot)}
                          data-testid={`wardrobe-remove-${slot}`}
                          aria-label={`脱下${SNAKE_WARDROBE_SLOT_LABEL[slot]}`}
                        >
                          脱下
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              {compareOpen && (
                <div className="wardrobe-compare" data-testid="wardrobe-compare">
                  <div>
                    <small>已保存</small>
                    <GrowthHeroSnake stageIndex={0} equipped={{}} look={savedLook} level={previewLevel} />
                  </div>
                  <div>
                    <small>试穿中</small>
                    <GrowthHeroSnake stageIndex={0} equipped={{}} look={draft} level={previewLevel} />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="wardrobe-guide">
            <span>💡 解锁规则：每升一级，都会解锁一套新颜色、头饰、身体和尾巴。</span>
            <span>不花草莓：吃掉草莓只会让等级升高；已经解锁的装饰永远都在。</span>
            <span data-testid="wardrobe-eta-note">⏳ 天数按最近 7 天平均每天 {Math.round(pace?.pace ?? 0)} 颗草莓估算（今天也计入）；刚开始学习就按每天 {rewardSettings.dailyGoal} 个知识果的小目标估算。彩虹、连对、闯关奖励会让它更快。</span>
            <Link to={`/collection?student=${encodeURIComponent(student.id)}`} className="dressup-to-album">
              📒 看看我的知识果图鉴 →
            </Link>
          </div>
        </section>

        <section className="wardrobe-catalog" aria-labelledby="wardrobe-catalog-title">
          <div className="wardrobe-catalog__head">
            <div>
              <p className="eyebrow">已获得的绝不丢</p>
              <h2 id="wardrobe-catalog-title">搭配今天的专属小蛇</h2>
              <p>点选已解锁的装饰会马上在镜子里试穿；最后按「一键保存」把它记住。</p>
            </div>
            <span className="wardrobe-catalog__berry" aria-label={`当前 ${student.rewards.strawberries} 颗草莓`}>🍓 <b>{student.rewards.strawberries ?? 0}</b></span>
          </div>

          {SNAKE_WARDROBE_SLOTS.map((slot) => (
            <div className="wardrobe-group" key={slot} data-slot={slot}>
              <div className="wardrobe-group__head">
                <h3>{SNAKE_WARDROBE_SLOT_LABEL[slot]}</h3>
                {slot !== 'color' && (
                  <button
                    type="button"
                    className="wardrobe-remove-all"
                    onClick={() => remove(slot)}
                    disabled={!draft[slot]}
                    data-testid={`wardrobe-remove-group-${slot}`}
                  >
                    脱下
                  </button>
                )}
              </div>
              <div className="wardrobe-grid">
                {CATALOG[slot].map((item) => {
                  const unlocked = owned.has(item.id);
                  const equipped = draft[slot] === item.id;
                  const threshold = rewardSettings.snakeLevels[Math.min(item.unlockLevel - 1, rewardSettings.snakeLevels.length - 1)] ?? 0;
                  const still = Math.max(0, threshold - (student.rewards.strawberries ?? 0));
                  const eta = unlocked
                    ? null
                    : estimateSnakeUnlockEta(item.unlockLevel, student.rewards.strawberries ?? 0, rewardSettings.snakeLevels, student.rewards, rewardSettings, Date.now(), overview?.settings.timeZone);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`wardrobe-item wardrobe-item--${slot} ${unlocked ? 'is-owned' : 'is-locked'} ${equipped ? 'is-equipped' : ''}`}
                      onClick={() => choose(slot, item.id)}
                      disabled={!unlocked}
                      aria-pressed={equipped}
                      data-testid={`wardrobe-item-${item.id}`}
                      data-unlocked={unlocked ? 'true' : 'false'}
                      data-equipped={equipped ? 'true' : 'false'}
                      style={slot === 'color' ? { '--swatch': SNAKE_COLORS.find((color) => color.id === item.id)?.palette.body } as CSSProperties : undefined}
                    >
                      <span className="wardrobe-item__emoji" aria-hidden="true">
                        {slot === 'color' ? '' : item.emoji}
                      </span>
                      <span className="wardrobe-item__copy">
                        <strong>{item.name}</strong>
                        <small>
                          {unlocked
                            ? equipped ? '已经穿在身上' : '已解锁 · 点我试穿'
                            : `Lv.${item.unlockLevel} 解锁${still > 0 ? ` · 还差 ${still} 颗草莓` : ''}`}
                        </small>
                        {!unlocked && eta && (
                          <span
                            className="wardrobe-item__eta"
                            data-testid={`wardrobe-eta-${item.id}`}
                            data-days={eta.days ?? ''}
                            data-basis={eta.basis}
                          >
                            ⏳ {eta.shortText}
                          </span>
                        )}
                      </span>
                      {unlocked && equipped && <span className="wardrobe-item__check" aria-hidden="true">✓</span>}
                      {!unlocked && <span className="wardrobe-item__lock" aria-hidden="true">🔒</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        <section className="wardrobe-showcase" aria-labelledby="wardrobe-showcase-title">
          <div className="wardrobe-catalog__head">
            <div>
              <p className="eyebrow">看看长大以后的小蛇</p>
              <h2 id="wardrobe-showcase-title">不同等级的小模样</h2>
            </div>
          </div>
          <div className="wardrobe-showcase__grid">
            {Array.from({ length: rewardSettings.snakeLevels.length }, (_, index) => index + 1).map((level) => {
              const look = defaultSnakeLook(level);
              return (
                <figure key={level} className="wardrobe-level-card" data-testid={`wardrobe-level-${level}`}>
                  <div aria-hidden="true">
                    <GrowthHeroSnake stageIndex={0} equipped={{}} look={look.equipped} level={level} forceSvg />
                  </div>
                  <figcaption><b>小蛇 Lv.{level}</b><small>{look.equipped.color ? CATALOG.color.find((item) => item.id === look.equipped.color)?.name : ''}</small></figcaption>
                </figure>
              );
            })}
          </div>
        </section>

        <div className="dressup-footer">
          <span>💛 颜色、头饰、身体和尾巴都可以随时换下；穿搭没有输赢，也没有抽卡和过期。</span>
          <Link to="/" className="album-back-link">← 回首页</Link>
        </div>
      </main>

      {toast && (
        <div
          className={`dressup-toast ${toast.tone === 'error' ? 'is-error' : ''}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          data-testid="dressup-toast"
        >
          <span aria-hidden="true">{toast.tone === 'error' ? '🌧️' : '✨'}</span>
          {toast.text}
        </div>
      )}
    </div>
  );
}
