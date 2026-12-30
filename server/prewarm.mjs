import { EDGE_ENGINE, TTS_DEFAULT_RATE } from './tts.mjs';

/** 儿童端所有常见自动引导句（和 App 中的文案保持同步；改文案后一起改这里）。 */
export const PREWARM_GUIDE_TEXTS = [
  '点一点小朋友的头像，选一选今天和谁一起学吧',
  '点开始今天的学习，小蛇要去吃知识果啦',
  '用方向键或下面的按钮，带小蛇去找发光的知识果',
  '先听一听，再大声读出来，读完点我读好啦',
  '选一选正确的答案，答对了小蛇就能吃掉它',
  '答对啦，小蛇长大一口！',
  '没关系，再想一想',
  '小蛇吃饱啦，要回小窝睡觉咯',
  '今天真棒！小蛇又长大了一点',
  '翻开两张卡片，把词语和它的意思或图片配成一对',
  '全部配对成功，你真棒！',
  '听一听小蛇读的词，摘走正确的那颗知识果',
  '全部摘对啦，小耳朵真灵！',
  '请老师先到后台添加一位小朋友吧',
];

/**
 * 当前词库的每个词 + 例句（按 type 决定语言） + 常见引导句（zh-CN）的预热任务。
 * 这里的 kind 必须与前端 speak() 一致，才会命中同一份 edge 参数与缓存键。
 */
export function buildPrewarmTasks(knowledge) {
  const tasks = [];
  const seen = new Set();
  const add = (text, lang, kind, rate) => {
    const value = String(text ?? '').trim();
    if (!value) return;
    const key = `${lang}|${kind}|${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    tasks.push({ text: value, lang, kind, rate });
  };
  for (const item of Array.isArray(knowledge) ? knowledge : []) {
    if (!item?.word) continue;
    const lang = item.type === 'hanzi' ? 'zh-CN' : 'en-US';
    add(item.word, lang, 'word', TTS_DEFAULT_RATE);
    add(item.example, lang, 'example', TTS_DEFAULT_RATE);
  }
  for (const text of PREWARM_GUIDE_TEXTS) add(text, 'zh-CN', 'guide', 0.96);
  return tasks;
}

/**
 * 后台异步预热，不阻塞服务启动。限制并发（默认 2），失败只记录、不抛出；
 * 下次真正需要这句时 synthesize 会按需重试。
 */
export function startTtsPrewarm({
  tts,
  store,
  concurrency = 2,
  initialDelayMs = 800,
  logger = console,
}) {
  if (!tts || typeof tts.synthesize !== 'function') return Promise.resolve({ ran: 0, failed: 0 });
  async function run() {
    const tasks = buildPrewarmTasks(store.read().knowledge);
    const outcomes = [];
    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const task = tasks[next++];
        try {
          const result = await tts.synthesize(task);
          outcomes.push({ task, engine: result.engine });
        } catch {
          outcomes.push({ task, engine: 'error' });
        }
      }
    };
    logger.log?.(`[tts] prewarm ${tasks.length} phrases in background (concurrency ${concurrency}, edgeAvailable=${Boolean(tts.edgeAvailable)})`);
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, () => worker()));

    // edge 可用但网络抖动会让少数句子落到 say 缓存：最多补跑 3 轮（同句仍先尝试 edge）。
    // 已成功的 edge 句子留在缓存里，后续轮只碰仍未 edge 的少量句子。
    for (let round = 1; round <= 3; round += 1) {
      const needsRetry = outcomes.filter((item) => tts.edgeAvailable && item.engine !== EDGE_ENGINE);
      if (needsRetry.length === 0) break;
      logger.warn?.(`[tts] prewarm retry ${needsRetry.length} non-edge phrases (round ${round})`);
      for (const item of needsRetry) {
        try {
          const result = await tts.synthesize(item.task);
          item.engine = result.engine;
        } catch {
          item.engine = 'error';
        }
      }
      if (round < 3) await new Promise((resolve) => setTimeout(resolve, 600));
    }
    const byEngine = { 'edge-tts': 0, say: 0, error: 0 };
    for (const item of outcomes) {
      if (byEngine[item.engine] === undefined) byEngine[item.engine] = 0;
      byEngine[item.engine] += 1;
    }
    logger.log?.(`[tts] prewarm done: total=${tasks.length}, edge-tts=${byEngine['edge-tts']}, say=${byEngine.say}, failed=${byEngine.error}`);
    if (byEngine['edge-tts'] !== tasks.length) {
      logger.warn?.(`[tts] prewarm incomplete: ${JSON.stringify(byEngine)} (will retry on demand)`);
    }
    return { ran: tasks.length, failed: byEngine.error, byEngine };
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      void run()
        .then(resolve)
        .catch((error) => {
          logger.warn?.('[tts] prewarm failed:', error?.message ?? error);
          resolve({ ran: 0, failed: 0 });
        });
    }, Math.max(0, initialDelayMs));
    timer.unref?.();
  });
}
