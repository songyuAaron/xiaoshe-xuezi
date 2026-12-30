import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { getOverview } from '../api';
import { SubPageHeader } from '../components/SubPageHeader';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { Link, useSearchParams } from '../lib/router';
import { playSound } from '../lib/audio';
import { AvatarFace } from '../components/StudentAvatar';
import { buildStickerAlbum } from '../../shared/growth';
import type { KnowledgeType, Overview } from '../types';

export function CollectionPage() {
  const search = useSearchParams();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | KnowledgeType>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const load = useCallback(async () => {
    setError(null);
    try {
      setOverview(await getOverview());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '贴纸册暂时打不开。');
    }
  }, []);

  useEffect(() => {
    document.title = '知识果贴纸册 · 小蛇学字';
    void load();
  }, [load]);

  const requested = search.get('student');
  const student =
    overview?.students.find((entry) => entry.id === requested) ?? overview?.students[0] ?? null;
  const album = useMemo(
    () =>
      overview && student
        ? buildStickerAlbum(overview.knowledge, student.rewards.stickers)
        : null,
    [overview, student],
  );

  useEffect(() => {
    setTypeFilter('all');
    setCategoryFilter('all');
  }, [student?.id]);

  if (error) return <ErrorScene message={error} onRetry={() => void load()} title="贴纸册暂时打不开" />;
  if (!overview || !album) return <LoadingScene label="小蛇正在翻开它的贴纸册…" />;
  if (!student) {
    return <ErrorScene message="还没有小朋友的档案。" onRetry={() => void load()} title="贴纸册还空着" />;
  }

  const filtered = album.items.filter(
    (item) =>
      (typeFilter === 'all' || item.type === typeFilter) &&
      (categoryFilter === 'all' || item.category === categoryFilter),
  );
  const selectedTypeCount = (type: KnowledgeType) => album.byType[type] ?? { owned: 0, total: 0 };

  return (
    <div className="sub-page collection-page">
      <SubPageHeader
        title="知识果贴纸册"
        subtitle="每认识一个新朋友，就点亮一张只属于你的小贴纸"
        studentName={student.name}
        studentAvatar={student.avatar}
        studentAvatarImage={student.avatarImage}
        studentColor={student.color}
        stars={student.rewards.stars}
        strawberries={student.rewards.strawberries}
      />
      <main className="collection-main">
        <div className="album-student-switcher" aria-label="切换小朋友">
          {overview.students.map((entry) => (
            <Link
              key={entry.id}
              to={`/collection?student=${encodeURIComponent(entry.id)}`}
              className={`album-student-pill ${entry.id === student.id ? 'is-active' : ''}`}
              onClick={() => playSound('pop')}
            >
              <span className="album-student-pill__avatar" style={{ background: entry.color }} aria-hidden="true">
                <AvatarFace student={entry} />
              </span>
              {entry.name}
              <small>{entry.rewards.stickers.length} 张</small>
            </Link>
          ))}
        </div>

        <section className="album-hero" data-testid="album-summary" aria-label="图鉴完成度">
          <div className="album-hero__copy">
            <p className="eyebrow">我的知识果收藏</p>
            <h2>
              已经点亮 <b>{album.owned}</b> <i>/ {album.total}</i> 张
            </h2>
            <p>
              不用和别人比，每一张都是 {student.name} 自己认识的朋友。
              {album.percent < 100 ? ' 还有新的小知识果在草地上等你。' : ' 整个贴纸册都亮起来啦！'}
            </p>
            <div className="album-hero__bars">
              {(['hanzi', 'english'] as KnowledgeType[]).map((type) => {
                const counts = selectedTypeCount(type);
                const percent = counts.total ? Math.round((counts.owned / counts.total) * 100) : 0;
                return (
                  <div className="album-type-bar" key={type} data-testid={`album-type-bar-${type}`}>
                    <div>
                      <span>{type === 'hanzi' ? '汉字贴纸' : '英文贴纸'}</span>
                      <b>{counts.owned} / {counts.total}</b>
                    </div>
                    <div className="album-type-bar__track" aria-hidden="true">
                      <i style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="album-ring" style={{ '--album-percent': `${album.percent * 3.6}deg` } as CSSProperties} aria-hidden="true">
            <div>
              <strong>{album.percent}<small>%</small></strong>
              <span>完成度</span>
            </div>
          </div>
          <span className="album-hero__tape" aria-hidden="true" />
          <span className="album-hero__star album-hero__star--one" aria-hidden="true">✦</span>
          <span className="album-hero__star album-hero__star--two" aria-hidden="true">✧</span>
        </section>

        <div className="album-filters">
          <div className="segmented segmented--album" role="group" aria-label="按类型筛选贴纸">
            <button type="button" className={typeFilter === 'all' ? 'is-active' : ''} onClick={() => setTypeFilter('all')} data-testid="album-type-all">
              全部 <small>{album.owned}/{album.total}</small>
            </button>
            <button type="button" className={typeFilter === 'hanzi' ? 'is-active' : ''} onClick={() => setTypeFilter('hanzi')} data-testid="album-type-hanzi">
              汉字 <small>{selectedTypeCount('hanzi').owned}/{selectedTypeCount('hanzi').total}</small>
            </button>
            <button type="button" className={typeFilter === 'english' ? 'is-active' : ''} onClick={() => setTypeFilter('english')} data-testid="album-type-english">
              英文 <small>{selectedTypeCount('english').owned}/{selectedTypeCount('english').total}</small>
            </button>
          </div>
          <div className="album-category-pills" role="group" aria-label="按分类筛选贴纸">
            <button
              type="button"
              className={categoryFilter === 'all' ? 'is-active' : ''}
              onClick={() => setCategoryFilter('all')}
              data-testid="album-category-all"
            >
              全部分类
            </button>
            {album.byCategory.map((entry) => (
              <button
                key={entry.category}
                type="button"
                className={categoryFilter === entry.category ? 'is-active' : ''}
                onClick={() => setCategoryFilter(entry.category)}
              >
                {entry.category} <small>{entry.owned}/{entry.total}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="album-list-head">
          <span>正在看 <b>{filtered.length}</b> 张 · 已点亮 <b>{filtered.filter((item) => item.owned).length}</b> 张</span>
          <Link to={`/dressup?student=${encodeURIComponent(student.id)}`} className="album-to-dressup">
            🎀 去给小蛇换装扮
          </Link>
        </div>

        {filtered.length > 0 ? (
          <section className="album-grid" data-testid="sticker-album" aria-label="知识果贴纸">
            {filtered.map((item) => (
              <article
                key={item.id}
                className={`album-sticker album-sticker--${item.type} ${item.owned ? 'is-owned' : 'is-locked'}`}
                data-testid={`sticker-${item.id}`}
                data-owned={item.owned ? 'true' : 'false'}
                data-type={item.type}
                data-category={item.category}
              >
                <span className="album-sticker__tape" aria-hidden="true" />
                <span className="album-sticker__emoji" aria-hidden="true">
                  {item.owned ? item.emoji : '？'}
                </span>
                <div className="album-sticker__label">
                  <strong>{item.owned ? item.word : '还没遇见的小知识果'}</strong>
                  <small>{item.owned ? item.meaning : '去草地上找一个新朋友吧'}</small>
                </div>
                <div className="album-sticker__tags">
                  <span className={`type-tag type-tag--${item.type}`}>{item.type === 'hanzi' ? '汉字' : '英文'}</span>
                  <span>{item.category}</span>
                  {item.owned && <b>✓ 已点亮</b>}
                </div>
                {item.owned && <span className="album-sticker__shine" aria-hidden="true">✦</span>}
              </article>
            ))}
          </section>
        ) : (
          <div className="album-empty">
            <span aria-hidden="true">🍃</span>
            <strong>这里还没有符合条件的贴纸</strong>
            <p>换一种类型或分类，看看其他知识果吧。</p>
            <button type="button" className="btn btn--soft" onClick={() => { setTypeFilter('all'); setCategoryFilter('all'); }}>
              看全部贴纸
            </button>
          </div>
        )}

        <div className="album-footer">
          <span>💡 新学会的知识果，会在下一次打开贴纸册时自动出现。</span>
          <Link to="/" className="album-back-link">← 回首页</Link>
        </div>
      </main>
    </div>
  );
}
