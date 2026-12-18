import assert from 'node:assert/strict';
import test from 'node:test';
import { createInputBuffer, normalizeInput } from '../public/client/input.js';
import { createLocalRuntime } from '../public/client/local-runtime.js';
import {
  createPlayFeedback,
  controlHints,
  keyLabel,
  shotPercent,
} from '../public/client/play-feedback.js';
import { DEFAULT_KEY_BINDINGS } from '../public/shared/settings.js';
import { createGame, blankInput, step } from '../public/simulation.js';
import { projectState } from '../server/state-snapshot.mjs';

const bindings = DEFAULT_KEY_BINDINGS;

/** @param {import('../public/client/input.js').BufferedInput} buffer @param {string} code */
function tap(buffer, code) {
  buffer.press(code, bindings);
  buffer.release(code);
}

test('a short skill tap between consumer samples is delivered once, without queuing movement', () => {
  const liveKeys = new Set(['KeyQ']);
  liveKeys.delete('KeyQ');
  assert.equal(normalizeInput(liveKeys, bindings, null).move, '');
  const input = createInputBuffer();
  tap(input, 'KeyQ');
  tap(input, 'KeyW');
  assert.equal(input.sample(bindings).move, 'cross');
  assert.deepEqual(input.sample(bindings), blankInput());
  assert.deepEqual(input.sample(bindings), blankInput());
});

test('short shot taps preserve one press and release; a held shot remains held', () => {
  const input = createInputBuffer();
  tap(input, 'Space');
  assert.equal(input.sample(bindings).shoot, true);
  assert.equal(input.sample(bindings).shoot, false);
  input.press('Space', bindings);
  for (let frame = 0; frame < 5; frame++) assert.equal(input.sample(bindings).shoot, true);
  input.release('Space');
  assert.equal(input.sample(bindings).shoot, false);
  assert.equal(input.sample(bindings).shoot, false);
});

test('release and another press between samples produce a real release before the next charge', () => {
  const input = createInputBuffer();
  input.press('Space', bindings);
  assert.equal(input.sample(bindings).shoot, true);
  input.release('Space');
  input.press('Space', bindings);
  assert.equal(input.sample(bindings).shoot, false);
  assert.equal(input.sample(bindings).shoot, true);
  assert.equal(input.sample(bindings).shoot, true);
  input.release('Space');
  assert.equal(input.sample(bindings).shoot, false);
});

test('OS repeat does not repeat moves, a held older move does not mask a new move', () => {
  const input = createInputBuffer();
  input.press('KeyQ', bindings);
  assert.equal(input.sample(bindings).move, 'cross');
  input.press('KeyQ', bindings);
  assert.equal(input.sample(bindings).move, '');
  input.press('KeyE', bindings);
  assert.equal(input.sample(bindings).move, 'spin');
  input.release('KeyE');
  assert.equal(input.sample(bindings).move, '');
  assert.equal(input.sample(bindings).move, '');
});

test('the same skill can be tapped again; only the newest unsampled skill is retained', () => {
  const input = createInputBuffer();
  tap(input, 'KeyQ');
  assert.equal(input.sample(bindings).move, 'cross');
  tap(input, 'KeyQ');
  assert.equal(input.sample(bindings).move, '');
  assert.equal(input.sample(bindings).move, 'cross');
  for (let tapIndex = 0; tapIndex < 20; tapIndex++) tap(input, 'KeyQ');
  tap(input, 'KeyE');
  assert.equal(input.sample(bindings).move, 'spin');
  assert.equal(input.sample(bindings).move, '');
  assert.equal(input.sample(bindings).move, '');
});

test('defensive and pass taps survive sampling; clear discards held, queued and release states', () => {
  const input = createInputBuffer();
  tap(input, 'KeyF');
  tap(input, 'KeyG');
  tap(input, 'KeyB');
  const command = input.sample(bindings);
  assert.equal(command.steal, true);
  assert.equal(command.block, true);
  assert.equal(command.pass, 'normal');
  assert.deepEqual(input.sample(bindings), blankInput());
  input.press('KeyW', bindings);
  input.press('Space', bindings);
  tap(input, 'KeyQ');
  input.clear();
  assert.deepEqual(input.sample({ ...bindings, shoot: 'KeyJ' }), blankInput());
  input.release('Space');
  assert.deepEqual(input.sample(bindings), blankInput());
});

test('gamepad levels and scripted lab moves still work without synthetic keyboard releases', () => {
  const pad = /** @type {Gamepad} */ (
    /** @type {unknown} */ ({
      axes: [0.8, 0],
      buttons: Array.from({ length: 8 }, (_, index) => ({ pressed: index === 2 || index === 5 })),
    })
  );
  const input = createInputBuffer();
  assert.deepEqual(input.sample(bindings, pad), normalizeInput(new Set(), bindings, pad));
  tap(input, 'Space');
  assert.equal(input.sample(bindings, pad).shoot, true);
  assert.equal(input.sample(bindings, pad).shoot, true);
  assert.equal(input.sample(bindings, pad, 'spin').move, 'spin');
  assert.equal(input.sample(bindings, null).shoot, false);
});

test('a held gamepad move cannot overwrite a new keyboard skill; releasing and pressing again works', () => {
  const pad = /** @type {Gamepad} */ (
    /** @type {unknown} */ ({
      axes: [0, 0],
      buttons: Array.from({ length: 8 }, (_, index) => ({ pressed: index === 5 })),
    })
  );
  const buffer = createInputBuffer();
  const state = createGame({ practice: true, seed: 42 });
  state.phase = 'play';
  /** @type {string[]} */
  const actions = [];
  for (let tick = 0; tick < 70; tick++) {
    if (tick === 10) tap(buffer, 'KeyE');
    step(state, [buffer.sample(bindings, pad), blankInput()]);
    const action = state.players[0].action;
    if (actions.at(-1) !== action) actions.push(action);
  }
  assert.equal(actions[0], 'cross');
  assert.ok(actions.includes('spin'), 'The buffered spin must actually execute in the simulation');
  assert.equal(actions.filter((action) => action === 'cross').length, 1);
  assert.equal(buffer.sample(bindings, pad).move, '');
  Reflect.set(pad.buttons[5], 'pressed', false);
  assert.equal(buffer.sample(bindings, pad).move, '');
  step(state, [blankInput(), blankInput()]);
  Reflect.set(pad.buttons[5], 'pressed', true);
  const pressedAgain = buffer.sample(bindings, pad);
  assert.equal(pressedAgain.move, 'cross');
  step(state, [pressedAgain, blankInput()]);
  assert.equal(state.players[0].action, 'cross');
  assert.equal(buffer.sample(bindings, pad).move, '');
});

test('the local runtime samples pending actions only on real ticks and executes the original simulation', () => {
  const state = createGame({ practice: true, seed: 33 });
  state.phase = 'play';
  const expected = structuredClone(state);
  const input = createInputBuffer();
  const runtime = createLocalRuntime();
  tap(input, 'KeyQ');
  let samples = 0;
  const consume = () => {
    samples++;
    return input.sample(bindings);
  };
  runtime.advance(state, 1 / 240, consume, null, () => assert.fail('No tick was due'));
  assert.equal(samples, 0);
  runtime.advance(state, 1 / 80, consume, null, () => {});
  assert.equal(samples, 1);
  step(expected, [{ ...blankInput(), move: 'cross' }, blankInput()]);
  assert.deepEqual(state, expected);
  assert.equal(state.players[0].action, 'cross');
  runtime.advance(state, 2 / 60, consume, null, () => {});
  step(expected, [blankInput(), blankInput()]);
  step(expected, [blankInput(), blankInput()]);
  assert.equal(samples, 3);
  assert.deepEqual(state, expected);
});

test('the shot percentage uses the same 0..100 scale as the visual fill', () => {
  assert.equal(shotPercent(0), 0);
  assert.equal(shotPercent(0.65), 50);
  assert.equal(shotPercent(1.3), 100);
  assert.equal(shotPercent(2), 100);
  assert.equal(shotPercent(-1), 0);
});

test('Ranked timing uses the supplied authoritative window and never guesses a missing one', () => {
  const state = createGame({ practice: true });
  state.players[0].charging = true;
  state.players[0].charge = 0.67;
  const wire = projectState(state);
  wire.players[0].shotWindow = [0.6, 0.7];
  const feedback = createPlayFeedback();
  const sampled = feedback.sample(/** @type {any} */ (wire), 0, 'online', 100);
  assert.equal(sampled.title, 'RELEASE');
  assert.deepEqual(sampled.window, [0.6, 0.7]);
  Reflect.set(wire.players[0], 'charge', 0.7);
  assert.equal(feedback.sample(/** @type {any} */ (wire), 0, 'online', 110).title, 'LATE');
  delete wire.players[0].shotWindow;
  const missing = feedback.sample(/** @type {any} */ (wire), 0, 'online', 120);
  assert.equal(missing.window, undefined);
  assert.equal(missing.title, 'HOLD');
  assert.equal(missing.tone, 'neutral');
});

test('a contested authoritative window explains why there is no green zone', () => {
  const state = createGame({ practice: true });
  state.players[0].charging = true;
  const wire = projectState(state);
  wire.players[0].shotWindow = null;
  const sampled = createPlayFeedback().sample(/** @type {any} */ (wire), 0, 'online', 100);
  assert.equal(sampled.window, null);
  assert.equal(sampled.title, 'CONTESTED');
  assert.match(sampled.hint, /CREATE SPACE/);
});

/** @param {number} player @param {number} id @param {string} label */
function release(player, id, label = 'EARLY') {
  return {
    player,
    id,
    label,
    perfect: label === 'GREEN RELEASE',
    contest: 19,
    timing: 65,
    zone: /** @type {const} */ ('mid'),
    shot: 'shoot',
  };
}

test('personal release feedback persists briefly, survives another player shot, and does not repeat', () => {
  const state = createGame({ practice: true });
  const feedback = createPlayFeedback();
  feedback.reset(state, 0);
  state.players[0].charging = true;
  state.players[0].charge = 0.65;
  feedback.sample(state, 0, 'practice', 50);
  state.players[0].charging = false;
  state.feedback = release(0, 10);
  const shown = feedback.sample(state, 0, 'practice', 100);
  assert.equal(shown.title, 'EARLY');
  assert.equal(shown.phase, 'release');
  assert.equal(shown.percent, 50);
  assert.match(shown.hint, /19% CONTEST/);
  assert.ok(shown.window);
  state.feedback = release(1, 11, 'GREEN RELEASE');
  assert.equal(feedback.sample(state, 0, 'practice', 200).title, 'EARLY');
  assert.equal(feedback.sample(state, 0, 'practice', 1899).visible, true);
  assert.equal(feedback.sample(state, 0, 'practice', 1900).visible, false);
  state.feedback = release(0, 10);
  assert.equal(feedback.sample(state, 0, 'practice', 2000).visible, false);
});

test('reset ignores an already-observed release and an unobserved gather never reuses a stale window', () => {
  const state = createGame({ practice: true });
  state.feedback = release(0, 7);
  const feedback = createPlayFeedback();
  feedback.reset(state, 0);
  assert.equal(feedback.sample(state, 0, 'practice', 10).visible, false);
  state.players[0].charging = true;
  feedback.sample(state, 0, 'practice', 20);
  state.players[0].charging = false;
  state.feedback = release(0, 8);
  assert.ok(feedback.sample(state, 0, 'practice', 30).window);
  state.feedback = release(0, 9);
  assert.equal(feedback.sample(state, 0, 'practice', 50).window, undefined);
  state.players[0].charging = true;
  feedback.sample(state, 0, 'practice', 60);
  state.players[0].charging = false;
  assert.equal(feedback.sample(state, 0, 'practice', 70).visible, false);
});

test('contextual hints use the real remapped keys and follow possession', () => {
  const state = createGame({ teamSize: 2 });
  const keys = { ...bindings, shoot: 'KeyJ', up: 'ArrowUp', stance: 'ControlRight' };
  state.ball.owner = 0;
  const offense = controlHints(state, 0, keys);
  assert.match(offense.movement[0].key, /^UP /);
  assert.equal(offense.action[0].key, 'J');
  assert.match(offense.action[0].label, /RELEASE/);
  state.ball.owner = 1;
  const defense = controlHints(state, 0, keys);
  assert.equal(defense.action[0].key, 'CONTROL R');
  assert.match(defense.action[0].label, /DEFEND/);
  state.ball.owner = 2;
  assert.match(controlHints(state, 0, keys).action[0].label, /SCREEN/);
  assert.equal(keyLabel('ArrowLeft'), 'LEFT');
});
