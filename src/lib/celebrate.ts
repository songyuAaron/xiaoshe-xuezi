import type { RewardSummary } from '../../shared/growth';

/** 一个很小的全局庆祝总线：任何地方答对触发升级，都由 App 根部的庆祝卡统一呈现。 */
let queue: RewardSummary[] = [];
const listeners = new Set<(entries: RewardSummary[]) => void>();

function publish() {
  for (const listener of listeners) listener([...queue]);
}

export function subscribeCelebration(listener: (entries: RewardSummary[]) => void): () => void {
  listeners.add(listener);
  listener([...queue]);
  return () => listeners.delete(listener);
}

/** 学识称号或草莓小蛇等级变高才排队；同一段奖励只庆祝一次。 */
export function celebrateGrowth(summary: RewardSummary | null | undefined): boolean {
  if (!summary?.stageUp && !summary?.snakeLevelUp) return false;
  queue = [...queue, summary];
  publish();
  return true;
}

export function dismissCelebration(): void {
  queue = queue.slice(1);
  publish();
}

export function clearCelebrations(): void {
  queue = [];
  publish();
}

export function celebrationQueueLength(): number {
  return queue.length;
}

