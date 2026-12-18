import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { blankInput, createGame, step } from '../public/simulation.js';
import { SceneBuilder } from '../public/graphics/scene.js';
import { sceneDetail } from '../public/graphics/quality.js';
import {
  ATHLETE_VERTEX_FLOATS,
  JOINTS_PER_BATCH,
  getAthleteResource,
  partitionSkin,
  source,
} from '../public/graphics/athlete-resource.js';
import { athleteJointMatrices, sampleAthleteMotion } from '../public/graphics/athlete-rig.js';
import { athleteLowDetail } from '../public/assets/athlete-low.js';
import { usesBuiltInAthlete } from '../public/graphics/characters.js';
import { AthleteRenderer } from '../public/graphics/athlete-renderer.js';
import { CourtCamera } from '../public/graphics/camera.js';
import { ITEMS } from '../public/competitive.js';

/** @typedef {import('../public/shared/game/state-types.js').GameState} GameState */
/** @typedef {import('../public/graphics/athlete-resource.js').SkinBatch} SkinBatch */

const resource = getAthleteResource();
const detail = sceneDetail('high', false, true);
const geometryLevels = [
  { name: 'high', asset: source, vertices: resource.vertices, batches: resource.batches },
  {
    name: 'low',
    asset: athleteLowDetail,
    vertices: resource.lowVertices,
    batches: resource.lowBatches,
  },
];

/** @param {string} value */
const bytes = (value) => Uint8Array.from(Buffer.from(value, 'base64'));

/** @param {unknown} value */
function freeze(value) {
  if (!value || typeof value !== 'object') return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

// Independent affine application: test physical properties without reusing the
// renderer's multiplication, retargeting or transformPoint implementations.
/** @param {ArrayLike<number>} matrix @param {number[]} value */
function point(matrix, value) {
  return [0, 1, 2].map(
    (axis) =>
      matrix[axis] * value[0] +
      matrix[axis + 4] * value[1] +
      matrix[axis + 8] * value[2] +
      matrix[axis + 12],
  );
}

/** @param {number[]} actual @param {number[]} expected @param {number} tolerance */
function near(actual, expected, tolerance) {
  assert.equal(actual.length, expected.length);
  assert.ok(Math.hypot(...actual.map((value, index) => value - expected[index])) < tolerance);
}

/** @param {typeof source.primitives[number]} primitive */
function primitiveIndices(primitive) {
  const buffer = bytes(primitive.indices).buffer;
  assert.ok(primitive.componentType === 5123 || primitive.componentType === 5125);
  return primitive.componentType === 5123 ? new Uint16Array(buffer) : new Uint32Array(buffer);
}

/** @param {Float32Array} vertices @param {Uint16Array|Uint32Array} indices @param {SkinBatch[]} batches */
function assertReconstructedTriangles(vertices, indices, batches) {
  let corner = 0;
  for (const batch of batches) {
    assert.ok(batch.palette.length > 0 && batch.palette.length <= JOINTS_PER_BATCH);
    assert.equal(new Set(batch.palette).size, batch.palette.length);
    assert.ok(batch.vertices.length / ATHLETE_VERTEX_FLOATS <= 65536);
    assert.ok(batch.indices instanceof Uint16Array);
    assert.equal(batch.indices.length % 3, 0);
    for (const packed of batch.indices) {
      assert.ok(packed < batch.vertices.length / ATHLETE_VERTEX_FLOATS);
      const originalOffset = indices[corner++] * ATHLETE_VERTEX_FLOATS;
      const packedOffset = packed * ATHLETE_VERTEX_FLOATS;
      for (let component = 0; component < ATHLETE_VERTEX_FLOATS; component++) {
        if (component >= 8 && component < 12) continue;
        assert.equal(
          batch.vertices[packedOffset + component],
          vertices[originalOffset + component],
        );
      }
      for (let influence = 0; influence < 4; influence++) {
        if (vertices[originalOffset + 12 + influence] === 0) continue;
        const paletteIndex = batch.vertices[packedOffset + 8 + influence];
        assert.ok(Number.isInteger(paletteIndex));
        assert.equal(batch.palette[paletteIndex], vertices[originalOffset + 8 + influence]);
      }
    }
  }
  assert.equal(corner, indices.length, 'every original triangle corner is rendered exactly once');
}

test('built-in athlete contains valid weighted geometry, textures and invertible bind transforms', () => {
  for (const { asset, vertices } of geometryLevels) {
    const originalVertices = new Float32Array(bytes(asset.vertices).buffer);
    assert.deepEqual(vertices, originalVertices);
    assert.equal(vertices.length % ATHLETE_VERTEX_FLOATS, 0);
    const count = vertices.length / ATHLETE_VERTEX_FLOATS;
    assert.ok(count > 0 && resource.bones.length > 0);
    assert.ok(vertices.every(Number.isFinite));
    for (let offset = 0; offset < vertices.length; offset += ATHLETE_VERTEX_FLOATS) {
      const vertex = vertices.subarray(offset, offset + ATHLETE_VERTEX_FLOATS);
      assert.ok(Math.abs(Math.hypot(...vertex.subarray(3, 6)) - 1) < 1e-5);
      let total = 0;
      for (let influence = 0; influence < 4; influence++) {
        const bone = vertex[8 + influence];
        const weight = vertex[12 + influence];
        assert.ok(Number.isInteger(bone) && bone >= 0 && bone < resource.bones.length);
        assert.ok(weight >= 0 && weight <= 1);
        total += weight;
      }
      assert.ok(Math.abs(total - 1) < 1e-5, 'skin weights preserve homogeneous position');
    }
    for (const primitive of asset.primitives) {
      assert.ok(primitive.material >= 0 && primitive.material < resource.materials.length);
      const indices = primitiveIndices(primitive);
      assert.equal(indices.length % 3, 0);
      assert.ok(indices.length > 0 && indices.every((index) => index < count));
    }
  }
  assert.equal(new Set(resource.bones.map((bone) => bone.name)).size, resource.bones.length);
  resource.bones.forEach((bone, index) => {
    assert.ok(bone.parent < index && bone.parent >= -1, 'parents are available before children');
    assert.equal(bone.inverseBind.length, 16);
    assert.ok(bone.inverseBind.every(Number.isFinite));
    for (const original of [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]) {
      near(point(resource.bind[index], point(bone.inverseBind, original)), original, 2e-6);
      near(point(bone.inverseBind, point(resource.bind[index], original)), original, 2e-6);
    }
  });
  for (const texture of source.textures) {
    const image = bytes(texture.data);
    if (texture.mimeType === 'image/png') {
      assert.deepEqual(Array.from(image.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    } else {
      assert.equal(texture.mimeType, 'image/jpeg');
      assert.deepEqual(Array.from(image.subarray(0, 3)), [255, 216, 255]);
    }
  }
  for (const material of source.materials) {
    for (const texture of [
      material.pbrMetallicRoughness?.baseColorTexture,
      material.pbrMetallicRoughness?.metallicRoughnessTexture,
      material.normalTexture,
    ]) {
      if (texture) assert.ok(texture.index >= 0 && texture.index < source.textures.length);
    }
  }
});

test('WebGL 1 palette splitting preserves every original triangle, material and active influence', () => {
  assert.ok(JOINTS_PER_BATCH * 4 + 8 <= 128, 'joint palettes plus model and VP fit 128 vectors');
  for (const { asset, vertices, batches } of geometryLevels) {
    let batchOffset = 0;
    for (const primitive of asset.primitives) {
      const indices = primitiveIndices(primitive);
      const split = partitionSkin(vertices, indices, primitive.material);
      assertReconstructedTriangles(vertices, indices, split);
      for (const batch of split) {
        assert.equal(batch.material, primitive.material);
        assert.deepEqual(batch, batches[batchOffset++]);
      }
    }
    assert.equal(batchOffset, batches.length);
  }
  assert.ok(
    resource.batches.length > source.primitives.length,
    'the real mesh exercises splitting',
  );
});

test('32-bit source indices crossing 65535 survive splitting into 16-bit draw calls', () => {
  const count = 65538;
  const vertices = new Float32Array(count * ATHLETE_VERTEX_FLOATS);
  const indices = new Uint32Array(count);
  for (let index = 0; index < count; index++) {
    const offset = index * ATHLETE_VERTEX_FLOATS;
    vertices.set(
      [index, index % 7, -index, 0, 1, 0, 0.25, 0.75, 4, 17, 26, 55, 0.1, 0.2, 0.3, 0.4],
      offset,
    );
    indices[index] = index;
  }
  const batches = partitionSkin(vertices, indices, 7);
  assert.ok(batches.length > 1, 'one material cannot overflow a 16-bit draw call');
  assertReconstructedTriangles(vertices, indices, batches);
  assert.ok(batches.every((batch) => batch.material === 7));
});

test('all directional motion clips are complete and sample distinct poses without mutating resources', () => {
  const required = ['idle', 'walk', 'run', 'walk backwards', 'strafe left', 'strafe right'];
  for (const name of required) {
    const clip = resource.clips.get(name);
    assert.ok(clip && clip.channels.length > 0, `${name} exists`);
    for (const channel of clip.channels) {
      assert.ok(channel.bone >= 0 && channel.bone < resource.bones.length);
      assert.ok(channel.times.length > 0 && channel.times.every(Number.isFinite));
      assert.ok(
        channel.times.every((time, index) => index === 0 || time > channel.times[index - 1]),
      );
      assert.equal(
        channel.values.length,
        channel.times.length * (channel.path === 'rotation' ? 4 : 3),
      );
      assert.ok(channel.values.every(Number.isFinite));
    }
  }
  const state = createGame({ practice: true });
  const player = state.players[0];
  player.dir = 0;
  player.gait = 0.23;
  const poses = [];
  const originalBones = JSON.stringify(resource.bones);
  for (const [vx, vz] of [
    [0, 0],
    [0, 1.75],
    [0, 5.8],
    [0, -2.8],
    [-2.8, 0],
    [2.8, 0],
  ]) {
    player.vx = vx;
    player.vz = vz;
    const frame = new SceneBuilder().build(state, 0, [], detail, []);
    const sampled = sampleAthleteMotion(frame.players[0], 0.4);
    assert.ok([...sampled.translations.flat(), ...sampled.rotations.flat()].every(Number.isFinite));
    poses.push(JSON.stringify(sampled.rotations));
  }
  assert.equal(new Set(poses).size, required.length);
  assert.equal(JSON.stringify(resource.bones), originalBones);
});

test('direction changes across diagonal and lateral boundaries keep both hands continuous', () => {
  const state = createGame({ practice: true });
  const motion = state.players[0];
  motion.dir = 0;
  state.ball.owner = -1;
  const builder = new SceneBuilder();
  const handIds = ['LeftHand', 'RightHand'].map((name) => {
    const index = resource.names.get(name);
    assert.ok(index !== undefined);
    return index;
  });
  for (const phase of [0.05, 0.5]) {
    motion.gait = phase;
    for (const degrees of [-180, -135, -90, -45, 0, 45, 90, 135, 180]) {
      const poses = [-0.001, 0.001].map((offset) => {
        const angle = (degrees * Math.PI) / 180 + offset;
        motion.vx = Math.sin(angle) * 3;
        motion.vz = Math.cos(angle) * 3;
        const player = builder.build(state, 0, [], detail, []).players[0];
        const matrices = athleteJointMatrices(player, 0.5);
        return handIds.map((index) => {
          const bind = resource.bind[index];
          return point(matrices[index], [bind[12], bind[13], bind[14]]);
        });
      });
      poses[0].forEach((hand, index) => near(hand, poses[1][index], 0.01));
    }
  }
});

test('bought faces and legacy accessories retain their complete visible model in WebGL', () => {
  const state = createGame({ practice: true });
  const styles = [
    ...ITEMS.filter((item) => item.collection === 'public-figures').map((item) => item.style),
    { hairStyle: 'fade' },
    { hairStyle: 'high' },
    { beard: true },
    { headband: '#fefefe' },
    { sleeve: '#232323' },
  ];
  assert.ok(styles.length >= 9);
  const builder = new SceneBuilder();
  const camera = new CourtCamera();
  let draws = 0;
  const stub = new Proxy(
    {
      drawElements() {
        draws++;
      },
    },
    {
      get(target, key) {
        return key === 'drawElements' ? target.drawElements : () => {};
      },
    },
  );
  const renderer = new AthleteRenderer(
    /** @type {WebGLRenderingContext} */ (/** @type {unknown} */ (stub)),
  );
  renderer.program = /** @type {WebGLProgram} */ ({});
  const mesh = {
    vertices: /** @type {WebGLBuffer} */ ({}),
    indices: /** @type {WebGLBuffer} */ ({}),
    palette: [0],
    material: 0,
    count: 3,
  };
  renderer.meshes = [mesh];
  renderer.lowMeshes = [mesh];
  for (const style of styles) {
    const legacy = builder.build(state, 0, [style], { ...detail, skinnedAthletes: false }, []);
    const enhanced = builder.build(state, 0, [style], detail, []);
    assert.equal(usesBuiltInAthlete(enhanced.players[0].palette), false);
    assert.deepEqual(
      enhanced.objects,
      legacy.objects,
      'actual scene geometry retains the cosmetic',
    );
    renderer.render(enhanced, camera, new Float32Array(16), 'high', 1);
    assert.equal(draws, 0, 'base athlete must not cover an existing cosmetic');
  }
  const ordinary = builder.build(state, 0, [{ hairStyle: 'crop' }], detail, []);
  renderer.render(ordinary, camera, new Float32Array(16), 'high', 1);
  assert.equal(draws, 1, 'ordinary athlete uses the skinned renderer');
});

/** @returns {{name:string,state:GameState,local:number}[]} */
function actionSnapshots() {
  const scenarios = [];
  let state = createGame({ practice: true, seed: 1 });
  for (let tick = 0; tick < 42; tick++)
    step(state, [
      { ...blankInput(), z: -1, sprint: true, move: tick === 30 ? 'cross' : '' },
      blankInput(),
    ]);
  assert.equal(state.players[0].action, 'cross');
  scenarios.push({ name: 'dribble', state: structuredClone(state), local: 0 });
  for (let tick = 0; tick < 22; tick++) step(state, [{ ...blankInput(), x: 1 }, blankInput()]);
  scenarios.push({ name: 'turn', state: structuredClone(state), local: 0 });
  state = createGame({ practice: true, seed: 1 });
  for (let tick = 0; tick < 35; tick++)
    step(state, [{ ...blankInput(), shoot: true }, blankInput()]);
  assert.ok(state.players[0].charging);
  scenarios.push({ name: 'gather', state: structuredClone(state), local: 0 });
  step(state);
  assert.equal(state.ball.owner, -1);
  scenarios.push({ name: 'shot release', state: structuredClone(state), local: 0 });
  state = createGame({ teamSize: 2, seed: 1 });
  step(state, [{ ...blankInput(), pass: 'lob' }, blankInput(), blankInput(), blankInput()]);
  assert.equal(state.players[0].action, 'lobPass');
  scenarios.push({ name: 'team pass', state: structuredClone(state), local: 0 });
  state = createGame({ seed: 1 });
  step(state, [blankInput(), { ...blankInput(), block: true }]);
  for (let tick = 0; tick < 12; tick++) step(state);
  assert.ok(state.players[1].jump > 0);
  scenarios.push({ name: 'block jump', state: structuredClone(state), local: 1 });
  return scenarios;
}

for (const { name, state, local } of actionSnapshots()) {
  test(`athlete rig preserves frozen state and deforms valid geometry during ${name}`, () => {
    const expected = structuredClone(state);
    const originalGeometry = createHash('sha256')
      .update(resource.vertices)
      .update(resource.lowVertices)
      .digest('hex');
    freeze(state);
    const frame = new SceneBuilder().build(state, local, [], detail, []);
    const player = frame.players.find((entry) => entry.id === local);
    assert.ok(player);
    freeze(player);
    const matrices = athleteJointMatrices(player, state.time);
    assert.equal(matrices.length, resource.bones.length);
    assert.ok(matrices.every((matrix) => matrix.length === 16 && matrix.every(Number.isFinite)));
    assert.deepEqual(
      athleteJointMatrices(player, state.time),
      matrices,
      'render sampling is deterministic',
    );
    for (const name of ['LeftFoot', 'RightFoot']) {
      const index = resource.names.get(name);
      assert.notEqual(index, undefined);
      const bind = resource.bind[/** @type {number} */ (index)];
      const origin = [bind[12], bind[13], bind[14]];
      const tag = origin[0] > 0 ? 'R' : 'L';
      const transformed = point(matrices[/** @type {number} */ (index)], origin);
      const target = player.pose.points['ankle' + tag];
      near([transformed[0], transformed[2]], [target[0], target[2]], 2e-6);
    }
    for (const { name: level, vertices, asset } of geometryLevels) {
      const soles = new Set(
        asset.primitives
          .filter((primitive) => /outsole/i.test(resource.materials[primitive.material].name ?? ''))
          .flatMap((primitive) => Array.from(primitiveIndices(primitive))),
      );
      assert.ok(soles.size > 0);
      const soleHeight = [Infinity, Infinity];
      for (let offset = 0; offset < vertices.length; offset += ATHLETE_VERTEX_FLOATS) {
        const rest = Array.from(vertices.subarray(offset, offset + 3));
        const result = [0, 0, 0];
        for (let influence = 0; influence < 4; influence++) {
          const weight = vertices[offset + 12 + influence];
          if (weight === 0) continue;
          const joint = vertices[offset + 8 + influence];
          const transformed = point(matrices[joint], rest);
          for (let axis = 0; axis < 3; axis++) result[axis] += transformed[axis] * weight;
        }
        assert.ok(result.every(Number.isFinite));
        assert.ok(Math.abs(result[0]) < 2 && Math.abs(result[2]) < 2, 'mesh stays near the player');
        assert.ok(result[1] > -0.18 && result[1] < 3.2, 'mesh stays within athletic action bounds');
        if (soles.has(offset / ATHLETE_VERTEX_FLOATS)) {
          const foot = rest[0] > 0 ? 1 : 0;
          soleHeight[foot] = Math.min(soleHeight[foot], result[1]);
        }
      }
      for (const [index, tag] of ['L', 'R'].entries()) {
        const supportHeight = player.pose.points['ankle' + tag][1] - 0.1;
        if (player.footPitch[index] === 0) {
          assert.ok(
            soleHeight[index] >= supportHeight - 0.0001,
            `${level} sole must not penetrate support`,
          );
          assert.ok(
            soleHeight[index] <= supportHeight + 0.008,
            `${level} sole remains close to support`,
          );
        } else {
          // A swinging shoe rotates about its ankle, so its lowest point no
          // longer lies exactly on the fictional plane at the ankle height.
          assert.ok(
            soleHeight[index] + player.pose.jump >= -0.0001,
            `${level} swing must clear the floor`,
          );
          assert.ok(
            Math.abs(soleHeight[index] - supportHeight) < 0.1,
            `${level} swing remains close to its support path`,
          );
        }
      }
    }
    assert.deepEqual(state, expected);
    assert.equal(
      createHash('sha256').update(resource.vertices).update(resource.lowVertices).digest('hex'),
      originalGeometry,
    );
  });
}
