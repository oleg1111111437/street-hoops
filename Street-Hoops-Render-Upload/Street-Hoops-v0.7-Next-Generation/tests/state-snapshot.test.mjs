import assert from 'node:assert/strict';
import test from 'node:test';
import { poseFor } from '../public/motion.js';
import { blankInput, createGame, step } from '../public/simulation.js';
import { advanceSnapshot, readSnapshotCursor } from '../public/shared/protocol.js';
import { matchEventForWire } from '../server/state-snapshot.mjs';

for (const teamSize of [1, 2]) {
  test(`protocol 3 preserves ${teamSize}v${teamSize} pose and HUD data in fewer bytes`, () => {
    const game = createGame({ teamSize, seed: 53 });
    for (let i = 0; i < 130; i++) {
      step(
        game,
        game.players.map((p) => ({
          ...blankInput(),
          x: p.id ? 0.3 : -0.5,
          stance: p.id === 1,
        })),
      );
    }
    const matchId = 'ab'.repeat(24);
    const cursor = { matchId, seq: 10, tick: game.tick };
    const source = { type: 'state', state: game, seq: 10, drill: null, cursor };
    const legacy = matchEventForWire(source, 2);
    const current = matchEventForWire(source, 3);
    const { events, eventSeq, ...legacyGame } = game;
    assert.deepEqual(legacy.state, legacyGame);
    assert.equal(Object.hasOwn(current.state, 'events'), false);
    assert.equal(Object.hasOwn(current.state, 'eventSeq'), false);
    assert.equal(Object.hasOwn(legacy, 'cursor'), false);
    assert.equal(Object.hasOwn(legacy, 'matchId'), false);
    assert.equal(Object.hasOwn(current.state, 'rng'), false);
    assert.deepEqual(current.state.score, game.score);
    assert.equal(current.state.clock, game.clock);
    assert.equal(current.state.eventId, game.eventId);
    for (const p of game.players) {
      const projected = current.state.players[p.id];
      assert.deepEqual(projected.foot, Reflect.get(p, 'foot'));
      assert.deepEqual(poseFor(projected, current.state.ball), poseFor(p, game.ball));
    }
    const wireBytes = Buffer.byteLength(JSON.stringify(current));
    const legacyBytes = Buffer.byteLength(JSON.stringify(legacy));
    assert.ok(wireBytes < legacyBytes * 0.9, `${wireBytes} >= 90% of ${legacyBytes}`);
    const first = readSnapshotCursor(current);
    assert.deepEqual(first, cursor);
    assert.ok(first);
    assert.equal(advanceSnapshot(first, current), null);
    assert.equal(advanceSnapshot(first, { ...current, matchId: 'aa'.repeat(24), seq: 100 }), null);
    assert.equal(advanceSnapshot(first, { ...current, seq: 9 }), null);
    assert.deepEqual(advanceSnapshot(first, { ...current, seq: 11 }), { ...cursor, seq: 11 });
  });
}
