import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, COURT } from '../public/simulation.js';
import { createInstantReplay } from '../public/client/instant-replay.js';
import { poseFor, localToWorld } from '../public/motion.js';
import { storyChallenge, STORY_CHALLENGES } from '../public/client/screens/story-presentation.js';
import { CHAPTERS } from '../public/shared/content/chapters.js';

function setup(online = false) {
  const state = createGame({ practice: true, seed: 1, practiceSpot: [0, COURT.hoopZ + 1.3] });
  const replay = createInstantReplay();
  replay.reset(state);
  let now = 0;
  const tick = (input = {}) => {
    step(state, [input]);
    now += 1000 / 60;
    replay.record(state, now, online, true);
  };
  for (let i = 0; i < 35; i++) tick({ shoot: true });
  tick();
  for (let i = 0; i < 50 && !replay.active; i++) tick();
  assert.equal(state.score[0], 2);
  assert.equal(replay.active, true);
  return { state, replay, now, tick };
}

test('replays a scored dunk in slow motion without mutating the match, then skips', () => {
  const { state, replay, now } = setup();
  const original = JSON.stringify(state);
  const beginning = replay.sample(now, state, false);
  assert.ok(beginning);
  assert.equal(beginning.dunk, true);
  assert.equal(beginning.points, 2);
  assert.equal(beginning.camera.replay, true);
  assert.ok(beginning.state.tick < state.tick);
  const end = replay.sample(now + 2100, state, false);
  assert.ok(end);
  assert.ok(end.state.tick > beginning.state.tick);
  assert.equal(JSON.stringify(state), original);
  replay.skip();
  assert.equal(replay.sample(now + 2200, state, false), null);
  replay.record(state, now + 2250, false, true);
  assert.equal(replay.active, false, 'same score cannot trigger twice');
});

test('online replay ends immediately if authoritative play resumes', () => {
  const { state, replay, now } = setup(true);
  assert.ok(replay.sample(now + 50, state, true));
  state.phase = 'play';
  assert.equal(replay.sample(now + 60, state, true), null);
  assert.equal(replay.active, false);
});

test('local replay expires and avoids stale frames on reset or reduced motion', () => {
  const { state, replay, now } = setup();
  assert.equal(replay.sample(now + 2800, state, false), null);
  replay.reset(state);
  state.score[0] += 2;
  replay.record(state, now + 3000, false, false);
  assert.equal(replay.active, false);
});

test('new dunk pose keeps the shooting hand close to the descending ball, then drops to ground', () => {
  const s = createGame({ practice: true, seed: 1, practiceSpot: [0, COURT.hoopZ + 1.3] });
  for (let i = 0; i < 35; i++) step(s, [{ shoot: true }]);
  step(s);
  for (let i = 0; i < 8; i++) {
    const p = s.players[0],
      pose = poseFor(p, s.ball);
    const hand = pose.points[p.hand === 1 ? 'handR' : 'handL'];
    const [x, z] = localToWorld(p, hand[0], hand[2]);
    assert.ok(Math.hypot(x - s.ball.x, hand[1] + pose.jump - s.ball.y, z - s.ball.z) < 0.23);
    step(s);
  }
  for (let i = 0; i < 40; i++) step(s);
  assert.equal(poseFor(s.players[0], s.ball).jump, 0);
});

test('all story chapters have optional match goals, using real match statistics only', () => {
  assert.equal(STORY_CHALLENGES.length, CHAPTERS.length);
  const stats = createGame().players[0].stats;
  for (let i = 0; i < CHAPTERS.length; i++) {
    const initial = storyChallenge(i, stats);
    assert.ok(initial);
    assert.equal(initial.complete, false);
    assert.ok(
      storyChallenge(i, { ...stats, made: 5, blocks: 1, steals: 1, assists: 1, passes: 3 })
        ?.complete,
    );
  }
});

test('online winning basket can replay after the match is already over', () => {
  const state = createGame({ practice: true });
  const replay = createInstantReplay();
  replay.reset(state);
  replay.record(state, 0, true, true);
  state.tick += 3;
  state.time += 0.05;
  state.ball.shooter = 0;
  state.score[0] += 2;
  state.phase = 'over';
  replay.record(state, 50, true, true);
  assert.equal(replay.active, true);
  assert.ok(replay.sample(100, state, true));
  assert.equal(replay.sample(2850, state, true), null);
  assert.equal(state.phase, 'over');
});

test('dunk replay frames the rim, moves forwards and recovers at landing', () => {
  const { state, replay, now } = setup();
  let tick = -1;
  for (let i = 0; i < 28; i++) {
    const frame = replay.sample(now + 100 * i, state, false);
    assert.ok(frame?.camera.dunk);
    assert.ok(frame.camera.zoom >= 4 && frame.state.tick >= tick);
    tick = frame.state.tick;
  }
  const p = state.players[0];
  const settled = poseFor(
    { ...p, action: 'dunk', actionT: 0, actionDur: 0.78, jump: 0 },
    state.ball,
  );
  const idle = poseFor({ ...p, action: 'idle', actionT: 0, jump: 0 }, state.ball);
  assert.equal(settled.points.pelvis[1], idle.points.pelvis[1]);
});
