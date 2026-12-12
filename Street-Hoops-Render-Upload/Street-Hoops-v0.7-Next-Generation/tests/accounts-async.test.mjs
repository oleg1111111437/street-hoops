import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts, AccountError } from '../accounts.mjs';
import { defaultSettings } from '../public/shared/settings.js';

const password = 'local-only-concurrency-password';

function barrier() {
  let release = () => {};
  const promise = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  return { promise, release };
}

test('concurrent purchases and profile changes preserve every committed change and charge once', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  await accounts.registerAccount('async_player', 'async@example.invalid', password, true);
  const initial = await accounts.get('async_player');
  initial.hc = 1000;
  await accounts.save(initial);
  const settings = { ...defaultSettings(), volume: 0.2, reducedMotion: true };
  await Promise.all([
    accounts.purchase('async_player', 'headband'),
    accounts.purchase('async_player', 'headband'),
    accounts.cosmetic('async_player', { jersey: '#ff0000' }),
    accounts.updateSettings('async_player', settings),
  ]);
  const profile = await accounts.profile('async_player');
  assert.equal(profile.hc, 750);
  assert.deepEqual(profile.inventory, ['headband']);
  assert.equal(profile.purchases.length, 1);
  assert.equal(profile.style.jersey, '#ff0000');
  assert.deepEqual(profile.settings, settings);
  assert.equal(profile.profileVersion, 4);
  assert.equal(accounts.db.prepare('SELECT count(*) n FROM purchase_receipts').get()?.n, 1);
  assert.equal(
    accounts.db.prepare('SELECT sum(delta) total FROM currency_ledger').get()?.total,
    -250,
  );
});

test('concurrent retries of the same ranked result award one durable receipt', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  await accounts.login('async_alice', password, true);
  await accounts.login('async_bob', password, true);
  const outcomes = await Promise.all(
    Array.from({ length: 5 }, () =>
      accounts.settle('same-result', ['async_alice', 'async_bob'], 0, [21, 12]),
    ),
  );
  for (const outcome of outcomes) assert.deepEqual(outcome, outcomes[0]);
  const profile = await accounts.profile('async_alice');
  assert.equal(profile.wins, 1);
  assert.equal(profile.hc, 100);
  assert.equal(profile.history.length, 1);
  assert.equal(accounts.db.prepare('SELECT count(*) n FROM currency_ledger').get()?.n, 2);
  assert.equal(
    accounts.db.prepare('SELECT count(*) n FROM settlement_log WHERE settled_at IS NOT NULL').get()
      ?.n,
    1,
  );
});

test('a session revoked while a mutation waits cannot authorize that mutation', async (t) => {
  const accounts = new Accounts(':memory:');
  const entered = barrier();
  const release = barrier();
  t.after(async () => {
    release.release();
    await accounts.close();
  });
  const session = await accounts.login('guard_player', password, true);
  const held = accounts.store.transaction(async () => {
    await accounts.get('guard_player');
    entered.release();
    await release.promise;
  });
  await entered.promise;
  const revoke = accounts.logout(session.token);
  let mutated = false;
  const mutation = accounts.withSession(session.token, 'guard_player', async (name) => {
    mutated = true;
    return accounts.cosmetic(name, { jersey: '#ff0000' });
  });
  const denied = assert.rejects(
    mutation,
    (error) => error instanceof AccountError && error.status === 401,
  );
  release.release();
  await Promise.all([held, revoke, denied]);
  assert.equal(mutated, false);
  assert.equal((await accounts.profile('guard_player')).profileVersion, 0);
  await assert.rejects(
    accounts.withSession(
      (await accounts.login('guard_player', password)).token,
      'other_player',
      async () => {
        throw Error('Wrong account callback must never run');
      },
    ),
    (error) =>
      error instanceof AccountError && error.status === 409 && error.code === 'ACCOUNT_CHANGED',
  );
});

test('recovery acknowledgement does not wait for a remote account lookup', async (t) => {
  const accounts = new Accounts(':memory:');
  const entered = barrier();
  const release = barrier();
  t.after(async () => {
    release.release();
    await accounts.close();
  });
  await accounts.registerAccount(
    'recovery_async',
    'recovery-async@example.invalid',
    password,
    false,
  );
  const original = accounts.store.credentialsFor.bind(accounts.store);
  accounts.store.credentialsFor = async (identifier) => {
    entered.release();
    await release.promise;
    return original(identifier);
  };
  let delivered = false;
  await accounts.requestReset('recovery-async@example.invalid', async () => {
    delivered = true;
  });
  await entered.promise;
  assert.equal(delivered, false);
  release.release();
  await accounts.flushRecovery();
  assert.equal(delivered, true);
  assert.equal(accounts.db.prepare('SELECT count(*) n FROM password_resets').get()?.n, 1);
});
