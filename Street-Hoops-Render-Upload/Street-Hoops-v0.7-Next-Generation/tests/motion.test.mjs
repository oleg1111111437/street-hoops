import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, blankInput } from '../public/simulation.js';
import { MOVES, heldBall, poseFor, gaitUpdate, blendMotion } from '../public/motion.js';
const B = blankInput,
  advance = (s, n, i = B()) => {
    for (let k = 0; k < n; k++) step(s, [i, B()]);
  };
test('all 16 skills have unique authored curves, timed transfer, finite poses and bounded velocity', () => {
  let signatures = new Set();
  for (let [name, m] of Object.entries(MOVES)) {
    let s = createGame({ practice: true }),
      p = s.players[0],
      previous = [p.x, p.z],
      trace = [];
    step(s, [{ ...B(), move: name }, B()]);
    assert.equal(p.action, name);
    for (let t = 0; t < Math.ceil(m.duration * 60) + 2; t++) {
      step(s);
      let d = Math.hypot(p.x - previous[0], p.z - previous[1]);
      assert.ok(d < 0.15, name + ' teleported');
      previous = [p.x, p.z];
      assert.ok(s.ball.y >= 0.119 && s.ball.y < 2.5, name + ' ball height');
      let pose = poseFor(p, s.ball);
      assert.ok(Object.values(pose.points).flat().every(Number.isFinite));
      if (t % 3 === 0)
        trace.push([s.ball.x, s.ball.y, s.ball.z, p.x, p.z].map((x) => x.toFixed(2)).join(','));
    }
    assert.equal(p.hand, m.swap && name !== 'double' ? -1 : 1, name + ' hand');
    assert.ok(p.stamina < 100);
    signatures.add(trace.join(';'));
  }
  assert.equal(signatures.size, 16);
});
test('combo queues next move through cancel window; holding one key cannot spam', () => {
  let s = createGame({ practice: true });
  step(s, [{ ...B(), move: 'cross' }, B()]);
  advance(s, 5);
  step(s, [{ ...B(), move: 'behind' }, B()]);
  assert.equal(s.players[0].action, 'cross');
  assert.equal(s.players[0].buffer, 'behind');
  advance(s, 20);
  assert.equal(s.players[0].action, 'behind');
  assert.equal(s.players[0].combo, 2);
  let p = s.players[0];
  advance(s, 65, { ...B(), move: 'behind' });
  let stamina = p.stamina;
  advance(s, 90, { ...B(), move: 'behind' });
  assert.equal(p.action, 'idle');
  assert.ok(p.stamina >= stamina);
});
test('walking, running and sprinting are distinct; planted feet remain fixed between stance transitions', () => {
  let speed = (i) => {
    let s = createGame({ practice: true });
    advance(s, 45, i);
    return Math.abs(s.players[0].vz);
  };
  assert.ok(speed({ ...B(), z: -1, walk: true }) < speed({ ...B(), z: -1 }));
  assert.ok(speed({ ...B(), z: -1, sprint: true }) > speed({ ...B(), z: -1 }));
  let s = createGame({ practice: true }),
    p = s.players[0],
    anchors = 0;
  advance(s, 20, { ...B(), z: -1 });
  for (let i = 0; i < 30; i++) {
    const f = p.foot.map((x) => x && { ...x });
    step(s, [{ ...B(), z: -1 }, B()]);
    for (let k = 0; k < 2; k++) {
      const current = p.foot[k];
      const prior = f[k];
      assert.ok(current && prior);
      if (prior.stance && current.stance && Math.hypot(prior.x - p.x, prior.z - p.z) < 0.7) {
        assert.equal(current.x, prior.x);
        assert.equal(current.z, prior.z);
        anchors++;
      }
    }
  }
  assert.ok(anchors > 10);
});
test('movement does not accelerate instantly, direction reversal preserves inertia', () => {
  let s = createGame({ practice: true }),
    p = s.players[0];
  step(s, [{ ...B(), x: 1, sprint: true }, B()]);
  assert.ok(p.vx < 0.3);
  advance(s, 35, { ...B(), x: 1, sprint: true });
  assert.ok(p.vx > 4);
  step(s, [{ ...B(), x: -1, sprint: true }, B()]);
  assert.ok(p.vx > 3);
  advance(s, 50, { ...B(), x: -1 });
  assert.ok(p.vx < 0);
});

test('stance feet stay planted through walking and a turn in place', () => {
  const state = createGame({ seed: 50, practice: true });
  const player = state.players[0];
  Object.assign(player, { x: 0, z: 0, vx: 0, vz: 0, dir: 0 });
  let previous;
  let swings = 0;

  for (let tick = 0; tick < 240; tick++) {
    if (tick < 120) {
      player.vx = 2.3;
      player.x += player.vx / 60;
      player.dir = Math.PI / 2;
    } else {
      player.vx = 0;
      player.dir = Math.PI / 2 + (tick - 120) * 0.031;
    }
    gaitUpdate(player, 1 / 60);
    assert.ok(player.foot.some((foot) => foot?.stance));

    if (previous) {
      for (let index = 0; index < player.foot.length; index++) {
        const before = previous[index];
        const foot = player.foot[index];
        assert.ok(before && foot);
        if (before.stance && foot.stance) {
          assert.deepEqual([foot.x, foot.z, foot.yaw], [before.x, before.z, before.yaw]);
        }
        if (before.stance && !foot.stance) swings++;
      }
    }
    previous = player.foot.map((foot) => foot && { ...foot });
  }
  assert.ok(swings > 0);
});

test('motion interpolation crosses phase and yaw boundaries on the short arc', () => {
  const display = {
    gait: 0.96,
    dribblePhase: 0.96,
    foot: [{ x: 0, y: 0, z: 0, yaw: 3.1 }, null],
  };
  const incoming = {
    gait: 0.04,
    dribblePhase: 0.04,
    dir: -3.1,
    foot: [{ x: 2, y: 0.2, z: 0, yaw: -3.1 }, null],
  };
  const untouched = structuredClone(incoming);
  blendMotion(display, incoming, 0.5);

  assert.ok(Math.min(display.gait, 1 - display.gait) < 1e-9);
  assert.ok(Math.min(display.dribblePhase, 1 - display.dribblePhase) < 1e-9);
  assert.ok(Math.abs(display.foot[0].yaw - Math.PI) < 1e-9);
  assert.equal(display.foot[0].x, 1);
  assert.deepEqual(incoming, untouched);
});

test('motion interpolation accepts legacy feet without a yaw field', () => {
  const display = { foot: [{ x: 0, y: 0, z: 0 }, null] };
  const incoming = { dir: 1.2, foot: [{ x: 2, y: 0, z: 0 }, null] };
  blendMotion(display, incoming, 0.5);

  assert.equal(display.foot[0].x, 1);
  assert.equal(display.foot[0].yaw, 1.2);
  assert.equal(display.foot[1], null);
});
