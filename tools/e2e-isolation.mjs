import path from 'node:path';

const REAL_DB = path.resolve(import.meta.dirname, '..', 'server', 'data', 'db.json');

/**
 * e2e/layout 会 POST /api/admin/reset 重置整个数据库，绝不能指着 5190 的正式库。
 * 目标必须是临时 XIAOSHE_DB（服务端 /api/health 的 storage 会标明）。
 */
export async function assertSafeE2eTarget(base) {
  let response;
  try {
    response = await fetch(`${base}/api/health`);
  } catch (error) {
    throw new Error(
      `e2e 目标 ${base} 不可用。请用 pnpm test:e2e（自动启动隔离 5192 临时库）；不要再直接对 5190 正式库跑。${error?.message ?? error}`,
    );
  }
  const health = await response.json().catch(() => null);
  const storage = health?.storage;
  if (!response.ok || !storage?.dataFile) {
    throw new Error('e2e 安全门禁：/api/health 没有返回 storage.dataFile。请使用 pnpm test:e2e 的隔离数据库。');
  }
  if (storage.isDefaultDataFile || path.resolve(storage.dataFile) === REAL_DB) {
    throw new Error(
      `e2e 安全门禁：拒绝在正式数据库 ${storage.dataFile} 上运行 reset。请用 pnpm test:e2e 的隔离库（XIAOSHE_DB 指向 /tmp）。`,
    );
  }
  return storage;
}
