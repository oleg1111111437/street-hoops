import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { backupDatabase, restoreDatabase, verifyDatabase } from '../server/database-backup.mjs';

test('online backup includes WAL progress, restores to a fresh file and never overwrites data', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'hoops-backup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source.sqlite');
  const backup = path.join(root, 'backup.sqlite');
  const restored = path.join(root, 'restored.sqlite');
  const db = new DatabaseSync(source);
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
    CREATE TABLE players(name TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE sessions(token TEXT PRIMARY KEY, name TEXT REFERENCES players(name));
    PRAGMA user_version=3;`);
  db.prepare('INSERT INTO players VALUES(?,?)').run(
    'backup_fixture',
    JSON.stringify({ coins: 400, inventory: ['headband'], xp: 90 }),
  );
  assert.ok(statSync(source + '-wal').size > 0);
  const receipt = await backupDatabase(source, backup);
  assert.equal(receipt.tables.players, 1);
  assert.equal(receipt.schema, 3);
  assert.match(receipt.sha256, /^[a-f0-9]{64}$/);
  if (process.platform !== 'win32') assert.equal(statSync(backup).mode & 0o777, 0o600);
  const bytes = readFileSync(backup);
  await assert.rejects(backupDatabase(source, backup), /already exists/);
  assert.deepEqual(readFileSync(backup), bytes);
  await assert.rejects(restoreDatabase(backup, source), /already exists/);
  await restoreDatabase(backup, restored);
  assert.deepEqual(verifyDatabase(restored), { schema: 3, tables: { players: 1, sessions: 0 } });
  const check = new DatabaseSync(restored, { readOnly: true });
  assert.deepEqual(
    check.prepare('SELECT * FROM players').all(),
    db.prepare('SELECT * FROM players').all(),
  );
  check.close();
});
