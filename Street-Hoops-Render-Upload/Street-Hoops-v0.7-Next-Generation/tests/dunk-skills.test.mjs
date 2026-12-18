import test from 'node:test';
import assert from 'node:assert/strict';
import { blankInput, createGame, step, COURT } from '../public/simulation.js';
import { DUNK_DISTANCE, isDunkAction } from '../public/shared/game/config.js';
import { poseFor, MOVES } from '../public/motion.js';
import { controlHints, createPlayFeedback } from '../public/client/play-feedback.js';
import { DEFAULT_KEY_BINDINGS } from '../public/shared/settings.js';

/** @param {ReturnType<typeof createGame>} s @param {number} ticks */
function charge(s, ticks = 35) {
  for (let i = 0; i < ticks; i++) step(s, [{ ...blankInput(), shoot: true }]);
}

test('green-timed dunk takes off from within reach and sends the ball downward through the rim', () => {
  for (const [x, z] of [
    [0, 1.3],
    [0.8, 0.9],
    [-0.8, 0.9],
  ]) {
    const s = createGame({ practice: true, seed: 1, practiceSpot: [x, COURT.hoopZ + z] });
    const p = s.players[0];
    const start = [p.x, p.z];
    let last = start;
    for (let tick = 0; tick < 35; tick++) {
      charge(s, 1);
      const next = [p.x, p.z];
      assert.ok(Math.hypot(next[0] - last[0], next[1] - last[1]) < 0.08);
      last = next;
    }
    assert.ok(Math.hypot(p.x, p.z - COURT.hoopZ) < 0.65);
    const before = [s.ball.x, s.ball.y, s.ball.z];
    step(s);
    assert.ok(s.feedback && isDunkAction(s.feedback.shot));
    assert.ok(s.feedback.perfect);
    assert.equal(s.ball.owner, -1);
    assert.ok(s.ball.y > COURT.rimY && s.ball.vy < 0);
    assert.ok(Math.hypot(s.ball.x - before[0], s.ball.y - before[1], s.ball.z - before[2]) < 0.15);
    assert.equal(s.score[0], 0);
    for (let i = 0; i < 30; i++) step(s);
    assert.equal(s.score[0], 2);
    assert.equal(p.stats.shots, 1);
    assert.equal(p.stats.made, 1);
    assert.equal(p.jump, 0, 'landing animation progresses during score pause');
  }
});

test('early release is a layup, not an upward travelling dunk', () => {
  const s = createGame({ practice: true, seed: 1, practiceSpot: [0, COURT.hoopZ + 0.9] });
  charge(s, 3);
  step(s);
  assert.equal(s.feedback?.shot, 'layup');
  assert.equal(s.players[0].stats.shots, 1);
});

test('outside dunk range remains a normal layup and moving away overrides the gather step', () => {
  const far = createGame({
    practice: true,
    seed: 1,
    practiceSpot: [0, COURT.hoopZ + DUNK_DISTANCE + 0.15],
  });
  charge(far);
  step(far);
  assert.equal(far.feedback?.shot, 'layup');
  const retreat = createGame({ practice: true, seed: 1, practiceSpot: [0, COURT.hoopZ + 1.1] });
  const start = retreat.players[0].z;
  for (let i = 0; i < 15; i++) step(retreat, [{ ...blankInput(), shoot: true, z: 1 }]);
  assert.ok(retreat.players[0].z > start);
});

test('pump fake raises and lowers the guide hand gradually without releasing the ball', () => {
  const s = createGame({ practice: true });
  const p = s.players[0];
  const before = poseFor(p, s.ball);
  step(s, [{ ...blankInput(), move: 'fake' }]);
  const start = poseFor(p, s.ball);
  assert.ok(start.grip[0] < 0.15);
  for (let i = 0; i < Math.round((MOVES.fake.duration * 60) / 2); i++) step(s);
  const mid = poseFor(p, s.ball);
  assert.ok(mid.grip[0] > 0.8 && mid.grip[1] > 0.8);
  assert.ok(mid.points.handL[1] > before.points.handL[1] + 0.25);
  for (let i = 0; i < 30; i++) step(s);
  assert.equal(s.ball.owner, 0);
  assert.equal(p.stats.shots, 0);
  assert.equal(p.action, 'idle');
});

test('contextual dunk hint uses the remapped shooting key and disappears outside range', () => {
  const s = createGame({ practice: true, practiceSpot: [0, COURT.hoopZ + 1.3] });
  const bindings = { ...DEFAULT_KEY_BINDINGS, shoot: 'KeyJ' };
  const hints = controlHints(s, 0, bindings);
  assert.equal(hints.action[0].key, 'J');
  assert.match(hints.action[0].label, /DUNK/);
  charge(s);
  assert.match(controlHints(s, 0, bindings).action[0].label, /DUNK READY/);
  assert.equal(createPlayFeedback().sample(s, 0, 'practice', 0).title, 'DUNK READY');
  s.players[0].stamina = 10;
  assert.doesNotMatch(controlHints(s, 0, bindings).action[0].label, /DUNK/);
  s.players[0].stamina = 100;
  s.players[0].z = 0;
  assert.doesNotMatch(controlHints(s, 0, bindings).action[0].label, /DUNK/);
});
