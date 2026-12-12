import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, blankInput } from '../public/simulation.js';
import { gaitUpdate, localToWorld, poseFor } from '../public/motion.js';

const DT = 1 / 60;

function movingPlayer() {
  const player = createGame({ practice: true }).players[0];
  Object.assign(player, { x: 0, z: 0, vx: 0, vz: 0, dir: 0 });
  return player;
}

/** @param {import('../public/shared/game/state-types.js').PlayerState} player */
function ankles(player) {
  const pose = poseFor(player);
  assert.ok(Object.values(pose.points).flat().every(Number.isFinite));
  return ['ankleL', 'ankleR'].map((name) => {
    const [x, y, z] = pose.points[name];
    const [worldX, worldZ] = localToWorld(player, x, z);
    return [worldX, y + pose.jump, worldZ];
  });
}

for (const speed of [0.3, 1.75, 3.75, 5.5, 5.8, 6.6]) {
  test(`steady gait at ${speed} m/s alternates feet without repeated or clustered steps`, () => {
    const player = movingPlayer();
    player.vz = speed;
    const takeoffs = [];
    for (let tick = 0; tick < 600; tick++) {
      const before = structuredClone(player.foot);
      player.z += speed * DT;
      gaitUpdate(player, DT);
      if (tick < 120) continue;
      for (let index = 0; index < 2; index++) {
        const foot = player.foot[index];
        const prior = before[index];
        assert.ok(foot && prior);
        if (prior.stance && !foot.stance) takeoffs.push({ tick, index });
        if (prior.stance && foot.stance) {
          assert.deepEqual([foot.x, foot.y, foot.z, foot.yaw], [prior.x, 0, prior.z, prior.yaw]);
        }
      }
    }
    assert.ok(takeoffs.length > 5, 'the player actually takes steps');
    const intervals = [];
    for (let index = 1; index < takeoffs.length; index++) {
      assert.notEqual(takeoffs[index].index, takeoffs[index - 1].index, 'feet must alternate');
      intervals.push(takeoffs[index].tick - takeoffs[index - 1].tick);
    }
    assert.ok(Math.min(...intervals) >= 8, 'no same-frame or adjacent-frame takeoff clusters');
    assert.ok(Math.max(...intervals) - Math.min(...intervals) <= 1, 'cadence remains even');
  });
}

for (const direction of ['backpedal', 'strafe', 'curve']) {
  test(`${direction} keeps support locked and feet alternating`, () => {
    const player = movingPlayer();
    const speed = direction === 'strafe' ? 2.8 : 5.8;
    let lastTakeoff = -1;
    let lastTakeoffTick = -100;
    let count = 0;
    for (let tick = 0; tick < 600; tick++) {
      const heading =
        direction === 'backpedal'
          ? Math.PI
          : direction === 'strafe'
            ? Math.PI / 2
            : (tick * speed * DT) / 4;
      if (direction === 'curve') player.dir = heading;
      player.vx = Math.sin(heading) * speed;
      player.vz = Math.cos(heading) * speed;
      player.x += player.vx * DT;
      player.z += player.vz * DT;
      const before = structuredClone(player.foot);
      gaitUpdate(player, DT);
      const rendered = ankles(player);
      if (direction === 'strafe') assert.ok(player.foot.some((foot) => foot?.stance));
      if (tick < 120) continue;
      for (let index = 0; index < 2; index++) {
        const foot = player.foot[index];
        const prior = before[index];
        assert.ok(foot && prior);
        if (prior.stance && !foot.stance) {
          assert.notEqual(index, lastTakeoff);
          assert.ok(tick - lastTakeoffTick >= 8, 'turning does not cluster takeoffs together');
          lastTakeoff = index;
          lastTakeoffTick = tick;
          count++;
        }
        if (prior.stance && foot.stance) {
          assert.deepEqual([foot.x, foot.z], [prior.x, prior.z]);
          assert.ok(Math.hypot(rendered[index][0] - foot.x, rendered[index][2] - foot.z) < 1e-8);
        }
      }
    }
    assert.ok(count > 20);
  });
}

test('a late sprint brake settles both feet without snapping a landing target', () => {
  const state = createGame({ practice: true });
  const player = state.players[0];
  /** @type {number[][] | undefined} */
  let previous;
  let maximumStep = 0;
  let settled;
  for (let tick = 0; tick < 180; tick++) {
    step(state, [{ ...blankInput(), sprint: true, z: tick < 60 ? 1 : 0 }, blankInput()]);
    const points = ankles(player);
    if (previous) {
      const before = previous;
      points.forEach((point, index) => {
        maximumStep = Math.max(
          maximumStep,
          Math.hypot(...point.map((coordinate, axis) => coordinate - before[index][axis])),
        );
      });
    }
    if (tick === 150) settled = structuredClone(player.foot);
    previous = points;
  }
  assert.ok(maximumStep < 0.3, `foot moved ${maximumStep} m in one simulation tick`);
  assert.ok(player.foot.every((foot) => foot?.stance && foot.y === 0));
  assert.deepEqual(player.foot, settled, 'idle feet stop replanting');
});

test('a moving foot from an older snapshot without cycle metadata can resume naturally', () => {
  const player = movingPlayer();
  player.vz = 5.8;
  for (let tick = 0; tick < 90; tick++) {
    player.z += player.vz * DT;
    gaitUpdate(player, DT);
  }
  for (const foot of player.foot) {
    assert.ok(foot);
    delete foot.releasedInCycle;
    delete foot.target;
  }
  let lastTakeoff = -1;
  for (let tick = 0; tick < 240; tick++) {
    const before = structuredClone(player.foot);
    player.z += player.vz * DT;
    gaitUpdate(player, DT);
    ankles(player);
    if (tick < 60) continue;
    player.foot.forEach((foot, index) => {
      const prior = before[index];
      assert.ok(foot && prior);
      if (prior.stance && !foot.stance) {
        assert.notEqual(index, lastTakeoff);
        lastTakeoff = index;
      }
    });
  }
  assert.notEqual(lastTakeoff, -1);
});

test('free arms counterbalance the actual feet instead of an unrelated phase clock', () => {
  const player = movingPlayer();
  player.vz = 3.75;
  gaitUpdate(player, DT);
  const [left, right] = player.foot;
  assert.ok(left && right);
  left.z = 0.3;
  right.z = -0.3;
  const first = poseFor(player).points;
  assert.ok(first.handL[2] < first.handR[2]);

  left.z = -0.3;
  right.z = 0.3;
  const second = poseFor(player).points;
  assert.ok(second.handL[2] > second.handR[2]);
});
