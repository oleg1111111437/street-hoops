import { blendPlayerMotion } from '../motion.js';
import { COURT, isDunkAction } from '../shared/game/config.js';

/** @typedef {import('../graphics/scene.js').RenderState} RenderState */
/** @typedef {{frames: RenderState[], player: number, dunk: boolean, points: number, final: boolean, start: number, duration: number}} ReplayClip */
const total = (/** @type {RenderState} */ s) => s.score[0] + s.score[1];

/** Record read-only render snapshots, not inputs, account data or authoritative state. */
/** @param {RenderState} s @returns {RenderState} */
function snapshot(s) {
  return structuredClone({
    score: s.score,
    time: s.time,
    tick: s.tick,
    practice: s.practice,
    phase: s.phase,
    possession: s.possession,
    players: s.players.map((p) => ({
      id: p.id,
      x: p.x,
      z: p.z,
      vx: p.vx,
      vz: p.vz,
      dir: p.dir,
      foot: p.foot,
      action: p.action,
      actionT: p.actionT,
      actionDur: p.actionDur,
      jump: p.jump,
      jumpDur: p.jumpDur,
      jumpHeight: p.jumpHeight,
      charging: p.charging,
      charge: p.charge,
      hand: p.hand,
      moveHand: p.moveHand,
      moveFrom: p.moveFrom,
      gait: p.gait,
      gaitSpeed: p.gaitSpeed,
      brake: p.brake,
      slide: p.slide,
      leanX: p.leanX,
      leanZ: p.leanZ,
      gatherLift: p.gatherLift,
      gatherDunk: p.gatherDunk,
      dribblePhase: p.dribblePhase,
      prev: { stance: p.prev.stance },
    })),
    ball: {
      x: s.ball.x,
      y: s.ball.y,
      z: s.ball.z,
      spin: s.ball.spin,
      owner: s.ball.owner,
      shooter: s.ball.shooter,
    },
    feedback: s.feedback,
    eventSeq: s.eventSeq,
  });
}

/** @param {RenderState} a @param {RenderState} b @param {number} t */
function interpolate(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const nearest = t < 0.5 ? a : b;
  return {
    ...nearest,
    time: a.time + (b.time - a.time) * t,
    players: a.players.map((p, i) => {
      const q = b.players[i];
      if (!q || p.action !== q.action || p.charging !== q.charging) return nearest.players[i];
      return blendPlayerMotion(p, q, t);
    }),
    ball:
      a.ball.owner === b.ball.owner && a.ball.shooter === b.ball.shooter
        ? {
            ...nearest.ball,
            x: a.ball.x + (b.ball.x - a.ball.x) * t,
            y: a.ball.y + (b.ball.y - a.ball.y) * t,
            z: a.ball.z + (b.ball.z - a.ball.z) * t,
          }
        : nearest.ball,
  };
}

export function createInstantReplay() {
  /** @type {RenderState[]} */
  let history = [];
  /** @type {{time:number, player:number, points:number, dunk:boolean}|null} */
  let pending = null;
  /** @type {ReplayClip|null} */
  let clip = null;
  let previousScore = 0;
  let lastTick = -100;

  return {
    get active() {
      return clip !== null;
    },
    reset(/** @type {RenderState} */ s) {
      history = [];
      pending = clip = null;
      previousScore = total(s);
      lastTick = -100;
    },
    skip() {
      pending = clip = null;
    },
    /** @param {RenderState} s @param {number} now @param {boolean} online @param {boolean} enabled */
    record(s, now, online, enabled) {
      const score = total(s);
      // A reconnect, drill reset or replay-disabled mode must never play stale data.
      if (!enabled || s.tick < lastTick || score < previousScore) {
        this.reset(s);
        return;
      }
      if (
        clip &&
        online &&
        s.phase !== 'scored' &&
        s.phase !== 'check' &&
        !(clip.final && s.phase === 'over')
      )
        clip = null;
      if (pending && online && s.phase !== 'scored' && s.phase !== 'check') pending = null;
      const points = score - previousScore;
      if (points > 0) {
        const player = s.ball.shooter;
        if (!clip && s.players[player]) {
          pending = {
            time: s.time,
            points,
            player,
            dunk: s.feedback?.player === player && isDunkAction(s.feedback.shot),
          };
        }
      }
      previousScore = score;
      if (s.tick - lastTick >= 2 || points > 0) {
        history.push(snapshot(s));
        lastTick = s.tick;
        while (history.length > 78 || (history[0] && s.time - history[0].time > 2.5))
          history.shift();
      }
      if (!pending || clip || (s.time - pending.time < 0.28 && s.phase !== 'over')) return;
      const { time } = pending;
      const frames = history.filter((f) => f.time >= time - 1.55);
      if (frames.length >= 2) {
        clip = {
          ...pending,
          frames,
          final: s.phase === 'over',
          start: now,
          duration: online && s.phase !== 'over' ? 1550 : 2800,
        };
      }
      pending = null;
    },
    /** @param {number} now @param {RenderState} live @param {boolean} online */
    sample(now, live, online) {
      if (!clip) return null;
      if (
        online &&
        live.phase !== 'scored' &&
        live.phase !== 'check' &&
        !(clip.final && live.phase === 'over')
      ) {
        clip = null;
        return null;
      }
      const progress = Math.max(0, (now - clip.start) / clip.duration);
      if (progress >= 1) {
        clip = null;
        return null;
      }
      const { frames, player, points, dunk } = clip;
      const span = frames[frames.length - 1].time - frames[0].time;
      // Spend more replay time near the finish, keeping both endpoints exact.
      const clock = dunk ? progress + 0.105 * Math.sin(Math.PI * progress) : progress;
      const time = frames[0].time + span * clock;
      let i = 1;
      while (i < frames.length - 1 && frames[i].time < time) i++;
      const a = frames[i - 1],
        b = frames[i];
      const state = interpolate(
        a,
        b,
        Math.min(1, (time - a.time) / Math.max(0.001, b.time - a.time)),
      );
      const shooter = state.players[player];
      const distance = Math.hypot(shooter.x - COURT.hoopX, shooter.z - COURT.hoopZ);
      return {
        state,
        player,
        points,
        dunk,
        progress,
        camera: {
          replay: true,
          dunk,
          angle: dunk ? -1.23 + 0.62 * clock : -0.95 + 0.52 * progress,
          zoom: dunk ? 4.65 + 0.65 * distance - 0.5 * clock : Math.min(12, 5.4 + distance * 0.8),
          x: shooter.x * 0.65,
          z: (shooter.z + COURT.hoopZ) / 2,
        },
      };
    },
  };
}
