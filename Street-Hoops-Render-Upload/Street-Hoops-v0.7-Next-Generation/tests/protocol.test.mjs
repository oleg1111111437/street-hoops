import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeCommand,
  isServerEvent,
  negotiateProtocol,
  wireErrors,
} from '../public/shared/protocol.js';
import { createCommandRouter } from '../server/command-router.mjs';

test('current and legacy commands reject invalid fields and strip untrusted extras', () => {
  for (const value of [
    null,
    [],
    {},
    { type: 'input', input: { x: Infinity } },
    { type: 'input', input: { x: 1.01 } },
    { type: 'input', input: { z: '1' } },
    { type: 'input', input: { shoot: 'false' } },
    { type: 'solo', kind: 'story', index: -1 },
    { type: 'ranked', teamSize: 4 },
  ])
    assert.equal(decodeCommand(value).error, wireErrors.invalid);
  assert.equal(decodeCommand({ type: 'result', score: [99, 0] }).error, wireErrors.unknown);
  assert.equal(decodeCommand({ type: 'auth', token: [] }).error, wireErrors.auth);
  assert.equal(
    decodeCommand({ type: 'resume', code: 'ABCDEF', token: 1 }).error,
    wireErrors.resume,
  );
  const input = decodeCommand({
    type: 'input',
    input: { x: 1, sprint: true, speed: 99 },
    score: [1000, 0],
  }).command;
  assert.ok(input?.type === 'input' && input.input);
  assert.equal(input.input.x, 1);
  assert.equal(input.input.sprint, true);
  assert.equal(Object.hasOwn(input.input, 'speed'), false);
  assert.equal(Object.hasOwn(input, 'score'), false);
  assert.equal(isServerEvent({ type: 'state', state: [] }), false);
  assert.equal(isServerEvent({ type: 'state', state: { players: [], score: [0, 0] } }), true);
});

test('protocol rejection has no side effect through the command router', () => {
  const events = /** @type {unknown[]} */ ([]);
  const calls = /** @type {unknown[]} */ ([]);
  const pong = (/** @type {unknown} */ peer, /** @type {unknown} */ command) => calls.push(command);
  const router = createCommandRouter({
    authenticate: pong,
    ping: pong,
    leave: pong,
    resume: pong,
    ranked: pong,
    solo: pong,
    removed: pong,
    inRoom: pong,
  });
  const a = { protocol: 2, transmit: (/** @type {unknown} */ event) => events.push(event) };
  router(a, { type: 'handshake', protocol: 100 }, 0);
  router(a, { type: 'ranked' }, 1);
  assert.deepEqual(events, [{ type: 'error', ...wireErrors.stale }]);
  assert.deepEqual(calls, []);

  const oldCurrent = { ...a, protocol: 2 };
  router(oldCurrent, { type: 'handshake', protocol: 3 }, 0);
  assert.deepEqual(events.at(-1), { type: 'error', ...wireErrors.stale });
  assert.equal(oldCurrent.protocol, 0);

  const legacy = { ...a, protocol: 2 };
  router(legacy, { type: 'ranked', target: 200 }, 2);
  assert.deepEqual(calls, [{ type: 'ranked', teamSize: 1, partner: '' }]);
});

test('only current input commands carry a valid match cursor', () => {
  const command = { type: 'input', input: { x: 1 }, matchId: 'ab'.repeat(24), seq: 2 };
  const decoded = decodeCommand(command, 3).command;
  assert.equal(decoded?.matchId, command.matchId);
  assert.equal(decoded?.seq, command.seq);
  for (const seq of [undefined, -1, 0, 0.5, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(decodeCommand({ ...command, seq }, 3).error, wireErrors.invalid);
  assert.equal(decodeCommand({ ...command, matchId: undefined }, 3).error, wireErrors.invalid);
  assert.equal(decodeCommand(command, 2).command?.matchId, undefined);
});

test('new clients prefer version 3 and can use legacy version 2', () => {
  assert.equal(negotiateProtocol({ protocol: 2, versions: [1, 2, 3] }), 3);
  assert.equal(negotiateProtocol({ protocol: 2 }), 2);
  assert.equal(negotiateProtocol({ protocol: 2, versions: [2] }), 2);
  assert.equal(negotiateProtocol({ protocol: 2, versions: [1, 100] }), null);
});
