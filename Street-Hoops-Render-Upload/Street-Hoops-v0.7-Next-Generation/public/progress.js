import { clamp } from './shared/game/config.js';
export { ARCHETYPES } from './shared/game/config.js';

// Shared progression and scripted story. Only the server grants earned XP.
export const ATTRS = {
  speed: 'Speed',
  acceleration: 'Acceleration',
  agility: 'Agility',
  strength: 'Strength',
  vertical: 'Vertical',
  stamina: 'Stamina',
  handling: 'Ball handling',
  dribble: 'Dribble speed',
  three: 'Three point',
  mid: 'Mid range',
  moving: 'Moving shot',
  layup: 'Layup',
  dunk: 'Dunk',
  contact: 'Contact finish',
  perimeter: 'Perimeter defense',
  interior: 'Interior defense',
  steal: 'Steal',
  block: 'Block',
  rebound: 'Rebound',
  passing: 'Passing',
  balance: 'Balance',
  recovery: 'Recovery',
};
export const BUILD_BUDGET = 440;
export function freshProgress() {
  return {
    xp: 0,
    points: 0,
    attributes: Object.fromEntries(Object.keys(ATTRS).map((k) => [k, 60])),
    type: 'balanced',
    chapter: 0,
    cleared: [],
    choices: {},
    missions: [],
    drills: {},
    stats: {
      shots: 0,
      made: 0,
      threes: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      passes: 0,
      assists: 0,
    },
    trainingDay: '',
    trainingXP: 0,
  };
}
export function spent(p) {
  return Object.values(p.attributes).reduce((a, b) => a + b - 60, 0);
}
export function ovr(p) {
  return clamp(60 + Math.round((39 * spent(p)) / BUILD_BUDGET), 60, 99);
}
export function earn(p, xp) {
  xp = Math.max(0, Math.floor(xp));
  let old = Math.floor(p.xp / 100);
  p.xp += xp;
  p.points += Math.min(BUILD_BUDGET - spent(p) - p.points, (Math.floor(p.xp / 100) - old) * 4);
  p.points = Math.max(0, p.points);
  return xp;
}
export function upgradeBuild(p, key) {
  if (
    !Object.hasOwn(ATTRS, key) ||
    p.points < 1 ||
    spent(p) >= BUILD_BUDGET ||
    p.attributes[key] >= 99
  )
    return false;
  p.attributes[key]++;
  p.points--;
  return true;
}
export function buildModifiers(p, ranked = false) {
  let a = p.attributes;
  let scale = (v) => 1 + (v - 60) * (ranked ? 0.0025 : 0.005);
  let avg = (...keys) => keys.reduce((s, k) => s + a[k], 0) / keys.length;
  return {
    speed: scale(a.speed),
    acceleration: scale(avg('acceleration', 'agility')),
    strength: scale(a.strength),
    vertical: scale(a.vertical),
    stamina: scale(a.stamina),
    handling: scale(avg('handling', 'dribble')),
    three: scale(a.three),
    mid: scale(avg('mid', 'moving')),
    free: scale(a.mid),
    finish: scale(avg('layup', 'dunk', 'contact')),
    defense: scale(avg('perimeter', 'interior')),
    steal: scale(a.steal),
    block: scale(a.block),
    rebound: scale(a.rebound),
    passing: scale(a.passing),
    composure: scale(a.balance),
    iq: scale(a.recovery),
  };
}
export function recommendation(p) {
  let s = p.stats;
  if (s.shots >= 5 && s.made / s.shots < 0.45)
    return ['Leon Mercer', 'three', 'Create separation and work on your release.'];
  if (s.turnovers >= 3 && s.turnovers > s.steals)
    return ['Maya Brooks', 'handles', 'Protect the ball. Work on controlled combinations.'];
  if (s.steals + s.blocks < 2)
    return ['Dario Vega', 'defense', 'Stay between the ball and the rim.'];
  return ['Nina Sato', 'agility', 'Improve your first step and defensive recovery.'];
}
