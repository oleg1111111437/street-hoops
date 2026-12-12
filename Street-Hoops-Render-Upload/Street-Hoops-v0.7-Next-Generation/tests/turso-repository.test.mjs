import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client/http';
import { setTimeout as delay } from 'node:timers/promises';
import { SQLiteAccountsRepository } from '../server/accounts/sqlite-repository.mjs';
import {
  TursoAccountsRepository,
  tursoHttpsUrl,
  createTursoFetch,
} from '../server/accounts/turso-repository.mjs';
import { StorageUnavailableError } from '../server/accounts/storage-error.mjs';
import { libsqlHttpServer } from './fixtures/libsql-http-server.mjs';

const profile = (name = 'player') => ({ name, hc: 0, season: '', progress: {} });

function deferred() {
  /** @type {(value?: unknown) => void} */ let resolve = () => {};
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** @param {Awaited<ReturnType<typeof libsqlHttpServer>>} server */
function remote(server) {
  const client = createClient({ url: server.url });
  return new TursoAccountsRepository({
    url: 'libsql://test.turso.io',
    authToken: 'test-token',
    client,
  });
}

test('SQLite async transaction waits, isolates outside queries, and rolls back nested failure', async () => {
  const store = new SQLiteAccountsRepository(':memory:');
  await store.register('player', 'player@example.invalid', 'hash', profile());
  const began = deferred(),
    release = deferred();
  let observed = false;
  const write = store.transaction(async () => {
    const p = await store.readProfile('player');
    p.hc = 5;
    await store.saveProfile(p);
    began.resolve();
    await release.promise;
  });
  await began.promise;
  const read = store.readProfile('player').then((p) => {
    observed = true;
    return p;
  });
  await delay(5);
  assert.equal(observed, false, 'outside read must not enter the uncommitted local connection');
  release.resolve();
  await write;
  assert.equal((await read).hc, 5);
  assert.deepEqual(await store.profileRecord('player'), {
    profile: { ...profile(), hc: 5 },
    version: 1,
  });
  await assert.rejects(
    store.transaction(async () => {
      await store.saveProfile({ ...profile(), hc: 99 });
      try {
        await store.transaction(async () => {
          throw Error('nested failure');
        });
      } catch {
        /* swallowed by caller */
      }
    }),
    /nested failure/,
  );
  assert.equal((await store.readProfile('player')).hc, 5);
  await Promise.all(
    [1, 2].map(() =>
      store.transaction(async () => {
        const p = await store.readProfile('player');
        await delay(1);
        p.hc++;
        await store.saveProfile(p);
      }),
    ),
  );
  assert.equal((await store.readProfile('player')).hc, 7);
  await store.close();
});

test('closing waits for an accepted transaction and rejects new operations', async () => {
  const store = new SQLiteAccountsRepository(':memory:');
  const entered = deferred(),
    release = deferred();
  const work = store.transaction(async () => {
    entered.resolve();
    await release.promise;
    await store.register('player', null, 'hash', profile());
  });
  await entered.promise;
  const closing = store.close();
  await assert.rejects(store.readProfile('player'), /closed/);
  release.resolve();
  await work;
  await closing;
  assert.equal(store.db.isOpen, false);
});

test('Turso official HTTP driver migrates, persists across clients, and rolls back atomically', async (t) => {
  const server = await libsqlHttpServer();
  t.after(() => server.close());
  const store = remote(server);
  await store.ready;
  await store.register('player', 'player@example.invalid', 'hash', profile());
  await store.transaction(async () => {
    await store.saveProfile({ ...profile(), hc: 20 });
    await store.addSession('token-hash', 'player', Date.now(), Date.now() + 1000, true);
  });
  await assert.rejects(
    store.transaction(async () => {
      await store.saveProfile({ ...profile(), hc: 1 });
      await store.recordCurrency('purchase', 'unknown', 'nonexistent', -1);
    }),
    StorageUnavailableError,
  );
  assert.equal((await store.profileRecord('player')).profile.hc, 20);
  await store.close();
  const reopened = remote(server);
  await reopened.ready;
  assert.equal((await reopened.credentialsFor('player'))?.email, 'player@example.invalid');
  assert.equal((await reopened.sessionFor('token-hash', Date.now()))?.name, 'player');
  assert.equal((await reopened.readProfile('player')).hc, 20);
  assert.equal(
    (await reopened.get('SELECT version FROM street_hoops_schema WHERE id=1'))?.version,
    5,
  );
  assert.ok(server.statements.some((sql) => /^BEGIN IMMEDIATE/i.test(sql)));
  assert.ok(server.statements.some((sql) => /^ROLLBACK/i.test(sql)));
  assert.ok(
    !server.statements.some((sql) => /PRAGMA\s+(user_version\s*=|journal_mode)/i.test(sql)),
  );
  await reopened.close();
});

test('an unknown remote COMMIT response never acknowledges success and can be reconciled by result ID', async (t) => {
  const server = await libsqlHttpServer();
  t.after(() => server.close());
  const store = remote(server);
  await store.ready;
  await store.register('player', null, 'hash', profile());
  await store.stageSettlement(
    'match-1',
    JSON.stringify({ id: 'match-1' }),
    new Date().toISOString(),
  );
  server.faults.loseCommitResponse = true;
  await assert.rejects(
    store.transaction(async () => {
      await store.saveProfile({ ...profile(), hc: 10 });
      await store.recordCurrency('match', 'match-1', 'player', 10);
      await store.commitSettlement('match-1', [{ coins: 10 }]);
      return 'success';
    }),
    StorageUnavailableError,
  );
  assert.deepEqual((await store.settlement('match-1'))?.receipt, [{ coins: 10 }]);
  assert.equal((await store.readProfile('player')).hc, 10);
  assert.equal((await store.get('SELECT count(*) n FROM currency_ledger'))?.n, 1);
  await store.close();
});

test('remote quota errors are sanitized and never cause a local fallback', async (t) => {
  const server = await libsqlHttpServer();
  t.after(() => server.close());
  const store = remote(server);
  await store.ready;
  server.faults.block = true;
  await assert.rejects(store.register('player', null, 'hash', profile()), (error) => {
    assert.ok(error instanceof StorageUnavailableError);
    assert.equal(error.status, 503);
    assert.equal(error.code, 'STORAGE_UNAVAILABLE');
    assert.ok(!String(error).includes('secret'));
    assert.ok(!String(error).includes('turso.io'));
    return true;
  });
  server.faults.block = false;
  assert.equal(await store.credentialsFor('player'), null);
  await store.close();
});

test('remote migration refuses unmanaged data and future schemas without deleting them', async (t) => {
  for (const table of ['untouched', 'sqliteArchive', 'street_hoops_schema']) {
    const future = table === 'street_hoops_schema';
    const server = await libsqlHttpServer();
    t.after(() => server.close());
    const raw = new DatabaseSync(server.file);
    raw.exec(
      future
        ? 'CREATE TABLE street_hoops_schema(id INTEGER PRIMARY KEY, version INTEGER); INSERT INTO street_hoops_schema VALUES(1,99);'
        : `CREATE TABLE ${table}(secret TEXT); INSERT INTO ${table} VALUES('retained');`,
    );
    const store = remote(server);
    await assert.rejects(store.ready, future ? /Unsupported/ : /explicit verified import/);
    assert.equal(
      raw
        .prepare(
          future ? 'SELECT version v FROM street_hoops_schema' : `SELECT secret v FROM ${table}`,
        )
        .get()?.v,
      future ? 99 : 'retained',
    );
    raw.close();
    await store.close();
  }
});

test('secure Turso URL conversion and fetch prevent credential redirection', async () => {
  assert.equal(tursoHttpsUrl('libsql://game-example.turso.io'), 'https://game-example.turso.io/');
  assert.equal(tursoHttpsUrl('https://game-example.turso.io/'), 'https://game-example.turso.io/');
  for (const value of [
    'file:local.db',
    'http://game.turso.io',
    'libsql://game.turso.io?tls=0',
    'https://x:y@game.turso.io',
    'https://example.com',
    'https://game.turso.io/path',
  ])
    assert.throws(() => tursoHttpsUrl(value));
  let sent = 0;
  const guarded = createTursoFetch({
    origin: 'https://game.turso.io/',
    fetchImpl: async (request, init) => {
      sent++;
      assert.equal(init?.redirect, 'error');
      assert.ok(init?.signal);
      return new Response('{}');
    },
  });
  await guarded(new Request('https://game.turso.io/v2/pipeline'));
  await assert.rejects(
    guarded(new Request('https://other.turso.io/v2/pipeline')),
    StorageUnavailableError,
  );
  assert.equal(sent, 1);
});

test('Turso HTTP request deadline aborts waiting for a stalled response body', async () => {
  const guarded = createTursoFetch({
    origin: 'https://game.turso.io/',
    timeoutMs: 30,
    fetchImpl: async (_, init) => {
      return new Response(
        new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener('abort', () => controller.error(Error('aborted')), {
              once: true,
            });
          },
        }),
      );
    },
  });
  const response = await guarded(new Request('https://game.turso.io/v2/pipeline'));
  const keepAlive = delay(100);
  await assert.rejects(response.text(), /aborted/);
  await keepAlive;
});

test('remote startup refuses disabled foreign keys before creating schema or data', async (t) => {
  const server = await libsqlHttpServer({ foreignKeys: false });
  t.after(() => server.close());
  const store = remote(server);
  await assert.rejects(store.ready, StorageUnavailableError);
  const raw = new DatabaseSync(server.file);
  assert.equal(raw.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get()?.n, 0);
  raw.close();
  await store.close();
});
