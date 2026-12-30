import { useEffect, useRef } from 'react';
import { announceGuide, replayGuide, stopGuideSpeech } from '../lib/voiceGuide';
import { speak } from '../lib/speech';
import type { SpeechKind } from '../lib/speechQueue';

export interface GuideReplayTarget {
  text: string;
  lang: 'zh-CN' | 'en-US';
  kind: SpeechKind;
  key: string;
  rate?: number;
  pitch?: number;
  volume?: number;
}

/**
 * 自动读题/流程引导的可见文字 + 小喇叭重听。
 * 步骤改变自动播一次；若正读核心单词，稍后再补，不抢读词的 TTS。
 */
export function GuideBanner({
  guideKey,
  text,
  delayMs = 0,
  className = '',
  replay = null,
}: {
  guideKey: string;
  text: string;
  delayMs?: number;
  className?: string;
  /**
   * 当前页面真正该复读的单词/题目文字。
   * 有目标时才显示「再听一次」；没有当前内容（首页、游戏草地、结算等）就不显示。
   */
  replay?: GuideReplayTarget | null;
}) {
  const retryRef = useRef<number | null>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const clearTimers = () => {
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
      if (retryRef.current !== null) window.clearTimeout(retryRef.current);
      timeoutRef.current = null;
      retryRef.current = null;
    };
    const run = (attempt: number) => {
      if (!active) return;
      const outcome = announceGuide(guideKey, text);
      if (outcome === 'word-priority' && attempt < 5) {
        retryRef.current = window.setTimeout(() => run(attempt + 1), 750);
      }
    };
    clearTimers();
    timeoutRef.current = window.setTimeout(() => run(0), Math.max(0, delayMs));
    return () => {
      active = false;
      clearTimers();
      stopGuideSpeech();
    };
  }, [guideKey, text, delayMs]);

  return (
    <div
      className={`guide-banner ${className}`}
      role="note"
      data-testid="guide-banner"
      data-guide-key={guideKey}
    >
      <span className="guide-banner__icon" aria-hidden="true">🐍</span>
      <p className="guide-banner__text" data-testid="guide-text">{text}</p>
      {replay && (
        <button
          type="button"
          className="guide-banner__replay"
          onClick={() => {
            speak(replay.text, replay.lang, {
              key: replay.key,
              kind: replay.kind,
              source: 'manual',
              rate: replay.rate,
              pitch: replay.pitch,
              volume: replay.volume,
            });
          }}
          aria-label="再听一次当前内容"
          data-testid="guide-replay"
        >
          <span aria-hidden="true">🔊</span> 再听一次
        </button>
      )}
      <button
        type="button"
        className="guide-banner__replay guide-banner__hint"
        onClick={() => replayGuide()}
        aria-label="听提示：重播引导语"
        data-testid="guide-hint"
      >
        听提示
      </button>
    </div>
  );
}
