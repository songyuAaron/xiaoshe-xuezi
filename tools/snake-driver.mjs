import { sleep } from './cdp.mjs';

const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
const VECTORS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** 在 Node 侧用真实方向按钮走出一串安全的步子：每一步都重新读取棋盘并 BFS。 */
export function nextDirection(snapshot) {
  const { grid, snake, fruit } = snapshot;
  if (!fruit || !snake?.length) return null;
  const blocked = new Set(snake.slice(0, -1).map((cell) => `${cell.x},${cell.y}`));
  const target = `${fruit.x},${fruit.y}`;
  const start = `${snake[0].x},${snake[0].y}`;
  const queue = [{ x: snake[0].x, y: snake[0].y, first: null }];
  const seen = new Set([start]);
  while (queue.length > 0) {
    const current = queue.shift();
    for (const [name, [dx, dy]] of Object.entries(VECTORS)) {
      const nx = current.x + dx;
      const ny = current.y + dy;
      if (nx < 0 || ny < 0 || nx >= grid.cols || ny >= grid.rows) continue;
      const key = `${nx},${ny}`;
      if (seen.has(key)) continue;
      if (key !== target && blocked.has(key)) continue;
      const first = current.first ?? name;
      if (key === target) return first;
      seen.add(key);
      queue.push({ x: nx, y: ny, first });
    }
  }
  return null;
}

async function snapshot(cdp) {
  return cdp.evaluate('window.__XIAOSHE__ ? window.__XIAOSHE__.snapshot() : null');
}

/**
 * 驾驶小蛇到当前知识果。每次只动一格、只通过真实 DOM 方向按钮输入。
 * 如果还没“出发”，先按 START。
 */
export async function driveToFruit(cdp, options = {}) {
  const maxIterations = options.maxIterations ?? 120;
  let moves = 0;
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let state = await snapshot(cdp);
    if (!state) throw new Error('页面没有提供只读游戏快照');
    if (state.modal) return { state, moves };

    if (state.phase === 'ready' && !state.started) {
      await cdp.click('[data-testid="start-snake"]');
      await sleep(60);
      state = await snapshot(cdp);
    }
    if (!state || (state.phase !== 'moving' && state.phase !== 'ready')) {
      return { state, moves };
    }
    if (state.fruit === null) {
      throw new Error('棋盘上没有知识果，但也没有弹窗');
    }

    const direction = nextDirection(state);
    if (!direction) throw new Error(`找不到去知识果的安全路线：${JSON.stringify(state.snake)}`);
    const beforeHead = state.snake[0];
    await cdp.click(`[data-testid="dir-${direction}"]`);
    const startedAt = Date.now();
    let moved = false;
    while (Date.now() - startedAt < 1200) {
      await sleep(45);
      const next = await snapshot(cdp);
      if (!next) throw new Error('游戏快照消失了');
      if (next.modal) return { state: next, moves };
      if (next.phase !== 'moving' && next.phase !== 'ready') return { state: next, moves };
      if (next.snake[0].x !== beforeHead.x || next.snake[0].y !== beforeHead.y) {
        moved = true;
        moves += 1;
        break;
      }
    }
    if (!moved) {
      // 可能刚好撞了围栏或自行原地重置；下一轮重新读盘再决定。
      const after = await snapshot(cdp);
      if (after?.modal) return { state: after, moves };
      if (after && after.auto === false) continue;
    }
  }
  throw new Error(`走了 ${maxIterations} 轮还没碰到知识果`);
}

export { OPPOSITE };

