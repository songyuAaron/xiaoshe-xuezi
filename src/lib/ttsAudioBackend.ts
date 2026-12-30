import type {
  SpeechQueueBackend,
  SpeechRequest,
  SpeechUtteranceCallbacks,
} from './speechQueue';

export interface TtsAudioSource {
  /** blob: URL actually given to Audio/source. */
  url: string;
  /** /api/tts?... 原始请求地址（日志里用它） */
  requestUrl: string;
  bytes?: number;
  voice?: string;
  cache?: string;
  durationMs?: number;
  /** 服务端 x-tts-engine：edge-tts 或 say */
  engine?: string;
  revoke: () => void;
}

export interface TtsAudioLike {
  src?: string;
  preload?: string;
  volume?: number;
  currentTime: number;
  duration: number;
  onended: ((event?: unknown) => void) | null;
  onerror: ((event?: unknown) => void) | null;
  play: () => Promise<void>;
  pause: () => void;
}

export type TtsAudioLoader = (
  request: SpeechRequest,
  signal: AbortSignal,
) => Promise<TtsAudioSource>;

export interface AudioPlayLogEntry {
  at: number;
  key: string;
  text: string;
  lang: string;
  kind: string;
  source: string;
  state:
    | 'requesting'
    | 'loaded'
    | 'playing'
    | 'ended'
    | 'blocked'
    | 'cancelled'
    | 'tts-error'
    | 'audio-error'
    | 'fallback'
    | 'fallback-unavailable'
    | 'fallback-error';
  url?: string;
  engine?: 'server-tts' | 'speechSynthesis' | 'edge-tts' | 'say' | string;
  bytes?: number;
  voice?: string;
  cached?: boolean;
  durationMs?: number;
  duration?: number;
  currentTime?: number;
  reason?: string;
}

export interface TtsAudioBackendOptions {
  loadAudio: TtsAudioLoader;
  makeAudio: (url: string) => TtsAudioLike;
  waitForUnlock: (callback: () => void) => () => void;
  /** 返回 cleanup；没有可用 voices 时返回 null（由 factory 记 fallback-unavailable）。 */
  fallbackSpeech: (
    request: SpeechRequest,
    callbacks: SpeechUtteranceCallbacks,
  ) => (() => void) | null;
  log?: (entry: AudioPlayLogEntry) => void;
  now?: () => number;
  supported?: boolean;
}

function isBlockedError(error: unknown): boolean {
  const name = typeof error === 'object' && error && 'name' in error ? String(error.name) : '';
  const message = typeof error === 'object' && error && 'message' in error ? String(error.message) : '';
  return (
    name === 'NotAllowedError' ||
    /not allowed|user gesture|play\(\) failed|autoplay/i.test(`${message}`)
  );
}

/**
 * 统一队列的 Audio 后端：/api/tts WAV → Audio.play() →
 * onended 接下一句；autoplay 拒绝时 blocked 并等下一次手势重试；
 * 服务器 TTS 不可用时才回退 speechSynthesis（且只在 getVoices 非空时）。
 * 所有依赖可注入，单测用 fake audio/loader/unlock 验证。
 */
export function createTtsAudioBackend(options: TtsAudioBackendOptions): SpeechQueueBackend {
  const {
    loadAudio,
    makeAudio,
    waitForUnlock,
    fallbackSpeech,
    log = () => undefined,
    now = () => Date.now(),
    supported,
  } = options;

  let sequence = 0;
  let active: {
    request: SpeechRequest;
    dispose: () => void;
  } | null = null;

  function cancel(): void {
    if (active) active.dispose();
  }

  function speak(request: SpeechRequest, callbacks: SpeechUtteranceCallbacks): void {
    cancel();
    const token = ++sequence;

    let disposed = false;
    let audio: TtsAudioLike | null = null;
    let source: TtsAudioSource | null = null;
    let unlockCleanup: (() => void) | null = null;
    let fallbackCleanup: (() => void) | null = null;
    let fallbackUsed = false;
    let ended = false;
    const abort = new AbortController();

    const logEntry = (entry: Omit<AudioPlayLogEntry, 'at' | 'key' | 'text' | 'lang' | 'kind' | 'source'>) => {
      try {
        log({
          at: now(),
          key: request.key,
          text: request.text,
          lang: request.lang,
          kind: request.kind,
          source: request.source,
          ...entry,
        });
      } catch {
        /* 探针失败不影响播放 */
      }
    };

    const disposeInternal = (cancelled: boolean) => {
      if (disposed) return;
      disposed = true;
      if (cancelled) logEntry({ state: 'cancelled' });
      try {
        unlockCleanup?.();
      } catch {
        /* ignore */
      }
      unlockCleanup = null;
      try {
        fallbackCleanup?.();
      } catch {
        /* ignore */
      }
      fallbackCleanup = null;
      if (audio) {
        audio.onended = null;
        audio.onerror = null;
        try {
          audio.pause();
        } catch {
          /* ignore */
        }
      }
      if (source) {
        try {
          source.revoke();
        } catch {
          /* ignore */
        }
      }
      try {
        abort.abort();
      } catch {
        /* ignore */
      }
      if (active?.request === request) active = null;
    };

    const state = { request, dispose: () => disposeInternal(true) };
    active = state;
    const alive = () => !disposed && token <= sequence;

    const finish = () => {
      if (!alive()) return;
      disposeInternal(false);
      callbacks.onEnd();
    };

    const fail = () => {
      if (!alive()) return;
      disposeInternal(false);
      callbacks.onError(new Error('tts-unavailable'));
    };

    async function run(): Promise<void> {
      logEntry({ state: 'requesting' });
      try {
        source = await loadAudio(request, abort.signal);
      } catch (error) {
        if (!alive()) return;
        logEntry({
          state: 'tts-error',
          reason: error instanceof Error ? error.message : 'tts-fetch-failed',
        });
        return tryFallback();
      }
      if (!alive()) {
        try {
          source.revoke();
        } catch {
          /* ignore */
        }
        return;
      }
      logEntry({
        state: 'loaded',
        url: source.requestUrl,
        bytes: source.bytes,
        voice: source.voice,
        engine: source.engine,
        cached: source.cache === 'HIT',
        durationMs: source.durationMs,
      });
      try {
        audio = makeAudio(source.url);
      } catch (error) {
        logEntry({ state: 'audio-error', reason: 'audio-create-failed' });
        return tryFallback();
      }
      audio.preload = 'auto';
      audio.volume = Math.max(0.05, Math.min(1, request.volume ?? 0.86));
      audio.onended = () => {
        if (!alive() || ended) return;
        ended = true;
        logEntry({
          state: 'ended',
          engine: source?.engine ?? 'server-tts',
          url: source?.requestUrl,
          durationMs: source?.durationMs,
          duration: Number.isFinite(audio?.duration) ? audio?.duration : undefined,
          currentTime: audio?.currentTime ?? 0,
        });
        finish();
      };
      audio.onerror = () => {
        if (!alive() || ended) return;
        ended = true;
        logEntry({ state: 'audio-error', reason: 'audio-element-error' });
        tryFallback();
      };
      await attemptPlay();
    }

    function tryFallback(): void {
      if (!alive() || fallbackUsed) return;
      fallbackUsed = true;
      if (audio) {
        audio.onended = null;
        audio.onerror = null;
        try {
          audio.pause();
        } catch {
          /* ignore */
        }
      }
      logEntry({ state: 'fallback', reason: 'server-tts-unavailable' });
      try {
        const cleanup = fallbackSpeech(request, {
          onStart: () => {
            if (!alive()) return;
            logEntry({ state: 'playing', engine: 'speechSynthesis', url: source?.requestUrl });
            callbacks.onStart?.();
          },
          onEnd: () => {
            if (!alive() || ended) return;
            ended = true;
            logEntry({ state: 'ended', engine: 'speechSynthesis', url: source?.requestUrl });
            finish();
          },
          onError: () => {
            if (!alive()) return;
            logEntry({ state: 'fallback-error', engine: 'speechSynthesis' });
            fail();
          },
        });
        if (!cleanup) {
          logEntry({ state: 'fallback-unavailable' });
          fail();
          return;
        }
        fallbackCleanup = cleanup;
      } catch {
        logEntry({ state: 'fallback-error', engine: 'speechSynthesis' });
        fail();
      }
    }

    async function attemptPlay(): Promise<void> {
      if (!alive() || !audio) return;
      try {
        await audio.play();
      } catch (error) {
        if (!alive()) return;
        if (isBlockedError(error)) {
          logEntry({ state: 'blocked', reason: 'autoplay' });
          callbacks.onBlocked?.();
          try {
            unlockCleanup?.();
          } catch {
            /* ignore */
          }
          try {
            const cleanup = waitForUnlock(() => {
              if (!alive()) return;
              unlockCleanup = null;
              void attemptPlay();
            });
            unlockCleanup = typeof cleanup === 'function' ? cleanup : null;
          } catch {
            /* 重试订阅失败就按失败链走 */
            fallbackUsed = false;
            tryFallback();
          }
          return;
        }
        logEntry({ state: 'audio-error', reason: 'audio-play-failed' });
        tryFallback();
        return;
      }
      if (!alive()) return;
      logEntry({
        state: 'playing',
        engine: source?.engine ?? 'server-tts',
        url: source?.requestUrl,
        bytes: source?.bytes,
        voice: source?.voice,
        cached: source?.cache === 'HIT',
        durationMs: source?.durationMs,
        duration: Number.isFinite(audio.duration) ? audio.duration : source?.durationMs ? source.durationMs / 1000 : undefined,
        currentTime: audio.currentTime,
      });
      callbacks.onStart?.();
    }

    void run();
  }

  return {
    supported:
      supported ??
      (typeof window !== 'undefined' && typeof fetch === 'function' && typeof Audio !== 'undefined'),
    cancel,
    speak,
  };
}
