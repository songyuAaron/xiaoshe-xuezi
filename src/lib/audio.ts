/**
 * 小蛇学字 · 全部音效由 WebAudio 即时合成，不加载外部音频。
 * AudioContext 必须在用户手势里创建/恢复；每个入口都静默 catch，绝不能因浏览器策略阻断游戏。
 */

export type SoundName = 'click' | 'correct' | 'wrong' | 'full' | 'home' | 'pop' | 'grow';

const STORAGE_KEY = 'xiaoshe.xuezi.muted.v1';

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let muted = typeof window !== 'undefined' ? readMuted() : false;
let audioContext: AudioContext | null = null;
const listeners = new Set<() => void>();
let lastSoundAt = -100000;

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/** 导出纯判断，便于单测验证节流与“静音时绝不发声”。 */
export function soundGateOpen(lastAt: number, now: number, minGapMs = 28): boolean {
  return now - lastAt >= minGapMs;
}

export function getMuted(): boolean {
  return muted;
}

export function subscribeMuted(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setMuted(next: boolean): void {
  muted = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
  } catch {
    /* 隐私模式下不写本地存储也没关系 */
  }
  if (next) {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* ignore */
    }
  }
  for (const listener of listeners) listener();
}

export function toggleMuted(): void {
  setMuted(!muted);
  if (!getMuted()) playSound('click');
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioContext) return audioContext;
  const Ctor =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioContext = new Ctor();
    return audioContext;
  } catch {
    return null;
  }
}

type Tone = {
  frequency: number;
  at: number;
  duration: number;
  gain: number;
  wave?: OscillatorType;
};

function appendAudioLog(entry: { name: SoundName; result: 'play' | 'skip'; reason?: string; at: number }): void {
  if (typeof window === 'undefined') return;
  const holder = window as typeof window & { __AUDIO_LOG__?: typeof entry[] };
  if (!Array.isArray(holder.__AUDIO_LOG__)) holder.__AUDIO_LOG__ = [];
  holder.__AUDIO_LOG__.push(entry);
  if (holder.__AUDIO_LOG__.length > 400) holder.__AUDIO_LOG__.splice(0, 60);
}

const SOUNDS: Record<SoundName, Tone[]> = {
  click: [{ frequency: 660, at: 0, duration: 0.075, gain: 0.035, wave: 'sine' }],
  pop: [{ frequency: 880, at: 0, duration: 0.07, gain: 0.03, wave: 'sine' }],
  correct: [
    { frequency: 523.25, at: 0, duration: 0.15, gain: 0.055, wave: 'sine' },
    { frequency: 659.25, at: 0.1, duration: 0.15, gain: 0.055, wave: 'sine' },
    { frequency: 783.99, at: 0.2, duration: 0.34, gain: 0.05, wave: 'sine' },
  ],
  wrong: [
    { frequency: 392, at: 0, duration: 0.15, gain: 0.035, wave: 'sine' },
    { frequency: 329.63, at: 0.14, duration: 0.24, gain: 0.03, wave: 'sine' },
  ],
  full: [
    { frequency: 392, at: 0, duration: 0.16, gain: 0.05, wave: 'sine' },
    { frequency: 523.25, at: 0.13, duration: 0.16, gain: 0.055, wave: 'sine' },
    { frequency: 659.25, at: 0.26, duration: 0.16, gain: 0.055, wave: 'sine' },
    { frequency: 783.99, at: 0.39, duration: 0.45, gain: 0.055, wave: 'sine' },
  ],
  home: [
    { frequency: 783.99, at: 0, duration: 0.16, gain: 0.04, wave: 'sine' },
    { frequency: 659.25, at: 0.17, duration: 0.16, gain: 0.04, wave: 'sine' },
    { frequency: 523.25, at: 0.34, duration: 0.16, gain: 0.04, wave: 'sine' },
    { frequency: 392, at: 0.51, duration: 0.42, gain: 0.04, wave: 'sine' },
  ],
  grow: [
    { frequency: 392, at: 0, duration: 0.15, gain: 0.045, wave: 'sine' },
    { frequency: 523.25, at: 0.11, duration: 0.15, gain: 0.05, wave: 'sine' },
    { frequency: 659.25, at: 0.22, duration: 0.15, gain: 0.05, wave: 'sine' },
    { frequency: 783.99, at: 0.33, duration: 0.18, gain: 0.055, wave: 'sine' },
    { frequency: 1046.5, at: 0.5, duration: 0.5, gain: 0.055, wave: 'sine' },
  ],
};

export function playSound(name: SoundName): void {
  const time = nowMs();
  if (muted) {
    appendAudioLog({ name, result: 'skip', reason: 'muted', at: time });
    return;
  }
  if (!soundGateOpen(lastSoundAt, time)) {
    appendAudioLog({ name, result: 'skip', reason: 'throttled', at: time });
    return;
  }
  const context = ensureContext();
  if (!context) {
    appendAudioLog({ name, result: 'skip', reason: 'unsupported', at: time });
    return;
  }
  lastSoundAt = time;
  appendAudioLog({ name, result: 'play', at: time });
  try {
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }
    const start = context.currentTime + 0.012;
    for (const tone of SOUNDS[name]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = tone.wave ?? 'sine';
      oscillator.frequency.setValueAtTime(tone.frequency, start + tone.at);
      gain.gain.setValueAtTime(0.0001, start + tone.at);
      gain.gain.exponentialRampToValueAtTime(tone.gain, start + tone.at + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.at + tone.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start + tone.at);
      oscillator.stop(start + tone.at + tone.duration + 0.03);
    }
  } catch {
    /* 音效只是锦上添花，任何浏览器限制都不能打断学习 */
  }
}

/**
 * 儿童端任何可点控件都有轻柔短音；后台保持安静。
 * 用 document 冒泡（晚于 React 处理器的显式音效）避免和“答对/开始”等已有音效叠加；
 * 80ms 的 UI 点击门限也会自动节流快速连点。
 */
export function installUiClickSounds(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.admin-app, [data-no-ui-sound]')) return;
    const control = target.closest('button, a[href], [role="button"], summary');
    if (!control) return;
    if (control instanceof HTMLButtonElement && control.disabled) return;
    if (control.getAttribute('aria-disabled') === 'true') return;
    if (muted) return;
    const time = nowMs();
    if (!soundGateOpen(lastSoundAt, time, 80)) return;
    playSound('click');
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}
