export interface GuideVoiceBackend {
  supported: boolean;
  speak: (text: string, options: { lang: string; rate: number; pitch: number }) => void;
  cancel: () => void;
}

export interface GuideStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface GuideLogEntry {
  at: number;
  key: string;
  text: string;
  action: 'speak' | 'skip' | 'cancel' | 'unlock';
  reason?: string;
}

export type GuideAttemptResult =
  | 'speak'
  | 'disabled'
  | 'muted'
  | 'unsupported'
  | 'locked'
  | 'word-priority'
  | 'same-step'
  | 'empty';

interface GuideControllerOptions {
  backend: GuideVoiceBackend;
  storage?: GuideStorage | null;
  isMuted?: () => boolean;
  isWordSpeaking?: () => boolean;
  now?: () => number;
  log?: (entry: GuideLogEntry) => void;
  onChange?: () => void;
  storageKey?: string;
}

const DEFAULT_STORAGE_KEY = 'xiaoshe.xuezi.voiceGuide.v1';

/**
 * 纯逻辑的语音引导控制器：不直接依赖浏览器，方便在 Node 单测里用 spy 验证。
 * 规则：默认开、可独立开关并持久化；首次手势解锁；一步一键只自动播一次；
 * 静音 / 关闭 / 不支持 / 还没解锁 / 正在读词时都不抢着说话。
 */
export function createGuideController(options: GuideControllerOptions) {
  const {
    backend,
    storage = null,
    isMuted = () => false,
    isWordSpeaking = () => false,
    now = () => Date.now(),
    log = () => undefined,
    onChange = () => undefined,
    storageKey = DEFAULT_STORAGE_KEY,
  } = options;

  let enabled = true;
  try {
    enabled = storage?.getItem(storageKey) !== '0';
  } catch {
    enabled = true;
  }
  let unlocked = false;
  let current: { key: string; text: string } | null = null;
  let lastSpokenKey: string | null = null;

  const emit = (entry: Omit<GuideLogEntry, 'at'>) => {
    try {
      log({ ...entry, at: now() });
    } catch {
      /* 日志只是探针，不能影响引导 */
    }
  };

  const attempt = (
    key: string,
    text: string,
    { force = false, reason = 'announce' }: { force?: boolean; reason?: string } = {},
  ): GuideAttemptResult => {
    if (!text) return 'empty';
    current = { key, text };
    if (!enabled) {
      emit({ key, text, action: 'skip', reason: 'disabled' });
      onChange();
      return 'disabled';
    }
    if (isMuted()) {
      emit({ key, text, action: 'skip', reason: 'muted' });
      onChange();
      return 'muted';
    }
    if (!backend.supported) {
      emit({ key, text, action: 'skip', reason: 'unsupported' });
      onChange();
      return 'unsupported';
    }
    if (!unlocked) {
      emit({ key, text, action: 'skip', reason: 'locked' });
      onChange();
      return 'locked';
    }
    if (!force && isWordSpeaking()) {
      emit({ key, text, action: 'skip', reason: 'word-priority' });
      onChange();
      return 'word-priority';
    }
    if (!force && lastSpokenKey === key) {
      emit({ key, text, action: 'skip', reason: 'same-step' });
      onChange();
      return 'same-step';
    }
    try {
      backend.cancel();
      backend.speak(text, { lang: 'zh-CN', rate: 0.96, pitch: 1.1 });
      lastSpokenKey = key;
      emit({ key, text, action: 'speak', reason });
      onChange();
      return 'speak';
    } catch {
      emit({ key, text, action: 'skip', reason: 'speech-error' });
      onChange();
      return 'unsupported';
    }
  };

  return {
    getEnabled: () => enabled,
    getCurrent: () => (current ? { ...current } : null),
    isUnlocked: () => unlocked,

    onChange,

    setEnabled(next: boolean): void {
      if (enabled === next) return;
      enabled = next;
      try {
        storage?.setItem(storageKey, next ? '1' : '0');
      } catch {
        /* 隐私模式不写也可以 */
      }
      if (!next) {
        try {
          backend.cancel();
        } catch {
          /* ignore */
        }
        const target = current;
        if (target) emit({ ...target, action: 'cancel', reason: 'guide-disabled' });
      }
      onChange();
    },

    unlock(): void {
      if (unlocked) return;
      unlocked = true;
      emit({
        key: current?.key ?? 'unlock',
        text: current?.text ?? '',
        action: 'unlock',
        reason: 'first-user-gesture',
      });
      if (current) attempt(current.key, current.text, { force: true, reason: 'unlock' });
      else onChange();
    },

    announce(key: string, text: string): GuideAttemptResult {
      return attempt(key, text);
    },

    replay(): GuideAttemptResult {
      if (!current) return 'empty';
      return attempt(current.key, current.text, { force: true, reason: 'replay' });
    },

    /** 导航/换场景时，停掉上一条，但保留当前文字供显示。 */
    stop(): void {
      if (!current) return;
      try {
        backend.cancel();
      } catch {
        /* ignore */
      }
      lastSpokenKey = null;
      emit({ ...current, action: 'cancel', reason: 'step-change' });
      onChange();
    },

    _resetForTests(): void {
      unlocked = false;
      current = null;
      lastSpokenKey = null;
    },
  };
}

export type GuideController = ReturnType<typeof createGuideController>;

