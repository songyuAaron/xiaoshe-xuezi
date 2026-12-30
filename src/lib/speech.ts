import { getMuted, subscribeMuted } from './audio';
import type { KnowledgeType } from '../types';
import { appendVoiceLog } from './voiceLog';
import {
  createSpeechQueue,
  type SpeechKind,
  type SpeechRequest,
  type SpeechUtteranceCallbacks,
} from './speechQueue';
import {
  createTtsAudioBackend,
  type AudioPlayLogEntry,
  type TtsAudioLike,
  type TtsAudioSource,
} from './ttsAudioBackend';

export interface SpeakOptions {
  /** 探针和调试用的按钮 key，不含答案。 */
  key?: string;
  kind?: SpeechKind;
  source?: 'manual' | 'auto';
  priority?: number;
  rate?: number;
  pitch?: number;
  volume?: number;
}

export const SPEECH_PRIORITY = { guide: 1, auto: 2, manual: 3 } as const;

export function isWordSpeechActive(): boolean {
  return speechQueue.hasContentSpeaking();
}

export function speechLang(type: KnowledgeType): 'zh-CN' | 'en-US' {
  return type === 'hanzi' ? 'zh-CN' : 'en-US';
}

/**
 * 主路径是服务器 /api/tts 的 WAV（不依赖浏览器 speechSynthesis）；
 * 只有 Audio/fetch 都不可用时才认为整体不支持。回退 speechSynthesis 在队列里处理。
 */
export function isSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const canPlayAudio = typeof window.fetch === 'function' && typeof window.Audio !== 'undefined';
  const canSpeakFallback =
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
  return canPlayAudio || canSpeakFallback;
}

// ---------------------------------------------------------------------------
// 首次用户手势 / blocked 后的下一次手势 → 通知 Audio 后端重试
// ---------------------------------------------------------------------------

let speechAudioUnlocked = false;
const speechGestureWaiters = new Set<() => void>();

export function isSpeechAudioUnlocked(): boolean {
  return speechAudioUnlocked;
}

function notifySpeechGesture(): void {
  speechAudioUnlocked = true;
  const waiters = [...speechGestureWaiters];
  speechGestureWaiters.clear();
  for (const callback of waiters) {
    try {
      callback();
    } catch {
      /* ignore */
    }
  }
}

export function waitForNextSpeechGesture(callback: () => void): () => void {
  speechGestureWaiters.add(callback);
  return () => speechGestureWaiters.delete(callback);
}

/** App 根部安装一次：pointerdown / keydown / click 都是用户手势，可解锁 Audio.play 并重试 blocked 的自动读词。 */
export function installSpeechAudioGestureUnlock(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => notifySpeechGesture();
  window.addEventListener('pointerdown', handler, { capture: true });
  window.addEventListener('keydown', handler, { capture: true });
  window.addEventListener('click', handler, { capture: true });
  return () => {
    window.removeEventListener('pointerdown', handler, { capture: true });
    window.removeEventListener('keydown', handler, { capture: true });
    window.removeEventListener('click', handler, { capture: true });
  };
}

export function appendAudioPlayLog(entry: AudioPlayLogEntry): void {
  if (typeof window === 'undefined') return;
  const holder = window as typeof window & { __AUDIO_PLAY_LOG__?: AudioPlayLogEntry[] };
  if (!Array.isArray(holder.__AUDIO_PLAY_LOG__)) holder.__AUDIO_PLAY_LOG__ = [];
  holder.__AUDIO_PLAY_LOG__.push(entry);
  if (holder.__AUDIO_PLAY_LOG__.length > 500) holder.__AUDIO_PLAY_LOG__.splice(0, 80);
}

// ---------------------------------------------------------------------------
// speechSynthesis 仅作为 /api/tts 失败时的回退（有 voices 才用）
// ---------------------------------------------------------------------------

let cachedVoices: SpeechSynthesisVoice[] = [];

function refreshVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined') return cachedVoices;
  try {
    const loaded = window.speechSynthesis?.getVoices?.() ?? [];
    if (loaded.length > 0) cachedVoices = loaded;
  } catch {
    /* 音色列表读取失败时仍用 utterance.lang 兜底 */
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  try {
    window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
  } catch {
    /* ignore */
  }
}

function pickVoice(lang: string): SpeechSynthesisVoice | null {
  const voices = refreshVoices();
  const normalized = lang.replace('_', '-').toLowerCase();
  const same = voices.filter(
    (voice) => (voice.lang ?? '').replace('_', '-').toLowerCase() === normalized,
  );
  const loose = same.length
    ? same
    : voices.filter((voice) => (voice.lang ?? '').toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  if (loose.length === 0) return null;
  const preferred = loose.find((voice) =>
    lang.startsWith('zh')
      ? /ting|xiaoxiao|xiaoyi|huihui|yaoyao|meijia|xiaoxuan|female/i.test(voice.name ?? '')
      : /samantha|aria|jenny|female|natural/i.test(voice.name ?? ''),
  );
  return preferred ?? loose[0] ?? null;
}

function speechSynthesisFallback(
  request: SpeechRequest,
  callbacks: SpeechUtteranceCallbacks,
): (() => void) | null {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof window.SpeechSynthesisUtterance === 'undefined'
  ) {
    return null;
  }
  try {
    const synth = window.speechSynthesis;
    const voices = refreshVoices();
    if (voices.length === 0) return null;
    const utterance = new window.SpeechSynthesisUtterance(request.text);
    utterance.lang = request.lang;
    utterance.rate = Math.max(0.6, Math.min(1.2, request.rate));
    utterance.pitch = request.pitch;
    utterance.volume = request.volume;
    const voice = pickVoice(request.lang);
    if (voice) utterance.voice = voice;
    let cancelled = false;
    let timer: number | null = null;
    utterance.onstart = () => {
      if (!cancelled) callbacks.onStart?.();
    };
    utterance.onend = () => {
      if (!cancelled) callbacks.onEnd();
    };
    utterance.onerror = () => {
      if (!cancelled) callbacks.onError();
    };
    try {
      synth.cancel();
    } catch {
      /* ignore */
    }
    timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        synth.resume?.();
        synth.speak(utterance);
      } catch {
        callbacks.onError();
      }
    }, 120);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      try {
        synth.cancel();
      } catch {
        /* ignore */
      }
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 服务器 TTS：/api/tts?text=&lang=&rate=&kind= → audio blob → Audio
// ---------------------------------------------------------------------------

async function loadTtsAudio(request: SpeechRequest, signal: AbortSignal): Promise<TtsAudioSource> {
  const params = new URLSearchParams({
    text: request.text,
    lang: request.lang,
    rate: request.rate.toFixed(2),
    kind: request.kind,
  });
  const requestUrl = `/api/tts?${params.toString()}`;
  const response = await fetch(requestUrl, { signal, headers: { accept: 'audio/mpeg, audio/wav' } });
  if (!response.ok) {
    let message = `tts-http-${response.status}`;
    try {
      const data = await response.json();
      if (data && typeof data.error === 'string') message = data.error;
    } catch {
      /* 非 JSON 错误响应 */
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const encodedVoice = response.headers.get('x-tts-voice') ?? '';
  let voice = encodedVoice;
  if (encodedVoice) {
    try {
      voice = decodeURIComponent(encodedVoice);
    } catch {
      /* 保留原值 */
    }
  }
  const durationMs = Number(response.headers.get('x-tts-duration-ms') ?? 0) || undefined;
  const engine = response.headers.get('x-tts-engine') ?? undefined;
  return {
    url,
    requestUrl,
    bytes: blob.size,
    voice: voice || undefined,
    cache: response.headers.get('x-tts-cache') ?? undefined,
    durationMs,
    engine,
    revoke: () => URL.revokeObjectURL(url),
  };
}

const audioBackend = createTtsAudioBackend({
  supported: isSpeechSupported(),
  loadAudio: loadTtsAudio,
  makeAudio: (url) => new window.Audio(url) as unknown as TtsAudioLike,
  waitForUnlock: waitForNextSpeechGesture,
  fallbackSpeech: speechSynthesisFallback,
  log: appendAudioPlayLog,
});

/** 所有朗读（词/例句/听音摘果/引导）共用这一个队列，主路径播放服务器 WAV。 */
export const speechQueue = createSpeechQueue({
  backend: audioBackend,
  cancelDelayMs: 140,
  startTimeoutMs: 20000,
  log: appendVoiceLog,
});

// 总静音：立刻清掉队列并停止当前 Audio；引导开关的 cancelKind 不会碰手动词/例句。
subscribeMuted(() => {
  if (getMuted()) speechQueue.cancelAll('muted');
});

/**
 * 朗读一段文字。
 * @param options.source manual=用户点击（3） auto=进入卡片自动读（2） guide 走 voiceGuide（1）
 */
export function speak(
  text: string,
  lang: 'zh-CN' | 'en-US',
  options: SpeakOptions = {},
): 'scheduled' | 'queued' | 'preempted' | 'skipped' {
  const kind = options.kind ?? 'word';
  const source = options.source ?? 'manual';
  const key = options.key ?? `${source}:${kind}`;
  const priority = options.priority ?? SPEECH_PRIORITY[source];
  const base = {
    key,
    text,
    lang,
    kind,
    source,
    priority,
    rate: options.rate ?? 0.78,
    pitch: options.pitch ?? 1.0,
    volume: options.volume ?? 0.86,
  };
  if (!text || !lang) {
    appendVoiceLog({ at: Date.now(), ...base, action: 'skip', reason: 'empty' });
    return 'skipped';
  }
  if (getMuted()) {
    appendVoiceLog({ at: Date.now(), ...base, action: 'skip', reason: 'muted' });
    return 'skipped';
  }
  if (!isSpeechSupported()) {
    appendVoiceLog({ at: Date.now(), ...base, action: 'skip', reason: 'unsupported' });
    return 'skipped';
  }
  return speechQueue.enqueue(base);
}

/** 引导句入口（引导层只负责开关和文案）；和词/例句/听音摘果共用同一个 Audio 队列。 */
export function enqueueGuideSpeech(
  text: string,
  options: { lang: string; rate: number; pitch: number },
): void {
  if (typeof window === 'undefined') return;
  speechQueue.enqueue({
    key: `guide:${Date.now()}`,
    text,
    lang: options.lang,
    kind: 'guide',
    source: 'guide',
    priority: SPEECH_PRIORITY.guide,
    rate: options.rate,
    pitch: options.pitch,
    volume: 0.82,
  });
}

export function cancelGuideSpeech(): void {
  speechQueue.cancelKind('guide', 'guide-stop');
}

export function stopSpeaking(): void {
  speechQueue.cancelAll('stop-speaking');
}

type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  start: () => void;
  abort: () => void;
  stop: () => void;
};

export interface SpeechRecognitionConstructor {
  new (): RecognitionLike;
}

export function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const holder = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return holder.SpeechRecognition ?? holder.webkitSpeechRecognition ?? null;
}

export type RecognitionLikeInstance = RecognitionLike;

export function normalizeSpoken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,!?;:'"“”‘’。，！？、；：]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 宽松匹配：中文听到目标字即可；英文听到完整目标单词即可。 */
export function transcriptMatches(transcript: string, target: string, type: KnowledgeType): boolean {
  const text = normalizeSpoken(transcript);
  const goal = normalizeSpoken(target);
  if (!text || !goal) return false;
  if (type === 'hanzi') return text.replace(/\s/g, '').includes(goal.replace(/\s/g, ''));
  return text.split(' ').includes(goal);
}
