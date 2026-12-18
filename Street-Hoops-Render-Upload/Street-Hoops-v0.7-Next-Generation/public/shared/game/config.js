export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const COURT = {
  x: 7.2,
  minZ: -7.7,
  maxZ: 7.7,
  hoopX: 0,
  hoopZ: -5.75,
  rimY: 3.05,
  rimR: 0.23,
  ballR: 0.12,
  threePointRadius: 6.15,
  freeThrowZ: -0.65,
  backboardZ: -6.17,
  playerMargin: 0.35,
};

export const GRAVITY = 9.81;
export const MAX_TEAM_SIZE = 2;
export const DEFAULT_TARGET = 11;
export const MATCH_TARGETS = Object.freeze([DEFAULT_TARGET, 21]);
export const DEFAULT_SHOT_CLOCK = 24;
export const MAX_SHOT_CHARGE = 1.3;
export const IDEAL_RELEASE = 0.72;
export const RELEASE_WINDOW = 0.075;
export const FINISH_DISTANCE = 2.1;
export const DUNK_DISTANCE = 1.45;
// Finishing geometry, not an automatic scoring bonus.
export const DUNK_GATHER_DISTANCE = 0.48;
export const DUNK_RELEASE_CLEARANCE = 0.15;
const dunkActions = new Set([
  'dunk',
  'twoDunk',
  'reverseDunk',
  'contactDunk',
  'windmill',
  'tomahawk',
]);
/** @param {string} action */
export const isDunkAction = (action) => dunkActions.has(action);

/** @param {{x:number,z:number,stamina:number}} p */
export function canDunk(p) {
  return p.stamina > 35 && Math.hypot(p.x - COURT.hoopX, p.z - COURT.hoopZ) < DUNK_DISTANCE;
}

/** @param {{x:number,z:number,stamina:number}} p @param {{x:number,y:number,z:number}} ball */
export function dunkReady(p, ball) {
  return (
    canDunk(p) &&
    ball.y >= COURT.rimY + DUNK_RELEASE_CLEARANCE &&
    Math.hypot(ball.x - COURT.hoopX, ball.z - COURT.hoopZ) < 0.3
  );
}

/** @param {number} value @param {number} min @param {number} max */
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** @param {{x: number, z: number}} a @param {{x: number, z: number}} b */
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const TYPES = {
  balanced: { name: 'All-around', speed: 1, shoot: 1, finish: 1, defense: 1 },
  shooter: { name: 'Sharpshooter', speed: 0.95, shoot: 1.16, finish: 0.86, defense: 0.93 },
  slasher: { name: 'Slasher', speed: 1.1, shoot: 0.88, finish: 1.17, defense: 1 },
  defender: { name: 'Lockdown', speed: 1.01, shoot: 0.9, finish: 0.94, defense: 1.2 },
  playmaker: { name: 'Playmaker', speed: 1.13, shoot: 0.98, finish: 1.01, defense: 0.93 },
  post: { name: 'Post Scorer', speed: 0.87, shoot: 0.95, finish: 1.23, defense: 1.06 },
};

/** @typedef {keyof typeof TYPES} Archetype */
export const ARCHETYPES = /** @type {Archetype[]} */ (Object.keys(TYPES));
