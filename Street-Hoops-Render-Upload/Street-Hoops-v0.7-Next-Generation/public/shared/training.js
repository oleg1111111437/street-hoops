import { DRILLS } from './content/drills.js';
export { DRILLS };

// Drills consume real simulation events and positions, not menu clicks.
/** @typedef {{[Id in keyof typeof DRILLS]: typeof DRILLS[Id]['kind'] extends 'match' ? never : Id}[keyof typeof DRILLS]} DrillId */
/** @param {keyof typeof DRILLS} id */
export function startDrill(id) {
  if (!Object.hasOwn(DRILLS, id) || DRILLS[id].kind === 'match') throw Error('Invalid drill');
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
/** @typedef {ReturnType<typeof startDrill>} DrillRun */
/** @typedef {typeof DRILLS[keyof typeof DRILLS]} Drill */
/** @typedef {Pick<ReturnType<typeof import('../simulation.js').createGame>, 'players'|'ball'|'phase'|'time'> & { feedback: { zone?: string } | null }} DrillState */
/** @typedef {(pass: boolean, summary: string) => void} FinishDrill */

export const DRILL_STRATEGIES = {
  shots: {
    teamSize: 1,
    practice: true,
    /**
     * @param {Extract<Drill, {kind: 'shots'}>} d
     * @param {DrillRun} r
     * @param {DrillState} s
     * @param {FinishDrill} finish
     */
    tick(d, r, s, finish) {
      const p = s.players[0],
        stats = p.stats;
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
      else if (s.time >= d.seconds)
        finish(false, `${r.made}/${r.attempts} valid makes · time expired`);
    },
  },
  moves: {
    teamSize: 1,
    practice: true,
    /**
     * @param {Extract<Drill, {kind: 'moves'}>} d
     * @param {DrillRun} r
     * @param {DrillState} s
     * @param {FinishDrill} finish
     */
    tick(d, r, s, finish) {
      const p = s.players[0];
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
      if (r.moves.length >= d.goal && r.combo >= d.combo)
        finish(true, `${r.moves.length} moves · combo ${r.combo}`);
      else if (s.time >= d.seconds) finish(false, `${r.moves.length} moves · combo ${r.combo}`);
    },
  },
  team: {
    teamSize: 2,
    practice: false,
    /**
     * @param {Extract<Drill, {kind: 'team'}>} d
     * @param {DrillRun} r
     * @param {DrillState} s
     * @param {FinishDrill} finish
     */
    tick(d, r, s, finish) {
      const stats = s.players[0].stats;
      if (stats.passes >= d.goal && stats.assists >= d.assists)
        finish(true, `${stats.passes} passes · ${stats.assists} assists`);
      else if (s.time >= d.seconds)
        finish(false, `${stats.passes} passes · ${stats.assists} assists`);
    },
  },
  cones: {
    teamSize: 1,
    practice: true,
    /**
     * @param {Extract<Drill, {kind: 'cones'}>} d
     * @param {DrillRun} r
     * @param {DrillState} s
     * @param {FinishDrill} finish
     */
    tick(d, r, s, finish) {
      const p = s.players[0];
      let c = d.cones[r.cone];
      if (c && Math.hypot(p.x - c[0], p.z - c[1]) < 0.65) r.cone++;
      if (r.cone >= d.cones.length)
        finish(true, `${r.cone}/${d.cones.length} checkpoints · ${s.time.toFixed(1)}s`);
      else if (s.time >= d.seconds) finish(false, `${r.cone}/${d.cones.length} checkpoints`);
    },
  },
  match: { teamSize: 1, practice: false },
};

/** @param {DrillRun} r @param {DrillState} state */
export function tickDrill(r, state) {
  if (r.done) return r;
  const drill = DRILLS[r.id];
  // The key and descriptor share the same discriminant.
  const tick =
    /** @type {(d: typeof drill, r: DrillRun, s: DrillState, finish: FinishDrill) => void} */ (
      DRILL_STRATEGIES[drill.kind].tick
    );
  tick(drill, r, state, (passed, summary) => {
    r.done = true;
    r.passed = passed;
    r.summary = summary;
  });
  return r;
}

/** @param {keyof typeof DRILLS} id @param {number} [current] */
export function drillMarkers(id, current = 0) {
  const drill = DRILLS[id];
  return drill?.kind === 'cones'
    ? drill.cones.map(([x, z], i) => ({ x, z, active: i === current, done: i < current }))
    : [];
}
