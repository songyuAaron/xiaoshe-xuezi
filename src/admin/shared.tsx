import type { ReactNode } from 'react';

export function formatDateTime(value: string | null | undefined, timeZone = 'Asia/Shanghai'): string {
  if (!value) return '—';
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(5, 16).replace('T', ' ');
  }
}

export function formatDateOnly(value: string | null | undefined, timeZone = 'Asia/Shanghai'): string {
  if (!value) return '—';
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function humanDuration(ms: number): string {
  const abs = Math.abs(ms);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < hour) return `${Math.max(1, Math.round(abs / minute))} 分钟`;
  if (abs < day) return `${Math.round(abs / hour)} 小时`;
  if (abs < 30 * day) return `${Math.round(abs / day)} 天`;
  return `${Math.round(abs / (30 * day))} 个月`;
}

export function formatDue(value: string | null | undefined, nowMs: number): string {
  if (!value) return '未安排';
  const due = Date.parse(value);
  if (!Number.isFinite(due)) return '—';
  if (due <= nowMs) {
    const diff = nowMs - due;
    if (diff < 60 * 1000) return '刚刚到期';
    return `已到期 · 逾期${humanDuration(diff)}`;
  }
  return `${humanDuration(due - nowMs)}后`;
}

export function LevelPips({ level, maxLevel }: { level: number; maxLevel: number }) {
  const count = Math.max(1, maxLevel);
  return (
    <span className="level-pips" aria-label={`记忆等级 ${level} / ${maxLevel}`}>
      <span className="level-pips__dots" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <i key={index} className={index < level ? 'is-on' : ''} />
        ))}
      </span>
      <b>L{level}</b>
    </span>
  );
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '再想想',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
  confirmTestId = 'confirm-dialog',
  extra,
}: {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  confirmTestId?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="admin-modal-backdrop">
      <section className="admin-confirm" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className={`admin-confirm__badge ${danger ? 'admin-confirm__badge--danger' : ''}`} aria-hidden="true">
          {danger ? '🧹' : '✅'}
        </div>
        <h2 id="confirm-title">{title}</h2>
        <div className="admin-confirm__body">{description}</div>
        {extra}
        <div className="admin-modal-actions admin-modal-actions--center">
          <button type="button" className="admin-btn admin-btn--ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`admin-btn ${danger ? 'admin-btn--danger' : 'admin-btn--primary'}`}
            onClick={onConfirm}
            disabled={busy}
            data-testid={confirmTestId}
          >
            {busy ? '稍等一下…' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

export const AVATAR_CHOICES = ['🐣', '🍬', '🌱', '🦊', '🐯', '🐼', '🐰', '🦁', '🐸', '🐨', '🦄', '🐻'];
export const COLOR_CHOICES = ['#ffd98a', '#ffc4d2', '#bfe7c8', '#bedcff', '#d7c6f5', '#ffd4a8'];

