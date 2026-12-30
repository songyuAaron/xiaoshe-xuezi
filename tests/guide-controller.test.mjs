import test from 'node:test';
import assert from 'node:assert/strict';
import { createGuideController } from '../src/lib/guideController.ts';

function makeHarness(overrides = {}) {
  const calls = { speak: [], cancel: 0 };
  const storage = new Map();
  let now = 1000;
  const backend = {
    supported: true,
    speak(text, options) {
      calls.speak.push({ text, options });
    },
    cancel() {
      calls.cancel += 1;
    },
  };
  const state = { muted: false, wordSpeaking: false };
  const entries = [];
  const controller = createGuideController({
    backend: overrides.backend ?? backend,
    storage:
      overrides.storage === undefined
        ? {
            getItem: (key) => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
          }
        : overrides.storage,
    isMuted: () => state.muted,
    isWordSpeaking: () => state.wordSpeaking,
    now: () => now,
    log: (entry) => entries.push(entry),
    storageKey: overrides.storageKey ?? 'test.guide',
  });
  return { controller, calls, storage, state, entries, setNow: (value) => { now = value; } };
}

test('默认开启并持久化；关闭后不 speak 且会 cancel，重新打开后下一步才播', () => {
  const { controller, calls, storage, entries } = makeHarness();
  assert.equal(controller.getEnabled(), true);
  controller.unlock();
  assert.equal(controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'speak');
  assert.equal(calls.speak.length, 1);
  assert.equal(calls.speak[0].options.lang, 'zh-CN');
  assert.ok(calls.speak[0].options.rate >= 0.9 && calls.speak[0].options.rate <= 1.0);
  assert.ok(calls.speak[0].options.pitch >= 1.05 && calls.speak[0].options.pitch <= 1.15);

  controller.setEnabled(false);
  assert.equal(storage.get('test.guide'), '0');
  assert.equal(controller.getEnabled(), false);
  const before = calls.speak.length;
  assert.equal(controller.announce('game', '用方向键或下面的按钮，带小蛇去找发光的知识果'), 'disabled');
  assert.equal(calls.speak.length, before, '关闭语音引导后不再调用 speak');
  assert.ok(entries.some((entry) => entry.action === 'skip' && entry.reason === 'disabled'));
  assert.ok(calls.cancel >= 1);

  controller.setEnabled(true);
  assert.equal(storage.get('test.guide'), '1');
  assert.equal(calls.speak.length, before, '重新打开不会立刻偷跑上一句');
  assert.equal(controller.announce('game', '用方向键或下面的按钮，带小蛇去找发光的知识果'), 'speak');
});

test('首次手势前 locked；unlock 补播当前文字；同一步骤不重复，新步骤会先 cancel', () => {
  const { controller, calls, entries } = makeHarness();
  assert.equal(controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'locked');
  assert.equal(calls.speak.length, 0);
  controller.unlock();
  assert.equal(controller.isUnlocked(), true);
  assert.equal(calls.speak.length, 1, '第一次手势后补播待播的首页引导');
  assert.equal(calls.speak[0].text, '点一点小朋友的头像，选一选今天和谁一起学吧');
  assert.ok(entries.some((entry) => entry.action === 'unlock'));

  assert.equal(controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'same-step');
  assert.equal(calls.speak.length, 1, '同一步只自动播一次');

  const cancelledBefore = calls.cancel;
  assert.equal(controller.announce('quiz', '选一选正确的答案，答对了小蛇就能吃掉它'), 'speak');
  assert.equal(calls.speak.length, 2);
  assert.ok(calls.cancel > cancelledBefore, '换步骤前取消上一条');
  assert.equal(controller.replay(), 'speak');
  assert.equal(calls.speak.length, 3, '重听按钮可重播同一步');
});

test('静音优先于任何语音；静音与语音引导关闭互不改变', () => {
  const { controller, calls, state, entries } = makeHarness();
  controller.unlock();
  state.muted = true;
  assert.equal(controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'muted');
  assert.equal(calls.speak.length, 0);
  assert.equal(controller.getEnabled(), true, '静音只影响发声，不关闭语音引导开关');
  assert.ok(entries.some((entry) => entry.action === 'skip' && entry.reason === 'muted'));
  state.muted = false;
  assert.equal(controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'speak');
});

test('读词 TTS 优先：不抢读词；读完后同一步可以补播', () => {
  const { controller, calls, state, entries } = makeHarness();
  controller.unlock();
  state.wordSpeaking = true;
  assert.equal(controller.announce('quiz', '选一选正确的答案，答对了小蛇就能吃掉它'), 'word-priority');
  assert.equal(calls.speak.length, 0);
  assert.ok(entries.some((entry) => entry.reason === 'word-priority'));
  state.wordSpeaking = false;
  assert.equal(controller.announce('quiz', '选一选正确的答案，答对了小蛇就能吃掉它'), 'speak');
  assert.equal(calls.speak.length, 1);
});

test('不支持 speechSynthesis：静默回退，不抛错、不调用 speak，文字仍由界面显示', () => {
  const { controller, calls, entries } = makeHarness({
    backend: { supported: false, speak() { throw new Error('不应调用'); }, cancel() {} },
  });
  controller.unlock();
  assert.equal(controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'unsupported');
  assert.equal(calls.speak.length, 0);
  assert.equal(controller.getCurrent()?.text, '点一点小朋友的头像，选一选今天和谁一起学吧');
  assert.ok(entries.some((entry) => entry.reason === 'unsupported'));
  assert.doesNotThrow(() => controller.stop());
});

test('存储被禁用/抛错时仍可工作；读取到 0 时默认关闭；stop 取消并允许同一步重播', () => {
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  };
  const first = makeHarness({ storage: throwing });
  assert.equal(first.controller.getEnabled(), true);
  assert.doesNotThrow(() => first.controller.setEnabled(false));
  first.controller.unlock();
  assert.equal(first.controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'disabled');

  const storage = new Map([['test.guide', '0']]);
  const second = makeHarness({
    storage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  });
  assert.equal(second.controller.getEnabled(), false);
  const third = makeHarness();
  third.controller.unlock();
  assert.equal(third.controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'speak');
  third.controller.stop();
  assert.ok(third.calls.cancel > 0);
  assert.equal(third.controller.announce('home', '点一点小朋友的头像，选一选今天和谁一起学吧'), 'speak');
});

