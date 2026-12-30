import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { legacyFixture } from './fixtures/legacy-db.mjs';
import { createStore } from '../server/store.mjs';
import { DUE_DAY_REVISION } from '../server/seed.mjs';

const NOW = Date.parse('2026-12-22T12:22:16.000Z');

function backupFiles(dir) {
  const backupDir = path.join(dir, 'backups');
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir).filter((name) => /^db-.*\.json$/.test(name)).sort();
}

test('自动备份：重置前把当前 db 原样复制到 db-<timestamp>.json；保留最近 N 份', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-backup-reset-'));
  const dataFile = path.join(dir, 'db.json');
  try {
    let clock = NOW;
    const store = createStore({ dataFile, now: () => clock, backupRetention: 3 });
    store.transact((db) => {
      db.settings.wrongDelayMinutes = 11;
    });
    const beforeReset = JSON.stringify(store.read());
    const backed = store.backupNow('manual-test');
    assert.match(backed.file, /^db-.*\.json$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(backed.path, 'utf8')), JSON.parse(beforeReset));
    assert.equal(store.storageInfo().lastBackupFile, backed.file);
    assert.equal(store.storageInfo().lastBackupReason, 'manual-test');
    assert.equal(store.storageInfo().lastSavedAt !== null, true);

    store.reset();
    const afterReset = store.read();
    assert.equal(afterReset.settings.wrongDelayMinutes, 10);
    assert.equal(afterReset.dueDayRevision, DUE_DAY_REVISION);
    const filesAfterReset = backupFiles(dir);
    assert.equal(filesAfterReset.length, 2, 'manual 与 reset 各一份');
    const latest = filesAfterReset.at(-1);
    const parsedLatest = JSON.parse(fs.readFileSync(path.join(dir, 'backups', latest), 'utf8'));
    assert.equal(parsedLatest.settings.wrongDelayMinutes, 11, 'reset 备份的是 reset 前的当前数据');
    assert.equal(store.storageInfo().lastBackupReason, 'reset');

    // 多次重启都会在迁移前自动备份；只保留最近 3 份。
    for (let i = 1; i <= 5; i += 1) {
      clock = NOW + i * 1000;
      createStore({ dataFile, now: () => clock, backupRetention: 3 });
    }
    assert.equal(backupFiles(dir).length, 3);
    assert.equal(createStore({ dataFile, now: () => clock + 1000, backupRetention: 3 }).storageInfo().backupCount, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('迁移前备份：旧的测试样本数据库先留一份 dueDayRevision 缺失的备份，再迁到自然日到期', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-backup-migrate-'));
  const dataFile = path.join(dir, 'db.json');
  try {
    fs.writeFileSync(dataFile, JSON.stringify(legacyFixture()));
    const original = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    assert.equal(original.dueDayRevision, undefined);
    const store = createStore({ dataFile, now: () => NOW });
    const info = store.storageInfo();
    assert.equal(info.backupCount, 1);
    assert.match(info.lastBackupFile, /^db-.*\.json$/);
    assert.equal(info.lastBackupReason, 'startup');
    const backup = JSON.parse(fs.readFileSync(path.join(info.backupsDir, info.lastBackupFile), 'utf8'));
    assert.equal(backup.dueDayRevision, undefined, '备份是迁移前状态，可回滚');
    assert.equal(
      backup.progress.find((record) => record.knowledgeId === 'h11').dueAt,
      '2026-12-23T08:00:00.000Z',
    );
    const migrated = store.read();
    assert.equal(migrated.dueDayRevision, DUE_DAY_REVISION);
    assert.equal(migrated.progress.find((record) => record.knowledgeId === 'h11').dueAt, '2026-12-22T16:00:00.000Z');
    assert.equal(migrated.students.find((student) => student.name === '测试样本').rewards.stars, 44);
    assert.equal(migrated.records.filter((record) => record.studentId === 's_synthetic').length, 20);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('storageInfo 报告当前数据文件、最近备份与默认库标识（测试临时库不属于正式库）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoshe-storage-info-'));
  try {
    const store = createStore({ dataFile: path.join(dir, 'db.json'), now: () => NOW });
    const info = store.storageInfo();
    assert.equal(info.dataFile, path.join(dir, 'db.json'));
    assert.equal(info.dataFileLabel.includes('db.json'), true);
    assert.equal(info.backupCount, 0);
    assert.equal(info.lastBackupAt, null);
    assert.equal(info.isDefaultDataFile, false);
    assert.equal(info.backupRetention, 20);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
