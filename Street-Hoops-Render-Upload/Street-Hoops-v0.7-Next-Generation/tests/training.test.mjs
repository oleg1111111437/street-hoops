import test from 'node:test';
import assert from 'node:assert/strict';
import { DRILLS, startDrill, tickDrill } from '../public/shared/training.js';
import { createGame, step, blankInput, aiInput } from '../public/simulation.js';
import { buildModifiers, freshProgress } from '../public/progress.js';

const B = blankInput;

/** @param {'three'|'mid'|'free'|'finish'} id */
function simulateDrill(id) {
  let d = DRILLS[id],
    r = startDrill(id),
    s = createGame({
      practice: true,
      practiceSpot: d.spot,
      seed: 1,
      modifiers: [buildModifiers(freshProgress(), false)],
    });
  let tick = (/** @type {ReturnType<typeof B>} */ i) => {
    step(s, [i, B()]);
    tickDrill(r, s);
  };
  for (let k = 0; k < 5 && !r.done; k++) {
    for (let j = 0; j < 35; j++) tick({ ...B(), shoot: true });
    tick(B());
    for (let n = 0; n < 320 && !r.done; n++) {
      tick(B());
      if (s.phase === 'play' && s.ball.owner === 0) break;
    }
  }
  return { r, s };
}
test('all four shooting drills award only valid physical baskets at their specified zone', () => {
  for (const id of /** @type {const} */ (['three', 'mid', 'free', 'finish'])) {
    let { r, s } = simulateDrill(id);
    assert.ok(r.done, id);
    assert.ok(r.passed, id + ': ' + r.summary);
    assert.equal(r.attempts, 5, id);
    assert.equal(s.players[0].stats.shots, 5, id);
    assert.equal(r.made, 5, id);
  }
});
test('wrong shooting zone does not count', () => {
  let r = startDrill('mid'),
    s = createGame({ practice: true, seed: 3 });
  for (let i = 0; i < 35; i++) {
    step(s, [{ ...B(), shoot: true }, B()]);
    tickDrill(r, s);
  }
  step(s);
  tickDrill(r, s);
  for (let i = 0; i < 140; i++) {
    step(s);
    tickDrill(r, s);
  }
  assert.equal(s.score[0], 3);
  assert.equal(r.made, 0);
});
test('dribble gauntlet tracks actual distinct skills and buffered combos', () => {
  let s = createGame({ practice: true }),
    r = startDrill('handles');
  for (let move of ['cross', 'legs', 'behind', 'spin', 'hesitate', 'shamgod']) {
    step(s, [{ ...B(), move }, B()]);
    tickDrill(r, s);
    for (let j = 0; j < 40 && !r.done; j++) {
      step(s);
      tickDrill(r, s);
    }
    if (r.done) break;
  }
  assert.ok(r.done && r.passed, JSON.stringify(r));
});
test('agility course requires reaching all actual checkpoints in order', () => {
  let s = createGame({ practice: true }),
    r = startDrill('agility');
  for (let t = 0; t < 1800 && !r.done; t++) {
    let p = s.players[0],
      dest = DRILLS.agility.cones[r.cone],
      dx = dest[0] - p.x,
      dz = dest[1] - p.z,
      l = Math.hypot(dx, dz) || 1;
    step(s, [{ ...B(), x: dx / l, z: dz / l, sprint: true }, B()]);
    tickDrill(r, s);
  }
  assert.ok(r.done && r.passed, JSON.stringify(r));
});
test('a complete AI match uses the same default progression model as Story and Training', () => {
  const state = createGame({
    modifiers: [buildModifiers(freshProgress(), false)],
    types: ['balanced', 'playmaker'],
    makeItTakeIt: false,
    seed: 44,
  });
  for (let tick = 0; tick < 90000 && state.phase !== 'over'; tick++)
    step(state, [aiInput(state, 0, 'hard'), aiInput(state, 1, 'easy')]);
  assert.equal(state.phase, 'over');
  assert.ok(state.players[0].stats.shots > 0);
});

test('shot gather starts the jump before release and launches from the held ball', () => {
  for (let z of [3.1, -4.85]) {
    let s = createGame({ practice: true, seed: 1 });
    s.players[0].z = z;
    for (let i = 0; i < 35; i++) step(s, [{ ...B(), shoot: true }, B()]);
    let p = s.players[0],
      before = { ...s.ball };
    assert.ok(Reflect.get(p, 'gatherLift') > 0);
    step(s);
    assert.equal(s.ball.owner, -1);
    assert.ok(Math.hypot(s.ball.x - before.x, s.ball.z - before.z) < 0.22);
    assert.ok(Math.abs(s.ball.y - before.y) < 0.22);
    assert.ok(p.jump > 0);
    for (let t = 0; t < 150; t++) step(s);
    assert.ok(s.score[0] > 0);
  }
});
