import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';
import { createStore } from '../server/store.mjs';
import { dueAtAfterLocalDays } from '../shared/scheduler.mjs';

const FIXED_NOW = Date.parse('2026-12-22T04:00:00.000Z');
let tempDir;
let server;
let base;
let dataFile;

async function api(route, { method = 'GET', body } = {}) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data };
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-api-'));
  dataFile = path.join(tempDir, 'db.json');
  const app = createApp({ dataFile, distDir: path.join(tempDir, 'dist'), now: () => FIXED_NOW });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${address.port}`;
});

beforeEach(async () => {
  const { status } = await api('/api/admin/reset', { method: 'POST' });
  assert.equal(status, 200);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('health 与儿童首页概览：30 汉字 + 21 英文、3 个演示孩子、今日任务数', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  const overview = await api('/api/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.knowledge.length, 51);
  assert.equal(overview.data.knowledge.filter((k) => k.type === 'hanzi').length, 30);
  assert.equal(overview.data.knowledge.filter((k) => k.type === 'english').length, 21);
  assert.deepEqual(overview.data.students.map((s) => s.name), ['豆豆', '糖糖', '小满']);
  const [doudou, tangtang, xiaoman] = overview.data.students;
  assert.deepEqual(doudou.summary, { new: 3, review: 0, total: 3 });
  assert.equal(doudou.mastery.learned, 0);
  assert.equal(tangtang.summary.new, 3);
  assert.equal(tangtang.summary.review, 4);
  assert.equal(tangtang.summary.total, 7);
  assert.equal(tangtang.mastery.learned, 4);
  assert.equal(xiaoman.summary.review, 4);
  assert.equal(xiaoman.summary.total, 7);
  assert.equal(overview.data.dayKey, '2026-12-22');
});

test('POST /api/session：豆豆新学 3；糖糖 4 复习（2 到期 + 2 补弱）+ 3 新学；每个 item 带完整知识点', async () => {
  const doudou = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  assert.equal(doudou.status, 200);
  assert.equal(doudou.data.items.length, 3);
  assert.equal(doudou.data.counts.new, 3);
  assert.equal(doudou.data.counts.review, 0);
  assert.equal(new Set(doudou.data.items.map((i) => i.knowledgeId)).size, 3);
  assert.ok(doudou.data.items.every((i) => i.knowledge.word && i.knowledge.phonetic && i.knowledge.meaning));
  assert.ok(doudou.data.items.every((i) => i.mode === 'new' && i.reason === 'new'));
  assert.ok(doudou.data.items.some((i) => i.language === 'hanzi'));
  assert.ok(doudou.data.items.some((i) => i.language === 'english'));

  const tangtang = await api('/api/session', { method: 'POST', body: { studentId: 's_tangtang' } });
  assert.equal(tangtang.data.counts.review, 4);
  assert.equal(tangtang.data.counts.due, 2);
  assert.equal(tangtang.data.counts.new, 3);
  assert.equal(tangtang.data.items.length, 7);
  assert.equal(tangtang.data.items.filter((i) => i.reason === 'due').length, 2);
  assert.equal(tangtang.data.items.filter((i) => i.mode === 'new').length, 3);
});

test('新词答对：进度 level 1、due=次日、记录入库，今日新学额度扣减且不重复灌词', async () => {
  const first = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  const item = first.data.items.find((entry) => entry.language === 'hanzi');
  const answer = await api('/api/answer', {
    method: 'POST',
    body: {
      studentId: 's_doudou',
      knowledgeId: item.knowledgeId,
      correct: true,
      mode: 'new',
      questionType: item.questionType,
    },
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.data.progress.level, 1);
  assert.equal(answer.data.progress.dueAt, dueAtAfterLocalDays(FIXED_NOW, 1, 'Asia/Shanghai'));
  assert.equal(answer.data.progress.dueAt, '2026-12-22T16:00:00.000Z');
  assert.equal(answer.data.record.correct, true);
  assert.equal(answer.data.record.word, item.knowledge.word);
  assert.equal(answer.data.record.type, 'hanzi');

  const next = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  assert.equal(next.data.counts.new, 2, '同一个新词不再出现在新学里');
  assert.equal(next.data.counts.learnedToday, 1);
  assert.ok(!next.data.items.some((entry) => entry.mode === 'new' && entry.knowledgeId === item.knowledgeId));
  // 余量补弱项会安排刚学过的词做一次轻复习；但新学上限绝不再多灌。
  const learnedEntry = next.data.items.find((entry) => entry.knowledgeId === item.knowledgeId);
  assert.ok(learnedEntry);
  assert.equal(learnedEntry.reason, 'weak');

  const secondAnswer = await api('/api/answer', {
    method: 'POST',
    body: {
      studentId: 's_doudou',
      knowledgeId: next.data.items.find((entry) => entry.mode === 'new').knowledgeId,
      correct: true,
      mode: 'new',
      questionType: 'meaning',
    },
  });
  assert.equal(secondAnswer.status, 200);
  const third = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  assert.equal(third.data.counts.new, 1);
  const admin = await api('/api/admin/overview');
  const doudou = admin.data.students.find((s) => s.id === 's_doudou');
  assert.equal(doudou.mastery.learned, 2);
  assert.ok(admin.data.records.some((r) => r.word === item.knowledge.word && r.correct === true));
});

test('新词答错：保持 level 0 / learnedAt null、当天额度不扣，下一次仍可出现', async () => {
  const first = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  const item = first.data.items[0];
  const wrong = await api('/api/answer', {
    method: 'POST',
    body: {
      studentId: 's_doudou',
      knowledgeId: item.knowledgeId,
      correct: false,
      mode: 'new',
      questionType: item.questionType,
    },
  });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.data.progress.level, 0);
  assert.equal(wrong.data.progress.learnedAt, null);
  assert.equal(wrong.data.progress.wrongCount, 1);
  assert.equal(wrong.data.progress.dueAt, new Date(FIXED_NOW + 10 * 60 * 1000).toISOString());
  const next = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  assert.equal(next.data.counts.new, 3);
  assert.ok(next.data.items.some((entry) => entry.knowledgeId === item.knowledgeId && entry.reason === 'new'));
  const overview = await api('/api/overview');
  assert.equal(overview.data.students[0].mastery.learned, 0);
});

test('复习答对升级并退出到期队列；答错降级、10 分钟后再考并写入学习记录', async () => {
  const fresh = await api('/api/admin/overview');
  const before = fresh.data.progress.find((p) => p.studentId === 's_tangtang' && p.knowledgeId === 'e01');
  assert.equal(before.level, 3);

  const right = await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_tangtang', knowledgeId: 'e01', correct: true, mode: 'review', questionType: 'meaning' },
  });
  assert.equal(right.status, 200);
  assert.equal(right.data.progress.level, 4);
  assert.equal(right.data.progress.correctCount, before.correctCount + 1);
  assert.equal(right.data.progress.dueAt, dueAtAfterLocalDays(FIXED_NOW, 7, 'Asia/Shanghai'));

  const wrong = await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_tangtang', knowledgeId: 'e04', correct: false, mode: 'review', questionType: 'listen' },
  });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.data.progress.level, 3);
  assert.equal(wrong.data.progress.streak, 0);
  assert.equal(wrong.data.progress.wrongCount, 3);
  assert.equal(wrong.data.progress.dueAt, new Date(FIXED_NOW + 10 * 60 * 1000).toISOString());

  const after = await api('/api/admin/overview');
  assert.ok(after.data.records.some((r) => r.knowledgeId === 'e01' && r.correct === true && r.mode === 'review'));
  assert.ok(after.data.records.some((r) => r.knowledgeId === 'e04' && r.correct === false && r.questionType === 'listen'));
  const plan = await api('/api/session', { method: 'POST', body: { studentId: 's_tangtang' } });
  assert.equal(plan.data.counts.new, 3, '新学额度不受复习作答影响');
  assert.ok(!plan.data.items.some((i) => i.knowledgeId === 'e01' && i.reason === 'due'));
});

test('词库 CRUD 与校验：新增同难度简单词进入计划；可编辑；重复 409；删除并级联进度', async () => {
  const body = {
    type: 'hanzi',
    word: '彩虹',
    phonetic: 'cǎi hóng',
    meaning: '雨后天上的彩色桥',
    example: '雨停了，天上有一道彩虹。',
    emoji: '🌈',
    category: '自然',
    difficulty: 1,
  };
  const created = await api('/api/admin/knowledge', { method: 'POST', body });
  assert.equal(created.status, 201);
  const id = created.data.knowledge.id;
  assert.ok(id.startsWith('k_'));

  const duplicate = await api('/api/admin/knowledge', { method: 'POST', body });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.error, /已经在词库/);
  const invalid = await api('/api/admin/knowledge', { method: 'POST', body: { ...body, word: '', difficulty: 9 } });
  assert.equal(invalid.status, 400);

  const overview = await api('/api/admin/overview');
  assert.equal(overview.data.knowledge.length, 52);
  const doudouPlan = overview.data.plans.s_doudou;
  assert.ok(doudouPlan.items.some((entry) => entry.knowledgeId === id && entry.mode === 'new'));
  assert.equal(doudouPlan.items.length, 3);
  assert.ok(doudouPlan.items.some((entry) => entry.knowledgeId === id && entry.knowledge.word === '彩虹'));

  const edited = await api(`/api/admin/knowledge/${id}`, {
    method: 'PUT',
    body: { meaning: '雨过天晴的七彩桥', difficulty: 2 },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.knowledge.meaning, '雨过天晴的七彩桥');
  assert.equal(edited.data.knowledge.word, '彩虹');
  const afterEdit = await api('/api/admin/overview');
  assert.ok(afterEdit.data.knowledge.some((k) => k.id === id && k.meaning === '雨过天晴的七彩桥'));

  // 模拟已有孩子学过它，删除后进度必须级联清理
  const plan = await api('/api/session', { method: 'POST', body: { studentId: 's_doudou' } });
  await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_doudou', knowledgeId: plan.data.items[0].knowledgeId, correct: true, mode: 'new' },
  });
  const del = await api(`/api/admin/knowledge/${id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  const final = await api('/api/admin/overview');
  assert.equal(final.data.knowledge.length, 51);
  assert.ok(!final.data.knowledge.some((k) => k.id === id));
  assert.ok(!final.data.progress.some((p) => p.knowledgeId === id));
});

test('学生 CRUD 与个性设置：新增、改名换头像、调整每日新词数/复习上限，删除级联', async () => {
  const create = await api('/api/admin/students', {
    method: 'POST',
    body: { name: '乐乐', avatar: '🦊', color: '#bedcff', tagline: '爱听故事', settings: { dailyNew: 1, reviewLimit: 2 } },
  });
  assert.equal(create.status, 201);
  const id = create.data.student.id;
  const overview = await api('/api/admin/overview');
  const row = overview.data.students.find((s) => s.id === id);
  assert.equal(row.name, '乐乐');
  assert.equal(row.settings.dailyNew, 1);
  assert.equal(row.summary.new, 1);
  assert.equal(row.summary.review, 0);
  assert.equal(row.summary.total, 1);

  const update = await api(`/api/admin/students/${id}`, {
    method: 'PUT',
    body: { name: '乐乐乐', avatar: '🐯', settings: { dailyNew: 0, reviewLimit: 5 } },
  });
  assert.equal(update.status, 200);
  assert.equal(update.data.student.name, '乐乐乐');
  assert.equal(update.data.student.avatar, '🐯');
  assert.equal(update.data.student.settings.dailyNew, 0);
  const afterUpdate = await api('/api/admin/overview');
  assert.equal(afterUpdate.data.students.find((s) => s.id === id).summary.total, 0);

  const duplicate = await api('/api/admin/students', { method: 'POST', body: { name: '糖糖' } });
  assert.equal(duplicate.status, 409);
  const del = await api(`/api/admin/students/${id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  const afterDelete = await api('/api/admin/overview');
  assert.equal(afterDelete.data.students.length, 3);
  assert.ok(!afterDelete.data.students.some((s) => s.id === id));
});

test('记忆曲线配置可持久化：修改间隔后调度生效；乱序/非正数被 400 拒绝', async () => {
  const bad = await api('/api/admin/settings', {
    method: 'PATCH',
    body: { intervalsDays: [1, 3, 2] },
  });
  assert.equal(bad.status, 400);
  const negative = await api('/api/admin/settings', {
    method: 'PATCH',
    body: { intervalsDays: [1, -1] },
  });
  assert.equal(negative.status, 400);

  const patch = await api('/api/admin/settings', {
    method: 'PATCH',
    body: { intervalsDays: [2, 3, 5, 9, 20, 45], wrongDelayMinutes: 15 },
  });
  assert.equal(patch.status, 200);
  assert.deepEqual(patch.data.settings.intervalsDays, [2, 3, 5, 9, 20, 45]);
  const admin = await api('/api/admin/overview');
  assert.deepEqual(admin.data.settings.intervalsDays, [2, 3, 5, 9, 20, 45]);
  assert.equal(admin.data.settings.wrongDelayMinutes, 15);
  const answer = await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_tangtang', knowledgeId: 'e02', correct: true, mode: 'review' },
  });
  assert.equal(answer.data.progress.level, 3);
  assert.equal(answer.data.progress.dueAt, dueAtAfterLocalDays(FIXED_NOW, 5, 'Asia/Shanghai'));
  const wrong = await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_tangtang', knowledgeId: 'e03', correct: false, mode: 'review' },
  });
  assert.equal(wrong.data.progress.dueAt, new Date(FIXED_NOW + 15 * 60 * 1000).toISOString());
});

test('重置演示数据：清掉新增词/学生/记录，恢复 51 词 3 孩子', async () => {
  await api('/api/admin/knowledge', {
    method: 'POST',
    body: {
      type: 'english',
      word: 'kiwi',
      phonetic: '/ˈkiːwiː/',
      meaning: '猕猴桃',
      example: 'A kiwi is green.',
      emoji: '🥝',
      category: '食物',
      difficulty: 1,
    },
  });
  await api('/api/admin/students', { method: 'POST', body: { name: '测试宝宝' } });
  const reset = await api('/api/admin/reset', { method: 'POST' });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.knowledge.length, 51);
  assert.equal(reset.data.students.length, 3);
  assert.ok(!reset.data.knowledge.some((k) => k.word === 'kiwi'));
  assert.equal(
    reset.data.knowledge.filter((k) => k.type === 'hanzi').map((k) => k.word).join(''),
    '豆小点勺工厂问高气面刀分开出长多少半关入弓六七牛四五八果山大',
    'reset 后仍是新的 30 个汉字',
  );
});

test('JSON 原子持久化：重启后数据仍在，且没有残留 .tmp 文件', async () => {
  const create = await api('/api/admin/knowledge', {
    method: 'POST',
    body: {
      type: 'english',
      word: 'pear',
      phonetic: '/per/',
      meaning: '梨',
      example: 'This pear is sweet.',
      emoji: '🍐',
      category: '食物',
      difficulty: 1,
    },
  });
  assert.equal(create.status, 201);
  const reopened = createStore({ dataFile, now: () => FIXED_NOW });
  assert.ok(reopened.read().knowledge.some((k) => k.word === 'pear'));
  assert.ok(reopened.read().knowledge.some((k) => k.word === 'apple'));
  assert.deepEqual(
    fs.readdirSync(tempDir).filter((name) => name.endsWith('.tmp')),
    [],
  );
  const raw = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(raw.version, 1);
  assert.equal(raw.settings.timeZone, 'Asia/Shanghai');
});

test('错误语义：未知孩子/知识点 404、非法 JSON 400、错误 correct 400', async () => {
  const unknownSession = await api('/api/session', { method: 'POST', body: { studentId: 'nope' } });
  assert.equal(unknownSession.status, 404);
  const unknownAnswer = await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_doudou', knowledgeId: 'nope', correct: true },
  });
  assert.equal(unknownAnswer.status, 404);
  const badAnswer = await api('/api/answer', {
    method: 'POST',
    body: { studentId: 's_doudou', knowledgeId: 'h01', correct: 'true' },
  });
  assert.equal(badAnswer.status, 400);
  const badJson = await fetch(`${base}/api/answer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{oops',
  });
  assert.equal(badJson.status, 400);
  const noApi = await api('/api/nope');
  assert.equal(noApi.status, 404);
});
