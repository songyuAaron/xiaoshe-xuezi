import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { claimReadReward, submitAnswer } from '../api';
import { playSound } from '../lib/audio';
import { buildQuestion, buildQuizHint } from '../lib/questions';
import { celebrateGrowth } from '../lib/celebrate';
import {
  getSpeechRecognition,
  speak,
  speechLang,
  stopSpeaking,
  type RecognitionLikeInstance,
} from '../lib/speech';
import type { Knowledge, Mastery, PlanItem, RewardsState, RewardSummary } from '../types';
import { SpeakerIcon } from './Illustrations';
import { GuideBanner, type GuideReplayTarget } from './GuideBanner';
import { SpeakPrompt } from './SpeakPrompt';
import { describeSpeechError, evaluateSpeechCandidates, type SpeechCandidate } from '../lib/speechJudge';

interface LearnQuizModalProps {
  item: PlanItem;
  bank: Knowledge[];
  studentId: string;
  isRainbow?: boolean;
  hintAvailable?: boolean;
  onUseHint?: () => void;
  onReward?: (update: {
    rewards: RewardsState;
    rewardSummary: RewardSummary;
    mastery?: Mastery;
  }) => void;
  onConsumed: () => void;
  onRequeued: () => void;
}

type Feedback = 'none' | 'correct' | 'wrong';

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true">
      <path d="m5 12.5 4.5 4.4L19 7" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="8" y="3" width="8" height="12" rx="4" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path d="M5 11c0 4 3 7 7 7s7-3 7-7M12 18v3M9 21h6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function LearnQuizModal({
  item,
  bank,
  studentId,
  isRainbow = false,
  hintAvailable = false,
  onUseHint,
  onReward,
  onConsumed,
  onRequeued,
}: LearnQuizModalProps) {
  const knowledge = item.knowledge;
  const isHanzi = knowledge.type === 'hanzi';
  const lang = speechLang(knowledge.type);
  const [phase, setPhase] = useState<'learn' | 'quiz'>(item.mode === 'new' ? 'learn' : 'quiz');
  const [optionRound, setOptionRound] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>('none');
  const [busy, setBusy] = useState(false);
  const [chosenLabel, setChosenLabel] = useState<string | null>(null);
  const [wrongLabels, setWrongLabels] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [micMessage, setMicMessage] = useState('');
  const [readStarMessage, setReadStarMessage] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [rewardSummary, setRewardSummary] = useState<RewardSummary | null>(null);
  const recognitionAvailable = useMemo(() => Boolean(getSpeechRecognition()), []);
  const recognitionRef = useRef<RecognitionLikeInstance | null>(null);
  const timersRef = useRef<number[]>([]);
  const retryTimerRef = useRef<number | null>(null);
  const requeuingRef = useRef(false);

  const question = useMemo(
    () => buildQuestion(item, bank),
    [item, bank, optionRound],
  );
  const hintText = useMemo(() => buildQuizHint(item, question), [item, question]);
  const isListenQuiz = question.type === 'listen';
  const isSpeakQuiz = question.type === 'speak';
  const guideKey =
    phase === 'learn'
      ? 'quiz:learn'
      : feedback === 'correct'
        ? 'quiz:correct'
        : isSpeakQuiz
          ? 'quiz:speak'
          : feedback === 'wrong'
            ? 'quiz:wrong'
            : 'quiz:listen';
  const guideText =
    phase === 'learn'
      ? '先听一听，再大声读出来，读完点我读好啦'
      : feedback === 'correct'
        ? '答对啦，小蛇长大一口！'
        : isSpeakQuiz
          ? '看这个词，大声读出来' // speak 题引导语，绝不能读/显示 phonetic/meaning
          : feedback === 'wrong'
            ? '没关系，再听一听'
            : '听一听，选出你听到的词';
  // 「再听一次」只给当前确实需要听读音的步骤；speak 绝不显示它（否则会直接读出答案）。
  const replayTarget: GuideReplayTarget | null =
    phase === 'learn'
      ? { text: knowledge.word, lang, kind: 'word', key: 'learn:replay-current' }
      : isListenQuiz
        ? {
            text: question.speakText,
            lang: question.speechLang,
            kind: 'listen',
            key: 'quiz:replay-listen',
          }
        : null;

  const later = useCallback((callback: () => void, delay: number) => {
    const timer = window.setTimeout(callback, delay);
    timersRef.current.push(timer);
  }, []);

  useEffect(() => {
    if (phase === 'learn') {
      speak(knowledge.word, lang, { kind: 'word', source: 'auto', key: 'learn:auto-word' });
    } else if (question.type === 'listen') {
      // 听音找字/词：进入题目只播读音，不显示词形/音标/emoji/释义。
      // speak 题绝不自动播（否则读词=泄题）；只能由学生自己读，失败后可手动听提示。
      speak(question.speakText, question.speechLang, { kind: 'listen', source: 'auto', key: 'learn:auto-listen' });
    }
    return () => stopSpeaking();
  }, [phase, question.type, question.speakText, question.speechLang, knowledge.word, lang]);

  useEffect(
    () => () => {
      for (const timer of timersRef.current) window.clearTimeout(timer);
      try {
        recognitionRef.current?.abort();
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const finishReading = () => {
    playSound('click');
    stopSpeaking();
    setPhase('quiz');
    setOptionRound((round) => round + 1);
    setFeedback('none');
    setChosenLabel(null);
    setWrongLabels([]);
    setError(null);
    // 读词星是奖励，不阻塞进入四选一；接口失败就安静跳过。
    claimReadReward(studentId, knowledge.id)
      .then((result) => {
        if (result.rewardSummary.readAwarded) {
          setReadStarMessage(`🍓 读得真好，+${result.rewardSummary.strawberriesEarned} 颗草莓`);
        } else {
          setReadStarMessage('⭐ 今天已经读过这个词啦');
        }
        onReward?.(result);
      })
      .catch(() => {
        // 奖励失败不影响学习流程。
      });
  };

  const requeueNow = () => {
    if (requeuingRef.current) return;
    requeuingRef.current = true;
    playSound('click');
    stopSpeaking();
    onRequeued();
  };

  const choose = async (label: string) => {
    if (busy || feedback === 'correct' || requeuingRef.current) return;
    if (wrongLabels.includes(label)) return;
    if (item.mode === 'review' && feedback === 'wrong') return;
    const isCorrect = label === question.answer;
    // 如果上一拍答错后的“重试等待”还没结束，这一拍已经重新作答，就别让旧定时器再把结果清掉。
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setBusy(true);
    setChosenLabel(label);
    setError(null);
    try {
      const result = await submitAnswer({
        studentId,
        knowledgeId: knowledge.id,
        correct: isCorrect,
        mode: item.mode,
        questionType: item.questionType,
        rainbow: isRainbow,
      });
      setRewardSummary(result.rewardSummary);
      onReward?.(result);
      celebrateGrowth(result.rewardSummary);
      if (isCorrect) {
        if (retryTimerRef.current !== null) {
          window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }
        setFeedback('correct');
        setBusy(false);
        playSound('correct');
        if (result.rewardSummary.comboTriggered) playSound('grow');
        return;
      }
      setFeedback('wrong');
      setWrongLabels((labels) => (labels.includes(label) ? labels : [...labels, label]));
      setBusy(false);
      playSound('wrong');
      if (item.mode === 'review') {
        later(requeueNow, 2200);
      } else {
        const retryTimer = window.setTimeout(() => {
          retryTimerRef.current = null;
          setFeedback('none');
          setChosenLabel(null);
          setOptionRound((round) => round + 1);
        }, 900);
        retryTimerRef.current = retryTimer;
        timersRef.current.push(retryTimer);
      }
    } catch (reason) {
      setBusy(false);
      setChosenLabel(null);
      setError(reason instanceof Error ? reason.message : '这一下没有送出去，请再试一次。');
    }
  };

  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, label: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      void choose(label);
    }
  };

  const consume = () => {
    playSound('pop');
    stopSpeaking();
    onConsumed();
  };

  const submitSpeakPass = async (info: { teacherConfirmed: boolean }) => {
    if (busy || feedback === 'correct') return;
    setBusy(true);
    setError(null);
    try {
      const result = await submitAnswer({
        studentId,
        knowledgeId: knowledge.id,
        correct: true,
        mode: item.mode,
        questionType: 'speak',
        rainbow: isRainbow,
        ...(info.teacherConfirmed ? { speechFallback: 'teacher-confirmed' as const } : {}),
      });
      setRewardSummary(result.rewardSummary);
      onReward?.(result);
      celebrateGrowth(result.rewardSummary);
      setFeedback('correct');
      setBusy(false);
      playSound('correct');
      if (result.rewardSummary.comboTriggered) playSound('grow');
    } catch (reason) {
      setBusy(false);
      setError(reason instanceof Error ? reason.message : '这一下没有送出去，请再试一次。');
    }
  };

  const startListening = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
      return;
    }
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      setMicMessage('这里还不支持麦克风，点“我读好啦”就可以继续。');
      return;
    }
    try {
      recognitionRef.current?.abort();
    } catch {
      /* ignore */
    }
    // 跟读只做语音识别，不朗读；进入麦克风前先停止当前单词/引导，避免录到扬声器。
    stopSpeaking();
    const recognition = new Recognition();
    recognitionRef.current = recognition;
    recognition.lang = lang;
    // 学习卡跟读不是判定通过：只做友好反馈。但同样累积本次所有结果（含 interim、5 个 alternatives），
    // 不让第一条 final 就结束；真正的通过仍由“我读好啦”进入答题并由 SpeakPrompt 判定。
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 5;
    let candidates: SpeechCandidate[] = [];
    let matched = false;
    const verdictNow = () => evaluateSpeechCandidates(candidates, knowledge.word, knowledge.type, {
      otherWords: bank.map((entry) => entry.word),
    });
    recognition.onresult = (event) => {
      const results = event.results ?? [];
      for (let index = 0; index < results.length; index += 1) {
        const result = results[index] as ArrayLike<{ transcript: string; confidence?: number }> & { isFinal?: boolean };
        if (!result) continue;
        const isFinal = result.isFinal !== false;
        for (let alternative = 0; alternative < result.length; alternative += 1) {
          const transcript = result[alternative]?.transcript ?? '';
          if (!transcript.trim()) continue;
          candidates.push({ transcript, confidence: result[alternative]?.confidence, isFinal });
        }
      }
      if (candidates.length === 0) return;
      const verdict = verdictNow();
      if (verdict.passed) {
        setMicMessage(`读得真棒！我听到“${verdict.heard}”啦。`);
        if (!matched) playSound('correct');
        matched = true;
      } else if (verdict.kind === 'low-confidence') {
        setMicMessage('小蛇好像听到了，但不太确定。再大声、清楚地读一次吧～');
      } else if (verdict.heard) {
        setMicMessage(`我听到“${verdict.heard}”啦，再听一遍，慢慢读一次吧～`);
      } else {
        setMicMessage('我没有听清，没关系，再点一次麦克风试试。');
      }
    };
    recognition.onerror = (event) => {
      setListening(false);
      const described = describeSpeechError(event.error ?? 'other');
      setMicMessage(`${described.message} 也可以点“我读好啦”继续。`);
    };
    recognition.onend = () => {
      setListening(false);
      if (!matched && candidates.length === 0) setMicMessage('我没有听清，没关系，再点一次麦克风试试。');
    };
    try {
      recognition.start();
      setListening(true);
      setMicMessage('小蛇在听你读，慢慢来～');
    } catch {
      setListening(false);
      setMicMessage('麦克风暂时没有准备好，点“我读好啦”就可以继续。');
    }
  };

  if (phase === 'learn') {
    return (
      <div className="modal-backdrop">
        <section
          className="learn-modal learn-modal--learn"
          role="dialog"
          aria-modal="true"
          aria-labelledby="learn-word"
          data-testid="learn-quiz-modal"
          data-phase="learn"
        >
          <div className="modal-awning" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
          <header className="modal-topline">
            <span className="pill pill--new">🌱 新朋友</span>
            <span className="modal-topline__hint">先听一听，再大声读出来</span>
          </header>
          <GuideBanner guideKey={guideKey} text={guideText} className="guide-banner--modal" replay={replayTarget} />
          <div className="learn-layout">
            <div className="learn-word-side">
              <div className="word-emoji-wrap" aria-hidden="true">
                <span className="word-emoji-bubble" />
                <span className="word-emoji">{knowledge.emoji}</span>
                <span className="word-emoji-star word-emoji-star--one">✦</span>
                <span className="word-emoji-star word-emoji-star--two">✧</span>
              </div>
              <button
                type="button"
                id="learn-word"
                className={`learn-big-word ${isHanzi ? '' : 'learn-big-word--english'} ${
                  knowledge.word.length > 8 ? 'learn-big-word--long' : ''
                }`}
                data-testid="learn-word"
                onClick={() => {
                  playSound('click');
                  speak(knowledge.word, lang, {
                    kind: 'word',
                    source: 'manual',
                    key: 'learn:word',
                  });
                }}
                aria-label={`听一听读音：${knowledge.word}`}
                title="点我听一听"
              >
                {knowledge.word}
              </button>
              <div className="learn-phonetic">
                <span>{isHanzi ? '拼音' : '音标'}</span>
                <b>{knowledge.phonetic}</b>
              </div>
            </div>
            <div className="learn-detail-side">
              <p className="learn-meaning-label">它的意思是</p>
              <p className="learn-meaning">{knowledge.meaning}</p>
              <div className="example-box">
                <span className="example-box__label">例句</span>
                <p>{knowledge.example}</p>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => {
                    playSound('click');
                    speak(knowledge.example, lang, {
                      kind: 'example',
                      source: 'manual',
                      key: 'learn:example',
                    });
                  }}
                  aria-label="听一听例句"
                  title="听一听例句"
                  data-testid="example-speak"
                >
                  <SpeakerIcon />
                </button>
              </div>
              <div className="learn-detail-note">
                <span aria-hidden="true">💡</span>
                {item.questionType === 'speak'
                  ? '等会儿只看这个词，大声读出来哦。'
                  : '听清它的发音，等会儿要听音找字/词哦。'}
              </div>
            </div>
          </div>
          {micMessage && (
            <p className="mic-message" role="status" aria-live="polite">
              {micMessage}
            </p>
          )}
          <div className="learn-actions">
            <button
              type="button"
              className="btn btn--soft btn--speak"
              onClick={() => {
                playSound('click');
                speak(knowledge.word, lang, {
                  kind: 'word',
                  source: 'manual',
                  key: 'learn:replay-word',
                });
              }}
              data-testid="word-replay"
            >
              <SpeakerIcon /> 再听一遍
            </button>
            {recognitionAvailable && (
              <button
                type="button"
                className={`btn btn--mic ${listening ? 'is-listening' : ''}`}
                onClick={startListening}
                data-testid="mic-button"
                aria-pressed={listening}
              >
                <MicIcon /> {listening ? '小蛇在听…' : '🎤 跟读'}
              </button>
            )}
            <button
              type="button"
              className="btn btn--primary btn--read-ok"
              onClick={finishReading}
              data-testid="read-ok"
            >
              <CheckIcon /> 我读好啦
            </button>
          </div>
          <p className="modal-footnote">读完以后，还要选一选，才能把知识果吃掉哦～</p>
        </section>
      </div>
    );
  }

  if (question.type === 'speak') {
    const speakCorrect = feedback === 'correct';
    return (
      <div className="modal-backdrop">
        <section
          className={`learn-modal learn-modal--quiz learn-modal--speak ${speakCorrect ? 'has-correct' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="quiz-title"
          data-testid="learn-quiz-modal"
          data-phase="quiz"
          data-question-type="speak"
        >
          <div className="modal-awning modal-awning--quiz" aria-hidden="true"><span /><span /><span /><span /><span /></div>
          <header className="modal-topline">
            <span className={`pill ${item.mode === 'new' ? 'pill--new' : 'pill--review'}`}>
              {item.mode === 'new'
                ? '🍀 新朋友 · 看词读音'
                : item.reason === 'due'
                  ? '🔁 到期复习 · 看词读音'
                  : '💪 加强复习 · 看词读音'}
              {isRainbow ? ' · 🌈 彩虹果' : ''}
            </span>
            <span className="modal-topline__hint">看这个词，大声读出来</span>
          </header>
          <GuideBanner guideKey={guideKey} text={guideText} className="guide-banner--modal" replay={null} />
          {readStarMessage && (
            <p className="read-star-message" role="status" data-testid="read-star-message">{readStarMessage}</p>
          )}
          <div className="quiz-heading quiz-heading--speak">
            <span className="quiz-eyebrow">{question.eyebrow}</span>
            <h2 id="quiz-title">{question.title}</h2>
          </div>
          <SpeakPrompt
            question={question}
            type={knowledge.type}
            passed={speakCorrect}
            busy={busy}
            otherWords={bank.map((entry) => entry.word)}
            onPass={(info) => void submitSpeakPass(info)}
          />
          {speakCorrect && (
            <div className="quiz-success" role="status" aria-live="polite" data-testid="quiz-correct">
              <div className="quiz-success__copy">
                <strong>读对啦，真棒！</strong>
                <span>“{knowledge.word}” 已经记住了，小蛇可以吃掉它啦。</span>
                {rewardSummary && rewardSummary.events.length > 0 && (
                  <span className="quiz-reward-chips" data-testid="answer-rewards">
                    {rewardSummary.events.map((event, index) => (
                      <b key={`${event.type}-${index}`} className={`reward-chip reward-chip--${event.type}`}>
                        {event.label} +{event.stars}🍓
                      </b>
                    ))}
                    {rewardSummary.newStickers.length > 0 && (
                      <b className="reward-chip reward-chip--sticker" data-testid="new-sticker-pop">
                        新贴纸 · {knowledge.emoji} {knowledge.word}
                      </b>
                    )}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="btn btn--primary btn--consume"
                onClick={consume}
                data-testid="consume-fruit"
                autoFocus
              >
                <span aria-hidden="true">🍓</span> 啊呜一口，吃掉它！
              </button>
            </div>
          )}
          {error && <p className="quiz-error" role="alert">{error}</p>}
          <p className="modal-footnote">
            {item.mode === 'new'
              ? '读对就能吃掉它。没有倒计时，慢慢读。'
              : '复习老朋友，慢慢读就是进步。'}
          </p>
        </section>
      </div>
    );
  }

  const correctSelected = feedback === 'correct';
  const reviewWrong = feedback === 'wrong' && item.mode === 'review';
  return (
    <div className="modal-backdrop">
      <section
        className={`learn-modal learn-modal--quiz ${correctSelected ? 'has-correct' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-title"
        data-testid="learn-quiz-modal"
        data-phase="quiz"
        data-question-type={question.type}
      >
        <div className="modal-awning modal-awning--quiz" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <header className="modal-topline">
          <span className={`pill ${item.mode === 'new' ? 'pill--new' : 'pill--review'}`}>
            {item.mode === 'new'
              ? '🍀 新朋友 · 听音找字'
              : item.reason === 'due'
                ? '🔁 到期复习 · 听音找字'
                : '💪 加强复习 · 听音找字'}
            {isRainbow ? ' · 🌈 彩虹果' : ''}
          </span>
          <span className="modal-topline__hint">答对啦，小蛇才能吃掉它</span>
        </header>
        <GuideBanner guideKey={guideKey} text={guideText} className="guide-banner--modal" replay={replayTarget} />
        {readStarMessage && (
          <p className="read-star-message" role="status" data-testid="read-star-message">
            {readStarMessage}
          </p>
        )}

        <div className="quiz-stage quiz-stage--listen">
          <button
            type="button"
            className="listen-orb"
            onClick={() => {
              playSound('click');
              speak(question.speakText, question.speechLang, {
                kind: 'listen',
                source: 'manual',
                key: 'quiz:listen-speak',
              });
            }}
            aria-label="播放读音"
            data-testid="quiz-speak"
          >
            <span className="listen-orb__ring" aria-hidden="true" />
            <SpeakerIcon />
            <span>点我听一听</span>
          </button>
          <div className="quiz-heading">
            <span className="quiz-eyebrow">{question.eyebrow}</span>
            <h2 id="quiz-title">{question.title}</h2>
          </div>
        </div>

        <div className="quiz-tools">
          <button
            type="button"
            className={`quiz-hint-button ${showHint ? 'is-used' : ''}`}
            onClick={() => {
              if (!hintAvailable) return;
              playSound('pop');
              setShowHint(true);
              onUseHint?.();
            }}
            disabled={!hintAvailable}
            data-testid="hint-button"
          >
            <span aria-hidden="true">🐝</span> {hintAvailable ? '请小蜜蜂提示一下' : '小蜜蜂已经提醒过啦'}
          </button>
          <span className="quiz-tools__note">一次小提示，不直接告诉你答案哦</span>
        </div>
        {showHint && (
          <div className="quiz-hint" role="status" aria-live="polite" data-testid="hint-bubble">
            <span className="quiz-hint__bee" aria-hidden="true">🐝</span>
            <p>{hintText}</p>
          </div>
        )}

        <div className="quiz-options" role="group" aria-label="四个选项">
          {question.choices.map((label, index) => {
            const isAnswer = label === question.answer;
            const wasWrong = wrongLabels.includes(label);
            const isChosen = chosenLabel === label;
            const isChosenCorrect = correctSelected && isAnswer;
            const classNames = [
              'quiz-option',
              isChosenCorrect ? 'is-correct' : '',
              wasWrong ? 'is-wrong' : '',
              isChosen && !isAnswer ? 'is-chosen-wrong' : '',
              (busy && isChosen) || reviewWrong || correctSelected ? 'is-locked' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={`${label}-${optionRound}`}
                type="button"
                className={classNames}
                onClick={() => void choose(label)}
                onKeyDown={(event) => onOptionKeyDown(event, label)}
                disabled={
                  (busy && isChosen) ||
                  wasWrong ||
                  correctSelected ||
                  reviewWrong ||
                  (busy && feedback === 'none')
                }
                aria-label={`选项 ${index + 1}：${label}`}
                data-option-label={label}
                data-correct={isAnswer ? 'true' : 'false'}
                data-testid={`quiz-option-${index}`}
              >
                <span className="quiz-option__letter" aria-hidden="true">
                  {String.fromCharCode(65 + index)}
                </span>
                <span className="quiz-option__text">{label}</span>
                <span className="quiz-option__mark" aria-hidden="true">
                  {isChosenCorrect ? '✓' : wasWrong ? '·' : busy && isChosen ? '…' : ''}
                </span>
              </button>
            );
          })}
        </div>

        {correctSelected && (
          <div className="quiz-success" role="status" aria-live="polite" data-testid="quiz-correct">
            <div className="quiz-success__copy">
              <strong>答对啦，真棒！</strong>
              <span>“{knowledge.word}” 已经记住了，小蛇可以吃掉它啦。</span>
              {rewardSummary && rewardSummary.events.length > 0 && (
                <span className="quiz-reward-chips" data-testid="answer-rewards">
                  {rewardSummary.events.map((event, index) => (
                    <b key={`${event.type}-${index}`} className={`reward-chip reward-chip--${event.type}`}>
                      {event.label} +{event.stars}🍓
                    </b>
                  ))}
                  {rewardSummary.newStickers.length > 0 && (
                    <b className="reward-chip reward-chip--sticker" data-testid="new-sticker-pop">
                      新贴纸 · {knowledge.emoji} {knowledge.word}
                    </b>
                  )}
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn btn--primary btn--consume"
              onClick={consume}
              data-testid="consume-fruit"
              autoFocus
            >
              <span aria-hidden="true">🍓</span> 啊呜一口，吃掉它！
            </button>
          </div>
        )}

        {feedback === 'wrong' && !correctSelected && (
          <div
            className={`quiz-feedback ${reviewWrong ? 'quiz-feedback--review' : ''}`}
            role="status"
            aria-live="polite"
            data-testid="quiz-feedback"
          >
            <span className="quiz-feedback__emoji" aria-hidden="true">{reviewWrong ? '🌱' : '🤔'}</span>
            {reviewWrong ? (
              <>
                <div className="quiz-feedback__text">
                  <strong>没关系，再记一记～</strong>
                  <span>它先去队伍后面排个队，等会儿还会回来找你。</span>
                </div>
                <button
                  type="button"
                  className="btn btn--soft btn--requeue"
                  onClick={requeueNow}
                  data-testid="requeue-now"
                >
                  等会儿再来
                </button>
              </>
            ) : (
              <div className="quiz-feedback__text">
                <strong>差一点点，再想一想～</strong>
                <span>小蛇会等你，换一个答案试试看吧。</span>
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="quiz-error" role="alert">
            {error}
          </p>
        )}
        <p className="modal-footnote">
          {item.mode === 'new'
            ? '不着急，你可以听一听、想一想，再选一次。'
            : '这是复习老朋友，慢慢想起来就是进步。'}
        </p>
      </section>
    </div>
  );
}
