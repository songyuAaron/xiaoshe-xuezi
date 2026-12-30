import { queueSpeech } from './speech-mock.mjs';
import { sleep } from './cdp.mjs';

/** 当前学习弹窗的题型（做题阶段）。 */
export async function modalQuestionType(cdp) {
  return cdp.evaluate(`document.querySelector('[data-testid="learn-quiz-modal"][data-phase="quiz"]')?.dataset.questionType ?? ''`);
}

/**
 * 在当前弹窗回答正确（真实点击）：
 * - listen：点带 data-correct=true 的文字选项；
 * - speak：把目标词排队给 SpeechRecognition mock，再点麦克风让页面自己判定/提交。
 */
export async function answerModalCorrect(cdp) {
  const type = await modalQuestionType(cdp);
  if (type === 'listen') {
    await cdp.click('[data-testid="learn-quiz-modal"] .quiz-option[data-correct="true"]');
    return { type };
  }
  if (type === 'speak') {
    const word = await cdp.evaluate(`document.querySelector('[data-testid="speak-word"]')?.innerText?.trim() ?? ''`);
    if (!word) throw new Error('speak 题没有找到 speak-word');
    await queueSpeech(cdp, { final: word });
    await cdp.click('[data-testid="speak-mic"]');
    return { type, word };
  }
  throw new Error(`未知的弹窗题型：${JSON.stringify(type)}`);
}

/** 适合在刚出现 quiz 弹窗时调用：等自动语音提示（listen 或 speak 各自 key），再作答。 */
export async function waitQuizGuide(cdp, waitGuideSpeak) {
  const type = await modalQuestionType(cdp);
  await waitGuideSpeak(type === 'speak' ? 'quiz:speak' : 'quiz:listen');
  return type;
}

export async function waitForQuizSettled(cdp) {
  await sleep(120);
  return modalQuestionType(cdp);
}
