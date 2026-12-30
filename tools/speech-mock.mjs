/**
 * e2e 用的 SpeechRecognition mock（通过 CDP Page.addScriptToEvaluateOnNewDocument 注入）。
 * 只模拟浏览器 ASR 回调，不绕过页面真实 UI：仍点麦克风、看反馈、走 submitAnswer。
 *
 * queue item 兼容老写法：
 *   { final: '豆', finals: ['逗','豆'] }
 *   { interim: '豆' }
 *   { interim: '豆', final: '豆', finalDelay: 300 }
 *   { error: 'no-speech'|'not-allowed'|'audio-capture'|'network' }
 * 新增：
 *   { final: 'apple', confidence: 0.25 }        // 单候选置信度
 *   { alternatives: ['wrong', { transcript: 'apple', confidence: 0.8 }] } // 一个 result 多个 alternatives
 *   { speechstart: true, ... }                  // 先触发 onspeechstart
 *   { steps: [
 *       { after: 40, speechstart: true },
 *       { after: 50, isFinal: true, alternatives: [{ transcript: '错', confidence: 0.95 }] },
 *       { after: 300, isFinal: true, alternatives: [{ transcript: word, confidence: 0.9 }] },
 *       { after: 20, speechend: true },
 *       { after: 20, end: true },
 *     ] }
 *   `after` 是相对上一 step / start 的毫秒；step 支持 speechstart、speechend、end、error、
 *   interim、final、finals、alternatives、isFinal、confidence、interimConfidence。
 *   { speechstart: true } 且不 end：模拟“开口后无结果”，用于验证 3.5s 静默超时。
 */
export const SPEECH_MOCK_SOURCE = `(() => {
  if (window.__ASR_MOCK_INSTALLED__) return;
  window.__ASR_MOCK_INSTALLED__ = true;
  const state = { queue: [], starts: [], instanceCount: 0 };
  window.__ASR_MOCK__ = state;
  function normalizeAlternatives(value) {
    const list = Array.isArray(value) ? value : [value];
    return list.filter((item) => item !== undefined && item !== null).map((item) => {
      if (typeof item === 'string') return { transcript: item, confidence: 0.9 };
      return {
        transcript: String(item.transcript ?? ''),
        confidence: typeof item.confidence === 'number' ? item.confidence : 0.9,
      };
    });
  }
  function makeResult(alternatives, isFinal, confidence) {
    const result = alternatives.map((item) => {
      if (typeof item === 'string') return { transcript: item, confidence: confidence ?? 0.9 };
      return {
        transcript: String(item.transcript ?? ''),
        confidence: typeof item.confidence === 'number' ? item.confidence : (confidence ?? 0.9),
      };
    });
    result.isFinal = isFinal;
    return result;
  }
  class MockSpeechRecognition {
    constructor() {
      state.instanceCount += 1;
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.onspeechstart = null;
      this.onspeechend = null;
      this._alive = false;
      this._ended = true;
      this._timers = [];
    }
    _schedule(delay, callback) {
      const timer = setTimeout(() => {
        this._timers = this._timers.filter((entry) => entry !== timer);
        if (!this._alive) return;
        callback();
      }, delay);
      this._timers.push(timer);
    }
    _clearTimers() {
      for (const timer of this._timers) clearTimeout(timer);
      this._timers = [];
    }
    _endOnce() {
      if (this._ended) return;
      this._clearTimers();
      this._ended = true;
      this._alive = false;
      if (this.onend) this.onend();
    }
    _step(step) {
      if (!this._alive) return;
      if (step.speechstart && this.onspeechstart) this.onspeechstart({});
      if (step.speechend && this.onspeechend) this.onspeechend({});
      if (step.error) {
        if (this.onerror) this.onerror({ error: step.error });
        if (!step.keepAlive) this._endOnce();
        return;
      }
      const results = [];
      if (step.alternatives !== undefined) {
        results.push(makeResult(normalizeAlternatives(step.alternatives), step.isFinal !== false, step.confidence));
      }
      if (step.final !== undefined) {
        results.push(makeResult([{ transcript: step.final, confidence: step.confidence ?? 0.9 }], step.isFinal !== false));
      }
      if (step.finals !== undefined) {
        for (const transcript of step.finals) {
          results.push(makeResult([{ transcript, confidence: step.confidence ?? 0.9 }], step.isFinal !== false));
        }
      }
      if (step.interim !== undefined) {
        results.push(makeResult([{ transcript: step.interim, confidence: step.interimConfidence ?? step.confidence ?? 0.9 }], false));
      }
      if (results.length > 0 && this.onresult) this.onresult({ results });
      if (step.end) this._endOnce();
    }
    _runSteps(steps) {
      let elapsed = 0;
      for (const step of steps) {
        elapsed += step.after ?? 0;
        this._schedule(elapsed, () => this._step(step));
      }
    }
    _runLegacy(item) {
      if (item.error) {
        this._schedule(item.delay ?? 40, () => {
          if (this.onerror) this.onerror({ error: item.error });
          this._endOnce();
        });
        return;
      }
      if (item.speechstart) this._schedule(item.speechStartDelay ?? 20, () => { if (this.onspeechstart) this.onspeechstart({}); });
      const delay = item.delay ?? 40;
      if (item.interim !== undefined) {
        this._schedule(delay, () => {
          if (this.onresult) this.onresult({ results: [makeResult([{ transcript: item.interim, confidence: item.interimConfidence ?? 0.9 }], false)] });
        });
      }
      const hasFinal = item.final !== undefined || item.finals !== undefined || item.alternatives !== undefined;
      if (hasFinal) {
        this._schedule(delay + (item.finalDelay ?? (item.interim !== undefined ? 50 : 0)), () => {
          const results = [];
          if (item.alternatives !== undefined) results.push(makeResult(normalizeAlternatives(item.alternatives), true, item.confidence));
          if (item.final !== undefined) results.push(makeResult([{ transcript: item.final, confidence: item.confidence ?? 0.9 }], true));
          if (item.finals !== undefined) for (const transcript of item.finals) results.push(makeResult([{ transcript, confidence: item.confidence ?? 0.9 }], true));
          if (this.onresult) this.onresult({ results });
          this._endOnce();
        });
      } else if (item.endAfter !== undefined) {
        this._schedule(delay + item.endAfter, () => this._endOnce());
      }
    }
    start() {
      if (this._alive) throw new Error('already started');
      this._alive = true;
      this._ended = false;
      state.starts.push({
        lang: this.lang,
        continuous: this.continuous,
        interimResults: this.interimResults,
        maxAlternatives: this.maxAlternatives,
      });
      const item = state.queue.shift() || {};
      if (Array.isArray(item.steps)) this._runSteps(item.steps);
      else this._runLegacy(item);
    }
    stop() {
      if (this._ended) return;
      this._alive = false;
      this._clearTimers();
      setTimeout(() => this._endOnce(), 0);
    }
    abort() {
      this._alive = false;
      this._clearTimers();
      setTimeout(() => this._endOnce(), 0);
    }
  }
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, writable: true, value: MockSpeechRecognition });
  try { Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, writable: true, value: MockSpeechRecognition }); } catch {}
})();`;

export async function installSpeechMock(cdp) {
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: SPEECH_MOCK_SOURCE });
  await cdp.evaluate(SPEECH_MOCK_SOURCE);
}

export async function queueSpeech(cdp, ...items) {
  await cdp.evaluate(`window.__ASR_MOCK__.queue.push(...${JSON.stringify(items)})`);
  return items.length;
}

export async function clearSpeechQueue(cdp) {
  await cdp.evaluate('window.__ASR_MOCK__.queue.length = 0');
}

export async function speechStarts(cdp) {
  return cdp.evaluate('window.__ASR_MOCK__?.starts ?? []');
}

export async function speechQueueLength(cdp) {
  return cdp.evaluate('window.__ASR_MOCK__?.queue.length ?? -1');
}
