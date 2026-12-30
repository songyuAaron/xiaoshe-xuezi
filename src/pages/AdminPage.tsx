import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getAdminOverview } from '../api';
import { Brand } from '../components/Brand';
import { ErrorScene, LoadingScene } from '../components/PageStates';
import { SoundToggle } from '../components/SoundToggle';
import { Link, useNavigate, useSearchParams } from '../lib/router';
import type { AdminOverview } from '../types';
import { CurveTab } from '../admin/CurveTab';
import { GrowthTab } from '../admin/GrowthTab';
import { SnakeTab } from '../admin/SnakeTab';
import { PlanTab } from '../admin/PlanTab';
import { RecordsTab } from '../admin/RecordsTab';
import { StudentsTab } from '../admin/StudentsTab';
import { WordsTab } from '../admin/WordsTab';
import { playSound } from '../lib/audio';

type TabKey = 'words' | 'students' | 'plan' | 'curve' | 'records' | 'growth' | 'snake';
type Tone = 'ok' | 'error';

const TABS: {
  key: TabKey;
  label: string;
  icon: string;
  eyebrow: string;
  title: string;
  desc: string;
}[] = [
  {
    key: 'words',
    label: '词库',
    icon: '📚',
    eyebrow: '老师的小书房',
    title: '今天种下哪些知识果？',
    desc: '把想让孩子认识的字和词，轻轻地放进小蛇的草地。',
  },
  {
    key: 'students',
    label: '学生',
    icon: '🧒',
    eyebrow: '每个孩子都不一样',
    title: '小朋友的小档案',
    desc: '看看每个人的掌握度，还有今天为他们准备的小任务。',
  },
  {
    key: 'plan',
    label: '今日计划',
    icon: '🗓️',
    eyebrow: '今天学什么，心里有数',
    title: '每个孩子的今日小课表',
    desc: '到期复习、新学与补弱，按记忆节奏排得明明白白。',
  },
  {
    key: 'curve',
    label: '记忆曲线',
    icon: '🌱',
    eyebrow: '刚刚好，再想起来',
    title: '记忆曲线与到期分布',
    desc: '看看知识果什么时候回来复习，也能调整每一级的间隔。',
  },
  {
    key: 'records',
    label: '学习记录',
    icon: '🕘',
    eyebrow: '每一个小进步，都算数',
    title: '最近的答题记录',
    desc: '答对与答错的足迹，帮我们看见孩子正在慢慢长大。',
  },
  {
    key: 'growth',
    label: '成长与奖励',
    icon: '🏅',
    eyebrow: '每一次努力，都被看见',
    title: '成长与奖励',
    desc: '看看每个孩子的成长阶段、星星、贴纸和造型，也可以调整成长阈值与奖励规则。',
  },
  {
    key: 'snake',
    label: '小蛇升级',
    icon: '🍓',
    eyebrow: '草莓积分 · 升级 · 闯关',
    title: '小蛇升级与衣橱',
    desc: '调草莓等级阈值、每关奖励和题量，看每个孩子的草莓、解锁、装扮和闯关进度。',
  },
];

function AdminNav({
  active,
  onSelect,
  data,
}: {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
  data: AdminOverview;
}) {
  const badges: Partial<Record<TabKey, string>> = {
    words: String(data.stats.knowledge),
    students: String(data.stats.students),
    records: String(data.stats.recordCount),
    growth: String(data.rewardLog?.length ?? 0),
  };
  return (
    <aside className="admin-sidebar">
      <div className="admin-sidebar__brand">
        <Brand />
        <span className="admin-sidebar__tag">
          <span aria-hidden="true">✏️</span> 老师的小书房
        </span>
      </div>
      <nav className="admin-nav" aria-label="后台导航">
        <p className="admin-nav__label">小书房导航</p>
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`admin-nav__item ${active === tab.key ? 'is-active' : ''}`}
            onClick={() => onSelect(tab.key)}
            aria-current={active === tab.key ? 'page' : undefined}
            data-testid={`admin-tab-${tab.key}`}
          >
            <span className="admin-nav__icon" aria-hidden="true">{tab.icon}</span>
            <span className="admin-nav__text">{tab.label}</span>
            {badges[tab.key] && <span className="admin-nav__badge">{badges[tab.key]}</span>}
            <span className="admin-nav__arrow" aria-hidden="true">›</span>
          </button>
        ))}
      </nav>
      <div className="admin-sidebar__foot">
        <div className="admin-sidebar__sprout" aria-hidden="true">
          <span>🌱</span>
          <span>🌿</span>
          <span>🌸</span>
        </div>
        <p>
          这里是小蛇学字的 v1 本地演示版。<br />
          改动会立刻自动保存，不会丢。
        </p>
        <span className="admin-sidebar__local">● 本地数据 · 无需登录</span>
      </div>
    </aside>
  );
}

function formatStorageTime(value: string | null | undefined) {
  if (!value) return '还没备份';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '时间未知';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminPage() {
  const search = useSearchParams();
  const navigate = useNavigate();
  const rawTab = search.get('tab');
  const activeTab: TabKey = TABS.some((tab) => tab.key === rawTab) ? (rawTab as TabKey) : 'words';
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; tone: Tone } | null>(null);
  const toastCounter = useRef(0);

  const notify = useCallback((message: string, tone: Tone = 'ok') => {
    toastCounter.current += 1;
    setToast({ id: toastCounter.current, message, tone });
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await getAdminOverview();
      setData(next);
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : '后台数据加载失败了');
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await getAdminOverview();
      setData(next);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : '刷新数据时打了个小盹。', 'error');
      throw reason;
    }
  }, [notify]);

  useEffect(() => {
    document.title = '老师的小书房 · 小蛇学字';
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const selectTab = (tab: TabKey) => {
    if (tab === activeTab) return;
    playSound('click');
    navigate(`/admin?tab=${tab}`, { replace: true });
  };

  if (loadError && !data) return <ErrorScene title="小书房的门暂时没打开" message={loadError} onRetry={() => void load()} />;
  if (!data) return <LoadingScene label="老师的小书房正在开门…" />;

  const meta = TABS.find((tab) => tab.key === activeTab) ?? TABS[0];
  let tabContent: ReactNode;
  if (activeTab === 'words') {
    tabContent = <WordsTab data={data} onChanged={refresh} notify={notify} />;
  } else if (activeTab === 'students') {
    tabContent = <StudentsTab data={data} onChanged={refresh} notify={notify} />;
  } else if (activeTab === 'plan') {
    tabContent = <PlanTab data={data} onChanged={refresh} notify={notify} />;
  } else if (activeTab === 'curve') {
    tabContent = <CurveTab data={data} onChanged={refresh} notify={notify} />;
  } else if (activeTab === 'records') {
    tabContent = <RecordsTab data={data} onChanged={refresh} notify={notify} />;
  } else if (activeTab === 'snake') {
    tabContent = <SnakeTab data={data} onChanged={refresh} notify={notify} />;
  } else {
    tabContent = <GrowthTab data={data} onChanged={refresh} notify={notify} />;
  }

  return (
    <div className="admin-app">
      <AdminNav active={activeTab} onSelect={selectTab} data={data} />
      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar__title">
            <p className="admin-eyebrow">{meta.eyebrow}</p>
            <h1>{meta.title}</h1>
            <p>{meta.desc}</p>
          </div>
          <div className="admin-topbar__actions">
            <Link to="/" className="admin-topbar__site">
              <span aria-hidden="true">↗</span> 打开儿童端
            </Link>
            <SoundToggle compact />
          </div>
        </header>

        <div className="admin-data-strip" aria-label="数据概况">
          <span className="admin-data-strip__item">
            <i className="admin-data-strip__icon admin-data-strip__icon--mint" aria-hidden="true">🍏</i>
            <span><small>知识果</small><b>{data.stats.knowledge}</b></span>
          </span>
          <span className="admin-data-strip__item">
            <i className="admin-data-strip__icon admin-data-strip__icon--peach" aria-hidden="true">⏰</i>
            <span><small>现在到期</small><b>{data.stats.dueNow}</b></span>
          </span>
          <span className="admin-data-strip__item">
            <i className="admin-data-strip__icon admin-data-strip__icon--blue" aria-hidden="true">🧒</i>
            <span><small>小朋友</small><b>{data.stats.students}</b></span>
          </span>
          <span className="admin-data-strip__item">
            <i className="admin-data-strip__icon admin-data-strip__icon--yellow" aria-hidden="true">📝</i>
            <span><small>答题记录</small><b>{data.stats.recordCount}</b></span>
          </span>
          <span className="admin-data-strip__note">
            <span className="admin-data-strip__pulse" aria-hidden="true" /> 已自动保存
          </span>
        </div>

        <main className="admin-content">{tabContent}</main>
        <footer className="admin-footer">
          <span>小蛇学字 · 老师的小书房</span>
          <span data-testid="admin-storage-info">
            数据保存在本机 {data.storage?.dataFileLabel ?? 'server/data/db.json'} · 最后保存{' '}
            {formatStorageTime(data.storage?.lastSavedAt)} · 自动备份 {data.storage?.backupCount ?? 0} 份（最近{' '}
            {formatStorageTime(data.storage?.lastBackupAt)}）
          </span>
        </footer>
      </div>

      {toast && (
        <div
          key={toast.id}
          className={`admin-toast admin-toast--${toast.tone}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          data-testid="admin-toast"
        >
          <span aria-hidden="true">{toast.tone === 'ok' ? '🌿' : '🌧️'}</span>
          {toast.message}
        </div>
      )}
    </div>
  );
}
