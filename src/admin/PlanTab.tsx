import { useEffect, useState } from 'react';
import { updateStudent } from '../api';
import { Link } from '../lib/router';
import type { AdminOverview, PlanItem, QuestionType } from '../types';
import { QUESTION_TYPE_LABEL, TYPE_LABEL } from '../types';
import { AvatarFace } from '../components/StudentAvatar';

function NumberStepper({
  label,
  helper,
  value,
  onChange,
  testId,
}: {
  label: string;
  helper: string;
  value: number;
  onChange: (value: number) => void;
  testId: string;
}) {
  const setSafe = (next: number) => onChange(Math.max(0, Math.min(20, Math.floor(next))));
  return (
    <div className="plan-stepper-field">
      <div className="plan-stepper-field__label">
        <span>{label}</span>
        <small>{helper}</small>
      </div>
      <div className="number-stepper">
        <button type="button" onClick={() => setSafe(value - 1)} disabled={value <= 0} aria-label={`减少${label}`}>−</button>
        <input
          type="number"
          min={0}
          max={20}
          step={1}
          value={value}
          onChange={(event) => setSafe(Number(event.target.value))}
          aria-label={label}
          data-testid={testId}
        />
        <button type="button" onClick={() => setSafe(value + 1)} disabled={value >= 20} aria-label={`增加${label}`}>＋</button>
      </div>
    </div>
  );
}

function PlanRow({ item, index }: { item: PlanItem; index: number }) {
  const k = item.knowledge;
  return (
    <li className={`plan-row plan-row--${item.mode}`} data-testid={`plan-row-${item.knowledgeId}`}>
      <span className={`plan-row__index ${index < 9 ? '' : 'plan-row__index--wide'}`}>
        {String(index + 1).padStart(2, '0')}
      </span>
      <span className={`plan-row__emoji plan-row__emoji--${item.language}`} aria-hidden="true">{k.emoji}</span>
      <div className="plan-row__word">
        <strong>{k.word}</strong>
        <span>{k.phonetic}</span>
        <small>{k.meaning}</small>
      </div>
      <div className="plan-row__badges">
        <span className={`pill ${item.mode === 'new' ? 'pill--new' : 'pill--review'} pill--tiny`}>
          {item.mode === 'new' ? '新学' : item.reason === 'due' ? '到期复习' : '补弱复习'}
        </span>
        <span className="plan-badge plan-badge--type">{TYPE_LABEL[item.language]}</span>
        <span className="plan-badge plan-badge--question">
          {QUESTION_TYPE_LABEL[item.questionType as QuestionType] ?? item.questionType}
        </span>
      </div>
    </li>
  );
}

export function PlanTab({
  data,
  onChanged,
  notify,
}: {
  data: AdminOverview;
  onChanged: () => Promise<void>;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(() => data.students[0]?.id ?? '');
  const [dailyNew, setDailyNew] = useState(0);
  const [reviewLimit, setReviewLimit] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const student = data.students.find((entry) => entry.id === selectedId) ?? null;
  const plan = student ? data.plans[student.id] : null;

  useEffect(() => {
    if (data.students.length === 0) {
      if (selectedId) setSelectedId('');
      return;
    }
    if (!data.students.some((entry) => entry.id === selectedId)) {
      setSelectedId(data.students[0].id);
    }
  }, [data.students, selectedId]);

  useEffect(() => {
    if (!student) return;
    setDailyNew(student.settings.dailyNew);
    setReviewLimit(student.settings.reviewLimit);
    setError(null);
  }, [student?.id, student?.settings.dailyNew, student?.settings.reviewLimit, student]);

  const dirty =
    student !== null &&
    (dailyNew !== student.settings.dailyNew || reviewLimit !== student.settings.reviewLimit);

  const save = async () => {
    if (!student || saving) return;
    setSaving(true);
    setError(null);
    try {
      await updateStudent(student.id, { settings: { dailyNew, reviewLimit } });
      await onChanged();
      notify(`${student.name} 的排课小油门已经调好啦`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '没有保存成功，请再试一次。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-tab-panel">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">每一个孩子，都有一张自己的小课表</p>
          <h2>今日计划 / 排课预览</h2>
          <p className="admin-section-desc">
            到期复习、新朋友、余量补弱，都会经过同一个调度入口。这里看到的是今天会考的知识点与题型。
          </p>
        </div>
        <Link to="/admin?tab=curve" className="admin-btn admin-btn--soft">
          去看记忆曲线 <span aria-hidden="true">↗</span>
        </Link>
      </div>

      <div className="plan-student-picker" role="group" aria-label="选择要预览的小朋友">
        {data.students.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`plan-student ${entry.id === selectedId ? 'is-active' : ''}`}
            onClick={() => setSelectedId(entry.id)}
            aria-pressed={entry.id === selectedId}
            data-testid={`plan-student-${entry.id}`}
          >
            <span className="plan-student__avatar" style={{ background: entry.color }} aria-hidden="true">
              <AvatarFace student={entry} />
            </span>
            <span>
              <strong>{entry.name}</strong>
              <small>新学 {entry.summary.new} · 复习 {entry.summary.review}</small>
            </span>
            <i className="plan-student__tick" aria-hidden="true">✓</i>
          </button>
        ))}
      </div>

      {student && plan ? (
        <div className="plan-layout">
          <section className="plan-preview-card">
            <div className="plan-preview-card__head">
              <div>
                <p className="plan-preview-card__day">{plan.dayKey} · {student.name} 的小课表</p>
                <h3>今天要吃的 <span>{plan.counts.total}</span> 颗知识果</h3>
              </div>
              <span className="plan-order-note">
                <span aria-hidden="true">🔀</span> 进入游戏时会再重新排列组合
              </span>
            </div>

            <div className="plan-count-strip" aria-label="排课数量">
              <span><small>总计</small><b>{plan.counts.total}</b></span>
              <span><small>新学</small><b>{plan.counts.new}</b></span>
              <span><small>到期复习</small><b>{plan.counts.due}</b></span>
              <span><small>余量补弱</small><b>{plan.counts.weak}</b></span>
            </div>

            {plan.items.length > 0 ? (
              <ol className="plan-list">
                {plan.items.map((item, index) => (
                  <PlanRow key={item.knowledgeId} item={item} index={index} />
                ))}
              </ol>
            ) : (
              <div className="plan-empty">
                <span aria-hidden="true">🌙</span>
                <strong>今天的小肚子已经装满啦</strong>
                <p>
                  {plan.counts.learnedToday >= plan.counts.dailyNew
                    ? '今天的新词名额已经用完，也没有到期的复习。把每日新词数调大一点，或者明天再来看看。'
                    : '把每日新词数或复习上限调大一点，小蛇就会有新的任务。'}
                </p>
              </div>
            )}

            <p className="plan-preview-card__foot">
              <span aria-hidden="true">📌</span>
              预览的数量和集合是确定的；真正点下“开始今天的学习”时，顺序会重新打乱，并尽量让相邻的题型与语言不一样。
            </p>
          </section>

          <aside className="plan-side">
            <section className="plan-control-card">
              <div className="plan-control-card__head">
                <span className="admin-eyebrow">给 {student.name} 的小油门</span>
                <span className={`plan-dirty-dot ${dirty ? 'is-dirty' : ''}`}>{dirty ? '还没保存' : '已同步'}</span>
              </div>
              <NumberStepper
                label="每日新词数"
                helper="一天最多认识几个新朋友"
                value={dailyNew}
                onChange={(value) => {
                  setDailyNew(value);
                  setError(null);
                }}
                testId="plan-daily-new"
              />
              <NumberStepper
                label="复习上限"
                helper="一天最多复习几颗知识果"
                value={reviewLimit}
                onChange={(value) => {
                  setReviewLimit(value);
                  setError(null);
                }}
                testId="plan-review-limit"
              />
              {error && <p className="form-error" role="alert">{error}</p>}
              <button
                type="button"
                className="admin-btn admin-btn--primary admin-btn--full"
                onClick={() => void save()}
                disabled={!dirty || saving}
                data-testid="save-plan-settings"
              >
                {saving ? '正在重排小课表…' : dirty ? '保存排课设置' : '排课设置已保存'}
              </button>
              <p className="plan-control-card__note">只对 {student.name} 生效，其他小朋友的任务不变。</p>
            </section>

            <section className="plan-rules-card">
              <h3>小课表是怎么排出来的？</h3>
              <ol className="rule-list">
                <li>
                  <b>①</b>
                  <span><strong>到期复习优先</strong><small>due ≤ now；逾期越久越先，同逾期错误多者优先，最多取复习上限。</small></span>
                </li>
                <li>
                  <b>②</b>
                  <span><strong>再请新朋友</strong><small>不超过每日新词数，并扣掉今天已经学会的，不会重复灌新词。</small></span>
                </li>
                <li>
                  <b>③</b>
                  <span><strong>还有空位就补弱</strong><small>用未到期的已学词里错得多、等级低、断了连续的来补，不挤占到期复习。</small></span>
                </li>
                <li>
                  <b>④</b>
                  <span><strong>打乱并混排</strong><small>所以小蛇每次进门看到的顺序都可能不一样，但不会重复考同一颗知识果。</small></span>
                </li>
              </ol>
              <p className="plan-rule-foot">总题数 ≤ 复习上限 + 新学数；素材不够时，按实际可用的数量来。</p>
            </section>
          </aside>
        </div>
      ) : (
        <div className="admin-empty admin-empty--large">
          <span aria-hidden="true">🪹</span>
          <strong>还没有小朋友的小课表</strong>
          <p>先到“学生”页签添加一位小朋友吧。</p>
          <Link to="/admin?tab=students" className="admin-btn admin-btn--primary">去添加小朋友</Link>
        </div>
      )}
    </div>
  );
}
