/**
 * 所有 speechSynthesis 朗读都走这一个队列：
 * - 每次真正说话前先取消上一条，等一个短时间再 speak（规避 Chrome cancel→speak 丢句）；
 * - 手动点读（priority 3）可以抢占引导（1），自动读词（2）也可以抢占引导；
 * - 同级/低级请求排队，不丢句；高优请求到来时丢弃过期低优请求；
 * - utterance 的 onend / onerror 驱动下一条；浏览器不回调 onend 时有兜底时长。
 * 纯逻辑模块，不直接访问 DOM，可在 Node 里用假时钟和 spy 单测。
 */

export type SpeechKind = 'guide' | 'word' | 'example' | 'listen' | 'other';
export type SpeechSource = 'manual' | 'auto' | 'guide';

export interface SpeechRequestInput {
  key: string;
  text: string;
  lang: string;
  kind: SpeechKind;
  source: SpeechSource;
  priority: number;
  rate?: number;
  pitch?: number;
  volume?: number;
}

export interface SpeechRequest extends SpeechRequestInput {
  order: number;
  rate: number;
  pitch: number;
  volume: number;
}

export interface SpeechUtteranceCallbacks {
  /** 后端告知“真正开始发声了”（Audio play resolve / speechSynthesis onstart）。 */
  onStart?: () => void;
  /** Audio autoplay 被拒：不算失败，队列保留当前项等下一次手势重试。 */
  onBlocked?: () => void;
  onEnd: () => void;
  onError: (error?: unknown) => void;
}

export interface SpeechQueueBackend {
  supported: boolean;
  cancel: () => void;
  speak: (request: SpeechRequest, callbacks: SpeechUtteranceCallbacks) => void;
}

export interface SpeechQueueTimerApi {
  setTimeout: (callback: () => void, delayMs: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export interface SpeechQueueLogEntry {
  at: number;
  key: string;
  text: string;
  lang: string;
  action: 'speak' | 'skip' | 'cancel';
  reason?: string;
  kind: SpeechKind;
  source: SpeechSource;
  priority: number;
}

interface SpeechQueueOptions {
  backend: SpeechQueueBackend;
  scheduler?: SpeechQueueTimerApi;
  cancelDelayMs?: number;
  startTimeoutMs?: number;
  now?: () => number;
  log?: (entry: SpeechQueueLogEntry) => void;
}

export type SpeechQueueOutcome = 'scheduled' | 'queued' | 'preempted' | 'skipped';

const defaultScheduler: SpeechQueueTimerApi = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createSpeechQueue(options: SpeechQueueOptions) {
  const {
    backend,
    scheduler = defaultScheduler,
    cancelDelayMs = 140,
    startTimeoutMs = 20000,
    now = () => Date.now(),
    log = () => undefined,
  } = options;

  let current: SpeechRequest | null = null;
  let pending: SpeechRequest[] = [];
  let timer: unknown = null;
  let timerKind: 'cancel-delay' | 'fallback' | 'start-timeout' | 'blocked' | null = null;
  let generation = 0;
  let order = 0;

  const emit = (
    request: SpeechRequest,
    action: SpeechQueueLogEntry['action'],
    reason?: string,
  ) => {
    try {
      log({
        at: now(),
        key: request.key,
        text: request.text,
        lang: request.lang,
        action,
        reason,
        kind: request.kind,
        source: request.source,
        priority: request.priority,
      });
    } catch {
      /* 探针失败不影响朗读 */
    }
  };

  const clearTimer = () => {
    if (timer !== null) {
      try {
        scheduler.clearTimeout(timer);
      } catch {
        /* ignore */
      }
    }
    timer = null;
    timerKind = null;
  };

  const pick = (): SpeechRequest | null => {
    if (pending.length === 0) return null;
    pending.sort((a, b) => b.priority - a.priority || a.order - b.order);
    return pending.shift() ?? null;
  };

  const finish = (token: number, reason?: string) => {
    if (!current || token !== generation) return;
    clearTimer();
    current = null;
    pump();
  };

  const pump = () => {
    if (current || timer !== null) return;
    const next = pick();
    if (!next) return;
    current = next;
    const token = ++generation;
    // 统一顺序：先 cancel，等 cancelDelayMs 再 speak，避免 Chrome 丢弃紧跟 cancel 的句子。
    try {
      backend.cancel();
    } catch {
      /* ignore */
    }
    timerKind = 'cancel-delay';
    timer = scheduler.setTimeout(() => {
      timer = null;
      timerKind = null;
      if (!current || token !== generation) return;
      emit(current, 'speak', current.source === 'manual' ? 'manual' : current.source);
      const request = current;
      let started = false;
      let blocked = false;
      const armFallback = () => {
        clearTimer();
        timerKind = 'fallback';
        timer = scheduler.setTimeout(() => {
          timer = null;
          timerKind = null;
          finish(token, 'fallback');
        }, Math.min(15000, Math.max(2500, 1500 + request.text.length * 90)));
      };
      const onStart = () => {
        if (!current || token !== generation || started) return;
        started = true;
        blocked = false;
        armFallback();
      };
      const onBlocked = () => {
        if (!current || token !== generation) return;
        blocked = true;
        clearTimer();
        timerKind = 'blocked';
      };
      try {
        backend.speak(request, {
          onStart,
          onBlocked,
          onEnd: () => finish(token, 'end'),
          onError: () => {
            emit(current as SpeechRequest, 'skip', 'speech-error');
            finish(token, 'error');
          },
        });
      } catch {
        emit(current, 'skip', 'speech-error');
        current = null;
        pump();
        return;
      }
      // 如果浏览器同步回调了 onerror/onend，current 已经换人，不要再装旧请求的兜底定时器。
      if (!current || token !== generation) return;
      if (started || blocked) return;
      // 服务器生成 WAV 需要时间：等待 onStart；后端一直不回应时用 startTimeout 释放队列。
      timerKind = 'start-timeout';
      timer = scheduler.setTimeout(() => {
        timer = null;
        timerKind = null;
        if (!current || token !== generation) return;
        emit(request, 'skip', 'start-timeout');
        try {
          backend.cancel();
        } catch {
          /* ignore */
        }
        finish(token, 'start-timeout');
      }, startTimeoutMs);
    }, cancelDelayMs);
  };

  const enqueue = (input: SpeechRequestInput): SpeechQueueOutcome => {
    if (!backend.supported) {
      const skipped: SpeechRequest = {
        ...input,
        order: 0,
        rate: input.rate ?? 0.78,
        pitch: input.pitch ?? 1.0,
        volume: input.volume ?? 0.86,
      };
      emit(skipped, 'skip', 'unsupported');
      return 'skipped';
    }
    const request: SpeechRequest = {
      ...input,
      rate: input.rate ?? 0.78,
      pitch: input.pitch ?? 1.0,
      volume: input.volume ?? 0.86,
      order: ++order,
    };
    if (request.priority > 0 && current && request.priority > current.priority) {
      // 新的手动句/自动读词抢占引导：丢掉过期的低优排队项，但保留同级/更高级的排队。
      pending = pending.filter((entry) => entry.priority >= request.priority);
      clearTimer();
      generation += 1;
      const old = current;
      current = null;
      emit(old, 'cancel', 'preempted');
      pending.push(request);
      pump();
      return 'preempted';
    }
    pending.push(request);
    if (current || timer !== null) return 'queued';
    pump();
    return 'scheduled';
  };

  const cancelAll = (reason = 'stop-all'): void => {
    clearTimer();
    generation += 1;
    const old = current;
    current = null;
    pending = [];
    try {
      backend.cancel();
    } catch {
      /* ignore */
    }
    if (old) emit(old, 'cancel', reason);
  };

  /** 只取消某一类（引导专用）：绝不取消正在手动朗读的词或例句。 */
  const cancelKind = (kind: SpeechKind, reason = 'cancel-kind'): void => {
    const hadPending = pending.some((entry) => entry.kind === kind);
    pending = pending.filter((entry) => entry.kind !== kind);
    if (current?.kind === kind) {
      clearTimer();
      generation += 1;
      const old = current;
      current = null;
      try {
        backend.cancel();
      } catch {
        /* ignore */
      }
      emit(old, 'cancel', reason);
      pump();
      return;
    }
    if (hadPending) {
      // 只移除排队中的引导，不动当前词。
      return;
    }
  };

  const getState = () => ({
    current: current ? { ...current } : null,
    pending: pending.map((entry) => ({ ...entry })),
    timerKind,
    generation,
  });

  return {
    enqueue,
    cancelAll,
    cancelKind,
    /** 读词 / 例句 / 听音摘果这类“内容朗读”是否正在播放或排队。 */
    hasContentSpeaking: () =>
      Boolean((current && current.kind !== 'guide') || pending.some((entry) => entry.kind !== 'guide')),
    isSpeaking: () => Boolean(current),
    getState,
  };
}

export type SpeechQueue = ReturnType<typeof createSpeechQueue>;
