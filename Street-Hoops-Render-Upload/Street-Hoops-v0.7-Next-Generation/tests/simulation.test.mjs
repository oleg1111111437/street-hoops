import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, aiInput, blankInput, cleanInput, COURT } from '../public/simulation.js';
const B = blankInput;
const advance = (s, n, a = B(), b = B()) => {
  for (let i = 0; i < n; i++) step(s, [a, b]);
};
function green(s) {
  advance(s, 35, { ...B(), shoot: true });
  step(s);
  assert.equal(s.feedback.perfect, true);
  assert.equal(s.ball.owner, -1);
  advance(s, 115);
}
test('perfect release is scored only after physical flight; three-point range', () => {
  let s = createGame({ practice: true, seed: 1 });
  advance(s, 35, { ...B(), shoot: true });
  step(s);
  assert.equal(s.feedback.label, 'GREEN RELEASE');
  assert.equal(s.score[0], 0);
  assert.equal(s.ball.owner, -1);
  advance(s, 50);
  assert.equal(s.score[0], 0);
  advance(s, 70);
  assert.deepEqual(s.score, [3, 0]);
  assert.equal(s.players[0].stats.made, 1);
  assert.equal(s.players[0].stats.threes, 1);
});
test('two-point range and score reset', () => {
  let s = createGame({ practice: true, seed: 2 });
  s.players[0].z = -2.7;
  green(s);
  assert.equal(s.score[0], 2);
  advance(s, 140);
  assert.equal(s.phase, 'play');
  assert.equal(s.ball.owner, 0);
});
test('movement and sprint consume stamina; player remains in bounds', () => {
  let s = createGame({ practice: true });
  advance(s, 60, { ...B(), x: 1, sprint: true });
  assert.ok(s.players[0].x > 3);
  assert.ok(s.players[0].stamina < 90);
  advance(s, 600, { ...B(), x: 1, sprint: true });
  assert.ok(s.players[0].x <= COURT.x);
});
test('dribble skill switches hands and has stamina cost', () => {
  let s = createGame({ practice: true });
  step(s, [{ ...B(), move: 'cross' }, B()]);
  assert.equal(s.players[0].hand, 1);
  assert.equal(s.players[0].action, 'cross');
  assert.ok(s.players[0].stamina < 100);
  advance(s, 15);
  assert.equal(s.players[0].hand, -1);
});
test('shot clock switches possession', () => {
  let s = createGame({ clock: 8 });
  advance(s, 490);
  assert.equal(s.phase, 'check');
  advance(s, 80);
  assert.equal(s.ball.owner, 1);
  assert.equal(s.possession, 1);
});
test('out of bounds awards opponent possession', () => {
  let s = createGame();
  s.ball.owner = -1;
  s.ball.x = COURT.x + 2;
  step(s);
  assert.equal(s.phase, 'check');
  assert.equal(s.next, 1);
});
test('invalid remote inputs are bounded and unrecognized moves ignored', () => {
  assert.deepEqual(cleanInput({ x: 100, z: -100, move: 'teleport', shoot: 1 }), {
    ...B(),
    x: 1,
    z: -1,
    shoot: true,
  });
});
test('alternate possession after a made basket', () => {
  let s = createGame({ seed: 1, makeItTakeIt: false });
  green(s);
  assert.equal(s.score[0], 3);
  advance(s, 160);
  assert.equal(s.ball.owner, 1);
});
test('game completes with win-by-two and AI opponents', () => {
  let s = createGame({ seed: 321 });
  for (let i = 0; i < 60000 && s.phase !== 'over'; i++)
    step(s, [aiInput(s, 0, 'hard'), aiInput(s, 1, 'hard')]);
  assert.equal(s.phase, 'over');
  assert.ok(s.score[s.winner] >= 11);
  assert.ok(s.score[s.winner] - s.score[1 - s.winner] >= 2);
  assert.ok(s.players.every((p) => p.stats.shots > 0));
});
test('pump fake raises ball without releasing it; takeover is earned and activated', () => {
  let s = createGame({ practice: true });
  step(s, [{ ...B(), move: 'fake' }, B()]);
  assert.equal(s.players[0].action, 'fake');
  assert.equal(s.ball.owner, 0);
  s.players[0].takeover = 100;
  step(s, [{ ...B(), boost: true }, B()]);
  assert.equal(s.players[0].takeover, 0);
  assert.equal(s.players[0].boostT, 12);
  advance(s, 60);
  assert.ok(s.players[0].boostT < 12 && s.players[0].boostT > 10);
});
test('close finishing action scores without teleporting the ball into the hoop', () => {
  let s = createGame({ practice: true, seed: 1 });
  s.players[0].z = -4.85;
  advance(s, 35, { ...B(), shoot: true });
  step(s);
  assert.equal(s.players[0].action, 'dunk');
  assert.equal(s.score[0], 0);
  advance(s, 60);
  assert.equal(s.score[0], 2);
});
test('a rushed close finish becomes a layup instead of a below-rim dunk', () => {
  const state = createGame({ practice: true, seed: 1 });
  state.players[0].z = -4.85;
  advance(state, 20, { ...B(), shoot: true });
  assert.equal(state.players[0].gatherDunk, true);
  step(state);
  assert.equal(state.feedback?.shot, 'layup');
  assert.equal(state.score[0], 0);
  assert.equal(state.ball.owner, -1);
});
test('rim contact uses local contact normal instead of snapping the ball above the rim', () => {
  let s = createGame({ practice: true });
  Object.assign(s.ball, {
    owner: -1,
    shooter: 0,
    x: COURT.rimR + 0.12,
    y: COURT.rimY - 0.025,
    z: COURT.hoopZ,
    vx: -2,
    vy: 0,
    vz: 0,
    age: 0.5,
  });
  let y = s.ball.y;
  step(s);
  assert.ok(s.ball.vx > 0);
  assert.ok(Math.abs(s.ball.y - y) < 0.08);
  assert.equal(s.score[0], 0);
});

test('a fast free ball rebounds from the backboard within one tick', () => {
  const state = createGame({ seed: 19, practice: true });
  state.phase = 'play';
  Object.assign(state.ball, {
    x: 0.7,
    y: 3.34,
    z: -5.75,
    vx: 0,
    vy: 0,
    vz: -110,
    owner: -1,
    shooter: -1,
    passFrom: null,
    age: 0,
    scored: false,
  });
  step(state, [B(), B()]);

  assert.ok(state.ball.vz > 0);
  assert.ok(state.ball.z > -6);
  assert.equal(state.phase, 'play');
  assert.deepEqual(state.score, [0, 0]);
});

test('a head-on contact separates both players and removes the closing velocity', () => {
  const state = createGame({ seed: 78 });
  state.phase = 'play';
  const [left, right] = state.players;
  Object.assign(left, { x: -0.23, z: 1, vx: 4, dir: Math.PI / 2 });
  Object.assign(right, { x: 0.23, z: 1, vx: -4, dir: -Math.PI / 2 });
  step(state, [
    { ...B(), x: 1 },
    { ...B(), x: -1 },
  ]);

  assert.ok(Math.abs(right.x - left.x - 0.68) < 1e-9);
  assert.ok(Math.abs(left.vx - right.vx) < 1e-9);
});

test('a two-on-two block applies to an opposing shooter and spares a teammate', () => {
  for (const [shooter, blocks, resultShooter] of [
    [3, 1, -1],
    [2, 0, 2],
  ]) {
    const state = createGame({ seed: 811, teamSize: 2 });
    state.phase = 'play';
    const [defender, ...otherPlayers] = state.players;
    Object.assign(defender, {
      x: 0,
      z: 1,
      dir: 0,
      action: 'block',
      actionT: 0.28,
      jump: 0.28,
      jumpDur: 0.56,
      jumpHeight: 0.6,
    });
    otherPlayers.forEach((player, index) => {
      Object.assign(player, { x: 2 + index, z: -1, vx: 0, vz: 0 });
    });
    Object.assign(state.ball, {
      x: 0,
      y: 2.2,
      z: 1.26,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: -1,
      shooter,
      passFrom: null,
      age: 0.14,
      scored: false,
    });
    step(
      state,
      state.players.map(() => B()),
    );

    assert.equal(defender.stats.blocks, blocks);
    assert.equal(state.ball.shooter, resultShooter);
  }
});
