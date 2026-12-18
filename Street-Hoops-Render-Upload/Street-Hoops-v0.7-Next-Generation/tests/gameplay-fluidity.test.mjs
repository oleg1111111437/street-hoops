import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, step, blankInput } from '../public/simulation.js';
import { airborneFootPitch, heldBall, localToWorld, poseFor } from '../public/motion.js';
import { createSnapshotView } from '../public/client/snapshot-view.js';
import { projectState } from '../server/state-snapshot.mjs';
import { SceneBuilder } from '../public/graphics/scene.js';
import { sceneDetail } from '../public/graphics/quality.js';
import { athleteJointMatrices } from '../public/graphics/athlete-rig.js';
import { getAthleteResource } from '../public/graphics/athlete-resource.js';

/** @param {number[]} a @param {number[]} b */
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
/** @param {Parameters<typeof heldBall>[0]} player */
function ballAt(player) {
  const [x, y, z] = heldBall(player);
  const [wx, wz] = localToWorld(player, x, z);
  return [wx, y, wz];
}

test('online dribble stays attached to the displayed player across sparse snapshots', () => {
  const game = createGame({ practice: true, seed: 56 });
  const view = createSnapshotView();
  let snapshot = projectState(game);
  let checked = 0;
  for (let frame = 0; frame < 88; frame++) {
    step(game, [{ ...blankInput(), x: frame < 44 ? 1 : -1, sprint: true }, blankInput()]);
    if (frame % 3 === 0) snapshot = projectState(game);
    const display = view.sample(
      /** @type {Parameters<typeof view.sample>[0]} */ (/** @type {unknown} */ (snapshot)),
      0,
      (frame * 1000) / 60,
    );
    const p = display.players[0];
    if (frame > 3 && display.ball.owner === 0) {
      assert.ok(distance([display.ball.x, display.ball.y, display.ball.z], ballAt(p)) < 0.001);
      checked++;
    }
  }
  assert.ok(checked > 60);
});

for (const action of ['shoot', 'block', 'steal', 'pass', 'bouncePass', 'lobPass']) {
  test(`${action} returns to the locomotion pose instead of snapping at completion`, () => {
    const player = createGame({ practice: true }).players[0];
    Object.assign(player, { action, actionDur: 0.6, actionT: 0.001, charging: false, jump: 0 });
    const last = poseFor(player);
    const idle = poseFor({ ...player, action: 'idle', actionT: 0 });
    for (const hand of ['handL', 'handR']) {
      assert.ok(distance(last.points[hand], idle.points[hand]) < 0.025, `${action}: ${hand}`);
    }
  });
}

test('crossover hand transfer is continuous as the ball passes the centre', () => {
  const game = createGame({ practice: true });
  const player = game.players[0];
  let last;
  for (let x = -0.24; x <= 0.24; x += 0.01) {
    const [wx, wz] = localToWorld(player, x, 0.45);
    const pose = poseFor(player, { ...game.ball, x: wx, z: wz, y: 0.24 });
    if (last) {
      for (const hand of ['handL', 'handR'])
        assert.ok(distance(last.points[hand], pose.points[hand]) < 0.04);
    }
    assert.ok(pose.grip[0] + pose.grip[1] <= 1.00001);
    last = pose;
  }
  assert.ok(last && last.grip[1] > 0.95);
});

test('swinging feet pitch smoothly and planted feet never rotate off the floor', () => {
  const player = createGame({ practice: true }).players[0];
  for (let i = 0; i < 2; i++) {
    player.foot[i] = {
      x: 0,
      z: 0,
      y: 0.13,
      yaw: 0,
      stance: false,
      swing: 0.1,
      duration: 0.4,
      from: [0, 0],
      fromYaw: 0,
    };
    assert.ok(airborneFootPitch(player, i) > 0.2);
    const foot = player.foot[i];
    assert.ok(foot);
    foot.swing = 0.3;
    assert.ok(airborneFootPitch(player, i) < -0.2);
    foot.stance = true;
    assert.equal(airborneFootPitch(player, i), 0);
    foot.stance = false;
    foot.y = 0;
    assert.equal(airborneFootPitch(player, i), 0);
  }
});

test('defender gaze follows the ball with a bounded head turn without changing feet or arms', () => {
  const state = createGame({ seed: 777 });
  const detail = sceneDetail('high', false, true);
  const player = state.players[1];
  const builder = new SceneBuilder();
  const [leftX, leftZ] = localToWorld(player, -3, 1);
  const [rightX, rightZ] = localToWorld(player, 3, 1);
  Object.assign(state.ball, { x: leftX, z: leftZ, owner: -1 });
  const left = builder.build(state, 1, [], detail, []).players[1];
  Object.assign(state.ball, { x: rightX, z: rightZ });
  const right = builder.build(state, 1, [], detail, []).players[1];
  assert.ok(left.headAim[0] < -0.4 && right.headAim[0] > 0.4);
  assert.ok(Math.abs(left.headAim[0]) <= 0.62 && Math.abs(right.headAim[0]) <= 0.62);
  const l = athleteJointMatrices(left, state.time),
    r = athleteJointMatrices(right, state.time);
  const names = getAthleteResource().names;
  const head = names.get('Head');
  assert.ok(head !== undefined);
  assert.notDeepEqual(l[head], r[head]);
  for (const name of ['LeftFoot', 'RightFoot', 'LeftHand', 'RightHand']) {
    const index = names.get(name);
    assert.ok(index !== undefined);
    assert.deepEqual(l[index], r[index]);
  }
});
