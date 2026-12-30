import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';

const FIXTURE = path.resolve(import.meta.dirname, 'fixtures', 'avatar-test.png');
const NOW = Date.parse('2026-12-22T04:00:00.000Z');
let tempDir;
let dataFile;
let app;
let base;

async function start() {
  app = createApp({ dataFile, distDir: path.join(tempDir, 'dist'), now: () => NOW });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
}

async function stop() {
  await new Promise((resolve) => app.server.close(resolve));
}

async function api(route, options = {}) {
  const response = await fetch(`${base}${route}`, {
    ...options,
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, headers: response.headers };
}

function pngDataUrl() {
  return `data:image/png;base64,${fs.readFileSync(FIXTURE).toString('base64')}`;
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-avatar-'));
  dataFile = path.join(tempDir, 'db.json');
  await start();
});

after(async () => {
  await stop();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('旧档案没有 avatarImage 时自动迁移成 null；默认仍是 emoji', async () => {
  const overview = await api('/api/overview');
  assert.equal(overview.status, 200);
  for (const student of overview.data.students) {
    assert.equal(student.avatarImage, null);
    assert.ok(student.avatar);
  }
  const db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(db.version, 1);
  assert.ok(db.students.every((student) => student.avatarImage === null));
});

test('上传本地图片：写入唯一文件、db 存相对路径、静态可取、重启后仍在', async () => {
  const uploaded = await api('/api/admin/students/s_doudou/avatar', {
    method: 'POST',
    body: JSON.stringify({ dataUrl: pngDataUrl() }),
  });
  assert.equal(uploaded.status, 200);
  assert.equal(uploaded.data.ok, true);
  assert.match(uploaded.data.avatarImage, /^\/uploads\/avatars\/avatar-[a-f0-9-]+\.png$/);
  assert.equal(uploaded.data.student.avatarImage, uploaded.data.avatarImage);
  const fileName = uploaded.data.avatarImage.split('/').pop();
  const file = path.join(tempDir, 'uploads', 'avatars', fileName);
  assert.ok(fs.existsSync(file));
  assert.deepEqual(fs.readFileSync(file), fs.readFileSync(FIXTURE));

  const image = await fetch(`${base}${uploaded.data.avatarImage}`);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), fs.readFileSync(FIXTURE));

  const overview = await api('/api/overview');
  const doudou = overview.data.students.find((student) => student.id === 's_doudou');
  assert.equal(doudou.avatarImage, uploaded.data.avatarImage);
  assert.equal(doudou.avatar, '🐣', 'emoji 仍然保留，作为加载失败时的 fallback');
  const db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(db.students.find((student) => student.id === 's_doudou').avatarImage, uploaded.data.avatarImage);

  // 更换头像会换新文件，旧文件从磁盘清理；emoji 仍保留。
  const second = await api('/api/admin/students/s_doudou/avatar', {
    method: 'POST',
    body: JSON.stringify({ dataUrl: pngDataUrl() }),
  });
  assert.equal(second.status, 200);
  assert.notEqual(second.data.avatarImage, uploaded.data.avatarImage);
  assert.ok(!fs.existsSync(file));
  assert.ok(fs.existsSync(path.join(tempDir, 'uploads', 'avatars', second.data.avatarImage.split('/').pop())));

  // 重启服务后，JSON 里的相对路径与图片仍能读取。
  await stop();
  await start();
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  const restarted = await api('/api/overview');
  assert.equal(
    restarted.data.students.find((student) => student.id === 's_doudou').avatarImage,
    second.data.avatarImage,
  );
  const afterRestartImage = await fetch(`${base}${second.data.avatarImage}`);
  assert.equal(afterRestartImage.status, 200);
  assert.equal(afterRestartImage.headers.get('content-type'), 'image/png');

  // 其他孩子不受影响。
  assert.equal(restarted.data.students.find((student) => student.id === 's_tangtang').avatarImage, null);
});

test('非法类型、格式不符、超大原图都被友好拒绝，且不破坏已有头像', async () => {
  const before = await api('/api/overview');
  const current = before.data.students.find((student) => student.id === 's_doudou').avatarImage;
  assert.ok(current);

  const cases = [
    [{ dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }, 400, /JPG/],
    [{ dataUrl: 'data:text/plain;base64,aGVsbG8=' }, 400, /JPG/],
    [{ dataUrl: `data:image/jpeg;base64,${fs.readFileSync(FIXTURE).toString('base64')}` }, 400, /格式|对不上/],
    [{ dataUrl: 'data:image/png;base64,AAAA' }, 400, /有效|没有读懂/],
    [{ dataUrl: pngDataUrl() }, 200, null],
  ];
  // 前四类必须失败；最后一类先不再上传（避免影响下方断言）。
  for (const [body, status, pattern] of cases.slice(0, 4)) {
    const result = await api('/api/admin/students/s_doudou/avatar', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    assert.equal(result.status, status);
    if (pattern) assert.match(result.data.error, pattern);
  }
  const after = await api('/api/overview');
  assert.equal(after.data.students.find((student) => student.id === 's_doudou').avatarImage, current);

  const huge = Buffer.alloc(5 * 1024 * 1024 + 1, 0x41).toString('base64');
  const tooLarge = await api('/api/admin/students/s_doudou/avatar', {
    method: 'POST',
    body: JSON.stringify({ dataUrl: `data:image/png;base64,${huge}` }),
  });
  assert.equal(tooLarge.status, 413);
  assert.match(tooLarge.data.error, /5MB/);
});

test('恢复默认：avatarImage 变回 null、文件被清理、emoji 回退仍在、接口 404', async () => {
  const before = await api('/api/overview');
  const current = before.data.students.find((student) => student.id === 's_doudou').avatarImage;
  assert.ok(current);
  const reset = await api('/api/admin/students/s_doudou/avatar', { method: 'DELETE' });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.avatarImage, null);
  assert.equal(reset.data.student.avatarImage, null);
  const overview = await api('/api/overview');
  const doudou = overview.data.students.find((student) => student.id === 's_doudou');
  assert.equal(doudou.avatarImage, null);
  assert.equal(doudou.avatar, '🐣');
  assert.equal((await fetch(`${base}${current}`)).status, 404);

  // 未知孩子 / 空 body 等错误语义不崩。
  const unknown = await api('/api/admin/students/nobody/avatar', { method: 'DELETE' });
  assert.equal(unknown.status, 404);
  const empty = await api('/api/admin/students/s_doudou/avatar', { method: 'POST', body: '{}' });
  assert.equal(empty.status, 400);
  assert.match(empty.data.error, /本地图片/);
});

