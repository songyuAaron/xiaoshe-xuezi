import test from 'node:test';
import assert from 'node:assert/strict';
import { createTtsAudioBackend } from '../src/lib/ttsAudioBackend.ts';
import { createSpeechQueue } from '../src/lib/speechQueue.ts';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(predicate, label = 'condition', timeout = 1200) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return;
    await wait(3);
  }
  throw new Error(`等待超时：${label}`);
}

class FakeAudio {
  constructor(url) {
    this.src = url;
    this.preload = '';
    this.volume = 1;
    this.currentTime = 0;
    this.duration = 2.104;
    this.onended = null;
    this.onerror = null;
    this.playCalls = 0;
    this.pauseCalls = 0;
    this.playError = null;
  }
  play() {
    this.playCalls += 1;
    if (this.playError) {
      const error = this.playError;
      this.playError = null;
      return Promise.reject(error);
    }
    return Promise.resolve();
  }
  pause() {
    this.pauseCalls += 1;
  }
  finish() {
    this.currentTime = this.duration;
    this.onended?.();
  }
}

function makeHarness({ loadImpl, fallbackImpl, playErrors = [] } = {}) {
  const audioLogs = [];
  const voiceLogs = [];
  const audios = [];
  const unlockCallbacks = new Set();
  const revokeCalls = [];
  const loaderCalls = [];
  const errors = [...playErrors];
  const fallbackCalls = [];

  const backend = createTtsAudioBackend({
    supported: true,
    loadAudio: async (request, signal) => {
      loaderCalls.push({ request, signal });
      if (loadImpl) return loadImpl(request, signal);
      return {
        url: `blob:fake-${loaderCalls.length}`,
        requestUrl: `/api/tts?text=${encodeURIComponent(request.text)}&lang=${request.lang}&rate=${request.rate.toFixed(2)}`,
        bytes: 96886,
        voice: 'Tingting',
        cache: 'MISS',
        durationMs: 2104,
        revoke: () => revokeCalls.push(request.key),
      };
    },
    makeAudio: (url) => {
      const audio = new FakeAudio(url);
      const nextError = errors.shift();
      if (nextError) audio.playError = nextError;
      audios.push(audio);
      return audio;
    },
    waitForUnlock: (callback) => {
      unlockCallbacks.add(callback);
      return () => unlockCallbacks.delete(callback);
    },
    fallbackSpeech: (request, callbacks) => {
      fallbackCalls.push({ request, callbacks });
      if (fallbackImpl) return fallbackImpl(request, callbacks);
      return null;
    },
    log: (entry) => audioLogs.push(entry),
    now: () => Date.now(),
  });
  const queue = createSpeechQueue({
    backend,
    cancelDelayMs: 5,
    startTimeoutMs: 800,
    log: (entry) => voiceLogs.push(entry),
  });

  function request(overrides = {}) {
    return {
      key: 'word',
      text: '水',
      lang: 'zh-CN',
      kind: 'word',
      source: 'manual',
      priority: 3,
      rate: 0.82,
      ...overrides,
    };
  }
  return {
    queue,
    backend,
    audios,
    audioLogs,
    voiceLogs,
    loaderCalls,
    revokeCalls,
    fallbackCalls,
    unlockCallbacks,
    fireUnlock() {
      const list = [...unlockCallbacks];
      unlockCallbacks.clear();
      for (const callback of list) callback();
    },
    request,
  };
}

const blockedError = Object.assign(new Error('play() failed because the user did not interact with the document first'), {
  name: 'NotAllowedError',
});

test('服务器 WAV 进入 Audio：真实 play resolve 后记 playing，onended 记 ended 并接下一句', async () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  await until(() => h.audioLogs.some((entry) => entry.state === 'playing'), 'word playing');
  const playing = h.audioLogs.find((entry) => entry.state === 'playing');
  assert.equal(playing.engine, 'server-tts');
  assert.equal(playing.text, '水');
  assert.equal(playing.lang, 'zh-CN');
  assert.match(playing.url, /^\/api\/tts\?text=/);
  assert.equal(playing.bytes, 96886);
  assert.equal(playing.voice, 'Tingting');
  assert.ok(playing.duration > 0);
  assert.equal(h.audios.length, 1);
  assert.equal(h.audios[0].src, 'blob:fake-1');
  assert.equal(h.audios[0].playCalls, 1);
  assert.equal(h.voiceLogs.some((entry) => entry.action === 'speak' && entry.text === '水' && entry.lang === 'zh-CN'), true);

  h.queue.enqueue(h.request({ key: 'example', text: '小花口渴了，要喝水。', kind: 'example' }));
  assert.equal(h.audios.length, 1, '第二句排队，不抢当前音');
  h.audios[0].finish();
  await until(() => h.audioLogs.some((entry) => entry.state === 'ended' && entry.key === 'word'), 'word ended');
  await until(() => h.audioLogs.some((entry) => entry.state === 'playing' && entry.key === 'example'), 'example playing');
  assert.equal(h.audios.length, 2);
  assert.equal(h.audioLogs.find((entry) => entry.state === 'ended' && entry.key === 'word').currentTime, 2.104);
  assert.equal(h.audioLogs.find((entry) => entry.state === 'playing' && entry.key === 'example').text, '小花口渴了，要喝水。');
  assert.deepEqual(h.revokeCalls, ['word']);
});

test('cancelAll 会 pause Audio、revoke blob、记录 cancelled，并且不再触发 ended/下一句', async () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  await until(() => h.audios.length === 1 && h.audios[0].playCalls === 1, 'word audio playing');
  h.queue.cancelAll('muted');
  assert.equal(h.audios[0].pauseCalls, 1);
  assert.equal(h.audios[0].onended, null);
  assert.ok(h.audioLogs.some((entry) => entry.state === 'cancelled' && entry.key === 'word'));
  assert.deepEqual(h.revokeCalls, ['word']);
  const before = h.audioLogs.length;
  await wait(30);
  assert.equal(h.audioLogs.length, before, '取消后不会被旧回调触发 ended');
  assert.equal(h.queue.hasContentSpeaking(), false);
});

test('优先级：播放中的低优引导被手动点读抢占，旧 Audio 被取消，新的手动词开始播放', async () => {
  const h = makeHarness();
  h.queue.enqueue(h.request({ key: 'guide', text: '选一选正确的答案', kind: 'guide', source: 'guide', priority: 1 }));
  await until(() => h.audios.length === 1 && h.audioLogs.some((entry) => entry.state === 'playing' && entry.key === 'guide'), 'guide playing');
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  await until(() => h.audios.length === 2 && h.audioLogs.some((entry) => entry.state === 'playing' && entry.key === 'word'), 'manual word playing');
  assert.equal(h.audios[0].pauseCalls, 1, '引导 Audio 被暂停');
  assert.equal(h.audioLogs.filter((entry) => entry.state === 'playing').map((entry) => entry.key).join(','), 'guide,word');
  assert.ok(h.audioLogs.some((entry) => entry.state === 'cancelled' && entry.key === 'guide'));
});

test('autoplay 被拒：记 blocked、不失败；下一次手势重试，play 成功后才 playing 并 onStart', async () => {
  const h = makeHarness({ playErrors: [blockedError] });
  h.queue.enqueue(h.request({ key: 'auto-word', text: '水', source: 'auto', priority: 2 }));
  await until(() => h.audioLogs.some((entry) => entry.state === 'blocked'), 'blocked recorded');
  assert.equal(h.audios[0].playCalls, 1);
  assert.equal(h.audioLogs.some((entry) => entry.state === 'playing'), false);
  assert.equal(h.voiceLogs.some((entry) => entry.action === 'skip' && entry.reason === 'speech-error'), false);
  assert.equal(h.queue.hasContentSpeaking(), true, 'blocked 期间当前请求还在队列里');
  await wait(20);
  assert.equal(h.audios[0].playCalls, 1, '不会自动疯狂重试');
  h.fireUnlock();
  await until(() => h.audioLogs.some((entry) => entry.state === 'playing'), 'retry playing');
  assert.equal(h.audios[0].playCalls, 2);
  h.audios[0].finish();
  await until(() => h.audioLogs.some((entry) => entry.state === 'ended'), 'ended after retry');
  assert.equal(h.queue.hasContentSpeaking(), false);
});

test('/api/tts 失败链：先回退 speechSynthesis（有 voices 才拿到 cleanup），日志 engine=speechSynthesis', async () => {
  let fallbackCalls = 0;
  const h = makeHarness({
    loadImpl: async () => { throw new Error('tts-http-503'); },
    fallbackImpl: (request, callbacks) => {
      fallbackCalls += 1;
      setTimeout(() => callbacks.onStart?.(), 0);
      setTimeout(() => callbacks.onEnd(), 15);
      return () => { fallbackCalls += 100; };
    },
  });
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  await until(() => h.audioLogs.some((entry) => entry.state === 'ended' && entry.engine === 'speechSynthesis'), 'fallback ended');
  assert.equal(h.audios.length, 0, '服务器失败时没有创建 Audio');
  assert.ok(h.audioLogs.some((entry) => entry.state === 'tts-error'));
  assert.ok(h.audioLogs.some((entry) => entry.state === 'fallback'));
  assert.ok(h.audioLogs.some((entry) => entry.state === 'playing' && entry.engine === 'speechSynthesis'));
  assert.equal(fallbackCalls >= 1, true);
});

test('没有可用 voices 且 /api/tts 失败：fallbackSpeech 返回 null → fallback-unavailable + 队列 onError 释放', async () => {
  const h = makeHarness({
    loadImpl: async () => { throw new Error('tts-http-503'); },
    fallbackImpl: () => null,
  });
  h.queue.enqueue(h.request({ key: 'word', text: '水' }));
  await until(() => h.audioLogs.some((entry) => entry.state === 'fallback-unavailable'), 'fallback unavailable');
  await until(() => h.queue.hasContentSpeaking() === false, 'queue released');
  assert.ok(h.voiceLogs.some((entry) => entry.action === 'skip' && entry.reason === 'speech-error'));
  assert.equal(h.audios.length, 0);
});
