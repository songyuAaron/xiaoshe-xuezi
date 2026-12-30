import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { addKnowledge, deleteKnowledge, lookupPronunciation, updateKnowledge } from '../api';
import type { AdminOverview, Knowledge, KnowledgeType } from '../types';
import { DIFFICULTY_LABEL, TYPE_LABEL } from '../types';
import { ConfirmDialog } from './shared';

interface WordFormState {
  type: KnowledgeType;
  word: string;
  phonetic: string;
  meaning: string;
  example: string;
  emoji: string;
  category: string;
  difficulty: number;
}

const EMOJI_SUGGESTIONS: Record<KnowledgeType, string[]> = {
  hanzi: ['🌈', '🌸', '🐻', '⭐', '🌱', '🎈', '☀️', '🌙', '🍎', '🐳', '🏠', '🎵'],
  english: ['🍐', '🍉', '🐾', '🚗', '🏠', '🎵', '🌈', '🐻', '🦋', '🍦', '⚽', '🎨'],
};

function emptyForm(type: KnowledgeType = 'hanzi'): WordFormState {
  return {
    type,
    word: '',
    phonetic: '',
    meaning: '',
    example: '',
    emoji: type === 'hanzi' ? '🌈' : '🍐',
    category: type === 'hanzi' ? '自然' : '食物',
    difficulty: 1,
  };
}

function WordEditor({
  existing,
  onClose,
  onSaved,
  existingCategories,
}: {
  existing: Knowledge | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
  existingCategories: string[];
}) {
  const [form, setForm] = useState<WordFormState>(() =>
    existing
      ? {
          type: existing.type,
          word: existing.word,
          phonetic: existing.phonetic,
          meaning: existing.meaning,
          example: existing.example,
          emoji: existing.emoji,
          category: existing.category,
          difficulty: existing.difficulty,
        }
      : emptyForm(),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lookupState, setLookupState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [lookupMessage, setLookupMessage] = useState('');
  const [lookupNonce, setLookupNonce] = useState(0);
  const [exampleTranslation, setExampleTranslation] = useState('');
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const lookupSeqRef = useRef(0);
  const phoneticManualRef = useRef(false);
  const meaningManualRef = useRef(false);
  const exampleManualRef = useRef(false);
  const initialWordRef = useRef(existing?.word.trim() ?? '');
  const initialTypeRef = useRef(existing?.type ?? 'hanzi');

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, []);

  // 输入停顿 520ms 后统一识别拼音/音标、中文释义和例句。改词/切类型/重新识别都会重算；
  // 每个字段单独记「老师手改过」，手填值不被自动结果或重新识别覆盖。清空后恢复可自动填。
  useEffect(() => {
    const word = form.word.trim();
    const changed =
      !existing || word !== initialWordRef.current || form.type !== initialTypeRef.current;
    const missing = !form.phonetic.trim() || !form.meaning.trim() || !form.example.trim();
    if (!word) {
      setLookupState('idle');
      setLookupMessage('');
      return;
    }
    if (!changed && !missing && lookupNonce === 0) return;
    const token = ++lookupSeqRef.current;
    const typeAtRequest = form.type;
    setLookupState('loading');
    setLookupMessage('识别中…');
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await lookupPronunciation(typeAtRequest, word);
          if (token !== lookupSeqRef.current) return;
          if (!result.ok) {
            setLookupState('error');
            setLookupMessage(result.error || '没有识别到读音、释义和例句，可以手动补一下。');
            return;
          }
          setForm((current) =>
            current.word.trim() === word && current.type === typeAtRequest
              ? {
                  ...current,
                  phonetic: phoneticManualRef.current ? current.phonetic : (result.phonetic || current.phonetic),
                  meaning: meaningManualRef.current ? current.meaning : (result.meaning || current.meaning),
                  example: exampleManualRef.current ? current.example : (result.example || current.example),
                }
              : current,
          );
          if (!exampleManualRef.current) setExampleTranslation(result.exampleTranslation ?? '');
          const complete = Boolean(result.meaning && result.example);
          setLookupState('ready');
          setLookupMessage(
            complete
              ? '已自动识别拼音、中文释义和例句，可以手动修改。'
              : '拼音已识别；中文释义或例句暂时没有查到，可以手动补一下。',
          );
        } catch (reason) {
          if (token !== lookupSeqRef.current) return;
          setLookupState('error');
          setLookupMessage(
            reason instanceof Error
              ? reason.message
              : '读音、释义和例句没有识别成功，可以手动补一下。',
          );
        }
      })();
    }, 520);
    return () => {
      window.clearTimeout(timer);
      lookupSeqRef.current += 1;
    };
  }, [existing, form.type, form.word, lookupNonce]);

  const update = <K extends keyof WordFormState>(key: K, value: WordFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const updateWord = (value: string) => {
    phoneticManualRef.current = false;
    meaningManualRef.current = false;
    exampleManualRef.current = false;
    setExampleTranslation('');
    lookupSeqRef.current += 1;
    setLookupState('idle');
    setLookupMessage('');
    setForm((current) => ({ ...current, word: value, phonetic: '', meaning: '', example: '' }));
    setError(null);
  };

  const relookup = () => {
    if (!form.word.trim() || lookupState === 'loading') return;
    setError(null);
    setLookupNonce((value) => value + 1);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const required: [keyof WordFormState, string][] = [
      ['word', form.type === 'hanzi' ? '汉字' : '单词'],
      ['phonetic', form.type === 'hanzi' ? '拼音' : '音标'],
      ['meaning', '中文释义'],
      ['example', '例句'],
      ['emoji', 'emoji'],
      ['category', '分类'],
    ];
    const missing = required.find(([key]) => !String(form[key]).trim());
    if (missing) {
      setError(`还有“${missing[1]}”没有填哦。`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await updateKnowledge(existing.id, form);
        await onSaved(`“${form.word.trim()}”已经改好啦`);
      } else {
        await addKnowledge(form);
        await onSaved(`“${form.word.trim()}”已经放进词库啦`);
      }
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '没有保存成功，请再试一次。');
      setBusy(false);
    }
  };

  return (
    <div className="admin-modal-backdrop">
      <section className="admin-modal admin-word-modal" role="dialog" aria-modal="true" aria-labelledby="word-editor-title">
        <header className="admin-modal__head">
          <div>
            <p className="admin-eyebrow">{existing ? '编辑知识果' : '种下一颗新知识果'}</p>
            <h2 id="word-editor-title">{existing ? `编辑「${existing.word}」` : '新增知识果'}</h2>
          </div>
          <button type="button" className="admin-icon-btn" onClick={onClose} aria-label="关闭" disabled={busy}>
            ✕
          </button>
        </header>
        <form onSubmit={(event) => void submit(event)} className="word-form" id="word-form" data-testid="word-form">
          <div className="form-row form-row--type">
            <span className="form-label">类型</span>
            <div className="segmented segmented--type">
              {(['hanzi', 'english'] as KnowledgeType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  className={form.type === type ? 'is-active' : ''}
                  onClick={() => {
                    if (form.type === type) return;
                    phoneticManualRef.current = false;
                    meaningManualRef.current = false;
                    exampleManualRef.current = false;
                    setExampleTranslation('');
                    lookupSeqRef.current += 1;
                    setLookupState('idle');
                    setLookupMessage('');
                    setForm((current) => ({ ...current, type, phonetic: '', meaning: '', example: '' }));
                    setError(null);
                    if (!existing) {
                      if (type === 'english' && form.emoji === '🌈') update('emoji', '🍐');
                      if (type === 'hanzi' && form.emoji === '🍐') update('emoji', '🌈');
                    }
                  }}
                  aria-pressed={form.type === type}
                  data-testid={`word-type-${type}`}
                >
                  {type === 'hanzi' ? '🀄 汉字' : '🔤 英文'}
                </button>
              ))}
            </div>
          </div>
          <div className="form-row form-row--emoji">
            <label className="form-label" htmlFor="word-emoji">小配图</label>
            <div className="emoji-field">
              <input
                ref={firstFieldRef}
                id="word-emoji"
                className="emoji-input"
                value={form.emoji}
                onChange={(event) => update('emoji', event.target.value)}
                maxLength={16}
                data-testid="word-emoji"
                aria-label="emoji 配图"
              />
              <div className="emoji-choices" aria-label="常用 emoji">
                {EMOJI_SUGGESTIONS[form.type].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className={form.emoji === emoji ? 'is-active' : ''}
                    onClick={() => update('emoji', emoji)}
                    aria-label={`选择 ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="form-grid">
            <label className="form-field form-field--wide">
              <span className="form-label">{form.type === 'hanzi' ? '汉字' : '英文单词'}</span>
              <input
                className="admin-input"
                value={form.word}
                onChange={(event) => updateWord(event.target.value)}
                placeholder={form.type === 'hanzi' ? '比如：彩虹' : '比如：pear'}
                maxLength={30}
                data-testid="word-input"
              />
            </label>
            <label className="form-field">
              <span className="form-label">{form.type === 'hanzi' ? '拼音' : '音标'}</span>
              <input
                className="admin-input"
                value={form.phonetic}
                onChange={(event) => {
                  phoneticManualRef.current = event.target.value.trim().length > 0;
                  update('phonetic', event.target.value);
                }}
                placeholder={
                  lookupState === 'loading'
                    ? '识别中…'
                    : form.type === 'hanzi'
                      ? '比如：cǎi hóng'
                      : '比如：/per/'
                }
                maxLength={60}
                data-testid="word-phonetic"
                aria-describedby="word-phonetic-status"
              />
              <small
                id="word-phonetic-status"
                className={`phonetic-status phonetic-status--${lookupState}`}
                data-testid="phonetic-status"
                data-state={lookupState}
                role="status"
                aria-live="polite"
              >
                {lookupState === 'loading' ? '识别中…' : lookupMessage}
              </small>
            </label>
            <label className="form-field">
              <span className="form-label">分类</span>
              <input
                className="admin-input"
                list="word-category-options"
                value={form.category}
                onChange={(event) => update('category', event.target.value)}
                placeholder="比如：自然"
                maxLength={20}
                data-testid="word-category"
              />
            </label>
            <label className="form-field form-field--full">
              <span className="form-label">中文释义</span>
              <input
                className="admin-input"
                value={form.meaning}
                onChange={(event) => {
                  meaningManualRef.current = event.target.value.trim().length > 0;
                  update('meaning', event.target.value);
                }}
                placeholder={lookupState === 'loading' ? '识别中…' : '小朋友能听懂的一句解释'}
                maxLength={120}
                data-testid="word-meaning"
              />
            </label>
            <label className="form-field form-field--full">
              <span className="form-label">例句</span>
              <textarea
                className="admin-input admin-textarea"
                value={form.example}
                onChange={(event) => {
                  exampleManualRef.current = event.target.value.trim().length > 0;
                  setExampleTranslation('');
                  update('example', event.target.value);
                }}
                placeholder={lookupState === 'loading' ? '识别中…' : '用生活里的画面，说一句短短的例句'}
                maxLength={240}
                rows={2}
                data-testid="word-example"
              />
            </label>
            <div className="form-field form-field--full lookup-helper">
              <button
                type="button"
                className="admin-btn admin-btn--ghost lookup-again"
                onClick={relookup}
                disabled={!form.word.trim() || lookupState === 'loading'}
                data-testid="lookup-again"
              >
                重新识别
              </button>
              <small className="lookup-helper__hint">会补全空着的项；老师手填过的字段不会被覆盖。</small>
              {exampleTranslation && (
                <small className="lookup-helper__translation" data-testid="example-translation">
                  例句中文：{exampleTranslation}
                </small>
              )}
            </div>
            <div className="form-field form-field--full">
              <span className="form-label">难度</span>
              <div className="segmented segmented--difficulty">
                {[1, 2, 3].map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={form.difficulty === level ? 'is-active' : ''}
                    onClick={() => update('difficulty', level)}
                    aria-pressed={form.difficulty === level}
                    data-testid={`difficulty-${level}`}
                  >
                    {'★'.repeat(level)}
                    <span>{DIFFICULTY_LABEL[level]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <datalist id="word-category-options">
            {existingCategories.map((category) => (
              <option value={category} key={category} />
            ))}
          </datalist>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <footer className="admin-modal-actions">
            <button type="button" className="admin-btn admin-btn--ghost" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button type="submit" className="admin-btn admin-btn--primary" disabled={busy} data-testid="save-word">
              {busy ? '正在放进词库…' : existing ? '保存修改' : '种下这颗知识果'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

export function WordsTab({
  data,
  onChanged,
  notify,
}: {
  data: AdminOverview;
  onChanged: () => Promise<void>;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | KnowledgeType>('all');
  const [category, setCategory] = useState('all');
  const [editor, setEditor] = useState<{ existing: Knowledge | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Knowledge | null>(null);
  const [deleting, setDeleting] = useState(false);

  const categories = useMemo(
    () => Array.from(new Set(data.knowledge.map((item) => item.category))).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [data.knowledge],
  );

  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return [...data.knowledge]
      .filter((item) => typeFilter === 'all' || item.type === typeFilter)
      .filter((item) => category === 'all' || item.category === category)
      .filter((item) => {
        if (!keyword) return true;
        return [item.word, item.phonetic, item.meaning, item.category, item.example]
          .join(' ')
          .toLowerCase()
          .includes(keyword);
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [category, data.knowledge, query, typeFilter]);

  const handleSaved = async (message: string) => {
    await onChanged();
    notify(message);
    setQuery('');
    setTypeFilter('all');
    setCategory('all');
  };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteKnowledge(deleteTarget.id);
      await onChanged();
      notify(`“${deleteTarget.word}”已经从词库里收起来啦`);
      setDeleteTarget(null);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : '删除没有成功，请再试一次。', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const clearFilters = () => {
    setQuery('');
    setTypeFilter('all');
    setCategory('all');
  };

  return (
    <div className="admin-tab-panel">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">知识果小仓库</p>
          <h2>词库</h2>
          <p className="admin-section-desc">
            汉字和英文单词都在这里。新增、改名或换配图，会立即影响下一次排课。
          </p>
        </div>
        <button type="button" className="admin-btn admin-btn--primary" onClick={() => setEditor({ existing: null })} data-testid="add-word">
          <span aria-hidden="true">＋</span> 新增知识果
        </button>
      </div>

      <div className="admin-mini-stats" aria-label="词库概况">
        <span><b>{data.stats.knowledge}</b> 个知识果</span>
        <i />
        <span><b>{data.stats.hanzi}</b> 个汉字</span>
        <i />
        <span><b>{data.stats.english}</b> 个英文词</span>
        <i />
        <span>其中 <b>{data.knowledge.filter((item) => item.difficulty === 1).length}</b> 个入门</span>
      </div>

      <div className="words-toolbar">
        <label className="admin-search">
          <span aria-hidden="true">🔍</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜词语、拼音、释义或分类…"
            aria-label="搜索词库"
            data-testid="word-search"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="清空搜索">✕</button>
          )}
        </label>
        <div className="segmented" role="group" aria-label="按类型筛选">
          <button type="button" className={typeFilter === 'all' ? 'is-active' : ''} onClick={() => setTypeFilter('all')}>全部</button>
          <button type="button" className={typeFilter === 'hanzi' ? 'is-active' : ''} onClick={() => setTypeFilter('hanzi')}>汉字</button>
          <button type="button" className={typeFilter === 'english' ? 'is-active' : ''} onClick={() => setTypeFilter('english')}>英文</button>
        </div>
        <label className="admin-select-field">
          <span className="sr-only">按分类筛选</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="按分类筛选">
            <option value="all">全部分类</option>
            {categories.map((item) => (
              <option value={item} key={item}>{item}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="admin-table-card">
        {rows.length > 0 ? (
          <div className="admin-table-scroll">
            <table className="data-table words-table">
              <thead>
                <tr>
                  <th>知识果</th>
                  <th>读音</th>
                  <th>中文释义 / 例句</th>
                  <th>分类</th>
                  <th>难度</th>
                  <th><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id} data-testid={`word-row-${item.id}`}>
                    <td>
                      <div className="word-cell">
                        <span className={`word-cell__emoji word-cell__emoji--${item.type}`} aria-hidden="true">{item.emoji}</span>
                        <span>
                          <strong>{item.word}</strong>
                          <small className={`type-tag type-tag--${item.type}`}>{TYPE_LABEL[item.type]}</small>
                        </span>
                      </div>
                    </td>
                    <td><span className="phonetic-cell">{item.phonetic}</span></td>
                    <td>
                      <div className="meaning-cell">
                        <span>{item.meaning}</span>
                        <small>{item.example}</small>
                      </div>
                    </td>
                    <td><span className="category-chip">{item.category}</span></td>
                    <td>
                      <span className={`difficulty-badge difficulty-badge--${item.difficulty}`}>
                        {'★'.repeat(item.difficulty)}<em>{DIFFICULTY_LABEL[item.difficulty]}</em>
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="table-action" onClick={() => setEditor({ existing: item })} aria-label={`编辑 ${item.word}`} data-testid={`edit-word-${item.id}`}>
                          编辑
                        </button>
                        <button type="button" className="table-action table-action--danger" onClick={() => setDeleteTarget(item)} aria-label={`删除 ${item.word}`} data-testid={`delete-word-${item.id}`}>
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty">
            <span aria-hidden="true">🍃</span>
            <strong>没有找到符合条件的知识果</strong>
            <p>换一个关键词，或者把筛选清空再看看。</p>
            <button type="button" className="admin-btn admin-btn--soft" onClick={clearFilters}>清空筛选</button>
          </div>
        )}
        <footer className="admin-table-foot">
          <span>显示 <b>{rows.length}</b> / {data.knowledge.length} 个知识果</span>
          <span>排序：最新添加的在前</span>
        </footer>
      </div>

      {editor && (
        <WordEditor
          existing={editor.existing}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
          existingCategories={categories}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={`要和「${deleteTarget.word}」说再见吗？`}
          description={
            <>
              <p>删除后，它会从词库和排课里消失。</p>
              <p>已经学过它的孩子，这条进度也会一起清掉；旧的答题记录会保留文字快照。</p>
            </>
          }
          confirmLabel="确认删除"
          danger
          busy={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void remove()}
          confirmTestId="confirm-delete-word"
        />
      )}
    </div>
  );
}
