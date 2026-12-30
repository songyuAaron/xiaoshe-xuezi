import test from 'node:test';
import assert from 'node:assert/strict';

const local = new Map();
let oscillatorStarts = 0;
let cancellationRequests = 0;

class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  resume() {
    return Promise.resolve();
  }
  createOscillator() {
    return {
      type: '',
      frequency: { setValueAtTime() {} },
      connect() {},
      start() { oscillatorStarts += 1; },
      stop() {},
    };
  }
  createGain() {
    return {
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
    };
  }
}

globalThis.window = {
  localStorage: {
    getItem: (key) => local.get(key) ?? null,
    setItem: (key, value) => local.set(key, value),
  },
  AudioContext: FakeAudioContext,
  speechSynthesis: { cancel: () => { cancellationRequests += 1; } },
};

const audio = await import('../src/lib/audio.ts');
const { soundGateOpen } = audio;

test('音效开关持久化：静音后不产生振荡器，取消语音，解除后可发声', () => {
  assert.equal(audio.getMuted(), false);
  audio.setMuted(true);
  assert.equal(local.get('xiaoshe.xuezi.muted.v1'), '1');
  assert.ok(cancellationRequests >= 1, '静音会取消正在播的语音');
  audio.playSound('click');
  assert.equal(oscillatorStarts, 0);
  audio.setMuted(false);
  assert.equal(local.get('xiaoshe.xuezi.muted.v1'), '0');
  audio.playSound('click');
  assert.ok(oscillatorStarts > 0, '解除静音后可发声');
});

test('节奏节流：28ms 内连续播放会被跳过，间隔足够后恢复', async () => {
  assert.equal(soundGateOpen(100, 110), false);
  assert.equal(soundGateOpen(100, 128), true);
  audio.setMuted(false);
  // 让上一测试的音效时间戳出窗口。
  await new Promise((resolve) => setTimeout(resolve, 40));
  const before = oscillatorStarts;
  audio.playSound('click');
  const afterFirst = oscillatorStarts;
  audio.playSound('click');
  assert.equal(oscillatorStarts, afterFirst, '瞬时连点不会叠加爆音');
  assert.ok(afterFirst > before);
  await new Promise((resolve) => setTimeout(resolve, 40));
  audio.playSound('click');
  assert.ok(oscillatorStarts > afterFirst, '节流窗口过后恢复发声');
});

