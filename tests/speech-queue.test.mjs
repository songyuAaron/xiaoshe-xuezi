import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeechQueue } from '../src/lib/speechQueue.ts';

function makeHarness({ supported = true, cancelDelayMs = 140 } = {}) {
  let clock = 0;
  let nextTimer = 1;
  const timers = new Map();
  const events = [];
  const logs = [];
  const callbacksByKey = new Map();
  const scheduler = {
    setTimeout(callback, delay) {
      const id = nextTimer++;
      timers.set(id, { callback, at: clock + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  const backend = {
    supported,
    cancel() {
      events.push({ type: 'cancel', at: clock });
    },
    speak(request, callbacks) {
      events.push({ type: 'speak', at: clock, key: request.key, text: request.text, lang: request.lang });
      callbacksByKey.set(request.key, callbacks);
      callbacks.onStart?.();
    },
  };
  const queue = createSpeechQueue({
    backend,
    scheduler,
    cancelDelayMs,
    now: () => clock,
    log: (entry) => logs.push(entry),
  });

  function advance(ms) {
    const end = clock + ms;
    for (let guard = 0; guard < 100; guard += 1) {
      let next = null;
      for (const [id, timer] of timers) {
        if (timer.at <= end && (!next || timer.at < next.at)) next = { id, ...timer };
      }
      if (!next) break;
      timers.delete(next.id);
      clock = next.at;
      next.callback();
    }
    clock = end;
  }

  function request(overrides = {}) {
    return {
      key: 'word',
      text: '水',
      lang: 'zh-CN',
      kind: 'word',
      source: 'manual',
      priority: 3,
      ...overrides,
    };
  }

  return { queue, events, logs, timers, callbacksByKey, advance, request, get now() { return clock; } };
}

test('cancel → 140ms 延迟 → speak：顺序和延迟都正确，且日志记录 text/lang', () => {
  const h = makeHarness();
  assert.equal(h.queue.enqueue(h.request()), 'scheduled');
  assert.deepEqual(h.events.map((entry) => entry.type), ['cancel'], '入队后先 cancel 当前说话');
  h.advance(139);
  assert.deepEqual(h.events.map((entry) => entry.type), ['cancel'], '不立即 speak，避免 Chrome 丢句');
  h.advance(1);
  assert.deepEqual(h.events.map((entry) => entry.type), ['cancel', 'speak']);
  const spoken = h.events.at(-1);
  assert.equal(spoken.text, '水');
  assert.equal(spoken.lang, 'zh-CN');
  assert.equal(spoken.at, 140);
  const log = h.logs.find((entry) => entry.action === 'speak');
  assert.equal(log.text, '水');
  assert.equal(log.lang, 'zh-CN');
  assert.equal(log.kind, 'word');
  assert.equal(log.source, 'manual');
});

test('同级的第二句不会丢：第一句 onend 后取消并延迟播放第二句', () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  h.advance(140);
  assert.equal(h.events.at(-1).type, 'speak');
  h.queue.enqueue(h.request({ key: 'example', text: '小花口渴了，要喝水。', kind: 'example' }));
  assert.equal(h.events.filter((entry) => entry.type === 'speak').length, 1, '第二句排队，不立即打断');
  const first = h.callbacksByKey.get('word');
  first.onEnd();
  h.advance(139);
  assert.equal(h.events.filter((entry) => entry.type === 'speak').length, 1);
  h.advance(1);
  const speaks = h.events.filter((entry) => entry.type === 'speak');
  assert.equal(speaks.length, 2);
  assert.equal(speaks[1].text, '小花口渴了，要喝水。');
  assert.equal(speaks[1].lang, 'zh-CN');
  const cancels = h.events.filter((entry) => entry.type === 'cancel');
  assert.ok(cancels.length >= 2, '第二句前也先 cancel 再延迟 speak');
});

test('优先级：手动点读会抢占正在播放的引导，并丢掉过期的排队引导；旧 onend 不会补播', () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'guide-home', text: '点一点小朋友的头像', kind: 'guide', source: 'guide', priority: 1 }));
  h.advance(140);
  assert.equal(h.events.at(-1).text, '点一点小朋友的头像');
  h.queue.enqueue(h.request({ key: 'guide-stale', text: '过期引导', kind: 'guide', source: 'guide', priority: 1 }));
  assert.equal(h.queue.enqueue(h.request({ key: 'word', text: '水', kind: 'word', source: 'manual', priority: 3 })), 'preempted');
  assert.equal(h.queue.hasContentSpeaking(), true);
  assert.equal(h.queue.getState().pending.some((entry) => entry.key === 'guide-stale'), false, '低优过期引导被清理');
  h.advance(140);
  const speaks = h.events.filter((entry) => entry.type === 'speak');
  assert.equal(speaks.at(-1).text, '水');
  assert.equal(speaks.at(-1).lang, 'zh-CN');
  const beforeStale = h.events.length;
  h.callbacksByKey.get('guide-home').onEnd(); // 旧 utterance 的晚到 onend 不能触发重复播放
  h.advance(500);
  assert.equal(h.events.length, beforeStale);
  assert.ok(h.logs.some((entry) => entry.action === 'cancel' && entry.reason === 'preempted'));
});

test('引导取消只清 guide，不清正在手动朗读的词；并移除排队中的引导', () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: '水', kind: 'word', source: 'manual', priority: 3 }));
  h.advance(140);
  assert.equal(h.events.at(-1).type, 'speak');
  const cancelCount = h.events.filter((entry) => entry.type === 'cancel').length;
  h.queue.enqueue(h.request({ key: 'guide-old', text: '引导', kind: 'guide', source: 'guide', priority: 1 }));
  h.queue.enqueue(h.request({ key: 'guide-older', text: '又一句引导', kind: 'guide', source: 'guide', priority: 1 }));
  assert.equal(h.queue.getState().pending.length, 2);
  h.queue.cancelKind('guide');
  assert.equal(h.queue.getState().pending.length, 0);
  assert.equal(h.queue.getState().current?.text, '水', '当前单词没被取消');
  assert.equal(h.events.filter((entry) => entry.type === 'cancel').length, cancelCount, '不应调用底层 cancel 掐断词');
  h.callbacksByKey.get('word').onEnd();
  h.advance(300);
  assert.equal(h.events.filter((entry) => entry.type === 'speak').length, 1, '取消的引导不会补播');
});

test('不支持 speechSynthesis：入队静默 skipped，不调用 cancel/speak，不抛错，日志有 unsupported', () => {
  const h = makeHarness({ supported: false });
  assert.equal(h.queue.enqueue(h.request()), 'skipped');
  assert.deepEqual(h.events, []);
  assert.equal(h.timers.size, 0);
  assert.ok(h.logs.some((entry) => entry.action === 'skip' && entry.reason === 'unsupported' && entry.text === '水' && entry.lang === 'zh-CN'));
  assert.equal(h.queue.hasContentSpeaking(), false);
});

test('没有收到 onend 时用兜底时长释放队列，排队句仍会播放；支持语言 en-US', () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: 'water', lang: 'en-US', kind: 'word' }));
  h.advance(140);
  assert.equal(h.events.at(-1).lang, 'en-US');
  h.queue.enqueue(h.request({ key: 'example', text: 'I drink water.', lang: 'en-US', kind: 'example' }));
  // 'water' = 5 字 → 兜底 1500 + 5*90 = 1950ms，但最短 2500ms。
  h.advance(2500);
  h.advance(140);
  const speaks = h.events.filter((entry) => entry.type === 'speak');
  assert.equal(speaks.length, 2);
  assert.equal(speaks[1].text, 'I drink water.');
  assert.equal(speaks[1].lang, 'en-US');
});

test('cancelAll 清空当前与排队，并调用一次底层取消；之后可以正常重新入队', () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  h.advance(140);
  h.queue.enqueue(h.request({ key: 'example', text: '例句', kind: 'example' }));
  h.queue.cancelAll('stop-speaking');
  assert.equal(h.queue.getState().current, null);
  assert.equal(h.queue.getState().pending.length, 0);
  const before = h.events.filter((entry) => entry.type === 'speak').length;
  h.advance(500);
  assert.equal(h.events.filter((entry) => entry.type === 'speak').length, before, '清空后不会继续读到旧句');
  h.queue.enqueue(h.request({ key: 'word', text: '火' }));
  h.advance(140);
  assert.equal(h.events.at(-1).text, '火');
});

test('优先级：低优引导不会打断正在朗读的单词，但会在词读完后被保留并播放', () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  h.advance(140);
  assert.equal(h.queue.enqueue(h.request({ key: 'guide', text: '选一选正确的答案', kind: 'guide', source: 'guide', priority: 1 })), 'queued');
  assert.equal(h.events.filter((entry) => entry.type === 'speak').length, 1, '引导不抢正在读的词');
  assert.equal(h.queue.getState().current?.text, '水');
  h.callbacksByKey.get('word').onEnd();
  h.advance(140);
  const speaks = h.events.filter((entry) => entry.type === 'speak');
  assert.equal(speaks.length, 2, '词读完后引导没有被丢');
  assert.equal(speaks[1].text, '选一选正确的答案');
  assert.equal(speaks[1].lang, 'zh-CN');
});
