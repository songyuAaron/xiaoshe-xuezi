import { useSyncExternalStore } from 'react';
import { getMuted, subscribeMuted, toggleMuted } from '../lib/audio';

export function SoundToggle({ compact = false }: { compact?: boolean }) {
  const muted = useSyncExternalStore(subscribeMuted, getMuted, getMuted);
  return (
    <button
      type="button"
      className={`sound-toggle ${muted ? 'is-muted' : ''} ${compact ? 'sound-toggle--compact' : ''}`}
      onClick={toggleMuted}
      aria-label={muted ? '开启音效' : '静音'}
      aria-pressed={muted}
      title={muted ? '开启音效' : '静音'}
      data-testid="sound-toggle"
    >
      <span className="sound-toggle__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22">
          <path
            d="M4 9.6h3.3L12 5.7a.7.7 0 0 1 1.2.5v11.6a.7.7 0 0 1-1.2.5l-4.7-3.9H4a1 1 0 0 1-1-1v-2.8a1 1 0 0 1 1-1Z"
            fill="currentColor"
          />
          {!muted && (
            <>
              <path d="M16 8.8c1.7 1.7 1.7 4.7 0 6.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
              <path d="M18.8 6.3c3 3 3 8.4 0 11.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
            </>
          )}
          {muted && <path d="m16 9 4.5 5.5M20.5 9 16 14.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
        </svg>
      </span>
      {!compact && <span className="sound-toggle__text">{muted ? '已静音' : '有声音'}</span>}
    </button>
  );
}

