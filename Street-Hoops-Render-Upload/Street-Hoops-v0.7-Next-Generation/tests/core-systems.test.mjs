import assert from 'node:assert/strict';
import test from 'node:test';
import { aiInput, createGame, step } from '../public/simulation.js';
import { COURT, TICK_HZ, clamp } from '../public/shared/game/config.js';
import { cleanInput } from '../public/shared/game/command.js';
import { ARCHETYPES } from '../public/progress.js';

/** @param {ReturnType<typeof createGame>} game @param {number} shooter */
function dropThroughRim(game, shooter) {
  Object.assign(game.ball, {
    owner: -1,
    shooter,
    points: 2,
    age: 0.3,
    scored: false,
    x: COURT.hoopX,
    z: COURT.hoopZ,
    y: COURT.rimY + 0.04,
    vx: 0,
    vz: 0,
    vy: -24,
  });
  step(game);
}

test('score and finish share an ordered event stream, with no second basket after the final tick', () => {
  const game = createGame({ teamSize: 2, winByTwo: true });
  game.score = [9, 10];
  dropThroughRim(game, 2);
  assert.deepEqual(game.score, [11, 10]);
  assert.equal(game.phase, 'scored');
  assert.deepEqual(game.events, [
    { type: 'ShotScored', player: 2, team: 0, points: 2, tick: 1, seq: 1 },
  ]);
  assert.equal(game.event, '+2  ·  BUCKET');
  assert.equal(game.noticeKind, 'score');
  step(game);
  assert.deepEqual(game.events, []);

  for (let i = 0; i < 3 * TICK_HZ && game.phase === 'scored'; i++) step(game);
  for (let i = 0; i < 2 * TICK_HZ && game.ball.owner < 0; i++) step(game);
  dropThroughRim(game, 2);
  assert.deepEqual(game.score, [13, 10]);
  assert.deepEqual(game.events, [
    { type: 'ShotScored', player: 2, team: 0, points: 2, tick: game.tick, seq: 3 },
    { type: 'MatchFinished', winner: 0, score: [13, 10], tick: game.tick, seq: 4 },
  ]);
  assert.equal(game.event, 'GAME OVER');
  assert.equal(game.noticeKind, null);
  dropThroughRim(game, 2);
  assert.deepEqual(game.score, [13, 10]);
  assert.deepEqual(game.events, []);
  assert.equal(game.players[2].stats.made, 2);
});

test('shot-clock stoppage and next possession emit one event each', () => {
  const game = createGame();
  game.clock = 0;
  step(game);
  assert.equal(game.ball.owner, -1);
  assert.deepEqual(game.events, [
    { type: 'PlayStopped', reason: 'shotClock', next: 1, seq: 1, tick: 1 },
  ]);
  for (let i = 0; i < 2 * TICK_HZ && game.ball.owner < 0; i++) step(game);
  assert.equal(game.ball.owner, 1);
  assert.equal(game.clock, game.clockMax);
  assert.deepEqual(game.events, [
    { type: 'PossessionChanged', from: 0, to: 1, seq: 2, tick: game.tick },
  ]);
  step(game);
  assert.deepEqual(game.events, []);
});

test('normal, bounce and lob use distinct trajectories and can each reach a teammate', () => {
  const velocities = [];
  for (const pass of ['normal', 'bounce', 'lob']) {
    const game = createGame({ teamSize: 2 });
    Object.assign(game.players[0], { x: 0, z: 1.3 });
    Object.assign(game.players[2], { x: -3, z: 1.3 });
    Object.assign(game.players[1], { x: 5, z: -3 });
    Object.assign(game.players[3], { x: 5, z: -5 });
    step(game);
    step(game, [{ pass }]);
    assert.equal(game.ball.owner, -1);
    assert.equal(game.players[0].stats.passes, 1);
    assert.deepEqual(game.events, [{ type: 'PassReleased', player: 0, seq: 1, tick: 2 }]);
    velocities.push(game.ball.vy);
    for (let i = 0; i < 2 * TICK_HZ && game.ball.owner === -1; i++) step(game);
    assert.equal(game.ball.owner, 2, pass);
    assert.deepEqual(game.events, [
      { type: 'PossessionChanged', from: 0, to: 2, seq: 2, tick: game.tick },
    ]);
  }
  assert.ok(velocities[1] < 0 && velocities[0] > 0 && velocities[2] > velocities[0]);
});

test('a teammate screen counts only on contact with a moving opponent', () => {
  const game = createGame({ teamSize: 2 });
  const [, defender, screener] = game.players;
  Object.assign(defender, { x: 1, z: 0, vx: -1.5, vz: 2.5 });
  Object.assign(screener, { x: 0.4, z: 0 });
  step(game, [{}, {}, { screen: true }]);
  assert.equal(screener.stats.screens, 1);
  assert.ok(defender.stun > 0);
  assert.equal(game.ball.owner, 0);
  step(game, [{}, {}, { screen: true }]);
  assert.equal(screener.stats.screens, 1);
});

test('a timed steal turns over control, and CPU policy issues normal commands without writes', () => {
  const game = createGame({ seed: 1, types: ['balanced', 'defender'] });
  const [handler, defender] = game.players;
  Object.assign(handler, { x: 0, z: 0 });
  Object.assign(defender, { x: -0.5, z: -0.65 });
  step(game, [{ shoot: true }]);
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const before = structuredClone(game);
    const command = aiInput(game, 1, difficulty);
    assert.deepEqual(command, cleanInput(command));
    assert.deepEqual(game, before);
  }
  step(game, [{ shoot: true }, { steal: true }]);
  assert.equal(handler.stats.turnovers, 1);
  assert.equal(defender.stats.steals, 1);
  assert.equal(game.ball.owner, 1);
  assert.equal(handler.charging, false);
});

test('the drawn three-point radius and the rule agree at either side of the line', () => {
  for (const [offset, expected] of [
    [-1e-5, 2],
    [1e-5, 3],
  ]) {
    const game = createGame({
      practice: true,
      practiceSpot: [COURT.hoopX, COURT.hoopZ + COURT.threePointRadius + offset],
    });
    for (let i = 0; i < 35; i++) step(game, [{ shoot: true }]);
    step(game);
    assert.equal(game.ball.points, expected);
    assert.equal(game.feedback?.zone, expected === 3 ? 'three' : 'mid');
  }
  assert.deepEqual(
    ARCHETYPES.map((type) => createGame({ types: [type] }).players[0].type),
    ARCHETYPES,
  );
  assert.equal(clamp(Infinity, -1, 1), 1);
  assert.equal(clamp(-Infinity, -1, 1), -1);
  assert.ok(Number.isNaN(clamp(NaN, -1, 1)));
});
