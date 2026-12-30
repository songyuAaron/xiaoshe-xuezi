import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { resetStudentAvatar, uploadStudentAvatar } from '../api';
import type { AdminStudent } from '../types';
import { StudentAvatar } from '../components/StudentAvatar';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const AVATAR_SIZE = 256;

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode'));
    image.src = url;
  });
}

async function prepareAvatar(file: File): Promise<{ dataUrl: string; original: string }> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('只能上传 JPG、PNG 或 WebP 图片哦（暂不支持 GIF 和视频）。');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('这张原图超过 5MB 啦，请选一张小一点的图片。');
  }
  if (file.size === 0) throw new Error('这张图片是空的，请换一张试试。');
  const objectUrl = URL.createObjectURL(file);
  try {
    let image: HTMLImageElement;
    try {
      image = await loadImageFromUrl(objectUrl);
    } catch {
      throw new Error('这张图片没有读懂，可能已经损坏了。请换一张 JPG / PNG / WebP 图片。');
    }
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) throw new Error('这张图片没有读懂，请换一张试试。');
    const side = Math.min(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('这台设备暂时不能裁剪图片，请换一个浏览器试试。');
    context.fillStyle = '#fffaf0';
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      Math.floor((width - side) / 2),
      Math.floor((height - side) / 2),
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
    let dataUrl: string;
    try {
      dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    } catch {
      throw new Error('这台设备暂时不能保存图片，请换一张试试。');
    }
    if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
      throw new Error('这张图片没有保存成功，请换一张试试。');
    }
    return { dataUrl, original: `${width}×${height}` };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AvatarUploadModal({
  student,
  onClose,
  onSaved,
}: {
  student: AdminStudent;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [previewInfo, setPreviewInfo] = useState('');
  const [status, setStatus] = useState<'idle' | 'reading' | 'preview' | 'saving'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const busy = status === 'reading' || status === 'saving';
  const previewStudent = {
    name: student.name,
    avatar: student.avatar,
    avatarImage: preview ?? student.avatarImage,
    color: student.color,
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fileRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, []);

  const handleFile = async (file: File | undefined | null) => {
    if (!file || busy) return;
    setError(null);
    setStatus('reading');
    try {
      const prepared = await prepareAvatar(file);
      setPreview(prepared.dataUrl);
      setPreviewInfo(prepared.original);
      setStatus('preview');
    } catch (reason) {
      setPreview(null);
      setPreviewInfo('');
      setStatus('idle');
      setError(reason instanceof Error ? reason.message : '这张图片没有读懂，请换一张试试。');
    }
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void handleFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    void handleFile(event.dataTransfer.files?.[0]);
  };

  const save = async () => {
    if (!preview || busy) return;
    setStatus('saving');
    setError(null);
    try {
      await uploadStudentAvatar(student.id, preview);
      await onSaved(`${student.name} 的新头像已经保存，照片只保存在本机`);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '头像没有保存成功，请再试一次。');
      setStatus('preview');
    }
  };

  const reset = async () => {
    if (busy || !student.avatarImage) return;
    setStatus('saving');
    setError(null);
    try {
      await resetStudentAvatar(student.id);
      await onSaved(`${student.name} 已经恢复成 emoji 头像`);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '恢复默认没有成功，请再试一次。');
      setStatus(preview ? 'preview' : 'idle');
    }
  };

  return (
    <div className="admin-modal-backdrop">
      <section
        className="admin-modal avatar-upload-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-upload-title"
        data-testid="avatar-upload-modal"
      >
        <header className="admin-modal__head">
          <div>
            <p className="admin-eyebrow">小朋友的头像</p>
            <h2 id="avatar-upload-title">{student.name} 的本地照片</h2>
          </div>
          <button type="button" className="admin-icon-btn" onClick={onClose} aria-label="关闭" disabled={busy}>✕</button>
        </header>

        <div className="avatar-upload-shell">
          <div className="avatar-upload-preview">
            <div className="avatar-upload-preview__circle" data-testid="avatar-cropped-preview">
              <StudentAvatar student={previewStudent} className="avatar-upload-preview__avatar" alt={`${student.name}的头像预览`} />
            </div>
            <p>
              {preview
                ? `预览已裁好 · 原图 ${previewInfo} → 256×256 方形头像`
                : student.avatarImage
                  ? '现在使用的是本地上传的照片'
                  : '现在使用的是默认 emoji 头像'}
            </p>
          </div>

          <div
            className={`avatar-dropzone ${dragging ? 'is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            data-testid="avatar-dropzone"
          >
            <span className="avatar-dropzone__icon" aria-hidden="true">📷</span>
            <strong>{student.avatarImage ? '换一张新照片' : '给小朋友选一张照片'}</strong>
            <p>点下面的按钮选本地图片，也可以把图片拖到这里。</p>
            <input
              ref={fileRef}
              id="avatar-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={onPick}
              className="avatar-file-input"
              data-testid="avatar-file-input"
              tabIndex={-1}
              disabled={busy}
            />
            <label htmlFor="avatar-file-input" className={`admin-btn admin-btn--primary avatar-pick-button ${busy ? 'is-disabled' : ''}`}>
              {status === 'reading' ? '正在裁剪图片…' : student.avatarImage ? '更换头像' : '上传照片'}
            </label>
            <small>支持 JPG / PNG / WebP · 原图不超过 5MB · 自动居中裁成正方形并缩到 256×256</small>
          </div>

          <p className="avatar-privacy-note">
            <span aria-hidden="true">🔒</span> 照片只保存在本机，不会上传到任何第三方，也不会发给其他人。
          </p>

          {error && (
            <p className="form-error avatar-upload-error" role="alert" data-testid="avatar-error">
              {error}
            </p>
          )}

          <div className="avatar-upload-actions">
            <button
              type="button"
              className="admin-btn admin-btn--ghost"
              onClick={() => void reset()}
              disabled={!student.avatarImage || busy}
              data-testid="avatar-reset"
            >
              恢复默认 emoji 头像
            </button>
            <span className="avatar-upload-actions__spacer" />
            <button type="button" className="admin-btn admin-btn--ghost" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={() => void save()}
              disabled={!preview || busy}
              data-testid="avatar-save"
            >
              {status === 'saving' ? '正在保存…' : '确认保存头像'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

