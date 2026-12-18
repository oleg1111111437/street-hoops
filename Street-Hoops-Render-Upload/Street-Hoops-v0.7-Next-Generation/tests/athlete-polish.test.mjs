import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, step, blankInput } from '../public/simulation.js';
import { SceneBuilder } from '../public/graphics/scene.js';
import { sceneDetail } from '../public/graphics/quality.js';
import { athleteJointMatrices } from '../public/graphics/athlete-rig.js';
import { getAthleteResource } from '../public/graphics/athlete-resource.js';
import { projectEllipsoid, SoftwareRenderer } from '../public/graphics/software-renderer.js';
import { mat } from '../public/graphics/geometry.js';

const resource = getAthleteResource();
const detail = sceneDetail('high', false, true);

/** @param {ArrayLike<number>} matrix @param {ArrayLike<number>} value */
const point = (matrix, value) =>
  [0, 1, 2].map(
    (i) =>
      matrix[i] * value[0] + matrix[i + 4] * value[1] + matrix[i + 8] * value[2] + matrix[i + 12],
  );
/** @param {number[]} a @param {number[]} b */
const subtract = (a, b) => a.map((v, i) => v - b[i]);
/** @param {number[]} value */
const normalize = (value) => value.map((v) => v / Math.hypot(...value));
/** @param {number[]} a @param {number[]} b */
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** @param {ReturnType<typeof createGame>} state */
function renderJoints(state) {
  const scene = new SceneBuilder().build(state, 0, [], detail, []).players[0];
  const matrices = athleteJointMatrices(scene, state.time);
  /** @param {string} name */
  const joint = (name) => {
    const index = resource.names.get(name);
    assert.notEqual(index, undefined);
    const i = /** @type {number} */ (index);
    return point(matrices[i], resource.bind[i].slice(12, 15));
  };
  return { scene, matrices, joint };
}

/** @param {unknown} value */
function freeze(value) {
  if (!value || typeof value !== 'object') return;
  Object.values(value).forEach(freeze);
  Object.freeze(value);
}

test('a visual cut tilts shoulders with the torso while both supporting feet remain fixed', () => {
  const state = createGame({ practice: true, seed: 777 });
  step(state);
  const upright = renderJoints(state);
  state.players[0].leanX = 0.4;
  const expected = structuredClone(state);
  freeze(state);
  const leaning = renderJoints(state);
  const before = subtract(upright.joint('Neck'), upright.joint('Spine'));
  const after = subtract(leaning.joint('Neck'), leaning.joint('Spine'));
  assert.ok(after[0] > before[0] + 0.045, 'the rib cage tilts instead of only translating');
  for (const foot of ['LeftFoot', 'RightFoot']) {
    const movement = Math.hypot(...subtract(leaning.joint(foot), upright.joint(foot)));
    assert.ok(movement < 1e-5, 'lean does not slide or lift a supporting foot');
  }
  assert.ok(leaning.matrices.every((matrix) => matrix.every(Number.isFinite)));
  assert.deepEqual(state, expected);
});

for (const hand of [-1, 1]) {
  test(`hand ${hand} faces the dribble, gathers around the ball and rolls into follow-through`, () => {
    const state = createGame({ practice: true, seed: 777 });
    state.players[0].hand = hand;
    for (let i = 0; i < 6; i++) step(state);
    const prefix = hand === 1 ? 'Left' : 'Right';
    const guide = hand === 1 ? 'Right' : 'Left';
    /** @param {ReturnType<typeof renderJoints>} sample */
    const palm = (sample) => {
      const fingers = subtract(sample.joint(prefix + 'HandMiddle1'), sample.joint(prefix + 'Hand'));
      const width = subtract(
        sample.joint(prefix + 'HandIndex1'),
        sample.joint(prefix + 'HandPinky1'),
      );
      return normalize(cross(fingers, width).map((v) => v * hand));
    };
    const dribble = renderJoints(state);
    assert.ok(palm(dribble)[1] < -0.9, 'the active palm faces the ball below, not sideways');
    for (let i = 0; i < 27; i++) step(state, [{ ...blankInput(), shoot: true }, blankInput()]);
    assert.equal(state.players[0].charging, true);
    const gather = renderJoints(state);
    assert.ok(palm(gather)[0] * hand < -0.8, 'gather palms face inward around the ball');
    const tag = hand === 1 ? 'R' : 'L';
    assert.ok(
      Math.hypot(
        ...subtract(gather.joint(prefix + 'Hand'), gather.scene.pose.points['hand' + tag]),
      ) < 0.1,
    );
    step(state, [blankInput(), blankInput()]);
    for (let i = 0; i < 8; i++) step(state);
    assert.equal(state.players[0].action, 'shoot');
    const expected = structuredClone(state);
    freeze(state);
    const released = renderJoints(state);
    assert.ok(
      released.joint(prefix + 'HandMiddle4')[1] < released.joint(prefix + 'Hand')[1] - 0.08,
      'shooting fingers roll down at release',
    );
    assert.ok(
      released.joint(guide + 'HandMiddle4')[1] > released.joint(guide + 'Hand')[1],
      'guide hand does not copy the shooting wrist',
    );
    assert.ok(released.matrices.every((matrix) => matrix.every(Number.isFinite)));
    const fullGather = athleteJointMatrices(
      { ...released.scene, releaseCharge: undefined },
      state.time,
    );
    assert.ok(
      released.matrices.every((matrix, i) =>
        matrix.every((value, j) => Math.abs(value - fullGather[i][j]) < 1e-6),
      ),
      'a completed gather retains the established release pose',
    );
    assert.deepEqual(state, expected);
  });
}

test('the wrist layer enters charge and leaves follow-through continuously on unchanged arm targets', () => {
  const state = createGame({ practice: true, seed: 777 });
  for (let i = 0; i < 6; i++) step(state);
  const { scene } = renderJoints(state);
  const hand = /** @type {number} */ (resource.names.get('LeftHand'));
  /** @param {typeof scene} model */
  const orientation = (model) =>
    Array.from(athleteJointMatrices(model, state.time)[hand]).slice(0, 12);
  /** @param {number[]} a @param {number[]} b */
  const distance = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
  const rest = orientation(scene);
  const charging = structuredClone(scene);
  charging.motion.charging = true;
  charging.motion.charge = 1e-8;
  assert.ok(distance(orientation(charging), rest) < 1e-5, 'charge starts from the dribble wrist');
  let previous = rest;
  for (const charge of [1 / 49.2, 2 / 49.2]) {
    charging.motion.charge = charge;
    const current = orientation(charging);
    assert.ok(
      distance(current, previous) < 0.25,
      'the first two charge ticks do not snap the palm',
    );
    previous = current;
  }
  const release = structuredClone(scene);
  release.hasBall = false;
  Object.assign(release.motion, {
    charging: false,
    action: 'shoot',
    actionT: 1e-8,
    actionDur: 0.58,
  });
  const completed = structuredClone(release);
  completed.motion.action = 'block'; // Same solved arms, with no ball-handling wrist layer.
  assert.ok(
    distance(orientation(release), orientation(completed)) < 1e-5,
    'the wrist returns to its solved forearm before the action ends',
  );
  assert.deepEqual(scene, renderJoints(state).scene, 'sampling does not mutate the source pose');
});

test('a one-tick shot keeps its wrist orientation and qualifies optional release feedback', () => {
  const state = createGame({ practice: true, seed: 777 });
  step(state, [{ ...blankInput(), shoot: true }, blankInput()]);
  const before = renderJoints(state);
  const time = state.time;
  step(state, [blankInput(), blankInput()]);
  assert.equal(state.players[0].action, 'shoot');
  const expected = structuredClone(state);
  freeze(state);
  const after = renderJoints(state);
  assert.equal(after.scene.releaseCharge, 0.02);
  const duration = after.scene.motion.actionDur;
  assert.ok(typeof duration === 'number' && duration > 0);
  // Hold the authored arm targets and sample time still, isolating the new wrist
  // layer from the existing shot/jump animation and whole-body clip.
  const release = {
    ...after.scene,
    pose: before.scene.pose,
    motion: {
      ...before.scene.motion,
      charging: false,
      charge: 0,
      action: after.scene.motion.action,
      actionT: duration,
      actionDur: duration,
    },
  };
  const released = athleteJointMatrices(release, time);
  for (const name of ['LeftHand', 'RightHand']) {
    const id = /** @type {number} */ (resource.names.get(name));
    const delta = Math.max(
      ...Array.from(released[id].slice(0, 12)).map((value, j) =>
        Math.abs(value - before.matrices[id][j]),
      ),
    );
    assert.ok(delta < 0.02, 'rounded feedback must not snap a quick tap into a full gather');
  }
  assert.deepEqual(state, expected);
  for (const change of [{ player: 1 }, { shot: 'block' }, { timing: NaN }]) {
    const invalid = structuredClone(state);
    assert.ok(invalid.feedback);
    Object.assign(invalid.feedback, change);
    assert.equal(renderJoints(invalid).scene.releaseCharge, undefined);
  }
  const legacy = new SceneBuilder().build({ ...state, feedback: undefined }, 0, [], detail, []);
  assert.equal(legacy.players[0].releaseCharge, undefined);
  assert.ok(
    athleteJointMatrices(legacy.players[0], state.time).every((m) => m.every(Number.isFinite)),
  );
});

/** @param {Float32Array} matrix @param {number[]} [position] */
const projected = (matrix, position = [0, 0, 3]) =>
  projectEllipsoid(matrix, position, [1, 0, 0], [0, 1, 0], [0, 0, 1], 600);

test('Canvas ellipsoids turn with the shoe rather than keeping a fixed front width', () => {
  const forward = projected(mat([0, 0, 3], [0.05, 0.07, 0.2], 0));
  const sideways = projected(mat([0, 0, 3], [0.05, 0.07, 0.2], Math.PI / 2));
  assert.ok(forward && sideways);
  assert.ok(Math.abs(forward.width - 10) < 1e-5);
  assert.ok(Math.abs(sideways.width - 40) < 1e-5);
  assert.ok(Math.abs(forward.height - sideways.height) < 1e-5);
  assert.ok(Math.abs(Math.abs(forward.rotation) - Math.PI / 2) < 1e-5);
  assert.ok(Math.abs(sideways.rotation) < 1e-5);
});

test('Canvas sphere projection keeps a ball round on axis under arbitrary yaw', () => {
  for (const yaw of [0, 0.3, 0.8, 1.7, Math.PI]) {
    const ellipse = projected(mat([0, 0, 3], [0.12, 0.12, 0.12], yaw));
    assert.ok(ellipse);
    assert.ok(Math.abs(ellipse.rx - 24) < 1e-5);
    assert.ok(Math.abs(ellipse.ry - 24) < 1e-5);
  }
});

test('Canvas ellipsoids reject a near/invalid centre and remain finite off axis', () => {
  const model = mat([0, 0, 0], [0.1, 0.2, 0.05], 0.7);
  for (const z of [-3, 0, 0.12, NaN, Infinity]) assert.equal(projected(model, [0, 0, z]), null);
  for (const position of [
    [0, 0, 0.121],
    [3, 2, 8],
    [-8, -3, 20],
  ]) {
    const ellipse = projected(model, position);
    assert.ok(ellipse);
    assert.ok(Object.values(ellipse).every(Number.isFinite));
    assert.ok(ellipse.rx >= 0.6 && ellipse.ry >= 0.6);
  }
});

test('Canvas cloth binding stays a thin hem instead of a rounded cylinder cap', () => {
  const renderer = new SoftwareRenderer(
    /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ ({})),
  );
  /** @type {number[][]} */
  const points = [];
  let filled = false;
  renderer.ctx = /** @type {CanvasRenderingContext2D} */ (
    /** @type {unknown} */ ({
      beginPath() {},
      moveTo(/** @type {number} */ x, /** @type {number} */ y) {
        points.push([x, y]);
      },
      lineTo(/** @type {number} */ x, /** @type {number} */ y) {
        points.push([x, y]);
      },
      closePath() {},
      fill() {
        filled = true;
      },
    })
  );
  renderer.w = renderer.h = 900;
  renderer.f = 600;
  renderer.quality = 'low';
  renderer.draw('binding', mat([0, 0, 3], [0.2, 0.01, 0.14]), [0, 1, 0]);
  renderer.drawObject(renderer.queue[0]);
  assert.equal(filled, true);
  const width = Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0]));
  const height = Math.max(...points.map((p) => p[1])) - Math.min(...points.map((p) => p[1]));
  assert.ok(Math.abs(width - 80) < 1e-4);
  assert.ok(Math.abs(height - 4) < 1e-4, 'the 2 cm hem must not grow to its 40 cm diameter');
});
