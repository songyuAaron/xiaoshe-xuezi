import { useEffect, useMemo, useState } from 'react';
import { saveSettings } from '../api';
import type { AdminOverview, RewardSettings } from '../types';
import {
  SNAKE_COLORS,
  SNAKE_WARDROBE_SLOT_LABEL,
  SNAKE_WARDROBE_SLOTS,
  STAGES,
  defaultRewardSettings,
  getGrowthView,
  getSnakeAccessory,
  getSnakeColor,
} from '../../shared/growth';
import { formatDateTime } from './shared';
import { AvatarFace } from '../components/StudentAvatar';

const STAR_RULE_LABELS: { key: keyof RewardSettings['starRules']; label: string; hint: string; emoji: string }[] = [
  { key: 'correct', label: '答对一题', hint: '每次答对知识题', emoji: '✅' },
  { key: 'read', label: '读知识卡', hint: '每个新词每天第一次读', emoji: '📖' },
  { key: 'dailyGoal', label: '完成每日目标', hint: '每天第一次达成小目标', emoji: '🍓' },
  { key: 'sevenDayBonus', label: '七日贴纸礼', hint: '凑满 7 颗贴纸历时', emoji: '⭐' },
  { key: 'rainbow', label: '彩虹果加星', hint: '经典小蛇的彩虹果答对', emoji: '🌈' },
  { key: 'combo', label: '连对彩带', hint: '每连对 3 题加一次', emoji: '🎉' },
  { key: 'login', label: '每日登录惊喜', hint: '每天第一次登录', emoji: '🎁' },
];

function cloneSettings(settings: RewardSettings): RewardSettings {
  return {
    growthThresholds: [...settings.growthThresholds],
    dailyGoal: settings.dailyGoal,
    starRules: { ...settings.starRules },
    snakeLevels: [...settings.snakeLevels],
    challenge: {
      ...settings.challenge,
      levels: settings.challenge.levels.map((level) => ({ ...level })),
    },
  };
}

export function GrowthTab({
  data,
  onChanged,
  notify,
}: {
  data: AdminOverview;
  onChanged: () => Promise<void>;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [form, setForm] = useState<RewardSettings>(() => cloneSettings(data.settings.rewards));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(cloneSettings(data.settings.rewards));
    setError(null);
  }, [data.settings.rewards]);

  const dirty = JSON.stringify(form) !== JSON.stringify(data.settings.rewards);
  const berryTotal = data.students.reduce((sum, student) => sum + (student.rewards.strawberries ?? 0), 0);
  const logRows = useMemo(() => data.rewardLog.slice(0, 80), [data.rewardLog]);

  const save = async () => {
    if (saving) return;
    setError(null);
    const thresholds = form.growthThresholds.map(Number);
    if (thresholds[0] !== 0 || thresholds.some((value) => !Number.isInteger(value) || value < 0)) {
      setError('成长阈值需要从 0 开始的整数。');
      return;
    }
    if (thresholds.some((value, index) => index > 0 && value <= thresholds[index - 1])) {
      setError('五个成长阈值要一级比一级高。');
      return;
    }
    if (!Number.isInteger(form.dailyGoal) || form.dailyGoal < 1 || form.dailyGoal > 20) {
      setError('每日目标需要是 1–20 的整数。');
      return;
    }
    for (const rule of STAR_RULE_LABELS) {
      const amount = form.starRules[rule.key];
      if (!Number.isInteger(amount) || amount < 0 || amount > 20) {
        setError(`「${rule.label}」的草莓数需要是 0–20 的整数。`);
        return;
      }
    }
    setSaving(true);
    try {
      await saveSettings({ rewards: form });
      await onChanged();
      notify('学识称号阈值、每日目标和草莓奖励规则已经保存');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '没有保存成功，请再试一次。');
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = () => {
    setForm(defaultRewardSettings());
    setError(null);
  };

  return (
    <div className="admin-tab-panel growth-tab">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">每一点努力，都算数</p>
          <h2>成长与奖励</h2>
          <p className="admin-section-desc">
            看看每个孩子的学识称号、成长阶段和收藏，也可以调整学识阈值、每日目标和草莓奖励规则。升级永不回退。草莓等级与衣橱在「小蛇升级」页。
          </p>
        </div>
        <span className="admin-pill-note">草莓总数：🍓 {berryTotal} · 外观 {SNAKE_COLORS.length + 33} 件</span>
      </div>

      <div className="growth-settings-grid">
        <section className="admin-card growth-thresholds-card">
          <div className="admin-card__head">
            <div>
              <h3>五个成长阶段</h3>
              <p>根据已掌握知识果数量（第一次答对就算学会）升级；阈值可调。</p>
            </div>
            <span className={`curve-status-dot ${dirty ? 'is-dirty' : ''}`}>{dirty ? '待保存' : '已生效'}</span>
          </div>
          <div className="growth-threshold-list">
            {STAGES.map((stage, index) => (
              <div className="growth-threshold-row" key={stage.id} data-testid={`growth-stage-row-${index}`}>
                <span className="growth-threshold-row__emoji" aria-hidden="true">{stage.emoji}</span>
                <span className="growth-threshold-row__name">
                  <strong>{stage.name}</strong>
                  <small>{stage.tagline}</small>
                </span>
                <label className="growth-threshold-input">
                  <span>{index === 0 ? '起点' : '至少认识'}</span>
                  <input
                    type="number"
                    min={index === 0 ? 0 : 1}
                    max={999}
                    step={1}
                    value={form.growthThresholds[index]}
                    disabled={index === 0}
                    onChange={(event) => {
                      const next = [...form.growthThresholds];
                      next[index] = Number(event.target.value);
                      setForm({ ...form, growthThresholds: next });
                      setError(null);
                    }}
                    aria-label={`${stage.name}的成长阈值`}
                    data-testid={`growth-threshold-${index}`}
                  />
                  <b>个知识果</b>
                </label>
              </div>
            ))}
          </div>
          <p className="growth-card-note">
            <span aria-hidden="true">🌱</span>
            调高阈值时，已经达到更高阶段的孩子不会被“退回”原来的阶段；成长只会向前。
          </p>
        </section>

        <section className="admin-card growth-rules-card">
          <div className="admin-card__head">
            <div>
              <h3>每日目标与草莓奖励规则</h3>
              <p>全部是固定规则：没有抽卡、没有概率，孩子做对了什么就拿什么。</p>
            </div>
          </div>
          <label className="growth-daily-goal">
            <span>
              <strong>每日小目标</strong>
              <small>每天答对多少道知识题算完成（1–20）</small>
            </span>
            <div className="number-stepper">
              <button type="button" onClick={() => setForm({ ...form, dailyGoal: Math.max(1, form.dailyGoal - 1) })} aria-label="减少每日目标">−</button>
              <input
                type="number"
                min={1}
                max={20}
                value={form.dailyGoal}
                onChange={(event) => setForm({ ...form, dailyGoal: Number(event.target.value) })}
                aria-label="每日目标"
                data-testid="growth-daily-goal"
              />
              <button type="button" onClick={() => setForm({ ...form, dailyGoal: Math.min(20, form.dailyGoal + 1) })} aria-label="增加每日目标">＋</button>
            </div>
          </label>
          <div className="star-rule-grid">
            {STAR_RULE_LABELS.map((rule) => (
              <label className="star-rule" key={rule.key}>
                <span className="star-rule__emoji" aria-hidden="true">{rule.emoji}</span>
                <span className="star-rule__copy">
                  <strong>{rule.label}</strong>
                  <small>{rule.hint}</small>
                </span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={1}
                  value={form.starRules[rule.key]}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      starRules: { ...form.starRules, [rule.key]: Number(event.target.value) },
                    })
                  }
                  aria-label={`${rule.label}的草莓数`}
                  data-testid={`growth-star-${rule.key}`}
                />
                <span className="star-rule__unit">⭐</span>
              </label>
            ))}
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="growth-rules-actions">
            <button type="button" className="admin-btn admin-btn--ghost" onClick={resetDefaults} disabled={saving}>
              恢复默认
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={() => void save()}
              disabled={!dirty || saving}
              data-testid="growth-save-settings"
            >
              {saving ? '正在保存成长规则…' : dirty ? '保存成长与奖励设置' : '成长与奖励设置已保存'}
            </button>
          </div>
        </section>
      </div>

      <section className="growth-kids-section">
        <div className="admin-card__head">
          <div>
            <h3>每个孩子的成长小档案</h3>
            <p>阶段、成长进度、草莓奖励、连续天数、贴纸图鉴完成度和已装备造型都在这里。</p>
          </div>
        </div>
        <div className="growth-kid-grid">
          {data.students.map((student) => {
            const growth = getGrowthView(student.rewards, student.mastery.learned, data.settings.rewards);
            const stickerPercent = data.knowledge.length
              ? Math.round((student.rewards.stickers.length / data.knowledge.length) * 100)
              : 0;
            const look = student.rewards.snakeWardrobe?.equipped;
            const equipped = SNAKE_WARDROBE_SLOTS.map((slot) => {
              const id = look?.[slot];
              if (!id) return null;
              const item = slot === 'color' ? getSnakeColor(id) : getSnakeAccessory(id);
              return item ? { id: item.id, name: item.name, emoji: 'emoji' in item ? item.emoji : '🎨', slot } : null;
            }).filter((item): item is NonNullable<typeof item> => Boolean(item));
            return (
              <article
                className="growth-kid-card"
                key={student.id}
                data-testid={`growth-student-${student.id}`}
                data-stage={growth.stageIndex}
              >
                <div className="growth-kid-card__top">
                  <span className="student-card__avatar" style={{ background: student.color }} aria-hidden="true">
                    <AvatarFace student={student} />
                  </span>
                  <div>
                    <h3>{student.name}</h3>
                    <span className="stage-pill stage-pill--small">
                      <span aria-hidden="true">{growth.stage.emoji}</span>
                      {growth.stage.name}
                    </span>
                  </div>
                  <span className="growth-kid-card__stars" aria-label={`${student.rewards.strawberries} 颗草莓`}>
                    🍓 {student.rewards.strawberries}
                  </span>
                </div>
                <div className="growth-meter growth-meter--admin">
                  <div className="growth-meter__head">
                    <span>
                      {growth.maxed ? '已经是最高阶段啦' : `再认识 ${growth.remaining} 个就升到下一阶段`}
                    </span>
                    <b>{growth.maxed ? 'MAX' : `${growth.masteredCount} / ${growth.nextThreshold}`}</b>
                  </div>
                  <div className="growth-meter__track" aria-hidden="true">
                    <i style={{ width: `${growth.maxed ? 100 : Math.max(4, growth.progressPercent)}%` }} />
                  </div>
                </div>
                <div className="growth-kid-card__stats">
                  <span><small>已掌握</small><b>{growth.masteredCount}<i> 个</i></b></span>
                  <span><small>连续天数</small><b>{student.rewards.daily.streakDays}<i> 天</i></b></span>
                  <span><small>贴纸图鉴</small><b>{stickerPercent}<i>%</i></b></span>
                  <span><small>今日目标</small><b>{student.rewards.daily.completed}<i> / {data.settings.rewards.dailyGoal}</i></b></span>
                </div>
                <div className="growth-kid-card__stickers">
                  <span>📒 已收集 <b>{student.rewards.stickers.length}</b> / {data.knowledge.length} 张贴纸</span>
                  <div className="growth-kid-card__sticker-track" aria-hidden="true">
                    <i style={{ width: `${Math.max(3, stickerPercent)}%` }} />
                  </div>
                </div>
                <div className="growth-kid-card__outfits">
                  <span className="growth-kid-card__outfit-label">已装备造型</span>
                  <div className="growth-outfit-list">
                    {equipped.length > 0 ? (
                      equipped.map((costume) => (
                        <span key={costume.id} className="growth-outfit-chip">
                          <span aria-hidden="true">{costume.emoji}</span>
                          {costume.name}
                          <small>{SNAKE_WARDROBE_SLOT_LABEL[costume.slot]}</small>
                        </span>
                      ))
                    ) : (
                      <span className="growth-outfit-empty">还没装备，去小蛇衣橱按草莓等级解锁一套吧</span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="admin-card growth-log-card">
        <div className="admin-card__head">
          <div>
            <h3>奖励 / 解锁记录</h3>
            <p>每一次加星、贴纸、成长、解锁和装扮都记在这里；只奖励努力，不做排名。</p>
          </div>
          <span className="admin-soft-chip">最近 {Math.min(logRows.length, 80)} 条</span>
        </div>
        {logRows.length > 0 ? (
          <div className="growth-log-list" data-testid="growth-log">
            {logRows.map((entry) => (
              <div className="growth-log-row" key={entry.id}>
                <span
                  className={`growth-log-row__avatar ${entry.type === 'costumeUnlock' ? 'is-costume' : ''}`}
                  style={{ background: entry.studentAvatar ? '#fff4df' : '#fff4df' }}
                  aria-hidden="true"
                >
                  {entry.type === 'costumeUnlock' ? '🎀' : entry.type === 'login' ? '🎁' : entry.type === 'read' ? '📖' : entry.type === 'welcome' ? '🌱' : entry.type === 'combo' ? '🎉' : entry.type === 'rainbow' ? '🌈' : '⭐'}
                </span>
                <span className="growth-log-row__who">
                  <b>{entry.studentAvatar} {entry.studentName}</b>
                  <small>{formatDateTime(entry.at, data.settings.timeZone)}</small>
                </span>
                <span className="growth-log-row__label">{entry.label}</span>
                <b className={`growth-log-row__stars ${entry.stars < 0 ? 'is-minus' : ''}`}>
                  {(entry.strawberries ?? entry.stars) >= 0 ? '+' : ''}{entry.strawberries ?? entry.stars} 🍓
                </b>
              </div>
            ))}
          </div>
        ) : (
          <div className="admin-empty admin-empty--compact">
            <span aria-hidden="true">🌱</span>
            <strong>还没有奖励记录</strong>
            <p>等小朋友开始一次学习或读词，这里就会长出一条记录。</p>
          </div>
        )}
      </section>
    </div>
  );
}
