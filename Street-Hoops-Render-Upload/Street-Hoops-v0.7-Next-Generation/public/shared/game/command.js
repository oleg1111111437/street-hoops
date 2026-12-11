import { MOVES } from '../../motion.js';
import { clamp } from './config.js';

/** @typedef {ReturnType<typeof blankInput>} PlayerCommand */
export function blankInput() {
  return {
    x: 0,
    z: 0,
    sprint: false,
    walk: false,
    shoot: false,
    stance: false,
    move: '',
    steal: false,
    block: false,
    boost: false,
    pass: '',
    screen: false,
  };
}
/** @param {Record<string, unknown> | PlayerCommand} [i] @returns {PlayerCommand} */
export function cleanInput(i = {}) {
  return {
    x: clamp(Number(i.x) || 0, -1, 1),
    z: clamp(Number(i.z) || 0, -1, 1),
    sprint: !!i.sprint,
    walk: !!i.walk,
    shoot: !!i.shoot,
    stance: !!i.stance,
    move: typeof i.move === 'string' && Object.hasOwn(MOVES, i.move) ? i.move : '',
    steal: !!i.steal,
    block: !!i.block,
    boost: !!i.boost,
    pass: ['normal', 'bounce', 'lob'].some((kind) => kind === i.pass) ? String(i.pass) : '',
    screen: !!i.screen,
  };
}
