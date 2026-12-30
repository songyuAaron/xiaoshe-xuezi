import { useEffect, useMemo, useState } from 'react';
import { saveSettings } from '../api';
import type { AdminOverview, RewardSettings } from '../types';
import {
  SNAKE_HEADWEAR,
  SNAKE_BODYWEAR,
  SNAKE_TAILWEAR,
  SNAKE_COLORS,
  getSnakeColor,
  getSnakeAccessory,
  getSnakeLevelView,
} from '../../shared/growth';
import { formatDateTime } from './shared';
import { AvatarFace } from '../components/StudentAvatar';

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

export function SnakeTab({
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
  const challengeLog = useMemo(
    () => data.rewardLog.filter((entry) => entry.type === 'challenge').slice(0, 20),
    [data.rewardLog],
  );
  const totalStrawberries = data.students.reduce((sum, student) => sum + (student.rewards.strawberries ?? 0), 0);

  const save = async () => {
    if (saving) return;
    setError(null);
    const levels = form.snakeLevels.map(Number);
    if (levels.length < 8 || levels.length > 24 || levels[0] !== 0 || levels.some((value) => !Number.isInteger(value) || value < 0)) {
      setError('草莓等级阈值需要 8–24 个从 0 开始的整数。');
      return;
    }
    if (levels.some((value, index) => index > 0 && value <= levels[index - 1])) {
      setError('草莓等级阈值要一级比一级高。');
      return;
    }
    if (!Number.isInteger(form.challenge.questionCount) || form.challenge.questionCount < 1 || form.challenge.questionCount > 10) {
      setError('每关题量需要是 1–10 的整数。');
      return;
    }
    if (form.challenge.levels.some((level) => !Number.isInteger(level.reward) || level.reward < 0 || level.reward > 20)) {
      setError('每关首通奖励需要是 0–20 的整数。');
      return;
    }
    setSaving(true);
    try {
      await saveSettings({ rewards: form });
      await onChanged();
      notify('草莓等级、关卡奖励和题量已经保存');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '没有保存成功，请再试一次。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-tab-panel snake-admin" data-testid="snake-admin-tab">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">草莓积分 · 升级 · 闯关</p>
          <h2>小蛇升级与衣橱</h2>
          <p>草莓是主积分：答对知识果就吃一颗。升级只解锁装饰，不扣草莓；旧星星按 1:1 保留并停用为消费货币。</p>
        </div>
        <button
          type="button"
          className="admin-action admin-action--primary"
          onClick={() => void save()}
          disabled={saving || !dirty}
          data-testid="snake-save-settings"
        >
          {saving ? '保存中…' : '保存升级配置'}
        </button>
      </div>
      {error && <p className="admin-form-error" role="alert">{error}</p>}

      <section className="snake-admin-overview" aria-label="孩子的小蛇档案">
        <div className="snake-admin-stats">
          <span><small>孩子</small><b>{data.students.length}</b></span>
          <span><small>累计草莓</small><b>{totalStrawberries}</b></span>
          <span><small>等级档位</small><b>{form.snakeLevels.length}</b></span>
          <span><small>闯关</small><b>{form.challenge.levels.length} 关</b></span>
        </div>
        <div className="snake-kid-grid">
          {data.students.map((student) => {
            const view = getSnakeLevelView(student.rewards.strawberries ?? 0, form.snakeLevels);
            const color = getSnakeColor(student.rewards.snakeWardrobe?.equipped?.color);
            const head = getSnakeAccessory(student.rewards.snakeWardrobe?.equipped?.head);
            const body = getSnakeAccessory(student.rewards.snakeWardrobe?.equipped?.body);
            const tail = getSnakeAccessory(student.rewards.snakeWardrobe?.equipped?.tail);
            const challengeState = student.rewards.challenge?.levels ?? {};
            const cleared = Object.values(challengeState).filter((entry) => entry.cleared).length;
            const stars = Object.values(challengeState).reduce((sum, entry) => sum + (entry.bestStars ?? 0), 0);
            return (
              <article key={student.id} className="snake-kid-card" data-testid={`snake-admin-student-${student.id}`}>
                <div className="snake-kid-card__head">
                  <span className="snake-kid-card__avatar" style={{ background: student.color }} aria-hidden="true">
                    <AvatarFace student={student} />
                  </span>
                  <div>
                    <h3>{student.name}</h3>
                    <p>🍓 <b>{student.rewards.strawberries ?? 0}</b> · 小蛇 Lv.{view.level} · 今日 +{student.rewards.dailyStrawberries ?? 0}</p>
                  </div>
                </div>
                <div className="snake-kid-card__facts">
                  <span><small>已解锁</small><b>{student.rewards.snakeWardrobe?.owned?.length ?? 0} 件</b></span>
                  <span><small>闯关</small><b>{cleared} / {form.challenge.levels.length} · {stars} ★</b></span>
                  <span><small>复习</small><b>{student.summary.review} 个</b></span>
                </div>
                <p className="snake-kid-card__look">
                  当前装扮：{color?.name ?? '默认绿'} · {head?.name ?? '无头饰'} · {body?.name ?? '无身体'} · {tail?.name ?? '无尾巴'}
                </p>
                <div className="snake-kid-card__progress" aria-hidden="true">
                  <i style={{ width: `${Math.max(3, view.progressPercent)}%` }} />
                </div>
                <small>{view.maxed ? '已满级' : `下一级：草莓 ${view.nextThreshold} · 还差 ${view.remaining}`}</small>
              </article>
            );
          })}
        </div>
      </section>

      <section className="snake-admin-form" aria-label="升级阈值和关卡配置">
        <div className="snake-admin-card">
          <div className="snake-admin-card__head">
            <div>
              <p className="admin-eyebrow">草莓等级</p>
              <h3>{form.snakeLevels.length} 级小蛇升级阈值</h3>
            </div>
            <span className="snake-admin-pill">Lv.1–Lv.{form.snakeLevels.length}</span>
          </div>
          <div className="snake-threshold-grid">
            {form.snakeLevels.map((value, index) => (
              <label key={index} className="snake-threshold">
                <span>Lv.{index + 1}</span>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={value}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    snakeLevels: current.snakeLevels.map((entry, i) => i === index ? Number(event.target.value) : entry),
                  }))}
                  data-testid={`snake-threshold-${index}`}
                  aria-label={`Lv.${index + 1} 草莓阈值`}
                />
              </label>
            ))}
          </div>
          <p className="snake-admin-note">默认 14 级、前 8 级较轻松，9 级起每级间隔拉长；每级自动解锁同一级的一套颜色、头饰、身体和尾巴。已经解锁的不会因调高阈值而丢失。</p>
        </div>

        <div className="snake-admin-card">
          <div className="snake-admin-card__head">
            <div>
              <p className="admin-eyebrow">关卡与奖励</p>
              <h3>六关主题 · 每关首通奖励</h3>
            </div>
            <span className="snake-admin-pill">防刷：重玩默认不重复发</span>
          </div>
          <div className="snake-challenge-config">
            <label>
              <span>每关题量</span>
              <input
                type="number"
                min={1}
                max={10}
                value={form.challenge.questionCount}
                onChange={(event) => setForm((current) => ({
                  ...current,
                  challenge: { ...current.challenge, questionCount: Number(event.target.value) },
                }))}
                data-testid="snake-question-count"
              />
            </label>
            <label>
              <span>重玩奖励 🍓（默认 0）</span>
              <input
                type="number"
                min={0}
                max={20}
                value={form.challenge.replayReward}
                onChange={(event) => setForm((current) => ({
                  ...current,
                  challenge: { ...current.challenge, replayReward: Number(event.target.value) },
                }))}
                data-testid="snake-replay-reward"
              />
            </label>
          </div>
          <div className="snake-level-config-grid">
            {form.challenge.levels.map((level, index) => (
              <label key={level.id} className="snake-level-config">
                <span>{level.emoji} {level.name}<small>{level.theme}</small></span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={level.reward}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    challenge: {
                      ...current.challenge,
                      levels: current.challenge.levels.map((entry, i) => i === index ? { ...entry, reward: Number(event.target.value) } : entry),
                    },
                  }))}
                  data-testid={`snake-challenge-reward-${index}`}
                  aria-label={`${level.name} 首通奖励`}
                />
              </label>
            ))}
          </div>
          <p className="snake-admin-note">首通结算：每答对 1 题 × 答对草莓数 + 本关首通奖励；重玩只发“重玩奖励”。闯关不写入答题记录、进度或记忆曲线。</p>
        </div>
      </section>

      <section className="snake-admin-unlocks" aria-label="装饰解锁配置">
        <div className="snake-admin-card__head">
          <div>
            <p className="admin-eyebrow">装饰解锁表</p>
            <h3>每级解锁一套外观（共 {SNAKE_COLORS.length + SNAKE_HEADWEAR.length + SNAKE_BODYWEAR.length + SNAKE_TAILWEAR.length} 件）</h3>
          </div>
          <span className="snake-admin-pill">不用星星购买</span>
        </div>
        <div className="snake-unlock-columns">
          {([
            ['颜色', SNAKE_COLORS.map((item) => `Lv.${item.unlockLevel} ${item.emoji}${item.name}`)],
            ['头饰', SNAKE_HEADWEAR.map((item) => `Lv.${item.unlockLevel} ${item.emoji}${item.name}`)],
            ['身体', SNAKE_BODYWEAR.map((item) => `Lv.${item.unlockLevel} ${item.emoji}${item.name}`)],
            ['尾巴', SNAKE_TAILWEAR.map((item) => `Lv.${item.unlockLevel} ${item.emoji}${item.name}`)],
          ] as const).map(([title, list]) => (
            <div key={String(title)}>
              <b>{title}</b>
              <p>{list.join(' · ')}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="snake-admin-log" data-testid="snake-log">
        <div className="snake-admin-card__head">
          <div>
            <p className="admin-eyebrow">草莓与闯关记录</p>
            <h3>最近的奖励足迹</h3>
          </div>
          <span className="snake-admin-pill">{challengeLog.length} 条闯关记录</span>
        </div>
        {challengeLog.length === 0 ? (
          <p className="snake-admin-note">还没有闯关记录。孩子第一次通关后，会在这里留下草莓奖励。</p>
        ) : (
          <div className="snake-log-list">
            {challengeLog.map((entry) => (
              <div key={entry.id} className="snake-log-row">
                <span>{formatDateTime(entry.at)}</span>
                <b>{entry.label}</b>
                <strong>🍓 +{entry.strawberries ?? entry.stars}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
