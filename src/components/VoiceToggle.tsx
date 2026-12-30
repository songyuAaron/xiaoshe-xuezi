import { useSyncExternalStore } from 'react';
import {
  getVoiceGuideEnabled,
  subscribeVoiceGuide,
  toggleVoiceGuide,
} from '../lib/voiceGuide';

export function VoiceToggle({ compact = false }: { compact?: boolean }) {
  const enabled = useSyncExternalStore(
    subscribeVoiceGuide,
    getVoiceGuideEnabled,
    getVoiceGuideEnabled,
  );
  return (
    <button
      type="button"
      className={`voice-toggle ${enabled ? '' : 'is-off'} ${compact ? 'voice-toggle--compact' : ''}`}
      onClick={toggleVoiceGuide}
      aria-label={enabled ? '关闭语音引导' : '开启语音引导'}
      aria-pressed={enabled}
      title={enabled ? '语音引导：开' : '语音引导：关'}
      data-testid="voice-toggle"
    >
      <span className="voice-toggle__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="21" height="21">
          <path
            d="M4 9.6h3.3L12 5.7a.7.7 0 0 1 1.2.5v11.6a.7.7 0 0 1-1.2.5l-4.7-3.9H4a1 1 0 0 1-1-1v-2.8a1 1 0 0 1 1-1Z"
            fill="currentColor"
          />
          {enabled ? (
            <path d="M16.2 9c1.6 1.7 1.6 4.3 0 6M18.7 6.7c3 3 3 7.6 0 10.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          ) : (
            <path d="m16 9.3 4.6 5.4M20.6 9.3 16 14.7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          )}
        </svg>
      </span>
      {!compact && <span className="voice-toggle__text">语音引导</span>}
      <span className="voice-toggle__dot" aria-hidden="true" />
    </button>
  );
}

