import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const countTables = [
  'players',
  'sessions',
  'matches',
  'team_matches',
  'team_pairs',
  'solo_results',
  'settlement_log',
  'settlement_replay',
  'currency_ledger',
  'purchase_receipts',
  'password_resets',
];

/** Read-only validation; never invokes account migrations. @param {string} file */
export function verifyDatabase(file) {
  if (!lstatSync(file).isFile()) throw Error('Database must be an existing regular file.');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=5000');
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok')
      throw Error('Database integrity check failed.');
    if (db.prepare('PRAGMA foreign_key_check').all().length)
      throw Error('Database foreign key check failed.');
    const existing = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    if (!existing.has('players') || !existing.has('sessions'))
      throw Error('This is not a Street Hoops accounts database.');
    /** @type {Record<string, number>} */
    const tables = {};
    for (const table of countTables) {
      if (existing.has(table))
        tables[table] = Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count);
    }
    return { schema: Number(db.prepare('PRAGMA user_version').get()?.user_version), tables };
  } finally {
    db.close();
  }
}

/** Consistent SQLite online backup, including committed WAL pages. @param {string} source @param {string} destination */
export async function backupDatabase(source, destination) {
  verifyDatabase(source);
  const target = path.resolve(destination);
  const parent = realpathSync(path.dirname(target));
  if (realpathSync(source) === path.join(parent, path.basename(target)))
    throw Error('Backup destination must differ from the source.');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    if (existsSync(target + suffix))
      throw Error('Backup/restore destination already exists; choose a new path.');
  }
  // Exclusive creation also rejects dangling symlinks. Never overwrite a backup.
  closeSync(openSync(target, 'wx', 0o600));
  let success = false;
  let sourceDb;
  try {
    sourceDb = new DatabaseSync(source, { readOnly: true });
    sourceDb.exec('PRAGMA busy_timeout=5000');
    await backup(sourceDb, target);
    sourceDb.close();
    sourceDb = undefined;
    const checked = verifyDatabase(target);
    const sha256 = createHash('sha256').update(readFileSync(target)).digest('hex');
    success = true;
    return { file: target, sha256, ...checked };
  } finally {
    sourceDb?.close();
    if (!success) {
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        try {
          unlinkSync(target + suffix);
        } catch {}
      }
    }
  }
}

/** Restore only to a new path; callers must stop the target server first. @param {string} source @param {string} destination */
export async function restoreDatabase(source, destination) {
  return backupDatabase(source, destination);
}
