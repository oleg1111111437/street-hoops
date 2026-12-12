import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { backupDatabase, verifyDatabase } from '../database-backup.mjs';
import { SQLiteAccountsRepository } from './sqlite-repository.mjs';

/** Fixed writable columns: generated leaderboard columns are recreated by migrations. */
const columns = {
  players: [
    'name',
    'salt',
    'password',
    'data',
    'email',
    'password_scheme',
    'credentials_version',
    'profile_version',
  ],
  sessions: ['token', 'name', 'expires', 'remember'],
  matches: ['id', 'a', 'b', 'day', 'result'],
  team_matches: ['id', 'day', 'result'],
  team_pairs: ['id', 'a', 'b', 'day'],
  solo_results: ['id', 'name', 'result'],
  settlement_log: ['id', 'payload', 'rules_version', 'occurred_at', 'receipt', 'settled_at'],
  settlement_replay: ['id', 'code', 'wire'],
  currency_ledger: ['operation', 'reference', 'player', 'delta'],
  purchase_receipts: ['player', 'item', 'price', 'purchased_at'],
  password_resets: ['token', 'name', 'email', 'credentials_version', 'expires'],
};

// This tool is deliberately bounded for an atomic initial transfer. A larger
// database needs a separately planned bulk transfer, never a partial import.
export const MAX_TRANSFER_BYTES = 2 * 1024 * 1024;
const MAX_TABLE_ROWS = 10000;
const generatedPlayerColumns = [
  'profile_season',
  'solo_rp',
  'solo_wins',
  'solo_losses',
  'team_rp',
  'team_wins',
  'team_losses',
];
const metadataTables = new Set(['street_hoops_schema', 'street_hoops_import']);

/** @typedef {string | number | null} Value */
/** @typedef {Record<string, Value[][]>} Snapshot */
/** @typedef {import('./sql-repository.mjs').SQLAccountsRepository} Repository */

/** @param {unknown} value @returns {Value} */
function valueFor(value) {
  if (value === null || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  throw Error('Unsupported database value; transfer stopped without changing the source.');
}

/** @param {Snapshot} snapshot */
function digest(snapshot) {
  const text = JSON.stringify(snapshot);
  if (Buffer.byteLength(text) > MAX_TRANSFER_BYTES)
    throw Error(
      'Database exceeds the bounded atomic-transfer limit. A bulk migration is required.',
    );
  return createHash('sha256').update(text).digest('hex');
}

/** @param {Snapshot} snapshot */
function counts(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).map(([name, rows]) => [name, rows.length]));
}

/** Fail closed instead of silently omitting unknown saved data. @param {Repository} store */
async function validateTransferSchema(store) {
  const tables = await store.all(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'",
  );
  const names = new Set(tables.map((row) => String(row.name)));
  if (
    [...names].some((name) => !Object.hasOwn(columns, name) && !metadataTables.has(name)) ||
    Object.keys(columns).some((name) => !names.has(name))
  )
    throw Error('Database contains unsupported tables; an explicit migration is required.');
  const fields = await store.all(
    "SELECT m.name AS table_name,p.name AS column_name,p.hidden AS hidden FROM sqlite_master AS m JOIN pragma_table_xinfo(m.name) AS p WHERE m.type='table' AND m.name NOT GLOB 'sqlite_*'",
  );
  for (const [table, expected] of Object.entries(columns)) {
    const records = fields.filter((row) => row.table_name === table);
    const writable = records
      .filter((row) => Number(row.hidden) === 0)
      .map((row) => String(row.column_name))
      .sort();
    const generated = records
      .filter((row) => Number(row.hidden) !== 0)
      .map((row) => String(row.column_name))
      .sort();
    if (
      JSON.stringify(writable) !== JSON.stringify([...expected].sort()) ||
      JSON.stringify(generated) !==
        JSON.stringify(table === 'players' ? [...generatedPlayerColumns].sort() : [])
    )
      throw Error('Database contains unsupported columns; an explicit migration is required.');
  }
}

/** @param {Repository} store @returns {Promise<Snapshot>} */
async function snapshotInsideTransaction(store) {
  await validateTransferSchema(store);
  /** @type {Snapshot} */
  const snapshot = {};
  for (const [table, names] of Object.entries(columns)) {
    const records = await store.all(
      `SELECT ${names.join(',')} FROM ${table} LIMIT ${MAX_TABLE_ROWS + 1}`,
    );
    if (records.length > MAX_TABLE_ROWS)
      throw Error('Database exceeds the bounded atomic-transfer row limit.');
    const rows = records.map((record) => names.map((name) => valueFor(record[name])));
    rows.sort((a, b) => {
      const first = JSON.stringify(a),
        second = JSON.stringify(b);
      return first < second ? -1 : first > second ? 1 : 0;
    });
    snapshot[table] = rows;
    digest(snapshot);
  }
  return snapshot;
}

/** @param {Repository} store */
export async function inspectTransfer(store) {
  const snapshot = await store.transaction(() => snapshotInsideTransaction(store));
  return { sha256: digest(snapshot), tables: counts(snapshot) };
}

/** The caller already owns an isolated write transaction. @param {Repository} store @param {Snapshot} snapshot */
async function insertSnapshot(store, snapshot) {
  await validateTransferSchema(store);
  for (const table of Object.keys(columns)) {
    const row = await store.get(`SELECT COUNT(*) AS count FROM ${table}`);
    if (Number(row?.count) !== 0)
      throw Error('Target database is not empty. Nothing was imported.');
  }
  for (const [table, names] of Object.entries(columns)) {
    if (!snapshot[table].length) continue;
    // One bound JSON parameter per table avoids SQL interpolation of account data
    // and thousands of round trips inside a short remote write transaction.
    const values = names.map((_, index) => `json_extract(value,'$[${index}]')`).join(',');
    await store.execute(
      `INSERT INTO ${table}(${names.join(',')}) SELECT ${values} FROM json_each(?)`,
      [JSON.stringify(snapshot[table])],
    );
  }
  if (digest(await snapshotInsideTransaction(store)) !== digest(snapshot))
    throw Error('Transferred data did not match the source. Transaction rolled back.');
}

/**
 * Copies and migrates a private snapshot; never opens the supplied source writable.
 * Destination must be in maintenance mode. The import marker makes retries after
 * a lost COMMIT response safe without overwriting subsequent player progress.
 * @param {string} source @param {Repository} target
 */
export async function importSQLiteDatabase(source, target) {
  const folder = mkdtempSync(path.join(tmpdir(), 'street-hoops-transfer-'));
  /** @type {SQLiteAccountsRepository | undefined} */
  let local;
  try {
    const copy = path.join(folder, 'source.sqlite');
    await backupDatabase(source, copy);
    local = new SQLiteAccountsRepository(copy);
    await local.ready;
    const snapshotStore = local;
    const snapshot = await snapshotStore.transaction(() =>
      snapshotInsideTransaction(snapshotStore),
    );
    const sha256 = digest(snapshot);
    const alreadyImported = await target.transaction(async () => {
      await target.execute(
        'CREATE TABLE IF NOT EXISTS street_hoops_import (id INTEGER PRIMARY KEY CHECK(id=1), sha256 TEXT NOT NULL)',
      );
      const prior = await target.get('SELECT sha256 FROM street_hoops_import WHERE id=1');
      if (prior) {
        if (prior.sha256 !== sha256 || digest(await snapshotInsideTransaction(target)) !== sha256)
          throw Error('Target already contains a different import or newer player data.');
        return true;
      }
      await insertSnapshot(target, snapshot);
      await target.execute('INSERT INTO street_hoops_import(id,sha256) VALUES(1,?)', [sha256]);
      return false;
    });
    return { sha256, tables: counts(snapshot), alreadyImported };
  } finally {
    try {
      await local?.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}

/** Consistent private SQLite backup of a remote database, at a new path only.
 * @param {Repository} source @param {string} destination
 */
export async function exportSQLiteDatabase(source, destination) {
  const target = path.resolve(destination);
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    if (existsSync(target + suffix)) throw Error('Backup destination already exists.');
  }
  closeSync(openSync(target, 'wx', 0o600));
  /** @type {SQLiteAccountsRepository | undefined} */
  let local;
  let success = false;
  try {
    const snapshot = await source.transaction(() => snapshotInsideTransaction(source));
    local = new SQLiteAccountsRepository(target);
    await local.ready;
    const snapshotStore = local;
    await snapshotStore.transaction(() => insertSnapshot(snapshotStore, snapshot));
    await local.close();
    local = undefined;
    const result = {
      file: target,
      contentSha256: digest(snapshot),
      sha256: createHash('sha256').update(readFileSync(target)).digest('hex'),
      ...verifyDatabase(target),
    };
    success = true;
    return result;
  } finally {
    try {
      await local?.close();
    } finally {
      if (!success) {
        for (const suffix of ['', '-wal', '-shm', '-journal'])
          rmSync(target + suffix, { force: true });
      }
    }
  }
}
