import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { aiInput, createGame, DT, step } from '../public/simulation.js';
import { frameBudget } from '../public/performance.js';

/** @typedef {import('../public/shared/game/state-types.js').GameState} GameState */
/**
 * @typedef {{
 *  name: string,
 *  options: import('../public/shared/game/state-types.js').GameOptions,
 *  ticks: number,
 *  command: (tick: number, state: GameState) => Partial<import('../public/shared/game/command.js').PlayerCommand>[],
 *  expected: string,
 *  expectedGameplay: string
 * }} Replay
 */
/** @type {Replay[]} */
const replayCases = [
  {
    name: 'practice',
    options: {
      seed: 1633,
      practice: true,
      practiceSpot: [0, -4.55],
      careerModifiers: { finish: 1.15, speed: 1.12 },
    },
    ticks: 840,
    command(tick) {
      const t = tick % 210;
      return [{ shoot: t < 35, x: t > 133 && t < 153 ? 0.6 : 0, move: t === 165 ? 'spin' : '' }];
    },
    // Intentional dunk gather, downward flight and landing recovery; still 4/4 for 8 points.
    expected: '90249068ce1caaa8035e12532c9cf8ae8cbe537b6bd18c196caa1d364dc62bc2',
    expectedGameplay: 'bb0f3965ce8f454f6d2b8bb52438e3f74c30f943ce001dde284487d75cc00598',
  },
  {
    name: 'versus CPU',
    options: { seed: 34129, clock: 10, types: ['slasher', 'shooter'] },
    ticks: 1800,
    command(tick, state) {
      const t = tick % 300;
      return [
        {
          z: t < 65 ? -1 : t > 155 && t < 175 ? 1 : 0,
          sprint: t < 40,
          shoot: t >= 75 && t < 110,
          move: t === 41 ? 'drive' : '',
          steal: t === 183,
          block: t === 210,
        },
        aiInput(state, 1, 'hard'),
      ];
    },
    expected: '96df12345e7514024b8efed377d4d473e3398373b5dbdad991cdb1a3f7882379',
    expectedGameplay: 'c9e42b0c6a90eea61cfcf9729b53645ad9c278e5cf7432082eda74c1369b318c',
  },
  {
    name: 'two on two',
    options: {
      seed: 8375,
      teamSize: 2,
      winByTwo: false,
      makeItTakeIt: false,
      modifiers: [{ passing: 1.1 }, {}, { three: 1.09 }, { block: 1.08 }],
    },
    ticks: 1550,
    command(tick, state) {
      const t = tick % 500;
      return [
        t < 240
          ? {
              pass: t === 6 ? 'lob' : t === 160 ? 'bounce' : '',
              screen: t > 25 && t < 90,
              shoot: t >= 180 && t < 215,
            }
          : aiInput(state, 0, 'hard'),
        aiInput(state, 1),
        t < 240
          ? { shoot: t >= 70 && t < 105, pass: t === 148 ? 'normal' : '' }
          : aiInput(state, 2),
        aiInput(state, 3, 'easy'),
      ];
    },
    expected: '588dd90e02df464c32f4686bf545a3b989fda06f5a3061fba0e2ea191bf2b09e',
    expectedGameplay: 'eea6f889593a09db144c3fdfd2923751ffacf7934048b46129758b99935c34f1',
  },
];

/** @param {unknown} snapshot */
function serializeSnapshot(snapshot) {
  return (
    JSON.stringify(snapshot, (_key, value) => {
      if (typeof value !== 'number') return value;
      assert.ok(Number.isFinite(value));
      return Number(value.toFixed(8));
    }) + '\n'
  );
}

// The full state records the repaired gait. The separate gameplay hashes come
// from a3b9ee1 before that repair: only players.gait and players.foot are omitted.
// RNG, ball, stats, input edges, dribble timing and events remain in that baseline.
// Both streams compare every tick at numerical resolution 1e-8.
/** @param {Replay} replay @param {number[]} schedule */
function runReplay(replay, schedule) {
  const state = createGame(replay.options);
  const digest = createHash('sha256');
  const gameplayDigest = createHash('sha256');
  let frame = 0;
  let remainder = 0;
  while (state.tick < replay.ticks) {
    const elapsed = schedule[frame++ % schedule.length];
    const { ticks, acc } = frameBudget(remainder, elapsed);
    remainder = acc;
    for (let i = 0; i < ticks && state.tick < replay.ticks; i++) {
      step(state, replay.command(state.tick, state));
      const { events, eventSeq, noticeKind, ...legacyState } = state;
      digest.update(serializeSnapshot(legacyState));
      gameplayDigest.update(
        serializeSnapshot({
          ...state,
          players: state.players.map(({ gait, foot, ...player }) => player),
        }),
      );
    }
  }
  assert.ok(Math.abs(state.time - replay.ticks * DT) < 1e-9);
  return { full: digest.digest('hex'), gameplay: gameplayDigest.digest('hex') };
}

for (const replay of replayCases) {
  test(`seeded motion and gameplay replay at 30, 60 and 144 FPS: ${replay.name}`, () => {
    for (const schedule of [[1 / 30], [1 / 60], [1 / 144], [0.004, 0.02, 0.034]]) {
      const actual = runReplay(replay, schedule);
      assert.equal(actual.full, replay.expected, 'full simulation and motion replay');
      assert.equal(
        actual.gameplay,
        replay.expectedGameplay,
        'gameplay matches the reviewed baseline',
      );
    }
  });
}
