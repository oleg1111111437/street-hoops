import assert from 'node:assert/strict';
import test from 'node:test';
import { blankInput, createGame, step } from '../public/simulation.js';
import { COURT, TICK_HZ } from '../public/shared/game/config.js';
import { emit } from '../public/shared/game/events.js';
import { CourtCamera } from '../public/graphics/camera.js';
import { faceResource } from '../public/graphics/characters.js';
import { C } from '../public/graphics/geometry.js';
import { sceneDetail } from '../public/graphics/quality.js';
import { SceneBuilder } from '../public/graphics/scene.js';
import { THEMES } from '../public/render.js';
import { createSnapshotView } from '../public/client/snapshot-view.js';
import { heldBall, localToWorld, poseFor } from '../public/motion.js';
import { projectState } from '../server/state-snapshot.mjs';

/** @param {ReturnType<typeof createGame>} state */
function rankedSnapshot(state) {
  // Exercise the server's actual runtime projection rather than cloning GameState.
  return /** @type {import('../public/graphics/scene.js').RenderState} */ (
    /** @type {unknown} */ (projectState(state))
  );
}

/** @param {unknown} value */
function freeze(value) {
  if (!value || typeof value !== 'object') return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}
const medium = sceneDetail('medium', true);
const full = sceneDetail('high', false);
const styles = ['putin', 'sanchez', 'trump', 'macron'].map((face) => ({ face }));
const marker = { x: 1, z: 2, active: true, done: false };
/** @param {number[]} a @param {number[]} b */
const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));

test('both scene detail levels preserve the court, rig, team colors and ball on frozen state', () => {
  const builder = new SceneBuilder();
  const state = createGame({ teamSize: 2, seed: 777 });
  const expected = structuredClone(state);
  freeze(state);
  freeze(styles);
  for (const id of /** @type {(keyof typeof THEMES)[]} */ (Object.keys(THEMES))) {
    builder.setCourt(id);
    const compact = builder.build(state, 1, styles, medium, [marker]);
    const detailed = builder.build(state, 1, styles, full, [marker]);
    assert.equal(compact.court, detailed.court);
    assert.equal(compact.court.id, id);
    const ring = compact.court.objects.filter((o) => o.col === C('#ff7542'));
    assert.equal(ring.length, 32);
    for (const { m } of ring) {
      assert.ok(Math.abs(m[13] - COURT.rimY) < 1e-6);
      assert.ok(
        Math.abs(Math.hypot(m[12] - COURT.hoopX, m[14] - COURT.hoopZ) - COURT.rimR) < 0.002,
      );
    }
    assert.deepEqual(
      compact.players.map((p) => p.indicator?.color),
      ['#f18a64', '#f4f4ce', '#f18a64', '#4af5d0'],
    );
    assert.deepEqual(
      compact.players.map((p) => p.pose),
      detailed.players.map((p) => p.pose),
    );
    assert.deepEqual(
      compact.players.map((p) => p.palette.face),
      styles.map(({ face }) => face),
    );
    for (const frame of [compact, detailed]) {
      assert.equal(frame.objects.filter((o) => 'radius' in o).length, 5);
      assert.ok(
        frame.objects.some(
          (o) => 'm' in o && o.col === C('#f0bd68') && o.m[12] === marker.x && o.m[14] === marker.z,
        ),
      );
      assert.ok(
        frame.objects.some(
          (o) =>
            'm' in o &&
            o.kind === 'sphere' &&
            o.col === C('#e88b44') &&
            distance([o.m[12], o.m[13], o.m[14]], [state.ball.x, state.ball.y, state.ball.z]) <
              1e-6,
        ),
      );
      for (const object of [...frame.court.objects, ...frame.objects])
        if ('m' in object)
          assert.ok(object.m.every(Number.isFinite), id + ' finite world transform');
    }
  }
  assert.deepEqual(state, expected);
});

test('each built-in face has its own resource and cosmetic render passes preserve a seeded shot', () => {
  const faces = styles.map(({ face }) => faceResource(face));
  assert.deepEqual(
    faces.map((face) => face.w),
    [0.139, 0.126, 0.147, 0.132],
  );
  assert.ok(faces.every((face) => face.hair.length === 3));
  assert.deepEqual(faceResource('__proto__'), faceResource());
  const plain = createGame({ practice: true, seed: 1 });
  plain.players[0].z = 3.1;
  const cosmetic = structuredClone(plain);
  const scene = new SceneBuilder();
  for (let tick = 0; tick < 170; tick++) {
    const input = { ...blankInput(), shoot: tick < 35 };
    step(plain, [input, blankInput()]);
    step(cosmetic, [input, blankInput()]);
    scene.build(cosmetic, 0, [styles[Math.floor(tick / 20) % styles.length]], medium, []);
  }
  assert.equal(plain.players[0].stats.shots, 1);
  assert.ok(plain.score[0] > 0);
  assert.deepEqual(cosmetic, plain);
});

test('score effect consumes a numeric snapshot advance once without notice text', () => {
  const builder = new SceneBuilder();
  const state = createGame({ teamSize: 2 });
  const view = createSnapshotView();
  /** @param {number} now */
  const frame = (now) => builder.build(view.sample(rankedSnapshot(state), 0, now), 0, [], full, []);
  builder.resetEvents(state);
  state.event = 'BUCKET';
  assert.deepEqual(frame(0).events, []);
  state.event = 'Άλλο μήνυμα';
  state.score[0] = 2;
  state.time = 1;
  state.tick = TICK_HZ;
  assert.deepEqual(frame(16).events, [{ type: 'ShotScored', id: 2, time: 1 }]);
  assert.deepEqual(frame(32).events, []);
  state.score[0] = 0;
  assert.deepEqual(frame(48).events, []);
  state.score[0] = 2;
  assert.deepEqual(frame(64).events, []);
  builder.resetEvents(createGame());
  assert.equal(frame(80).events.length, 1);
});

test('typed score events survive until drawing and are consumed once', () => {
  const builder = new SceneBuilder();
  const state = createGame();
  builder.resetEvents(state);
  emit(state, { type: 'ShotScored', player: 0, team: 0, points: 2 });
  builder.observeEvents(state);
  state.events.length = 0;
  assert.deepEqual(builder.build(state, 0, [], full, []).events, [
    { type: 'ShotScored', id: 1, time: 0 },
  ]);
  assert.deepEqual(builder.build(state, 0, [], full, []).events, []);
});

for (const teamSize of [1, 2]) {
  test(
    'sparse Ranked snapshots keep visual feet and camera continuous in ' +
      teamSize +
      'v' +
      teamSize,
    () => {
      const state = createGame({ teamSize, seed: 78 });
      const camera = new CourtCamera();
      const view = createSnapshotView();
      const clock = 1000 / TICK_HZ;
      let snapshot = rankedSnapshot(state);
      /** @type {number[][]|undefined} */
      let previousFeet;
      let previousEye = camera.eye;
      let maxFootStep = 0;
      let maxCameraStep = 0;
      for (let frame = 0; frame < 190; frame++) {
        const input = { ...blankInput(), x: frame < 60 ? 1 : frame < 120 ? -1 : 0 };
        step(state, [input, blankInput(), blankInput(), blankInput()]);
        if (frame % 3 === 0 && frame !== 54) snapshot = rankedSnapshot(state);
        const displayed = view.sample(snapshot, 0, frame * clock);
        const player = displayed.players[0];
        const pose = poseFor(player, displayed.ball);
        const feet = [pose.points.ankleL, pose.points.ankleR].map(([x, y, z]) => {
          const [wx, wz] = localToWorld(player, x, z);
          return [wx, y + pose.jump, wz];
        });
        if (previousFeet) {
          for (let i = 0; i < feet.length; i++)
            maxFootStep = Math.max(maxFootStep, distance(feet[i], previousFeet[i]));
        }
        camera.follow(player, teamSize === 2, false, 0, null, frame * clock);
        maxCameraStep = Math.max(maxCameraStep, distance(camera.eye, previousEye));
        previousFeet = feet;
        previousEye = camera.eye;
      }
      // A movement step is under 0.30 m and the camera settles to one mode's framing.
      assert.ok(maxFootStep > 0.02 && maxFootStep < 0.3, String(maxFootStep));
      assert.ok(maxCameraStep < 0.35, String(maxCameraStep));
      assert.ok(Math.abs(camera.target[1] - (teamSize === 2 ? 1.1 : 1.45)) < 0.001);
    },
  );
}

test('gather hands track the ball, snapshot release switches immediately, and jump ends on the floor', () => {
  const game = createGame({ practice: true, seed: 1 });
  const player = game.players[0];
  const view = createSnapshotView();
  for (let tick = 0; tick < 35; tick++)
    step(game, [{ ...blankInput(), shoot: true }, blankInput()]);
  const before = rankedSnapshot(game);
  view.sample(before, 0, 0);
  const pose = poseFor(player, game.ball);
  const [offsetX, lift, offsetZ] = heldBall(player);
  const [x, z] = localToWorld(player, offsetX, offsetZ);
  assert.ok(distance([x, lift, z], [game.ball.x, game.ball.y, game.ball.z]) < 1e-8);
  assert.ok(pose.jump > 0);
  for (const key of ['handL', 'handR']) {
    const [hx, hy, hz] = pose.points[key];
    const [wx, wz] = localToWorld(player, hx, hz);
    assert.ok(distance([wx, hy + pose.jump, wz], [x, lift, z]) < 0.25);
  }
  step(game);
  const release = rankedSnapshot(game);
  assert.equal(release.ball.owner, -1);
  assert.deepEqual(view.sample(release, 0, 16).ball, release.ball);
  assert.ok(distance([x, lift, z], [game.ball.x, game.ball.y, game.ball.z]) < 0.22);
  for (let tick = 0; tick < TICK_HZ; tick++) step(game);
  assert.equal(poseFor(player, game.ball).jump, 0);
  assert.ok(player.foot.some((support) => support?.stance && support.y === 0));
});
