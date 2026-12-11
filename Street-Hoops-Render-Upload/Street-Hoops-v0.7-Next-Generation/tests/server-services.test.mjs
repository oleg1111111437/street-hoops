import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts } from '../accounts.mjs';
import { createAccountServices } from '../server/account-services.mjs';
import { createCommandRouter } from '../server/command-router.mjs';
import { matchQueuedPlayers } from '../server/matchmaking-service.mjs';
import { createGameService } from '../server/game-service.mjs';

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

  commands(peer, { type: 'ranked' }, now);
  assert.match(events.at(-1).message, /Sign in/);
  commands(peer, { type: 'auth', token: credentials.token }, now);
  assert.deepEqual(events.at(-1), { type: 'authenticated', name: 'server_services' });
  assert.equal(authReads, 1);

  commands(peer, { type: 'ranked', teamSize: 1 }, now);
  assert.ok(events.some((event) => event.type === 'queue' && event.needed === 2));
  assert.equal(game.countRooms(), 1);
  assert.ok(profileReads >= 1);
  commands(peer, { type: 'leave' }, now);
  assert.equal(game.countRooms(), 0);

  commands(peer, { type: 'solo', kind: 'training', index: 'three' }, now);
  assert.ok(events.some((event) => event.type === 'start'));
  assert.equal(game.countRooms(), 1);
  game.disconnect(peer);
  assert.equal(game.countRooms(), 0);
});

test('one matchmaking sweep visits both modes when the queue is a single-use iterator', () => {
  const sizeByIndex = [1, 1, 1, 2, 2, 2, 2];
  const entries = sizeByIndex.map((size, index) => ({
    size,
    phase: 'queued',
    partner: '',
    joinedAt: 0,
    peer: { account: 'queued_' + index, closed: false, available: () => index !== 0 },
  }));
  const started = /** @type {number[]} */ ([]);
  matchQueuedPlayers(
    entries.values(),
    {
      matchmakingProfiles: (names) =>
        new Map(names.map((name) => [name, { name, rp: 0, team: { rp: 0 }, ovr: 70 }])),
      blockedPairs: () => [],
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
