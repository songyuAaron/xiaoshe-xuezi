import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_SNAKE,
  createInitialGame,
  gameReducer,
  spawnFruit,
} from '../src/lib/game.ts';

function knowledge(id, word, emoji = '🍎') {
  return {
    id,
    type: 'hanzi',
    word,
    phonetic: 'pīn yīn',
    meaning: `意思 ${word}`,
    example: `例句 ${word}`,
    emoji,
    category: '测试',
    difficulty: 1,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

function item(id, mode = 'new', reason = mode === 'new' ? 'new' : 'due') {
  const word = { a: '大', b: '小', c: '人' }[id] ?? id;
  return {
    knowledgeId: id,
    mode,
    reason,
    language: 'hanzi',
    questionType: 'pinyin',
    knowledge: knowledge(id, word, '🍎'),
  };
}

function plan(items) {
  return {
    studentId: 's_test',
    generatedAt: new Date(0).toISOString(),
    dayKey: '2026-12-22',
    timeZone: 'Asia/Shanghai',
    items,
    counts: {
      total: items.length,
      new: items.filter((entry) => entry.mode === 'new').length,
      review: items.filter((entry) => entry.mode === 'review').length,
      due: items.filter((entry) => entry.reason === 'due').length,
      weak: items.filter((entry) => entry.reason === 'weak').length,
      dueAvailable: 0,
      newAvailable: 0,
      learnedToday: 0,
      dailyNew: 3,
      reviewLimit: 4,
    },
    policy: { intervalsDays: [1, 2, 4, 7, 15, 30], maxLevel: 6, wrongDelayMinutes: 10 },
  };
}

function safeState(items) {
  const initial = createInitialGame(plan(items));
  return { ...initial, fruit: { x: 0, y: 0 } };
}

test('开局：ready、3 节蛇、0 饱食度，知识果不落在蛇身上', () => {
  const state = createInitialGame(plan([item('a'), item('b')]));
  assert.equal(state.phase, 'ready');
  assert.deepEqual(state.snake, INITIAL_SNAKE);
  assert.equal(state.targetTotal, 2);
  assert.equal(state.fullness, 0);
  assert.ok(state.fruit);
  assert.ok(!state.snake.some((cell) => cell.x === state.fruit.x && cell.y === state.fruit.y));
});

test('START 与 STEER：出发后逐格向上；直接掉头被拒绝并给温和提醒', () => {
  let state = safeState([item('a')]);
  state = gameReducer(state, { type: 'STEER', direction: 'left' });
  assert.equal(state.phase, 'ready', '开局不能直接反向撞向自己的脖子');
  assert.ok(state.notice?.text.includes('掉头'));
  state = gameReducer(state, { type: 'START' });
  assert.equal(state.phase, 'moving');
  assert.equal(state.auto, true);
  assert.equal(state.started, true);
  state = gameReducer(state, { type: 'STEER', direction: 'left' });
  assert.equal(state.queued.length, 0);
  assert.ok(state.notice?.text.includes('掉头'));
  state = gameReducer(state, { type: 'STEER', direction: 'up' });
  assert.deepEqual(state.queued, ['up']);
  state = gameReducer(state, { type: 'TICK' });
  assert.equal(state.direction, 'up');
  assert.deepEqual(state.snake[0], { x: 4, y: 2 });
});

test('TICK：蛇头撞到知识果会停下、进入弹窗但不立刻吃果', () => {
  let state = safeState([item('a'), item('b')]);
  state = { ...state, phase: 'moving', auto: true, started: true, fruit: { x: 5, y: 3 }, direction: 'right' };
  state = gameReducer(state, { type: 'TICK' });
  assert.equal(state.auto, false);
  assert.equal(state.modalItem?.knowledgeId, 'a');
  assert.equal(state.fullness, 0, '还没答题，不能先加饱食度');
  assert.equal(state.queue.length, 2, '答对前不弹走题目');
  assert.equal(state.snake.length, 3);
  assert.deepEqual(state.snake[0], { x: 5, y: 3 });
});

test('CONSUME：新学答对后才吃饱 +1、蛇身 +1、队首前进', () => {
  let state = safeState([item('a', 'new'), item('b', 'new')]);
  state = {
    ...state,
    phase: 'moving',
    auto: false,
    started: true,
    queue: state.queue,
    modalItem: item('a', 'new'),
    fruit: null,
    snake: [{ x: 5, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 3 }],
  };
  const beforeLength = state.snake.length;
  state = gameReducer(state, { type: 'CONSUME' });
  assert.equal(state.fullness, 1);
  assert.deepEqual(state.stats, { new: 1, review: 0 });
  assert.deepEqual(state.newWords, ['大']);
  assert.equal(state.snake.length, beforeLength + 1);
  assert.equal(state.queue.length, 1);
  assert.equal(state.modalItem, null);
  assert.equal(state.phase, 'moving');
  assert.equal(state.auto, true);
  assert.ok(state.fruit, '下一题应该生成新的知识果');
  assert.ok(!state.snake.some((cell) => cell.x === state.fruit.x && cell.y === state.fruit.y));
});

test('复习答对只加复习计数；最后一口后进入 homecoming，再 sleep/summary', () => {
  let state = safeState([item('a', 'review')]);
  state = {
    ...state,
    phase: 'moving',
    auto: false,
    started: true,
    modalItem: item('a', 'review'),
    fruit: null,
  };
  state = gameReducer(state, { type: 'CONSUME' });
  assert.equal(state.fullness, 1);
  assert.deepEqual(state.stats, { new: 0, review: 1 });
  assert.deepEqual(state.newWords, []);
  assert.equal(state.phase, 'homecoming');
  assert.equal(state.queue.length, 0);
  assert.equal(state.modalItem, null);
  assert.equal(state.fruit, null);
  assert.equal(gameReducer(state, { type: 'HOMECOMING_SETTLE' }).phase, 'homecoming', '不能跳过睡觉');
  state = gameReducer(state, { type: 'HOMECOMING_SLEEP' });
  assert.equal(state.phase, 'sleep');
  state = gameReducer(state, { type: 'HOMECOMING_SETTLE' });
  assert.equal(state.phase, 'summary');
  assert.equal(gameReducer(state, { type: 'START' }).phase, 'summary', '结算后不再接受出发');
});

test('REQUEUE：复习答错把当前题移到队尾、不扣饱食度、不缩短蛇身', () => {
  let state = safeState([item('a', 'review'), item('b', 'review'), item('c', 'review')]);
  const snakeBefore = state.snake.map((cell) => ({ ...cell }));
  state = {
    ...state,
    phase: 'moving',
    auto: false,
    started: true,
    modalItem: item('a', 'review'),
    fullness: 0,
    queue: state.queue,
  };
  state = gameReducer(state, { type: 'REQUEUE' });
  assert.deepEqual(state.queue.map((entry) => entry.knowledgeId), ['b', 'c', 'a']);
  assert.equal(state.modalItem, null);
  assert.equal(state.fullness, 0);
  assert.equal(state.stats.review, 0);
  assert.deepEqual(state.snake, snakeBefore);
  assert.equal(state.auto, true);
  assert.ok(state.notice?.text.includes('知识果'));
});

test('REQUEUE：只有一道题时仍是同一题，换一个新位置的果实', () => {
  let state = safeState([item('a', 'review')]);
  state = {
    ...state,
    phase: 'moving',
    auto: false,
    started: true,
    modalItem: item('a', 'review'),
    fruit: null,
  };
  state = gameReducer(state, { type: 'REQUEUE' });
  assert.deepEqual(state.queue.map((entry) => entry.knowledgeId), ['a']);
  assert.equal(state.modalItem, null);
  assert.ok(state.fruit);
  assert.ok(!state.snake.some((cell) => cell.x === state.fruit.x && cell.y === state.fruit.y));
});

test('TICK：撞到围栏只停住并提醒，不结束游戏、不扣饱食度', () => {
  let state = safeState([item('a')]);
  state = {
    ...state,
    phase: 'moving',
    auto: true,
    started: true,
    direction: 'right',
    snake: [{ x: 8, y: 3 }, { x: 7, y: 3 }, { x: 6, y: 3 }],
    fruit: { x: 0, y: 0 },
  };
  state = gameReducer(state, { type: 'TICK' });
  assert.equal(state.phase, 'moving');
  assert.equal(state.auto, false);
  assert.equal(state.fullness, 0);
  assert.equal(state.modalItem, null);
  assert.ok(state.notice?.text.includes('围栏'));
  assert.deepEqual(state.snake[0], { x: 8, y: 3 });
  assert.equal(state.bump, 1);
});

test('TICK：咬到自己的身体时重置队列到初始位置，不扣饱食度、不 game over', () => {
  let state = safeState([item('a')]);
  state = {
    ...state,
    phase: 'moving',
    auto: true,
    started: true,
    direction: 'right',
    // (3,2) 是第二节身体；下一拍会咬到自己。
    snake: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 2, y: 3 }],
    fullness: 2,
    fruit: { x: 0, y: 0 },
  };
  state = gameReducer(state, { type: 'TICK' });
  assert.equal(state.phase, 'moving');
  assert.equal(state.auto, false);
  assert.equal(state.fullness, 2, '已有饱食度不因自撞被扣');
  assert.deepEqual(state.snake, INITIAL_SNAKE);
  assert.equal(state.direction, 'right');
  assert.ok(state.notice?.text.includes('小尾巴'));
  assert.ok(state.bump >= 1);
  assert.ok(state.fruit);
});

test('吃完后继续走：尾部重复节随移动自然拉开，蛇身长度稳定', () => {
  let state = safeState([item('a'), item('b')]);
  state = {
    ...state,
    phase: 'moving',
    auto: false,
    started: true,
    modalItem: item('a'),
    snake: [{ x: 5, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 3 }],
  };
  state = gameReducer(state, { type: 'CONSUME' });
  assert.equal(state.snake.length, 4);
  state = { ...state, direction: 'up', auto: true, fruit: { x: 0, y: 6 } };
  state = gameReducer(state, { type: 'TICK' });
  assert.equal(state.snake.length, 4, '新增的一节保留下来');
  assert.deepEqual(state.snake[0], { x: 5, y: 2 });
  assert.equal(new Set(state.snake.map((cell) => `${cell.x},${cell.y}`)).size, 4, '重复尾节被下一拍移走');
});

test('spawnFruit 永远避开蛇身；棋盘被占满时返回 null 而不崩溃', () => {
  const snake = INITIAL_SNAKE;
  for (let index = 0; index < 30; index += 1) {
    const fruit = spawnFruit(snake, () => index / 30);
    assert.ok(fruit);
    assert.ok(!snake.some((cell) => cell.x === fruit.x && cell.y === fruit.y));
  }
  const full = [];
  for (let y = 0; y < 7; y += 1) for (let x = 0; x < 9; x += 1) full.push({ x, y });
  assert.equal(spawnFruit(full), null);
});

