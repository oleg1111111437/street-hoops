import assert from 'node:assert/strict';
import { createHash, scryptSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createClient } from '@libsql/client/http';
import { Accounts } from '../accounts.mjs';
import { newProfile } from '../server/accounts/profiles.mjs';
import { SQLiteAccountsRepository } from '../server/accounts/sqlite-repository.mjs';
import { TursoAccountsRepository } from '../server/accounts/turso-repository.mjs';
import { libsqlHttpServer } from './fixtures/libsql-http-server.mjs';
import {
  exportSQLiteDatabase,
  importSQLiteDatabase,
  inspectTransfer,
  MAX_TRANSFER_BYTES,
} from '../server/accounts/data-transfer.mjs';

/** @param {import('node:test').TestContext} t */
function folder(t) {
  const value = mkdtempSync(path.join(tmpdir(), 'hoops-transfer-test-'));
  t.after(() => rmSync(value, { recursive: true, force: true }));
  return value;
}
/** @param {string} file */
const fileHash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

test('unsupported saved tables and columns stop transfer instead of being silently dropped', async (t) => {
  const dir = folder(t);
  for (const extra of ['table', 'column', 'prefix']) {
    const file = path.join(dir, extra + '.sqlite');
    const source = new SQLiteAccountsRepository(file);
    await source.ready;
    await source.execute(
      extra !== 'column'
        ? `CREATE TABLE ${extra === 'prefix' ? 'sqliteArchive' : 'custom_audit'}(secret TEXT);`
        : 'ALTER TABLE players ADD COLUMN private_note TEXT',
    );
    if (extra !== 'column')
      await source.execute(
        `INSERT INTO ${extra === 'prefix' ? 'sqliteArchive' : 'custom_audit'} VALUES('retain me')`,
      );
    await source.close();
    const before = fileHash(file);
    const target = new SQLiteAccountsRepository(':memory:');
    t.after(() => target.close());
    await assert.rejects(importSQLiteDatabase(file, target), /unsupported (tables|columns)/);
    assert.equal(fileHash(file), before);
    assert.equal((await target.all('SELECT name FROM players')).length, 0);
  }
});

test('complete transfer and backup use the official remote HTTP driver and preserve all stored rows', async (t) => {
  const dir = folder(t),
    file = path.join(dir, 'source.sqlite');
  const source = new Accounts(file);
  await source.login('http_transfer', 'transfer-test-password', true);
  const profile = await source.get('http_transfer');
  profile.hc = 500;
  await source.save(profile);
  await source.purchase('http_transfer', 'headband');
  const expected = await inspectTransfer(source.store);
  await source.close();
  const fixture = await libsqlHttpServer();
  t.after(() => fixture.close());
  const target = new TursoAccountsRepository({
    url: 'libsql://test.turso.io',
    authToken: 'test-only-token',
    client: createClient({ url: fixture.url }),
  });
  t.after(() => target.close());
  await target.ready;
  // The driver loses the reply after SQLite has really committed the import.
  fixture.faults.loseCommitResponse = true;
  await assert.rejects(importSQLiteDatabase(file, target), /temporarily unavailable/);
  const repeated = await importSQLiteDatabase(file, target);
  assert.equal(repeated.alreadyImported, true);
  assert.equal(repeated.sha256, expected.sha256);
  const backup = await exportSQLiteDatabase(target, path.join(dir, 'from-http.sqlite'));
  assert.equal(backup.contentSha256, expected.sha256);
  assert.equal(backup.tables.purchase_receipts, 1);
  assert.equal(backup.tables.currency_ledger, 1);
});

test('legacy snapshot imports without touching source, preserves raw JSON, credentials and sessions, and restores from export', async (t) => {
  const dir = folder(t),
    file = path.join(dir, 'legacy.sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec(
    'CREATE TABLE players(name TEXT PRIMARY KEY,salt TEXT,password TEXT,data TEXT); CREATE TABLE sessions(token TEXT PRIMARY KEY,name TEXT,expires INTEGER);',
  );
  const raw = JSON.stringify({ ...newProfile('legacy_player'), hc: 731 }, null, 2);
  const salt = 'old-legacy-salt',
    password = 'legacy-local-password';
  const encoded = scryptSync(password, salt, 32).toString('hex');
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('legacy_player', salt, encoded, raw);
  legacy
    .prepare('INSERT INTO sessions VALUES(?,?,?)')
    .run('old-session-digest', 'legacy_player', Date.now() + 600000);
  legacy.close();
  const before = fileHash(file);
  const store = new SQLiteAccountsRepository(':memory:');
  t.after(() => store.close());
  const imported = await importSQLiteDatabase(file, store);
  assert.equal(imported.alreadyImported, false);
  assert.equal(imported.tables.players, 1);
  assert.equal(fileHash(file), before);
  assert.equal((await store.get('SELECT data FROM players'))?.data, raw);
  assert.equal((await store.credentialsFor('legacy_player'))?.password, encoded);
  assert.equal((await store.get('SELECT token FROM sessions'))?.token, 'old-session-digest');
  assert.equal((await importSQLiteDatabase(file, store)).alreadyImported, true);
  const destination = path.join(dir, 'remote-backup.sqlite');
  const result = await exportSQLiteDatabase(store, destination);
  assert.equal(result.contentSha256, imported.sha256);
  assert.equal(result.schema, 5);
  if (process.platform !== 'win32') assert.equal(statSync(destination).mode & 0o777, 0o600);
  const restored = new Accounts(destination);
  t.after(() => restored.close());
  const login = await restored.login('legacy_player', password);
  assert.equal(login.profile.hc, 731);
  assert.equal((await restored.store.credentialsFor('legacy_player'))?.scheme, 'argon2id');
  const snapshot = await inspectTransfer(store);
  assert.equal(snapshot.sha256, imported.sha256);
  await assert.rejects(exportSQLiteDatabase(store, destination), /already exists/);
});

test('import retries an unknown COMMIT outcome and never overwrites newer or nonempty data', async (t) => {
  const dir = folder(t),
    file = path.join(dir, 'source.sqlite');
  const source = new Accounts(file);
  await source.login('source_player', 'transfer-test-password', true);
  await source.close();
  const target = new SQLiteAccountsRepository(':memory:');
  t.after(() => target.close());
  const transaction = target.transaction.bind(target);
  let loseResponse = true;
  target.transaction = async (work) => {
    const result = await transaction(work);
    if (loseResponse) {
      loseResponse = false;
      throw Error('Simulated lost COMMIT response');
    }
    return result;
  };
  await assert.rejects(importSQLiteDatabase(file, target), /lost COMMIT/);
  assert.equal((await importSQLiteDatabase(file, target)).alreadyImported, true);
  await target.run("UPDATE players SET data=json_set(data,'$.hc',400)");
  await assert.rejects(importSQLiteDatabase(file, target), /newer player data/);
  assert.equal((await target.readProfile('source_player')).hc, 400);
  const occupied = new Accounts(':memory:');
  t.after(() => occupied.close());
  await occupied.login('existing_player', 'transfer-test-password', true);
  await assert.rejects(importSQLiteDatabase(file, occupied.store), /not empty/);
  assert.equal((await occupied.store.all('SELECT name FROM players')).length, 1);
  assert.equal((await occupied.profile('existing_player')).hc, 0);
});

test('partial transfer rolls back all account rows and oversized source leaves target empty', async (t) => {
  const dir = folder(t),
    file = path.join(dir, 'source.sqlite');
  const source = new Accounts(file);
  t.after(() => source.close());
  await source.login('source_player', 'transfer-test-password', true);
  const target = new SQLiteAccountsRepository(':memory:');
  t.after(() => target.close());
  const execute = target.execute.bind(target);
  target.execute = async (sql, args) => {
    if (sql.startsWith('INSERT INTO sessions(')) throw Error('Simulated transfer interruption');
    return execute(sql, args);
  };
  await assert.rejects(importSQLiteDatabase(file, target), /transfer interruption/);
  assert.equal((await target.all('SELECT name FROM players')).length, 0);
  assert.equal(
    (await target.all("SELECT name FROM sqlite_master WHERE name='street_hoops_import'")).length,
    0,
  );
  const profile = await source.get('source_player');
  profile.oversizedTestValue = 'x'.repeat(MAX_TRANSFER_BYTES);
  await source.save(profile);
  await assert.rejects(importSQLiteDatabase(file, target), /transfer limit/);
  assert.equal((await target.all('SELECT name FROM players')).length, 0);
  const missing = path.join(dir, 'must-not-remain.sqlite');
  await assert.rejects(exportSQLiteDatabase(source.store, missing), /transfer limit/);
  assert.equal(existsSync(missing), false);
});
