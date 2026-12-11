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
