import { useEffect, useState, type FormEvent } from 'react';
import { addStudent, deleteStudent, resetStudentAvatar, updateStudent } from '../api';
import type { AdminOverview, AdminStudent } from '../types';
import { AvatarFace } from '../components/StudentAvatar';
import { AvatarUploadModal } from './AvatarUploadModal';
import { AVATAR_CHOICES, COLOR_CHOICES, ConfirmDialog } from './shared';

interface StudentFormState {
  name: string;
  avatar: string;
  color: string;
  tagline: string;
  dailyNew: number;
  reviewLimit: number;
}

function StudentEditor({
  existing,
  onClose,
  onSaved,
}: {
  existing: AdminStudent | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [form, setForm] = useState<StudentFormState>(() => ({
    name: existing?.name ?? '',
    avatar: existing?.avatar ?? '🐣',
    color: existing?.color ?? '#ffd98a',
    tagline: existing?.tagline ?? '今天也要开心识字呀',
    dailyNew: existing?.settings.dailyNew ?? 3,
    reviewLimit: existing?.settings.reviewLimit ?? 4,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const input = document.getElementById('student-name-input');
    if (input instanceof HTMLInputElement) input.focus();
  }, []);

  const update = <K extends keyof StudentFormState>(key: K, value: StudentFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!form.name.trim()) {
      setError('先给小朋友起个名字吧。');
      return;
    }
    const dailyNew = Math.max(0, Math.min(20, Math.floor(Number(form.dailyNew) || 0)));
    const reviewLimit = Math.max(0, Math.min(20, Math.floor(Number(form.reviewLimit) || 0)));
    if (dailyNew !== Number(form.dailyNew) || reviewLimit !== Number(form.reviewLimit)) {
      setError('每日新词数和复习上限需要是 0–20 的整数。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        avatar: form.avatar,
        color: form.color,
        tagline: form.tagline.trim() || '今天也要开心识字呀',
        settings: { dailyNew, reviewLimit },
      };
      if (existing) {
        await updateStudent(existing.id, payload);
        await onSaved(`${form.name.trim()} 的小档案已经更新`);
      } else {
        await addStudent(payload);
        await onSaved(`${form.name.trim()} 已经加入小蛇的草地啦`);
      }
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '没有保存成功，请再试一次。');
      setBusy(false);
    }
  };

  return (
    <div className="admin-modal-backdrop">
      <section className="admin-modal admin-student-modal" role="dialog" aria-modal="true" aria-labelledby="student-editor-title">
        <header className="admin-modal__head">
          <div>
            <p className="admin-eyebrow">{existing ? '编辑小朋友档案' : '新朋友来啦'}</p>
            <h2 id="student-editor-title">{existing ? `编辑 ${existing.name}` : '新增小朋友'}</h2>
          </div>
          <button type="button" className="admin-icon-btn" onClick={onClose} aria-label="关闭" disabled={busy}>✕</button>
        </header>
        <form onSubmit={(event) => void submit(event)} className="student-form" data-testid="student-form">
          <div className="student-preview">
            <span className="student-preview__avatar" style={{ background: form.color }} aria-hidden="true">
              <AvatarFace student={{ avatar: form.avatar, avatarImage: existing?.avatarImage ?? null, name: form.name }} />
            </span>
            <span>
              <strong>{form.name.trim() || '小朋友的名字'}</strong>
              <small>{form.tagline.trim() || '今天也要开心识字呀'}</small>
            </span>
          </div>
          <div className="form-grid">
            <label className="form-field form-field--wide">
              <span className="form-label">名字</span>
              <input
                id="student-name-input"
                className="admin-input"
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                maxLength={12}
                placeholder="比如：朵朵"
                data-testid="student-name"
              />
            </label>
            <label className="form-field form-field--full">
              <span className="form-label">一句小介绍</span>
              <input
                className="admin-input"
                value={form.tagline}
                onChange={(event) => update('tagline', event.target.value)}
                maxLength={40}
                placeholder="喜欢听故事，也喜欢小蛇"
                data-testid="student-tagline"
              />
            </label>
          </div>
          <div className="form-row">
            <span className="form-label">头像</span>
            <div className="avatar-choices">
              {AVATAR_CHOICES.map((avatar) => (
                <button
                  key={avatar}
                  type="button"
                  className={form.avatar === avatar ? 'is-active' : ''}
                  onClick={() => update('avatar', avatar)}
                  aria-pressed={form.avatar === avatar}
                  aria-label={`选择头像 ${avatar}`}
                >
                  {avatar}
                </button>
              ))}
            </div>
          </div>
          <div className="form-row">
            <span className="form-label">小名片颜色</span>
            <div className="color-choices">
              {COLOR_CHOICES.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={form.color === color ? 'is-active' : ''}
                  style={{ background: color }}
                  onClick={() => update('color', color)}
                  aria-pressed={form.color === color}
                  aria-label={`选择颜色 ${color}`}
                />
              ))}
            </div>
          </div>
          <div className="form-grid form-grid--two">
            <label className="form-field">
              <span className="form-label">每天的新朋友 <em>每日新词数</em></span>
              <input
                type="number"
                className="admin-input"
                min={0}
                max={20}
                step={1}
                value={form.dailyNew}
                onChange={(event) => update('dailyNew', Number(event.target.value))}
                data-testid="student-daily-new"
              />
              <small className="form-help">一天最多灌入几个新词，0–20。</small>
            </label>
            <label className="form-field">
              <span className="form-label">最多复习几颗 <em>复习上限</em></span>
              <input
                type="number"
                className="admin-input"
                min={0}
                max={20}
                step={1}
                value={form.reviewLimit}
                onChange={(event) => update('reviewLimit', Number(event.target.value))}
                data-testid="student-review-limit"
              />
              <small className="form-help">包含到期复习和余量补弱，0–20。</small>
            </label>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <footer className="admin-modal-actions">
            <button type="button" className="admin-btn admin-btn--ghost" onClick={onClose} disabled={busy}>取消</button>
            <button type="submit" className="admin-btn admin-btn--primary" disabled={busy} data-testid="save-student">
              {busy ? '正在整理小名片…' : existing ? '保存档案' : '欢迎加入'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

export function StudentsTab({
  data,
  onChanged,
  notify,
}: {
  data: AdminOverview;
  onChanged: () => Promise<void>;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [editor, setEditor] = useState<{ existing: AdminStudent | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminStudent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [avatarTarget, setAvatarTarget] = useState<AdminStudent | null>(null);
  const [resettingAvatarId, setResettingAvatarId] = useState<string | null>(null);

  const handleSaved = async (message: string) => {
    await onChanged();
    notify(message);
  };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteStudent(deleteTarget.id);
      await onChanged();
      notify(`${deleteTarget.name} 的档案已经收起，相关学习进度也一起清掉了`);
      setDeleteTarget(null);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : '删除没有成功，请再试一次。', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const resetAvatar = async (student: AdminStudent) => {
    if (resettingAvatarId) return;
    setResettingAvatarId(student.id);
    try {
      await resetStudentAvatar(student.id);
      await onChanged();
      notify(`${student.name} 已经恢复成 emoji 头像`);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : '恢复默认没有成功，请再试一次。', 'error');
    } finally {
      setResettingAvatarId(null);
    }
  };

  return (
    <div className="admin-tab-panel">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">每个孩子都有自己的节奏</p>
          <h2>学生</h2>
          <p className="admin-section-desc">
            看看谁已经认识了哪些词，今天又该吃几颗知识果。点击卡片上的“编辑”，就能调整每日新词数和复习上限。
          </p>
        </div>
        <button type="button" className="admin-btn admin-btn--primary" onClick={() => setEditor({ existing: null })} data-testid="add-student">
          <span aria-hidden="true">＋</span> 新增小朋友
        </button>
      </div>

      {data.students.length > 0 ? (
        <div className="student-grid">
          {data.students.map((student) => (
            <article key={student.id} className="student-card" data-testid={`admin-student-${student.id}`}>
              <div className="student-card__top">
                <div className="student-card__avatar-area">
                  <span className="student-card__avatar" style={{ background: student.color }} aria-hidden="true">
                    <AvatarFace student={student} />
                  </span>
                  <button
                    type="button"
                    className="student-avatar-upload-btn"
                    onClick={() => setAvatarTarget(student)}
                    data-testid={`avatar-upload-${student.id}`}
                  >
                    📷 {student.avatarImage ? '更换头像' : '上传照片'}
                  </button>
                  {student.avatarImage && (
                    <button
                      type="button"
                      className="student-avatar-reset-btn"
                      onClick={() => void resetAvatar(student)}
                      disabled={resettingAvatarId === student.id}
                      data-testid={`avatar-reset-${student.id}`}
                    >
                      {resettingAvatarId === student.id ? '恢复中…' : '恢复默认'}
                    </button>
                  )}
                </div>
                <div className="student-card__name">
                  <h3>{student.name}</h3>
                  <p>{student.tagline || '今天也要开心识字呀'}</p>
                </div>
                <span className="student-card__badge" aria-label={`掌握度 ${student.mastery.percent}%`}>
                  {student.mastery.percent}%
                </span>
              </div>
              <div className="student-card__mastery">
                <div className="student-card__mastery-head">
                  <span>掌握度</span>
                  <span><b>{student.mastery.learned}</b> / {student.mastery.total} 已认识 · <b>{student.mastery.mastered}</b> 个很熟</span>
                </div>
                <div className="mastery-bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(student.mastery.percent, student.mastery.learned ? 3 : 0)}%` }} />
                </div>
              </div>
              <div className="student-card__stats">
                <span><small>今日新学</small><b>{student.summary.new}</b></span>
                <span><small>今日复习</small><b>{student.summary.review}</b></span>
                <span><small>每日新词</small><b>{student.settings.dailyNew}</b></span>
                <span><small>复习上限</small><b>{student.settings.reviewLimit}</b></span>
              </div>
              <div className="student-card__footer">
                <span className="student-card__plan-note">
                  今天排队 <b>{student.summary.total}</b> 题
                </span>
                <div className="row-actions">
                  <button type="button" className="table-action" onClick={() => setEditor({ existing: student })} data-testid={`edit-student-${student.id}`}>编辑档案</button>
                  <button type="button" className="table-action table-action--danger" onClick={() => setDeleteTarget(student)} data-testid={`delete-student-${student.id}`}>删除</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="admin-empty admin-empty--large">
          <span aria-hidden="true">🪹</span>
          <strong>草地上还没有小朋友的档案</strong>
          <p>先添加一位小朋友，再一起开始今天的学习吧。</p>
          <button type="button" className="admin-btn admin-btn--primary" onClick={() => setEditor({ existing: null })}>新增第一位小朋友</button>
        </div>
      )}

      <p className="admin-hint-line">
        <span aria-hidden="true">💡</span>
        每个孩子单独保存“每日新词数”和“复习上限”，互不影响，也不会做排名。
      </p>

      {editor && (
        <StudentEditor
          existing={editor.existing}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
        />
      )}
      {avatarTarget && (
        <AvatarUploadModal
          student={avatarTarget}
          onClose={() => setAvatarTarget(null)}
          onSaved={handleSaved}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={`要移除 ${deleteTarget.name} 的小档案吗？`}
          description={
            <>
              <p>这位小朋友的学习进度和答题记录会一起清掉。</p>
              <p>词库里的知识果不会受影响，其他小朋友也不会受影响。</p>
            </>
          }
          confirmLabel="确认移除"
          danger
          busy={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void remove()}
          confirmTestId="confirm-delete-student"
        />
      )}
    </div>
  );
}
