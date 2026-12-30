import { Link } from '../lib/router';
import { Brand } from './Brand';

export function LoadingScene({ label = '小蛇正在准备知识果…' }: { label?: string }) {
  return (
    <div className="state-page">
      <Brand />
      <div className="state-card" role="status" aria-live="polite">
        <div className="loading-snake" aria-hidden="true">
          <span className="loading-snake__dot loading-snake__dot--one" />
          <span className="loading-snake__dot loading-snake__dot--two" />
          <span className="loading-snake__dot loading-snake__dot--three" />
          <span className="loading-snake__fruit">🍓</span>
        </div>
        <p>{label}</p>
      </div>
    </div>
  );
}

export function ErrorScene({
  message,
  onRetry,
  title = '小蛇不小心绊了一下',
}: {
  message: string;
  onRetry: () => void;
  title?: string;
}) {
  return (
    <div className="state-page">
      <Brand />
      <div className="state-card state-card--error" role="alert">
        <div className="state-card__emoji" aria-hidden="true">🌧️</div>
        <h1>{title}</h1>
        <p>{message}</p>
        <div className="state-card__actions">
          <button type="button" className="btn btn--primary" onClick={onRetry}>
            再试一次
          </button>
          <Link to="/" className="btn btn--soft">
            回到首页
          </Link>
        </div>
      </div>
    </div>
  );
}

export function EmptyPlanCard({
  studentName,
  onAgain,
  againBusy,
  message,
}: {
  studentName: string;
  onAgain: () => void;
  againBusy: boolean;
  message?: string;
}) {
  return (
    <div className="empty-plan">
      <div className="empty-plan__emoji" aria-hidden="true">😴🍓</div>
      <p className="eyebrow">今天的知识果都吃光啦</p>
      <h1>{studentName} 今天已经吃饱啦</h1>
      <p>
        小蛇把小窝铺得软软的，正在做梦呢。<br />
        明天，我们再来找新的知识果吧！
      </p>
      {message && <p className="empty-plan__message" role="status">{message}</p>}
      <div className="empty-plan__actions">
        <button type="button" className="btn btn--primary" onClick={onAgain} disabled={againBusy}>
          {againBusy ? '小蛇揉揉眼睛…' : '再看看今天有没有新任务'}
        </button>
        <Link to="/" className="btn btn--soft">
          回首页
        </Link>
      </div>
    </div>
  );
}

