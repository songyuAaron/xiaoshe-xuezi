import { Link } from '../lib/router';

export function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`brand-mark ${small ? 'brand-mark--small' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 48 48" role="presentation">
        <rect x="1.5" y="1.5" width="45" height="45" rx="15" fill="#bce7d2" />
        <path
          d="M10.5 31.5c2-12.5 16.7-11 16.7-5.4 0 6.2-11.6 4.6-9.2 1.2 4-4.8 17.3.3 17.1 10.1"
          fill="none"
          stroke="#62ad7d"
          strokeWidth="6.4"
          strokeLinecap="round"
        />
        <circle cx="33.2" cy="16.5" r="8.4" fill="#89d49f" />
        <circle cx="30.3" cy="15.3" r="1.6" fill="#453a34" />
        <circle cx="36.3" cy="15.3" r="1.6" fill="#453a34" />
        <circle cx="27.7" cy="19" r="1.6" fill="#ffb3af" />
        <path d="M31.8 19.8c1.2 1.3 2.6 1.3 3.9 0" fill="none" stroke="#4b5d4d" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Brand({
  compact = false,
  to = '/',
  label = '小蛇学字',
}: {
  compact?: boolean;
  to?: string;
  label?: string;
}) {
  return (
    <Link to={to} className={`brand ${compact ? 'brand--compact' : ''}`} aria-label={`${label} 首页`}>
      <BrandMark small={compact} />
      <span className="brand__words">
        <span className="brand__name">{label}</span>
        {!compact && <span className="brand__sub">每天吃几个知识果</span>}
      </span>
    </Link>
  );
}

