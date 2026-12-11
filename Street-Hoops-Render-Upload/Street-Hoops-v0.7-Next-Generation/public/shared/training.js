import { COURT, FINISH_DISTANCE } from './game/config.js';

export const DRILLS = /** @type {const} */ ({
  three: {
    name: 'Three-point clinic',
    desc: 'Make 3 of 5 shots beyond the arc.',
    kind: 'shots',
    zone: 'three',
    attempts: 5,
    goal: 3,
    spot: /** @type {number[]} */ ([0, 1.3]),
  },
  mid: {
    name: 'Mid-range clinic',
    desc: 'Make 3 of 5 mid-range shots.',
    kind: 'shots',
    zone: 'mid',
    attempts: 5,
    goal: 3,
    spot: /** @type {number[]} */ ([0, -1.7]),
  },
  free: {
    name: 'Free-throw station',
    desc: 'Make 4 of 5 stationary free throws.',
    kind: 'shots',
    zone: 'free',
    attempts: 5,
    goal: 4,
    spot: /** @type {number[]} */ ([0, COURT.freeThrowZ]),
  },
  finish: {
    name: 'Finishing clinic',
    desc: `Make 4 of 5 shots inside ${FINISH_DISTANCE} m.`,
    kind: 'shots',
    zone: 'finish',
    attempts: 5,
    goal: 4,
    spot: /** @type {number[]} */ ([1, -4.5]),
  },
  handles: {
    name: 'Handle gauntlet',
    desc: 'Execute 6 different dribble moves and reach a 3-move combo in 45 seconds.',
    kind: 'moves',
    seconds: 45,
    goal: 6,
  },
  agility: {
    name: 'Agility course',
    desc: 'Touch six marked cones in order within 30 seconds.',
    kind: 'cones',
    seconds: 30,
    goal: 6,
  },
  defense: {
    name: 'Defensive challenge',
    desc: 'Win a 1v1 and record a steal or block.',
    kind: 'match',
  },
  passing: {
    name: 'Team passing clinic',
    desc: 'With an AI teammate, make 4 passes and record one assist in 90 seconds. B pass, N bounce, M lob.',
    kind: 'team',
    goal: 4,
    seconds: 90,
  },
});
export const CONES = [
  [-4, 3],
  [4, 2],
  [-3, -1],
  [3, -3],
  [0, -5],
  [0, 2],
];
// Drills consume real simulation events and positions, not menu clicks.
/** @typedef {Exclude<keyof typeof DRILLS, 'defense'>} DrillId */
/** @param {keyof typeof DRILLS} id */
export function startDrill(id) {
  let d = DRILLS[id];
  if (!d || d.kind === 'match') throw Error('Invalid drill');
  return {
    id: /** @type {DrillId} */ (id),
    start: 0,
    attempts: 0,
    made: 0,
    pending: /** @type {{ valid: boolean, settled: boolean } | null} */ (null),
    lastShot: 0,
    lastMade: 0,
    lastAction: '',
    moves: /** @type {string[]} */ ([]),
    combo: 0,
    cone: 0,
    done: false,
    passed: false,
    summary: '',
  };
}
/**
 * @param {ReturnType<typeof startDrill>} r
 * @param {Pick<ReturnType<typeof import('../simulation.js').createGame>, 'players'|'ball'|'phase'|'time'> & { feedback: { zone?: string } | null }} s
 */
export function tickDrill(r, s) {
  if (r.done) return r;
  let d = DRILLS[r.id],
    p = s.players[0],
    stats = p.stats,
    finish = (/** @type {boolean} */ pass, /** @type {string} */ summary) => {
      r.done = true;
      r.passed = pass;
      r.summary = summary;
    };
  if (d.kind === 'shots') {
    if (stats.shots > r.lastShot) {
      r.lastShot = stats.shots;
      r.attempts++;
      r.pending = { valid: s.feedback?.zone === d.zone, settled: false };
    }
    if (stats.made > r.lastMade) {
      r.lastMade = stats.made;
      if (r.pending?.valid && !r.pending.settled) r.made++;
      if (r.pending) r.pending.settled = true;
    }
    if (
      r.attempts >= d.attempts &&
      (s.ball.owner === 0 || s.phase === 'scored' || s.phase === 'check' || s.ball.age > 4) &&
      !p.charging
    )
      finish(r.made >= d.goal, `${r.made}/${r.attempts} valid makes`);
    else if (s.time >= 120) finish(false, `${r.made}/${r.attempts} valid makes · time expired`);
  } else if (d.kind === 'moves') {
    const player =
      /** @type {typeof p & { lastSkill: string, skillT: number, comboT: number, combo: number }} */ (
        p
      );
    if (player.action !== r.lastAction) {
      if (
        player.lastSkill === player.action &&
        player.skillT > 0 &&
        !r.moves.includes(player.action)
      )
        r.moves.push(player.action);
      r.lastAction = player.action;
    }
    r.combo = Math.max(r.combo, player.comboT > 0 ? player.combo : 0);
    if (r.moves.length >= d.goal && r.combo >= 3)
      finish(true, `${r.moves.length} moves · combo ${r.combo}`);
    else if (s.time >= d.seconds) finish(false, `${r.moves.length} moves · combo ${r.combo}`);
  } else if (d.kind === 'team') {
    if (stats.passes >= d.goal && stats.assists >= 1)
      finish(true, `${stats.passes} passes · ${stats.assists} assists`);
    else if (s.time >= d.seconds)
      finish(false, `${stats.passes} passes · ${stats.assists} assists`);
  } else {
    let c = CONES[r.cone];
    if (c && Math.hypot(p.x - c[0], p.z - c[1]) < 0.65) r.cone++;
    if (r.cone >= d.goal) finish(true, `${r.cone}/${d.goal} checkpoints · ${s.time.toFixed(1)}s`);
    else if (s.time >= d.seconds) finish(false, `${r.cone}/${d.goal} checkpoints`);
  }
  return r;
}
