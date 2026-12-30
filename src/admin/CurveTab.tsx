import { useEffect, useMemo, useState } from 'react';
import { saveSettings } from '../api';
import type { AdminOverview } from '../types';
import { formatDateOnly, formatDateTime, formatDue, LevelPips } from './shared';
import { AvatarFace } from '../components/StudentAvatar';

const DEFAULT_INTERVALS = [1, 2, 4, 7, 15, 30];
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = Math.max(1, power / 5);
  return Math.ceil(value / step) * step;
}

function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

function CurveChart({ intervals }: { intervals: number[] }) {
  const cumulative: number[] = [];
  let sum = 0;
  for (const interval of intervals) {
    sum += Number(interval) || 0;
    cumulative.push(sum);
  }
  const width = 620;
  const height = 248;
  const left = 48;
  const right = 22;
  const top = 26;
  const bottom = 52;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const yMax = niceCeil(Math.max(...cumulative, 1));
  const xFor = (index: number) =>
    intervals.length <= 1 ? left + plotWidth / 2 : left + (index / (intervals.length - 1)) * plotWidth;
  const yFor = (value: number) => top + plotHeight - (value / yMax) * plotHeight;
  const points = cumulative.map((value, index) => ({ x: xFor(index), y: yFor(value) }));
  const line = smoothPath(points);
  const bottomY = top + plotHeight;
  const area =
    points.length > 0
      ? `${line} L ${points[points.length - 1].x} ${bottomY} L ${points[0].x} ${bottomY} Z`
      : '';
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="curve-svg"
      role="img"
      aria-label={`复习节奏曲线：共 ${intervals.length} 级，累计间隔 ${formatNumber(sum)} 天`}
    >
      <defs>
        <linearGradient id="curve-area-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#86d5aa" stopOpacity="0.36" />
          <stop offset="100%" stopColor="#86d5aa" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="curve-line-gradient" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#69c18e" />
          <stop offset="100%" stopColor="#e9a85f" />
        </linearGradient>
      </defs>
      {ticks.map((tick) => {
        const y = top + plotHeight - tick * plotHeight;
        return (
          <g key={tick}>
            <line x1={left} y1={y} x2={width - right} y2={y} stroke="#eadfce" strokeWidth="1.2" strokeDasharray={tick === 0 ? undefined : '4 6'} />
            <text x={left - 11} y={y + 4} textAnchor="end" fontSize="11" fill="#9c8e7e">
              {formatNumber(yMax * tick)}
            </text>
          </g>
        );
      })}
      <text x={left - 11} y={17} textAnchor="end" fontSize="10" fill="#b0a293">天</text>
      {area && <path d={area} fill="url(#curve-area-gradient)" />}
      {line && (
        <path
          d={line}
          fill="none"
          stroke="url(#curve-line-gradient)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {points.map((point, index) => (
        <g key={index}>
          <circle cx={point.x} cy={point.y} r="9" fill="#fffaf0" stroke="#7acb98" strokeWidth="3" />
          <circle cx={point.x} cy={point.y} r="3.2" fill="#f0b469" />
          <text x={point.x} y={bottomY + 22} textAnchor="middle" fontSize="11" fill="#746559" fontWeight="700">
            L{index + 1}
          </text>
          <text x={point.x} y={bottomY + 37} textAnchor="middle" fontSize="10" fill="#a09383">
            {formatNumber(cumulative[index])}天
          </text>
        </g>
      ))}
    </svg>
  );
}

type DueBucket = { key: string; label: string; match: (diff: number) => boolean };

const BUCKETS: DueBucket[] = [
  { key: 'overdue', label: '已到期', match: (diff) => diff <= 0 },
  { key: 'day', label: '24 小时内', match: (diff) => diff > 0 && diff <= DAY },
  { key: 'three', label: '1–3 天', match: (diff) => diff > DAY && diff <= 3 * DAY },
  { key: 'week', label: '3–7 天', match: (diff) => diff > 3 * DAY && diff <= 7 * DAY },
  { key: 'half', label: '7–15 天', match: (diff) => diff > 7 * DAY && diff <= 15 * DAY },
  { key: 'later', label: '15 天以后', match: (diff) => diff > 15 * DAY },
];

export function CurveTab({
  data,
  onChanged,
  notify,
}: {
  data: AdminOverview;
  onChanged: () => Promise<void>;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [intervals, setIntervals] = useState<string[]>(() =>
    data.settings.intervalsDays.map(String),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [studentFilter, setStudentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'learning'>('all');

  useEffect(() => {
    setIntervals(data.settings.intervalsDays.map(String));
    setError(null);
  }, [data.settings.intervalsDays]);

  useEffect(() => {
    if (studentFilter !== 'all' && !data.students.some((student) => student.id === studentFilter)) {
      setStudentFilter('all');
    }
  }, [data.students, studentFilter]);

  const nowMs = Date.parse(data.serverTime);
  const timeZone = data.settings.timeZone;
  const maxLevel = data.settings.intervalsDays.length;
  const numericIntervals = intervals.map((value) => Number(value));
  const previewIntervals = numericIntervals.every((value) => Number.isFinite(value) && value > 0)
    ? numericIntervals
    : data.settings.intervalsDays;
  const dirty =
    intervals.length !== data.settings.intervalsDays.length ||
    intervals.some((value, index) => Number(value) !== data.settings.intervalsDays[index]);

  const save = async () => {
    if (saving) return;
    setError(null);
    if (intervals.some((value) => value.trim() === '')) {
      setError('每一级都需要填一个大于 0 的天数。');
      return;
    }
    const parsed = intervals.map(Number);
    if (parsed.some((value) => !Number.isFinite(value) || value < 1 || value > 365 || !Number.isInteger(value))) {
      setError('每一级请填 1–365 之间的整天数。');
      return;
    }
    if (parsed.some((value, index) => index > 0 && value < parsed[index - 1])) {
      setError('间隔需要从小到大排列，记忆才会越来越轻松。');
      return;
    }
    setSaving(true);
    try {
      await saveSettings({ intervalsDays: parsed });
      await onChanged();
      notify('新的记忆曲线已经保存，之后的复习会按它来安排');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '没有保存成功，请再试一次。');
    } finally {
      setSaving(false);
    }
  };

  const learned = useMemo(
    () =>
      data.progress.filter(
        (entry) =>
          entry.level >= 1 && (studentFilter === 'all' || entry.studentId === studentFilter),
      ),
    [data.progress, studentFilter],
  );

  const bucketCounts = useMemo(
    () =>
      BUCKETS.map((bucket) => ({
        ...bucket,
        count: learned.filter((entry) =>
          entry.dueAt ? bucket.match(Date.parse(entry.dueAt) - nowMs) : false,
        ).length,
      })),
    [learned, nowMs],
  );
  const maxBucket = Math.max(...bucketCounts.map((bucket) => bucket.count), 1);

  const dueRows = useMemo(() => {
    return learned
      .filter((entry) => {
        if (!entry.dueAt) return false;
        const isDueNow = Date.parse(entry.dueAt) <= nowMs;
        if (statusFilter === 'due') return isDueNow;
        if (statusFilter === 'learning') return !isDueNow;
        return true;
      })
      .sort((a, b) => {
        const dueA = Date.parse(a.dueAt ?? '') || Number.MAX_SAFE_INTEGER;
        const dueB = Date.parse(b.dueAt ?? '') || Number.MAX_SAFE_INTEGER;
        if (dueA !== dueB) return dueA - dueB;
        return (b.wrongCount ?? 0) - (a.wrongCount ?? 0);
      });
  }, [learned, nowMs, statusFilter]);

  const studentById = new Map(data.students.map((student) => [student.id, student]));
  const knowledgeById = new Map(data.knowledge.map((item) => [item.id, item]));

  return (
    <div className="admin-tab-panel">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">不是刷得多，而是刚刚好想起来</p>
          <h2>记忆曲线</h2>
          <p className="admin-section-desc">
            答对，下一次见面就晚一点；答错，就退一级、十分钟后再见。每个知识果都按自己的节奏长大。
          </p>
        </div>
        <span className="admin-pill-note">时区：{data.settings.timeZone}</span>
      </div>

      <div className="curve-top-grid">
        <section className="admin-card curve-card">
          <div className="admin-card__head">
            <div>
              <h3>复习节奏曲线</h3>
              <p>第 N 次答对后，累计到第几天再复习（单位：天）</p>
            </div>
            <span className="admin-soft-chip">当前 {data.settings.intervalsDays.length} 级</span>
          </div>
          <div className="curve-chart-wrap">
            <CurveChart intervals={previewIntervals} />
          </div>
          <div className="curve-chips" aria-label="每一级的复习间隔">
            {previewIntervals.map((interval, index) => (
              <span key={index} className="curve-chip">
                <b>L{index + 1}</b>
                <span>+{formatNumber(interval)} 天</span>
                <i>累计 {formatNumber(previewIntervals.slice(0, index + 1).reduce((a, b) => a + b, 0))} 天</i>
              </span>
            ))}
          </div>
          <p className="curve-card__note">
            <span aria-hidden="true">🌱</span>
            新词第一次答对进入 L1；之后每次答对升一级，间隔按 L1→L{maxLevel} 依次变长，到 L{maxLevel} 封顶。
          </p>
        </section>

        <section className="admin-card interval-card">
          <div className="admin-card__head">
            <div>
              <h3>调整记忆曲线</h3>
              <p>每一级是“答对后隔多少天再来找它”</p>
            </div>
            <span className={`curve-status-dot ${dirty ? 'is-dirty' : ''}`}>{dirty ? '待保存' : '已生效'}</span>
          </div>
          <div className="interval-inputs">
            {intervals.map((value, index) => (
              <label key={index} className="interval-input">
                <span className="interval-input__level">L{index + 1}</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={value}
                  onChange={(event) => {
                    const next = [...intervals];
                    next[index] = event.target.value;
                    setIntervals(next);
                    setError(null);
                  }}
                  aria-label={`第 ${index + 1} 级间隔天数`}
                  data-testid={`interval-${index}`}
                />
                <span className="interval-input__unit">天</span>
              </label>
            ))}
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="interval-actions">
            <button
              type="button"
              className="admin-btn admin-btn--ghost"
              onClick={() => {
                setIntervals(DEFAULT_INTERVALS.map(String));
                setError(null);
              }}
              disabled={saving}
            >
              恢复默认
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={() => void save()}
              disabled={!dirty || saving}
              data-testid="save-intervals"
            >
              {saving ? '正在保存…' : '保存曲线'}
            </button>
          </div>
          <div className="interval-extra">
            <span><b>答错后：</b>降一级，{data.settings.wrongDelayMinutes} 分钟后再考</span>
            <span><b>已学词答错：</b>最低保留 L1；未学新词答错不扣新学名额</span>
            <span><b>自然日：</b>按 {timeZone} 的 00:00 切换每日新学额度</span>
          </div>
        </section>
      </div>

      <div className="curve-bottom-grid">
        <section className="admin-card due-card">
          <div className="admin-card__head">
            <div>
              <h3>到期分布</h3>
              <p>看看接下来几天，会有多少知识果回来找小蛇</p>
            </div>
            <label className="admin-select-field admin-select-field--small">
              <span className="sr-only">选择小朋友查看到期分布</span>
              <select
                value={studentFilter}
                onChange={(event) => setStudentFilter(event.target.value)}
                aria-label="选择小朋友查看到期分布"
                data-testid="curve-student-filter"
              >
                <option value="all">全部小朋友</option>
                {data.students.map((student) => (
                  <option value={student.id} key={student.id}>{student.name}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="due-bars" role="img" aria-label={`到期分布：${bucketCounts.map((b) => `${b.label} ${b.count} 个`).join('，')}`}>
            {bucketCounts.map((bucket) => (
              <div className="due-bar" key={bucket.key}>
                <span className="due-bar__count">{bucket.count}</span>
                <div className="due-bar__track">
                  <div
                    className={`due-bar__fill due-bar__fill--${bucket.key} ${bucket.count === 0 ? 'is-empty' : ''}`}
                    style={{ height: bucket.count === 0 ? '4px' : `${Math.max(9, (bucket.count / maxBucket) * 100)}%` }}
                  />
                </div>
                <span className="due-bar__label">{bucket.label}</span>
              </div>
            ))}
          </div>
          <div className="due-card__foot">
            <span><i className="dot dot--overdue" /> 已经到期，会优先进入今天的复习</span>
            <span><i className="dot dot--future" /> 还没到期，只有复习名额有余量时才补弱</span>
          </div>
        </section>

        <section className="admin-card curve-help-card">
          <div className="curve-help-card__emoji" aria-hidden="true">🐍💭</div>
          <h3>小蛇的记忆小秘密</h3>
          <p>
            记忆就像草地上的小路：经常走会更清楚，但走得太密也会累。因此我们不等忘光才复习，而是在“刚刚好快要想不起来”的时候再见一面。
          </p>
          <ul>
            <li><span aria-hidden="true">✅</span> 答对升级，下一次间隔变长</li>
            <li><span aria-hidden="true">🌧️</span> 答错退一级，10 分钟后再来</li>
            <li><span aria-hidden="true">🌱</span> 新词当天只学每日上限，不重复灌</li>
          </ul>
        </section>
      </div>

      <section className="admin-card memory-table-card">
        <div className="admin-card__head">
          <div>
            <h3>每个知识果的记忆档案</h3>
            <p>等级、下次到期与错误次数都记在这里（只列出已经学过的知识果）</p>
          </div>
          <div className="memory-filters">
            <div className="segmented segmented--small" role="group" aria-label="按到期状态筛选">
              <button type="button" className={statusFilter === 'all' ? 'is-active' : ''} onClick={() => setStatusFilter('all')}>全部</button>
              <button type="button" className={statusFilter === 'due' ? 'is-active' : ''} onClick={() => setStatusFilter('due')}>已到期</button>
              <button type="button" className={statusFilter === 'learning' ? 'is-active' : ''} onClick={() => setStatusFilter('learning')}>学习中</button>
            </div>
          </div>
        </div>
        {dueRows.length > 0 ? (
          <div className="admin-table-scroll memory-table-scroll">
            <table className="data-table memory-table">
              <thead>
                <tr>
                  <th>小朋友</th>
                  <th>知识果</th>
                  <th>记忆等级</th>
                  <th>下次到期</th>
                  <th>错误次数</th>
                  <th>已答对</th>
                </tr>
              </thead>
              <tbody>
                {dueRows.slice(0, 120).map((entry) => {
                  const student = studentById.get(entry.studentId);
                  const knowledge = knowledgeById.get(entry.knowledgeId);
                  const isDueNow = Boolean(entry.dueAt && Date.parse(entry.dueAt) <= nowMs);
                  return (
                    <tr key={`${entry.studentId}-${entry.knowledgeId}`}>
                      <td>
                        <span className="memory-student">
                          <span style={{ background: student?.color ?? '#ffe3ae' }} aria-hidden="true">
                            <AvatarFace student={{ avatar: student?.avatar ?? '🙂', avatarImage: student?.avatarImage ?? null, name: student?.name }} />
                          </span>
                          {student?.name ?? '未知'}
                        </span>
                      </td>
                      <td>
                        {knowledge ? (
                          <span className="memory-word">
                            <i aria-hidden="true">{knowledge.emoji}</i>
                            <span><b>{knowledge.word}</b><small>{knowledge.meaning}</small></span>
                          </span>
                        ) : (
                          <span className="muted">已删除的知识果</span>
                        )}
                      </td>
                      <td><LevelPips level={Math.min(entry.level, maxLevel)} maxLevel={maxLevel} /></td>
                      <td>
                        <span className={`due-cell ${isDueNow ? 'is-due' : ''}`}>
                          <strong>{formatDue(entry.dueAt, nowMs)}</strong>
                          <small title={formatDateOnly(entry.dueAt, timeZone)}>
                            {entry.dueAt ? formatDateTime(entry.dueAt, timeZone) : '—'}
                          </small>
                        </span>
                      </td>
                      <td>
                        <span className={`wrong-count ${entry.wrongCount > 0 ? 'has-wrong' : ''}`}>{entry.wrongCount}</span>
                      </td>
                      <td><span className="correct-count">{entry.correctCount}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty admin-empty--compact">
            <span aria-hidden="true">🌱</span>
            <strong>这里还没有记忆档案</strong>
            <p>{learned.length === 0 ? '等小朋友开始第一次学习，这里就会长出第一颗小芽。' : '换一个筛选条件看看吧。'}</p>
          </div>
        )}
        <footer className="admin-table-foot">
          <span>共 <b>{dueRows.length}</b> 条记忆记录</span>
          <span>下一次到期时间按 {timeZone} 显示</span>
        </footer>
      </section>
    </div>
  );
}
