import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts } from '../accounts.mjs';
import { createAccountServices } from '../server/account-services.mjs';
import { createCommandRouter } from '../server/command-router.mjs';
import { matchQueuedPlayers } from '../server/matchmaking-service.mjs';
import { createGameService } from '../server/game-service.mjs';
import { createMatchOutcomes } from '../server/match-outcomes.mjs';
import { setTimeout as delay } from 'node:timers/promises';

test('command routing and game services accept a socket-free peer and an account port', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());

  const services = createAccountServices(accounts);
  const credentials = await services.auth.login('server_services', 'local-test-password', true);
  let profileReads = 0;
  let authReads = 0;
  const game = createGameService({
    auth: {
      ...services.auth,
      sessionFor: (token) => {
        authReads++;
        return services.auth.sessionFor(token);
      },
    },
    economy: {
      ...services.economy,
      profile: (name) => {
        profileReads++;
        return services.economy.profile(name);
      },
    },
  });
  const commands = createCommandRouter(game.commands);
  const events = /** @type {any[]} */ ([]);
  const peer = game.connect((event) => events.push(event));
  const now = Date.now();

  await commands(peer, { type: 'ranked' }, now);
  assert.match(events.at(-1).message, /Sign in/);
  await commands(peer, { type: 'auth', token: credentials.token }, now);
  assert.deepEqual(events.at(-1), { type: 'authenticated', name: 'server_services' });
  assert.equal(authReads, 1);

  await commands(peer, { type: 'ranked', teamSize: 1 }, now);
  assert.ok(events.some((event) => event.type === 'queue' && event.needed === 2));
  assert.equal(game.countRooms(), 1);
  assert.ok(profileReads >= 1);
  await commands(peer, { type: 'leave' }, now);
  assert.equal(game.countRooms(), 0);

  await commands(peer, { type: 'solo', kind: 'training', index: 'three' }, now);
  assert.ok(events.some((event) => event.type === 'start'));
  assert.equal(game.countRooms(), 1);
  game.disconnect(peer);
  assert.equal(game.countRooms(), 0);
});

test('one matchmaking sweep visits both modes when the queue is a single-use iterator', async () => {
  const sizeByIndex = [1, 1, 1, 2, 2, 2, 2];
  const entries = sizeByIndex.map((size, index) => ({
    size,
    phase: 'queued',
    partner: '',
    joinedAt: 0,
    peer: { account: 'queued_' + index, closed: false, available: () => index !== 0 },
  }));
  const started = /** @type {number[]} */ ([]);
  await matchQueuedPlayers(
    entries.values(),
    {
      matchmakingProfiles: async (names) =>
        new Map(names.map((name) => [name, { name, rp: 0, team: { rp: 0 }, ovr: 70 }])),
      blockedPairs: async () => [],
    },
    0,
    () => {},
    (group, size) => {
      assert.ok(group.every((entry) => entry.peer.available()));
      started.push(size);
      for (const entry of group) entry.phase = 'reserved';
    },
  );
  assert.deepEqual(started, [1, 2]);
});

function deferred() {
  let resolve = () => {};
  const promise = new Promise((done) => {
    resolve = () => done(undefined);
  });
  return { promise, resolve };
}

test('disconnect, leave and relevant revocation invalidate an in-flight authentication read', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  const services = createAccountServices(accounts);
  const credentials = await accounts.login('late_auth', 'local-test-password', true);
  for (const action of ['disconnect', 'leave', 'revoke', 'unrelated']) {
    const entered = deferred();
    const gate = deferred();
    const game = createGameService({
      ...services,
      auth: {
        ...services.auth,
        sessionFor: async (token) => {
          const session = await services.auth.sessionFor(token);
          entered.resolve();
          await gate.promise;
          return session;
        },
      },
    });
    const events = /** @type {any[]} */ ([]);
    const peer = game.connect((event) => events.push(event));
    const router = createCommandRouter(game.commands);
    const authenticating = router(peer, { type: 'auth', token: credentials.token }, Date.now());
    const queued = router(peer, { type: 'ranked' }, Date.now());
    await entered.promise;
    if (action === 'disconnect') game.disconnect(peer);
    else if (action === 'leave') router(peer, { type: 'leave' }, Date.now());
    else game.revokeConnections(action === 'revoke' ? 'late_auth' : 'another_player');
    gate.resolve();
    await Promise.all([authenticating, queued]);
    assert.equal(peer.account, action === 'unrelated' ? 'late_auth' : '', action);
    assert.equal(game.countRooms(), action === 'unrelated' ? 1 : 0, action);
    assert.equal(
      events.some((event) => event.type === 'authenticated'),
      action === 'unrelated',
      action,
    );
    await game.drain();
  }
});

test('a late profile cannot start a cancelled session or stop a different running match', async (t) => {
  const accounts = new Accounts(':memory:');
  t.after(() => accounts.close());
  const services = createAccountServices(accounts);
  const active = await accounts.login('active_match', 'local-test-password', true);
  const slow = await accounts.login('slow_profile', 'local-test-password', true);
  const entered = deferred();
  const gate = deferred();
  const game = createGameService({
    ...services,
    economy: {
      ...services.economy,
      profile: async (name) => {
        const profile = await services.economy.profile(name);
        if (name === 'slow_profile') {
          entered.resolve();
          await gate.promise;
        }
        return profile;
      },
    },
  });
  const router = createCommandRouter(game.commands);
  const events = /** @type {any[]} */ ([]);
  const playing = game.connect((event) => events.push(event));
  await router(playing, { type: 'auth', token: active.token }, Date.now());
  await router(playing, { type: 'solo', kind: 'training', index: 'three' }, Date.now());
  const start = events.find((event) => event.type === 'start');
  assert.ok(start);
  const activeRoom = playing.room;
  assert.ok(activeRoom);
  const waitingEvents = /** @type {any[]} */ ([]);
  const waiting = game.connect((event) => waitingEvents.push(event));
  await router(waiting, { type: 'auth', token: slow.token }, Date.now());
  const loading = router(waiting, { type: 'solo', kind: 'training', index: 'three' }, Date.now());
  await entered.promise;
  const timer = game.startLoop(
    () => {},
    () => {},
  );
  t.after(() => clearInterval(timer));
  const before = activeRoom.game.tick;
  await delay(80);
  assert.ok(
    activeRoom.game.tick > before + 1,
    'simulation progresses during a remote profile read',
  );
  router(waiting, { type: 'leave' }, Date.now());
  gate.resolve();
  await loading;
  assert.equal(
    waitingEvents.some((event) => event.type === 'start'),
    false,
  );
  assert.equal(game.countRooms(), 1);
  game.disconnect(playing);
  game.disconnect(waiting);
  await game.drain();
});

test('matchmaking skips empty queues and rechecks cancellation after delayed database reads', async () => {
  let reads = 0;
  const entered = deferred();
  const gate = deferred();
  const entries = [0, 1].map((id) => ({
    size: 1,
    phase: 'queued',
    partner: '',
    joinedAt: 0,
    peer: { account: 'cancel_' + id, closed: false, available: () => true },
  }));
  const economy = {
    matchmakingProfiles: async (/** @type {string[]} */ names) => {
      reads++;
      entered.resolve();
      await gate.promise;
      return new Map(names.map((name) => [name, { name, rp: 0, team: { rp: 0 }, ovr: 70 }]));
    },
    blockedPairs: async () => [],
  };
  let starts = 0;
  await matchQueuedPlayers(
    [],
    economy,
    0,
    () => {},
    () => {
      starts++;
    },
  );
  assert.equal(reads, 0);
  const pairing = matchQueuedPlayers(
    entries,
    economy,
    0,
    () => {},
    () => {
      starts++;
    },
  );
  await entered.promise;
  entries[0].phase = 'cancelled';
  gate.resolve();
  await pairing;
  assert.equal(starts, 0);
});

test('settlement waits for the durable acknowledgement and retries without overlapping requests', async () => {
  const staged = deferred();
  const settling = deferred();
  const committed = deferred();
  let stages = 0;
  let settlements = 0;
  const notices = /** @type {any[]} */ ([]);
  const receipt = [
    { coins: 5, profile: { name: 'first' } },
    { coins: 0, profile: { name: 'second' } },
  ];
  const economy = /** @type {any} */ ({
    stageResult: async () => {
      stages++;
      await staged.promise;
    },
    settle: async () => {
      settlements++;
      settling.resolve();
      await committed.promise;
      return receipt;
    },
  });
  const outcomes = createMatchOutcomes(economy, (outcome) => notices.push({ ...outcome }));
  const payload = {
    kind: /** @type {const} */ ('ranked'),
    id: 'durable',
    names: ['first', 'second'],
    teamSize: 1,
    winner: 0,
    score: [12, 4],
    forfeit: false,
    active: [true, true],
    leavers: [],
  };
  outcomes.submit(
    payload,
    { code: 'DURABL', tokens: ['one', 'two'], start: {}, finalState: {} },
    Date.now(),
  );
  for (let i = 0; i < 10; i++) outcomes.retry(Date.now() + 10000);
  assert.equal(stages, 1);
  assert.equal(notices.length, 0);
  staged.resolve();
  await settling.promise;
  for (let i = 0; i < 10; i++) outcomes.retry(Date.now() + 10000);
  assert.equal(settlements, 1);
  assert.equal(notices.length, 0, 'no result receipt before commit acknowledgement');
  committed.resolve();
  assert.deepEqual(await outcomes.flush(Date.now()), { pending: 0, unconfirmed: 0 });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].receipt, receipt);
});
