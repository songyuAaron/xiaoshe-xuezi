import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSeed } from './seed.mjs';
import { migrateDb } from './migrate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATA_FILE = path.join(HERE, 'data', 'db.json');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * 极简 JSON 持久化。Node 是单进程，事务回调同步执行，因此不会有两个请求交错写。
 * 每次落盘：写同目录临时文件 -> fsync -> rename，避免中途断电留下半个 JSON。
 */
export function createStore(options = {}) {
  const dataFile = path.resolve(options.dataFile ?? process.env.XIAOSHE_DB ?? DEFAULT_DATA_FILE);
  const clock = options.now ?? (() => Date.now());
  const backupsDir = path.resolve(
    options.backupsDir ?? path.join(path.dirname(dataFile), 'backups'),
  );
  const backupRetention = Math.max(1, Math.floor(Number(options.backupRetention ?? 20)) || 20);
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  let lastBackup = null;

  function listBackups() {
    try {
      return fs
        .readdirSync(backupsDir)
        .filter((name) => /^db-.*\.json$/.test(name))
        .map((name) => {
          const full = path.join(backupsDir, name);
          let at = null;
          try {
            at = new Date(fs.statSync(full).mtimeMs).toISOString();
          } catch {
            /* ignore */
          }
          return { file: name, path: full, at };
        })
        .sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.file.localeCompare(a.file));
    } catch {
      return [];
    }
  }

  function backupNow(reason = 'manual') {
    if (!fs.existsSync(dataFile)) return null;
    fs.mkdirSync(backupsDir, { recursive: true });
    const at = new Date(clock()).toISOString();
    const stamp = at.replace(/[:.]/g, '-');
    let file = `db-${stamp}.json`;
    for (let n = 1; fs.existsSync(path.join(backupsDir, file)); n += 1) {
      file = `db-${stamp}-${n}.json`;
    }
    fs.copyFileSync(dataFile, path.join(backupsDir, file));
    try {
      fs.chmodSync(path.join(backupsDir, file), 0o600);
    } catch {
      /* ignore */
    }
    lastBackup = { file, path: path.join(backupsDir, file), at, reason };
    const old = listBackups().slice(backupRetention);
    for (const item of old) {
      try {
        fs.rmSync(item.path, { force: true });
      } catch {
        /* ignore */
      }
    }
    return lastBackup;
  }

  function storageInfo() {
    const backups = listBackups();
    let savedAt = null;
    try {
      savedAt = new Date(fs.statSync(dataFile).mtimeMs).toISOString();
    } catch {
      /* ignore */
    }
    const newest = lastBackup ?? backups[0] ?? null;
    const relative = (file) => {
      const rel = path.relative(process.cwd(), file);
      return rel && !rel.startsWith('..') ? rel : file;
    };
    return {
      dataFile,
      dataFileLabel: relative(dataFile),
      backupsDir,
      backupsDirLabel: relative(backupsDir),
      lastSavedAt: savedAt,
      lastBackupAt: newest?.at ?? null,
      lastBackupFile: newest?.file ?? null,
      lastBackupReason: newest?.reason ?? null,
      backupCount: backups.length,
      backupRetention,
      isDefaultDataFile: dataFile === DEFAULT_DATA_FILE,
    };
  }

  let data;
  if (fs.existsSync(dataFile)) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    } catch (error) {
      throw new Error(`数据文件无法解析（已保留原文件，不会覆盖）: ${dataFile} — ${error.message}`);
    }
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.knowledge)) {
      throw new Error(`数据文件版本不受支持: ${dataFile}`);
    }
    data = parsed;
    backupNow('startup');
    if (migrateDb(data, clock())) {
      writeAtomic(dataFile, data);
    }
  } else {
    data = createSeed(clock());
    writeAtomic(dataFile, data);
  }

  function writeAtomic(file, value) {
    const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
    const text = `${JSON.stringify(value, null, 2)}\n`;
    let fd;
    try {
      fd = fs.openSync(temporary, 'w', 0o600);
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(temporary, file);
    } catch (error) {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          /* ignore */
        }
      }
      try {
        fs.rmSync(temporary, { force: true });
      } catch {
        /* ignore */
      }
      throw error;
    }
  }

  function commit(next) {
    writeAtomic(dataFile, next);
    data = next;
  }

  return {
    dataFile,
    /** 只读用途的深拷贝，HTTP 序列化不会误改内部状态。 */
    read() {
      return clone(data);
    },
    /** 同步事务。回调收到副本，抛错则完全丢弃，不会写盘。 */
    transact(mutator) {
      const next = clone(data);
      const result = mutator(next);
      next.updatedAt = new Date(clock()).toISOString();
      commit(next);
      return result === undefined ? undefined : clone(result);
    },
    reset() {
      backupNow('reset');
      const next = createSeed(clock());
      commit(next);
      return clone(next);
    },
    backupNow,
    storageInfo,
  };
}
