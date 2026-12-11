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
 *  expected: string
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
    expected: '8be336fba7cf69fe72959ebf2193220c0b257449367d7eb5d345e4664860663b',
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
    expected: 'fe82a25cb38e0944c24f7f8db2195a029cc8b9d6a31132d50a89ad427e5820e8',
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
    expected: 'd78286496b4f1208bfc889a1edfe9f4b71bd205037498f79bd43bc0353531d2c',
  },
];

// The legacy state is compared after every tick, including RNG, stats, gait,
// ownership, input edges, and shot metadata. Numerical resolution is 1e-8.
/** @param {Replay} replay @param {number[]} schedule */
function runReplay(replay, schedule) {
  const state = createGame(replay.options);
  const digest = createHash('sha256');
  let frame = 0;
  let remainder = 0;
  while (state.tick < replay.ticks) {
    const elapsed = schedule[frame++ % schedule.length];
    const { ticks, acc } = frameBudget(remainder, elapsed);
    remainder = acc;
    for (let i = 0; i < ticks && state.tick < replay.ticks; i++) {
      step(state, replay.command(state.tick, state));
      const { events, eventSeq, noticeKind, ...legacyState } = state;
      digest.update(
        JSON.stringify(legacyState, (_key, value) => {
          if (typeof value !== 'number') return value;
          assert.ok(Number.isFinite(value));
          return Number(value.toFixed(8));
        }) + '\n',
      );
    }
  }
  assert.ok(Math.abs(state.time - replay.ticks * DT) < 1e-9);
  return digest.digest('hex');
}

for (const replay of replayCases) {
  test(`seeded legacy replay at 30, 60 and 144 FPS: ${replay.name}`, () => {
    for (const schedule of [[1 / 30], [1 / 60], [1 / 144], [0.004, 0.02, 0.034]]) {
      const actual = runReplay(replay, schedule);
      assert.equal(actual, replay.expected);
    }
  });
}
