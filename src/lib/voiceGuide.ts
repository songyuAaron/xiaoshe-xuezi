import { getMuted } from './audio';
import {
  cancelGuideSpeech,
  enqueueGuideSpeech,
  isSpeechSupported,
  isWordSpeechActive,
} from './speech';
import {
  createGuideController,
  type GuideLogEntry,
} from './guideController';
import { appendVoiceLog } from './voiceLog';

function appendLog(entry: GuideLogEntry): void {
  appendVoiceLog({ ...entry, lang: 'zh-CN' });
}

function makeBackend() {
  return {
    supported: isSpeechSupported(),
    speak(text: string, options: { lang: string; rate: number; pitch: number }): void {
      // 和手动读词、听音摘果共用同一队列：cancel→延迟→speak；引导的低优先级不会抢占读词。
      enqueueGuideSpeech(text, options);
    },
    cancel(): void {
      try {
        cancelGuideSpeech();
      } catch {
        /* 不支持或被拒绝时安静跳过 */
      }
    },
  };
}

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

export const guideController = createGuideController({
  backend: makeBackend(),
  storage: typeof window !== 'undefined'
    ? {
        getItem: (key) => {
          try {
            return window.localStorage.getItem(key);
          } catch {
            return null;
          }
        },
        setItem: (key, value) => {
          try {
            window.localStorage.setItem(key, value);
          } catch {
            /* 隐私模式忽略 */
          }
        },
      }
    : null,
  isMuted: getMuted,
  isWordSpeaking: isWordSpeechActive,
  log: appendLog,
  onChange: notify,
});

if (typeof window !== 'undefined') {
  const holder = window as typeof window & {
    __XIAOSHE_VOICE__?: { snapshot: () => unknown };
  };
  holder.__XIAOSHE_VOICE__ = {
    snapshot: () => ({
      enabled: guideController.getEnabled(),
      unlocked: guideController.isUnlocked(),
      current: guideController.getCurrent(),
      muted: getMuted(),
      logCount: Array.isArray((window as typeof window & { __VOICE_LOG__?: unknown[] }).__VOICE_LOG__)
        ? (window as typeof window & { __VOICE_LOG__?: unknown[] }).__VOICE_LOG__!.length
        : 0,
    }),
  };
}

export function subscribeVoiceGuide(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getVoiceGuideEnabled(): boolean {
  return guideController.getEnabled();
}

export function setVoiceGuideEnabled(next: boolean): void {
  guideController.setEnabled(next);
}

export function toggleVoiceGuide(): void {
  setVoiceGuideEnabled(!guideController.getEnabled());
}

export function announceGuide(key: string, text: string) {
  return guideController.announce(key, text);
}

export function replayGuide() {
  return guideController.replay();
}

export function unlockVoiceGuide(): void {
  guideController.unlock();
  try {
    window.speechSynthesis?.resume?.();
  } catch {
    /* ignore */
  }
}

export function stopGuideSpeech(): void {
  guideController.stop();
}

/** 必须在 App 根部安装一次：第一次 pointerdown / keydown 时解锁语音。 */
export function installVoiceGuideUnlock(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const unlock = () => unlockVoiceGuide();
  window.addEventListener('pointerdown', unlock, { capture: true, once: true });
  window.addEventListener('keydown', unlock, { capture: true, once: true });
  window.addEventListener('click', unlock, { capture: true, once: true });
  return () => {
    window.removeEventListener('pointerdown', unlock, { capture: true });
    window.removeEventListener('keydown', unlock, { capture: true });
    window.removeEventListener('click', unlock, { capture: true });
  };
}
