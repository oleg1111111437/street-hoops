import { MOVES } from '../motion.js';
import { blankInput } from '../simulation.js';

/** @param {number} axis */
export function deadZone(axis) {
  return Math.abs(axis) < 0.17 ? 0 : (Math.sign(axis) * (Math.abs(axis) - 0.17)) / 0.83;
}

/**
 * @param {ReadonlySet<string>} keys
 * @param {Record<string, string>} bindings
 * @param {Gamepad|null|undefined} pad
 * @param {string} scriptedMove
 */
export function normalizeInput(keys, bindings, pad, scriptedMove = '') {
  /** @param {string} action */
  const has = (action) => keys.has(bindings[action]);
  const input = blankInput();
  input.x = Number(has('right')) - Number(has('left'));
  input.z = Number(has('down')) - Number(has('up'));
  input.sprint = has('sprint') || keys.has('ShiftRight');
  input.walk = has('walk') || keys.has('AltRight');
  input.shoot = has('shoot');
  input.stance = has('stance');
  input.steal = has('steal');
  input.block = has('block');
  input.boost = has('boost');
  input.pass = has('pass') ? 'normal' : has('bouncePass') ? 'bounce' : has('lobPass') ? 'lob' : '';
  input.screen = has('screen');
  input.move = scriptedMove || Object.keys(MOVES).find(has) || '';
  if (pad) {
    /** @param {number} index */
    const pressed = (index) => !!pad.buttons[index]?.pressed;
    input.x ||= deadZone(pad.axes[0] || 0);
    input.z ||= deadZone(pad.axes[1] || 0);
    input.sprint ||= pressed(7);
    input.shoot ||= pressed(2);
    input.stance ||= pressed(6);
    input.steal ||= pressed(1);
    input.block ||= pressed(0);
    input.move ||= pressed(5) ? 'cross' : pressed(4) ? 'spin' : pressed(3) ? 'step' : '';
  }
  return input;
}

const actionButtons = /** @type {const} */ (['shoot', 'steal', 'block', 'boost']);
const passActions = /** @type {const} */ ([
  ['pass', 'normal'],
  ['bouncePass', 'bounce'],
  ['lobPass', 'lob'],
]);

/**
 * @typedef {{
 *   press: (code: string, bindings: Record<string, string>) => void,
 *   release: (code: string) => void,
 *   clear: () => void,
 *   sample: (bindings: Record<string, string>, pad?: Gamepad|null, scriptedMove?: string) => ReturnType<typeof blankInput>,
 * }} BufferedInput
 */

/**
 * Preserve one unsampled action without queuing movement or a history of frames.
 * The consumer must sample only when a simulation tick or network send happens.
 * @returns {BufferedInput}
 */
export function createInputBuffer() {
  const held = new Set();
  /** @type {Map<string, (typeof actionButtons)[number][]>} */
  const pressedActions = new Map();
  const buttons = Object.fromEntries(
    actionButtons.map((action) => [action, { pending: false, release: false, reported: false }]),
  );
  let pendingMove = '';
  let pendingPass = '';
  let previousMove = '';
  let previousPass = '';
  let previousPadMove = '';
  return {
    press(code, bindings) {
      if (held.has(code)) return;
      held.add(code);
      const actions = actionButtons.filter((action) => bindings[action] === code);
      pressedActions.set(code, actions);
      for (const action of actions) {
        const button = buttons[action];
        button.pending = true;
        // A release and another press may both arrive between consumer ticks.
        if (button.reported) button.release = true;
      }
      const move = Object.keys(MOVES).find((action) => bindings[action] === code);
      if (move) pendingMove = move;
      const pass = passActions.find(([action]) => bindings[action] === code);
      if (pass) pendingPass = pass[1];
    },
    release(code) {
      if (!held.delete(code)) return;
      for (const action of pressedActions.get(code) || []) {
        const button = buttons[action];
        if (button.reported) button.release = true;
      }
      pressedActions.delete(code);
    },
    clear() {
      held.clear();
      pressedActions.clear();
      pendingMove = pendingPass = previousMove = previousPass = previousPadMove = '';
      for (const button of Object.values(buttons)) {
        button.pending = button.release = button.reported = false;
      }
    },
    sample(bindings, pad, scriptedMove = '') {
      const input = normalizeInput(held, bindings, pad);
      const controller = normalizeInput(new Set(), bindings, pad);
      // Returning from a keyboard move must not restart an older held pad move.
      if (controller.move !== previousPadMove && !pendingMove) pendingMove = controller.move;
      previousPadMove = controller.move;
      for (const action of actionButtons) {
        const button = buttons[action];
        if (controller[action]) {
          // Releasing the keyboard must not release a still-held gamepad button.
          input[action] = true;
          button.pending = button.release = false;
        } else if (button.release) {
          input[action] = false;
          button.release = false;
        } else if (button.pending) {
          input[action] = true;
          button.pending = false;
        }
        button.reported = input[action];
      }
      if (scriptedMove) {
        input.move = scriptedMove;
        pendingMove = '';
      } else if (pendingMove) {
        input.move = previousMove === pendingMove ? '' : pendingMove;
        if (input.move) pendingMove = '';
      } else input.move = '';
      if (pendingPass) {
        input.pass = previousPass === pendingPass ? '' : pendingPass;
        if (input.pass) pendingPass = '';
      } else input.pass = controller.pass;
      previousMove = input.move;
      previousPass = input.pass;
      return input;
    },
  };
}
