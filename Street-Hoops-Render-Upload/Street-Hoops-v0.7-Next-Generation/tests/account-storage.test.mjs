import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Accounts } from '../accounts.mjs';
import { freshProgress } from '../public/progress.js';
import { ACCOUNTS_SCHEMA_VERSION } from '../server/accounts/schema.mjs';
const now = new Date('2026-03-16T12:00:00Z');
const names = ['alice', 'bob', 'claire', 'david'];
/** @param {string} name */
function savedProfile(name) {
  return {
    name,
    season: '2026-03',
    rp: 150,
    hc: 850,
    wins: 3,
    losses: 1,
    streak: 2,
    peak: 150,
    rewardPeak: 150,
    inventory: ['retro'],
    equipped: { skin: 'retro' },
    purchases: [{ id: 'retro', price: 750, date: now.toISOString() }],
    progress: { ...freshProgress(), xp: 240, points: 8 },
    history: [{ id: 'historical' }],
    daily: {},
    weekly: {},
  };
}
/** @param {import('node:test').TestContext} t */
function temp(t) {
  t.mock.timers.enable({ apis: ['Date'], now });
  const dir = mkdtempSync(join(tmpdir(), 'street-hoops-storage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
/** @param {DatabaseSync} db @param {string[]} players */
function seed(db, players) {
  const insert = db.prepare('INSERT INTO players (name,salt,password,data) VALUES(?,?,?,?)');
  for (const name of players)
    insert.run(name, 'fixture', 'fixture', JSON.stringify(savedProfile(name)));
}
test('migration preserves legacy bytes and receipts, is repeatable, and backup restores to another database', async (t) => {
  const dir = temp(t);
  const original = join(dir, 'legacy.sqlite');
  const copy = join(dir, 'restore.sqlite');
  const old = new DatabaseSync(original);
  old.exec(`
    CREATE TABLE players (name TEXT PRIMARY KEY, salt TEXT NOT NULL, password TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE matches (id TEXT PRIMARY KEY, a TEXT NOT NULL,b TEXT NOT NULL,day TEXT NOT NULL,result TEXT NOT NULL);
  `);
  seed(old, names.slice(0, 2));
  const historical = [{ id: 'historical', coins: 25, profile: savedProfile('alice') }];
  old
    .prepare('INSERT INTO matches VALUES(?,?,?,?,?)')
    .run('historical', 'alice', 'bob', '2026-03-16', JSON.stringify(historical));
  const baseline = old.prepare('SELECT * FROM players ORDER BY name').all();
  old.close();
  const migrated = new Accounts(original);
  await migrated.ready;
  try {
    assert.equal(
      migrated.db.prepare('PRAGMA user_version').get()?.user_version,
      ACCOUNTS_SCHEMA_VERSION,
    );
    assert.deepEqual(
      migrated.db.prepare('SELECT name,salt,password,data FROM players ORDER BY name').all(),
      baseline,
    );
    assert.deepEqual(
      await migrated.settle('historical', names.slice(0, 2), 0, [21, 12]),
      historical,
    );
    assert.equal((await migrated.profile('alice')).progress.xp, 240);
    assert.equal((await migrated.profile('alice')).team.rp, 0);
    assert.equal((await migrated.profile('alice')).hc, 850);
    assert.deepEqual((await migrated.profile('alice')).inventory, ['retro']);
    assert.equal(await migrated.pairCount('alice', 'bob'), 1);
    await backup(migrated.db, copy);
  } finally {
    await migrated.close();
  }
  const restored = new Accounts(copy);
  await restored.ready;
  try {
    assert.equal(
      restored.db.prepare('PRAGMA user_version').get()?.user_version,
      ACCOUNTS_SCHEMA_VERSION,
    );
    assert.equal(restored.db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.deepEqual(
      restored.db.prepare('SELECT name,salt,password,data FROM players ORDER BY name').all(),
      baseline,
    );
    assert.deepEqual(
      await restored.settle('historical', names.slice(0, 2), 0, [21, 12]),
      historical,
    );
  } finally {
    await restored.close();
  }
});
test('failed schema migration rolls back and newer versions fail closed', async (t) => {
  const path = join(temp(t), 'invalid.sqlite');
  const legacy = new DatabaseSync(path);
  // An unrelated legacy table conflicts with one of the new names.
  legacy.exec(
    "CREATE TABLE currency_ledger (legacy_value TEXT); INSERT INTO currency_ledger VALUES ('keep');",
  );
  legacy.close();
  await assert.rejects(async () => new Accounts(path).ready, /currency_ledger/);
  const check = new DatabaseSync(path);
  try {
    assert.equal(check.prepare('PRAGMA user_version').get()?.user_version, 0);
    assert.equal(
      check.prepare("SELECT name FROM sqlite_schema WHERE name='settlement_log'").get(),
      undefined,
    );
    assert.equal(
      check.prepare('SELECT legacy_value FROM currency_ledger').get()?.legacy_value,
      'keep',
    );
    check.exec('PRAGMA user_version=999');
    await assert.rejects(
      async () => new Accounts(path).ready,
      /Unsupported accounts database schema/,
    );
    assert.equal(check.prepare('PRAGMA user_version').get()?.user_version, 999);
  } finally {
    check.close();
  }
});
test('a failed team write rolls back all profiles; recovery uses the recorded result once', async (t) => {
  const path = join(temp(t), 'team.sqlite');
  const first = new Accounts(path);
  await first.ready;
  try {
    seed(first.db, names);
    first.db.exec(`
      CREATE TRIGGER reject_third_update BEFORE UPDATE OF data ON players
      WHEN NEW.name='claire' BEGIN SELECT RAISE(FAIL,'fixture third update'); END;
    `);
    await assert.rejects(
      async () => await first.settleTeam('team', names, 0, [21, 10]),
      /fixture third update/,
    );
    assert.equal(
      first.db.prepare('SELECT settled_at FROM settlement_log WHERE id=?').get('team')?.settled_at,
      null,
    );
    assert.equal(first.db.prepare('SELECT count(*) AS total FROM currency_ledger').get()?.total, 0);
    for (const name of names) assert.equal((await first.profile(name)).team.history.length, 0);
    first.db.exec('DROP TRIGGER reject_third_update');
  } finally {
    await first.close();
  }
  t.mock.timers.setTime(now.getTime() + 86400000);
  const recovered = new Accounts(path);
  await recovered.ready;
  try {
    await assert.rejects(
      async () => await recovered.settleTeam('team', names, 1, [10, 21]),
      /Conflicting result ID/,
    );
    await recovered.recoverResults();
    await recovered.recoverResults();
    const response = await recovered.settleTeam('team', names, 0, [21, 10]);
    assert.deepEqual(
      response.map((/** @type {{ coins: number }} */ entry) => entry.coins),
      [100, 25, 100, 25],
    );
    for (const name of names) {
      const profile = await recovered.profile(name);
      assert.equal(profile.team.history.length, 1);
      assert.equal(profile.team.history[0].date, now.toISOString());
    }
    const row = recovered.db.prepare('SELECT receipt FROM settlement_log WHERE id=?').get('team');
    assert.ok(!String(row?.receipt).includes('"profile"'));
    assert.equal(
      recovered.db.prepare('SELECT sum(delta) AS total FROM currency_ledger').get()?.total,
      250,
    );
    assert.equal(
      recovered.db.prepare('SELECT count(*) AS total FROM team_pairs WHERE day=?').get('2026-03-16')
        ?.total,
      4,
    );
  } finally {
    await recovered.close();
  }
});
test('profile and indexed leaderboard reads leave storage untouched across a UTC season boundary', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-31T23:59:59.999Z') });
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => await accounts.close());
  seed(accounts.db, ['bob', 'alice']);
  const profile = await accounts.get('alice');
  profile.peak = 1200;
  profile.progress.attributes.speed = 99;
  await accounts.save(profile);
  const before = accounts.db.prepare('SELECT name,data FROM players ORDER BY name').all();
  t.mock.timers.setTime(Date.parse('2026-04-01T00:00:00.000Z'));
  assert.deepEqual(
    (await accounts.leaders(1)).map((player) => [player.name, player.rp, player.wins]),
    [
      ['alice', 90, 0],
      ['bob', 90, 0],
    ],
  );
  assert.deepEqual(
    (await accounts.leaders(2)).map((player) => player.rp),
    [0, 0],
  );
  assert.ok((await accounts.profile('alice')).inventory.includes('legend'));
  const card = (await accounts.matchmakingProfiles(['alice'], Date.now())).get('alice');
  assert.deepEqual(card, {
    name: 'alice',
    rp: 90,
    team: { rp: 0 },
    ovr: (await accounts.profile('alice')).ovr,
  });
  assert.deepEqual(
    accounts.db.prepare('SELECT name,data FROM players ORDER BY name').all(),
    before,
  );
  await accounts.rolloverSeason();
  const after = accounts.db.prepare('SELECT name,data FROM players ORDER BY name').all();
  assert.notDeepEqual(after, before);
  await accounts.rolloverSeason();
  assert.deepEqual(accounts.db.prepare('SELECT name,data FROM players ORDER BY name').all(), after);
  const rolled = await accounts.profile('alice');
  assert.equal(rolled.seasonHistory.length, 1);
  assert.deepEqual(rolled.inventory, ['retro', 'legend']);
  assert.equal(rolled.rp, 90);
});
test('matchmaking finds only same-day pairs at the repeat cap in either order', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const accounts = new Accounts(':memory:');
  await accounts.ready;
  t.after(async () => await accounts.close());
  seed(accounts.db, names);
  for (const [i, order] of [
    ['alice', 'bob'],
    ['bob', 'alice'],
    ['alice', 'bob'],
  ].entries()) {
    await accounts.settle(String(i), order, 0, [21, 12]);
  }
  assert.deepEqual(await accounts.blockedPairs(1, names, now.getTime()), [['alice', 'bob']]);
  assert.deepEqual(await accounts.blockedPairs(1, ['alice', 'claire'], now.getTime()), []);
  assert.deepEqual(await accounts.blockedPairs(2, names, now.getTime()), []);
  assert.deepEqual(await accounts.blockedPairs(1, names, now.getTime() + 86400000), []);
});
