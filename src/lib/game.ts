import type { Direction, Plan, PlanItem } from '../types';

export const BOARD_COLS = 9;
export const BOARD_ROWS = 7;
export const TICK_MS = 330;

export interface Cell {
  x: number;
  y: number;
}

export const INITIAL_SNAKE: Cell[] = [
  { x: 4, y: 3 },
  { x: 3, y: 3 },
  { x: 2, y: 3 },
];

export const DIRECTION_VECTOR: Record<Direction, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

export type GamePhase = 'empty' | 'ready' | 'moving' | 'homecoming' | 'sleep' | 'summary';

export interface GameNotice {
  id: number;
  text: string;
  tone: 'wall' | 'self' | 'turn';
}

export interface GameState {
  phase: GamePhase;
  snake: Cell[];
  direction: Direction;
  queued: Direction[];
  auto: boolean;
  started: boolean;
  fruit: Cell | null;
  queue: PlanItem[];
  modalItem: PlanItem | null;
  fullness: number;
  targetTotal: number;
  stats: { new: number; review: number };
  newWords: string[];
  notice: GameNotice | null;
  bump: number;
}

export type GameAction =
  | { type: 'START' }
  | { type: 'STEER'; direction: Direction }
  | { type: 'TICK' }
  | { type: 'CONSUME' }
  | { type: 'REQUEUE' }
  | { type: 'CLEAR_NOTICE'; id: number }
  | { type: 'HOMECOMING_SLEEP' }
  | { type: 'HOMECOMING_SETTLE' };

let noticeCounter = 0;
function notice(text: string, tone: GameNotice['tone']): GameNotice {
  noticeCounter += 1;
  return { id: noticeCounter, text, tone };
}

function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

function containsCell(cells: Cell[], cell: Cell): boolean {
  return cells.some((entry) => sameCell(entry, cell));
}

/** 随机把知识果放在空闲格；优先离蛇头远一点，避免一出生就撞到。 */
export function spawnFruit(snake: Cell[], random: () => number = Math.random): Cell | null {
  const free: Cell[] = [];
  for (let y = 0; y < BOARD_ROWS; y += 1) {
    for (let x = 0; x < BOARD_COLS; x += 1) {
      if (!containsCell(snake, { x, y })) free.push({ x, y });
    }
  }
  if (free.length === 0) return null;
  const head = snake[0];
  const far = free.filter((cell) => Math.abs(cell.x - head.x) + Math.abs(cell.y - head.y) >= 4);
  const pool = far.length > 0 ? far : free;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

export function createInitialGame(plan: Plan): GameState {
  const queue = [...plan.items];
  const empty = queue.length === 0;
  const snake = INITIAL_SNAKE.map((cell) => ({ ...cell }));
  return {
    phase: empty ? 'empty' : 'ready',
    snake,
    direction: 'right',
    queued: [],
    auto: false,
    started: false,
    fruit: empty ? null : spawnFruit(snake),
    queue,
    modalItem: null,
    fullness: 0,
    targetTotal: queue.length,
    stats: { new: 0, review: 0 },
    newWords: [],
    notice: null,
    bump: 0,
  };
}

function applyConsume(state: GameState): GameState {
  const done = state.modalItem;
  if (!done) return state;
  const nextQueue = state.queue.slice(1);
  const tail = state.snake[state.snake.length - 1] ?? state.snake[0];
  // 多吃一口，身体就长一节：先在尾巴处加一节，下一次移动时会自然拉开。
  const snake = [...state.snake, { ...tail }];
  const stats = {
    new: state.stats.new + (done.mode === 'new' ? 1 : 0),
    review: state.stats.review + (done.mode === 'review' ? 1 : 0),
  };
  const newWords =
    done.mode === 'new' && done.knowledge?.word
      ? [...state.newWords, done.knowledge.word]
      : state.newWords;
  const fullness = state.fullness + 1;

  if (nextQueue.length === 0) {
    return {
      ...state,
      phase: 'homecoming',
      snake,
      queue: [],
      modalItem: null,
      fruit: null,
      auto: false,
      queued: [],
      fullness,
      stats,
      newWords,
      notice: null,
    };
  }

  return {
    ...state,
    phase: 'moving',
    snake,
    queue: nextQueue,
    modalItem: null,
    fruit: spawnFruit(snake),
    auto: true,
    queued: [],
    fullness,
    stats,
    newWords,
    notice: null,
  };
}

function applyRequeue(state: GameState): GameState {
  if (!state.modalItem || state.queue.length === 0) return state;
  const [current, ...rest] = state.queue;
  const queue = rest.length ? [...rest, current] : [current];
  return {
    ...state,
    phase: 'moving',
    queue,
    modalItem: null,
    fruit: spawnFruit(state.snake),
    auto: true,
    queued: [],
    notice: notice('没关系，这颗知识果先躲一会儿，等下再来找你～', 'turn'),
  };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'START': {
      if (state.phase !== 'ready' || state.queue.length === 0) return state;
      return { ...state, phase: 'moving', auto: true, started: true, notice: null };
    }
    case 'STEER': {
      if (state.phase !== 'ready' && state.phase !== 'moving') return state;
      if (state.modalItem) return state;
      const direction = action.direction;
      const basis = state.queued.length > 0
        ? state.queued[state.queued.length - 1]
        : state.direction;
      if (state.phase === 'ready') {
        if (direction === OPPOSITE_DIRECTION[state.direction]) {
          return {
            ...state,
            notice: notice('小蛇不能直接掉头哦，先朝右边出发，再转个弯吧～', 'turn'),
          };
        }
        if (direction === state.direction) {
          return { ...state, phase: 'moving', auto: true, started: true, notice: null };
        }
        return {
          ...state,
          phase: 'moving',
          auto: true,
          started: true,
          queued: [direction],
          notice: null,
        };
      }
      if (direction === basis) return state;
      if (direction === OPPOSITE_DIRECTION[basis]) {
        return {
          ...state,
          notice: notice('小蛇不能直接掉头哦，先转个弯，再往回走～', 'turn'),
        };
      }
      if (state.queued.length >= 2) return state;
      return {
        ...state,
        auto: true,
        queued: [...state.queued, direction],
        notice: null,
      };
    }
    case 'TICK': {
      if (state.phase !== 'moving' || !state.auto || state.modalItem || !state.queue[0]) {
        return state;
      }
      if (state.snake.length === 0) return state;
      let direction = state.direction;
      let queued = state.queued;
      if (queued.length > 0) {
        direction = queued[0];
        queued = queued.slice(1);
      }
      const head = state.snake[0];
      const vector = DIRECTION_VECTOR[direction];
      const next = { x: head.x + vector.x, y: head.y + vector.y };
      const bumped = (text: string, tone: GameNotice['tone']): GameState => ({
        ...state,
        direction,
        queued: [],
        auto: false,
        bump: state.bump + 1,
        notice: notice(text, tone),
      });

      if (next.x < 0 || next.x >= BOARD_COLS || next.y < 0 || next.y >= BOARD_ROWS) {
        return bumped('哎呀，前面是小花围栏，我们换个方向走吧～', 'wall');
      }

      // 尾巴这一拍会离开，但刚吃完时尾巴会有一节重复，按标准规则检查其余身体更稳妥。
      const body = state.snake.slice(0, -1);
      if (body.some((cell) => sameCell(cell, next))) {
        const resetSnake = INITIAL_SNAKE.map((cell) => ({ ...cell }));
        const keptFruit =
          state.fruit && !containsCell(resetSnake, state.fruit) ? state.fruit : spawnFruit(resetSnake);
        return {
          ...state,
          snake: resetSnake,
          direction: 'right',
          queued: [],
          auto: false,
          fruit: keptFruit,
          bump: state.bump + 1,
          notice: notice('哎呀，不小心咬到小尾巴啦！小蛇重新排好队，我们再来一次～', 'self'),
        };
      }

      if (state.fruit && sameCell(next, state.fruit)) {
        return {
          ...state,
          snake: [next, ...state.snake.slice(0, -1)],
          direction,
          queued: [],
          auto: false,
          modalItem: state.queue[0],
          notice: null,
        };
      }

      return {
        ...state,
        snake: [next, ...state.snake.slice(0, -1)],
        direction,
        queued,
      };
    }
    case 'CONSUME':
      return applyConsume(state);
    case 'REQUEUE':
      return applyRequeue(state);
    case 'CLEAR_NOTICE':
      return state.notice && state.notice.id === action.id ? { ...state, notice: null } : state;
    case 'HOMECOMING_SLEEP':
      return state.phase === 'homecoming' ? { ...state, phase: 'sleep' } : state;
    case 'HOMECOMING_SETTLE':
      return state.phase === 'sleep' ? { ...state, phase: 'summary' } : state;
    default:
      return state;
  }
}

