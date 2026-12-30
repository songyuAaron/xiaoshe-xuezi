import { useEffect, useMemo, useRef, useState } from 'react';
import { playSound } from '../lib/audio';
import {
  getSpeechRecognition,
  speak,
  stopSpeaking,
  type RecognitionLikeInstance,
} from '../lib/speech';
import { describeSpeechError, evaluateSpeechCandidates, normalizeSpeechText, type SpeechCandidate } from '../lib/speechJudge';
import type { Question } from '../lib/questions';
import type { KnowledgeType } from '../types';

type SpeakState = 'idle' | 'listening' | 'wrong' | 'error' | 'passed';
type ProblemKind = 'unsupported' | 'not-allowed' | 'no-speech' | 'audio-capture' | 'network' | 'timeout' | 'other';

interface SpeakPromptProps {
  question: Question;
  type: KnowledgeType;
  passed: boolean;
  busy?: boolean;
  /** 当前词库所有词；用于英文宽容匹配时避开其它词的词形。 */
  otherWords?: readonly string[];
  onPass: (info: { teacherConfirmed: boolean }) => void | Promise<void>;
  onMistake?: () => void;
}

function MicGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <rect x="8" y="3" width="8" height="12" rx="4" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path d="M5 11c0 4 3 7 7 7s7-3 7-7M12 18v3M9 21h6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 看词读音题（speak）：只显示 word，不显示/自动读 phonetic、meaning、example。
 * 麦克风识别会连续累积本次所有 final/interim alternatives：首条 final 不立即判死，
 * 等 onend 或 final 后 650ms settle，再用 evaluateSpeechCandidates 综合判定；
 * 只有都不过才提示再读，仍不放行低置信度宽容匹配。
 * 不支持/没权限/没麦克风时提供“老师确认读对”这一显式降级，调用方把 teacherConfirmed 写进记录。
 */
export function SpeakPrompt({ question, type, passed, busy = false, otherWords, onPass, onMistake }: SpeakPromptProps) {
  const supported = useMemo(() => Boolean(getSpeechRecognition()), []);
  const [state, setState] = useState<SpeakState>(supported ? 'idle' : 'error');
  const [problem, setProblem] = useState<ProblemKind | null>(supported ? null : 'unsupported');
  const [message, setMessage] = useState(
    supported ? '点一下麦克风，大声读一读这个词。' : '这里还不能用麦克风。请老师点“老师确认读对”来继续。',
  );
  const [heard, setHeard] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [hintPlayed, setHintPlayed] = useState(false);
  const recognitionRef = useRef<RecognitionLikeInstance | null>(null);
  const timersRef = useRef<number[]>([]);
  const attemptSeqRef = useRef(0);

  const word = question.displayWord ?? question.answer;

  useEffect(
    () => () => {
      attemptSeqRef.current += 1;
      for (const timer of timersRef.current) window.clearTimeout(timer);
      timersRef.current = [];
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      try {
        recognition?.abort();
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const fail = (kind: ProblemKind, nextMessage: string) => {
    setState('error');
    setProblem(kind);
    setMessage(nextMessage);
    setHeard('');
    setAttempts((count) => count + 1);
  };

  const finalizeWrong = (transcript: string, nextMessage = '差一点点，再读一次吧。') => {
    const heardText = normalizeSpeechText(transcript);
    setState('wrong');
    setProblem(null);
    setHeard(heardText);
    setAttempts((count) => count + 1);
    setMessage(nextMessage);
    playSound('wrong');
    onMistake?.();
  };

  const finalizePass = () => {
    setState('passed');
    setProblem(null);
    setHeard('');
    setMessage('读对啦！小蛇听得很清楚。');
    playSound('correct');
    onPass({ teacherConfirmed: false });
  };

  const startListening = () => {
    if (busy || passed) return;
    if (state === 'listening') return;
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      setState('error');
      setProblem('unsupported');
      setMessage('这里还不能用麦克风。请老师点“老师确认读对”来继续。');
      return;
    }
    attemptSeqRef.current += 1;
    const token = attemptSeqRef.current;
    try {
      recognitionRef.current?.abort();
    } catch {
      /* ignore */
    }
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
    stopSpeaking();
    const recognition = new Recognition() as RecognitionLikeInstance;
    recognitionRef.current = recognition;
    recognition.lang = question.speechLang;
    // continuous=true：Chrome 不会在第一条 final 后自己把后续结果关掉；我们自己在 settle 后停。
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 5;
    let finished = false;
    let sawSpeech = false;
    const candidates: SpeechCandidate[] = [];
    const seenCandidates = new Set<string>();
    let noSpeechTimer: number | null = null;
    let silenceTimer: number | null = null;
    let settleTimer: number | null = null;

    const clearAttemptTimers = () => {
      for (const timer of [noSpeechTimer, silenceTimer, settleTimer]) {
        if (timer !== null) window.clearTimeout(timer);
      }
      noSpeechTimer = null;
      silenceTimer = null;
      settleTimer = null;
      for (const timer of timersRef.current) window.clearTimeout(timer);
      timersRef.current = [];
    };
    const finish = (fn: () => void) => {
      if (finished || token !== attemptSeqRef.current) return;
      finished = true;
      clearAttemptTimers();
      recognitionRef.current = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.onspeechstart = null;
      recognition.onspeechend = null;
      try {
        recognition.stop();
      } catch {
        /* ignore */
      }
      fn();
    };

    const evaluateCollected = () => {
      if (finished || token !== attemptSeqRef.current) return;
      const verdict = evaluateSpeechCandidates(candidates, word, type, { otherWords });
      if (verdict.passed) {
        finish(finalizePass);
      } else if (!verdict.heard) {
        finish(() => fail('no-speech', describeSpeechError('no-speech').message));
      } else if (verdict.kind === 'low-confidence') {
        finish(() => finalizeWrong(verdict.heard, '小蛇好像听到了，但不太确定。再大声、清楚地读一次吧。'));
      } else {
        finish(() => finalizeWrong(verdict.heard));
      }
    };

    const scheduleSettle = (delay = 650) => {
      if (finished || token !== attemptSeqRef.current) return;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      // 第一条 final 后先等 650ms：Chrome 可能还会给更准的 final / 其它 alternative。
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        evaluateCollected();
      }, delay);
      timersRef.current.push(settleTimer);
    };

    const scheduleSilence = (delay = 3500) => {
      if (finished || token !== attemptSeqRef.current) return;
      if (silenceTimer !== null) window.clearTimeout(silenceTimer);
      silenceTimer = window.setTimeout(() => {
        silenceTimer = null;
        if (finished || token !== attemptSeqRef.current) return;
        if (candidates.length > 0) evaluateCollected();
        else {
          const described = describeSpeechError(sawSpeech ? 'timeout-silence' : 'timeout-before-speech');
          finish(() => fail(described.problem, described.message));
        }
      }, delay);
      timersRef.current.push(silenceTimer);
    };

    const clearNoSpeechTimer = () => {
      if (noSpeechTimer !== null) window.clearTimeout(noSpeechTimer);
      noSpeechTimer = null;
    };

    setState('listening');
    setProblem(null);
    setMessage('小蛇在听你读，慢慢来～');
    setHeard('');
    recognition.onspeechstart = () => {
      if (token !== attemptSeqRef.current || finished) return;
      sawSpeech = true;
      clearNoSpeechTimer();
      setMessage('听到了，慢慢读，读完整再停一下。');
      scheduleSilence(4000);
    };
    recognition.onspeechend = () => {
      if (token !== attemptSeqRef.current || finished) return;
      sawSpeech = true;
      clearNoSpeechTimer();
      scheduleSilence(3500);
    };
    recognition.onresult = (event) => {
      if (token !== attemptSeqRef.current || finished) return;
      sawSpeech = true;
      clearNoSpeechTimer();
      const results = event.results ?? [];
      let latest = '';
      for (let index = 0; index < results.length; index += 1) {
        const result = results[index] as ArrayLike<{ transcript: string; confidence?: number }> & { isFinal?: boolean };
        if (!result) continue;
        const isFinal = result.isFinal !== false;
        for (let alternative = 0; alternative < result.length; alternative += 1) {
          const transcript = result[alternative]?.transcript ?? '';
          const normalized = normalizeSpeechText(transcript);
          if (!normalized) continue;
          const confidence = result[alternative]?.confidence;
          const key = `${isFinal ? 'f' : 'i'}|${normalized}|${typeof confidence === 'number' ? confidence.toFixed(2) : '-'}`;
          if (!seenCandidates.has(key)) {
            seenCandidates.add(key);
            candidates.push({ transcript, confidence, isFinal });
          }
          latest = normalized;
        }
      }
      if (latest) setHeard(latest);
      if (candidates.length === 0) return;
      // 每条结果都重新计时：小孩慢慢读时，3.5 秒静默从最后一条结果/speechend 算。
      scheduleSilence(3500);
      if (candidates.some((candidate) => candidate.isFinal)) scheduleSettle(650);
    };
    recognition.onerror = (event) => {
      const error = event.error ?? '';
      if (error === 'aborted' || token !== attemptSeqRef.current || finished) return;
      // 识别服务即使报错，也可能已经给了可用的 interim/final，先评累积结果。
      if (candidates.length > 0) {
        evaluateCollected();
        return;
      }
      const described = describeSpeechError(error);
      finish(() => fail(described.problem, described.message));
    };
    recognition.onend = () => {
      if (token !== attemptSeqRef.current || finished) return;
      // onend 后也等 650ms 的 settle；不把已经收到的 interim 丢掉。
      scheduleSettle(650);
    };
    try {
      recognition.start();
      // 开口前给足 15 秒，不从点麦克风就算 9 秒死线。
      noSpeechTimer = window.setTimeout(() => {
        if (token !== attemptSeqRef.current || finished) return;
        const described = describeSpeechError('timeout-before-speech');
        finish(() => fail(described.problem, described.message));
      }, 15000);
      timersRef.current.push(noSpeechTimer);
    } catch {
      finish(() => fail('other', '麦克风暂时没有准备好。再试一次，或请老师确认。'));
    }
  };

  const playWordHint = () => {
    if (state === 'passed' || busy) return;
    setHintPlayed(true);
    setMessage('这是正确读音，听完请再自己读一次，还要重新通过哦。');
    playSound('click');
    speak(question.speakText, question.speechLang, {
      kind: 'word',
      source: 'manual',
      key: 'speak:hint-word',
    });
  };

  const teacherConfirm = () => {
    if (busy || passed) return;
    playSound('click');
    stopSpeaking();
    setState('passed');
    setMessage('老师已经确认读对啦。');
    setProblem(null);
    onPass({ teacherConfirmed: true });
  };

  const stateText = state === 'listening'
    ? '小蛇正在认真听你读…'
    : state === 'passed'
      ? '读对啦！'
      : state === 'wrong'
        ? '再读一次'
        : state === 'error'
          ? '这一题需要再读一读'
          : '点一下麦克风，读给小程序听';
  const showTeacherFallback = problem !== null || state === 'wrong' || state === 'error' || !supported;

  return (
    <div
      className={`speak-prompt speak-prompt--${state}`}
      data-testid="speak-prompt"
      data-state={state}
      data-problem={problem ?? ''}
    >
      <div className="speak-stage">
        <span className="speak-eyebrow">只读这个词</span>
        <div className="speak-big-word" data-testid="speak-word" aria-label="要读的词">
          {question.displayWord}
        </div>
        <p className="speak-instruction" data-testid="speak-instruction">
          {passed ? '小蛇听清啦！' : '看这个词，大声读出来'}
        </p>
      </div>

      <div className={`speak-mic-zone ${state === 'listening' ? 'is-listening' : ''}`}>
        {state === 'listening' && (
          <div className="speak-wave" data-testid="speak-listening" aria-hidden="true">
            <i /><i /><i /><i /><i />
          </div>
        )}
        <button
          type="button"
          className={`speak-mic-button ${state === 'listening' ? 'is-listening' : ''} ${passed ? 'is-passed' : ''}`}
          onClick={startListening}
          disabled={busy || passed || state === 'listening'}
          data-testid="speak-mic"
          aria-label={state === 'listening' ? '小蛇正在听' : attempts > 0 ? '再读一次' : '点麦克风读一读'}
        >
          {state === 'listening' ? <span className="speak-mic-listening">小蛇在听…</span> : (<><MicGlyph /> {attempts > 0 ? '再读一次' : '点我读一读'}</>)}
        </button>
        <span className="speak-state-label" data-testid="speak-state-label">
          {stateText}
        </span>
      </div>

      <div
        className={`speak-feedback ${state === 'wrong' || state === 'error' ? 'is-wrong' : state === 'passed' ? 'is-passed' : ''}`}
        role="status"
        aria-live="polite"
        data-testid="speak-feedback"
      >
        <strong>{message}</strong>
        {heard && state === 'wrong' && <span data-testid="speak-heard">我听到：“{heard}”。</span>}
        {state === 'listening' && <span>识别中… 读完可以等小蛇自己听完。</span>}
        {state === 'idle' && <span>不着急，慢慢读；读错也没有关系，可以再读一次。</span>}
      </div>

      {attempts > 0 && state !== 'passed' && (
        <div className="speak-helpers">
          <button
            type="button"
            className="btn btn--soft speak-hint-button"
            onClick={playWordHint}
            disabled={hintPlayed || busy}
            data-testid="speak-hear-word"
          >
            🔊 {hintPlayed ? '已经听过正确读音啦' : '听正确读音（可选）'}
          </button>
          <small>先自己再读一次；提示不会直接让你通过。</small>
        </div>
      )}

      {showTeacherFallback && state !== 'passed' && (
        <div className="speak-teacher-fallback" data-testid="speak-teacher-fallback">
          <p>没有麦克风、权限没开或识别不了时，可以请老师帮忙：</p>
          <button
            type="button"
            className="btn btn--ghost speak-teacher-confirm"
            onClick={teacherConfirm}
            disabled={busy}
            data-testid="speak-teacher-confirm"
          >
            👩‍🏫 老师确认读对
          </button>
          <small>这会明确记在这条答题记录里（老师确认）。</small>
        </div>
      )}
    </div>
  );
}
