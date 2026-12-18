import { TEAM_GAME_PLAYERS, teamOf } from '../shared/game/roster.js';
import { airborneFootPitch, poseFor, worldToLocal } from '../motion.js';
import { COURT, clamp } from '../shared/game/config.js';
import { buildCourt, buildNeighborhood } from './court.js';
import { DEFAULT_THEME, courtThemeId } from './court-themes.js';
import { PALETTES } from './characters.js';
import { C, mat, segMat } from './geometry.js';
import { addBall, addEnvironment, addMarkers, addNet } from './effects.js';
import { addPlayer } from './player-model.js';

/** @typedef {import('../shared/game/state.js').GameState} GameState */
/** @typedef {Pick<GameState['ball'], 'x'|'y'|'z'|'spin'|'owner'|'shooter'>} RenderBall */
/**
 * The read-only simulation projection accepted by both local and online graphics.
 * Positions use metres, time uses simulation seconds, angles use radians.
 * @typedef {Readonly<Pick<GameState, 'score'|'time'|'tick'|'practice'|'phase'|'possession'>> &
 * {readonly players: readonly import('../motion.js').MotionPlayer[], readonly ball: Readonly<RenderBall>,
 *  readonly events?: readonly GameState['events'][number][], readonly eventSeq?: number,
 *  readonly feedback?: Readonly<GameState['feedback']>}} RenderState
 */
/** @typedef {import('./quality.js').SceneDetail} SceneDetail */
/** @typedef {import('./geometry.js').Primitive|import('./geometry.js').SceneShadow} SceneObject */
/** @typedef {{type: 'ShotScored', id: number, time: number}} VisualEvent */
/** @typedef {{x: number, z: number, active: boolean, done: boolean}} SceneMarker */
/** @typedef {{ball?: string, seam?: string}} BallStyle */
/** @typedef {ReturnType<typeof characterPalette>} CharacterPalette */
/** @typedef {{id: number, x: number, z: number, dir: number, motion: import('../motion.js').MotionPlayer, hasBall: boolean, releaseCharge?: number, footYaw: number[], footPitch: number[], headAim: number[], pose: ReturnType<typeof poseFor>, palette: CharacterPalette, indicator: {thickness: number, color: string}|null}} ScenePlayer */
/** @typedef {ReturnType<SceneBuilder['build']>} SceneFrame */

/**
 * A bounded visual gaze, never a player-facing or aim command. Look towards
 * the basket while handling and towards the ball while defending/off-ball.
 * @param {import('../motion.js').MotionPlayer} player @param {RenderBall} ball @param {number} headHeight
 */
function headAim(player, ball, headHeight) {
  const target =
    ball.owner === player.id ? [COURT.hoopX, COURT.rimY, COURT.hoopZ] : [ball.x, ball.y, ball.z];
  const [x, z] = worldToLocal(player, target[0], target[2]);
  // Project rear targets to the side: crossing behind the athlete does not
  // make the head teleport from one side to the other at +/- pi.
  const yaw = clamp(Math.atan2(x, Math.max(0.45, z)), -0.62, 0.62);
  const pitch = clamp(
    -Math.atan2(target[1] - headHeight, Math.max(1.0, Math.hypot(x, z))),
    -0.24,
    0.24,
  );
  return [yaw, pitch];
}

// Legacy snapshots carry the score but no event stream.
const scoreTotal = (/** @type {RenderState} */ state) => state.score[0] + state.score[1];

/** @param {number} id @param {Record<string, unknown>|undefined} style */
function characterPalette(id, style) {
  return /** @type {typeof PALETTES[number] & {face?: string, hairStyle?: string, headband?: string, beard?: boolean, sleeve?: string}} */ ({
    ...PALETTES[teamOf(id)],
    ...style,
  });
}

/** @param {SceneObject[]} objects */
function sceneGeometry(objects) {
  /** @param {string} kind @param {Float32Array} m @param {number[]} col */
  const draw = (kind, m, col, glow = 0, alpha = 1, pattern = 0) => {
    objects.push({ kind, m, col, glow, alpha, pattern });
  };
  return {
    draw,
    /** @param {string} kind @param {number[]} p @param {number[]} s @param {string} c */
    obj(kind, p, s, c, yaw = 0, glow = 0, alpha = 1) {
      draw(kind, mat(p, s, yaw), C(c), glow, alpha);
    },
    /** @param {number[]} a @param {number[]} b @param {number} radius @param {string} c */
    segment(a, b, radius, c, width = radius) {
      draw('cylinder', segMat(a, b, radius, width), C(c));
    },
    /** @param {number} x @param {number} z @param {number} radius */
    shadow(x, z, radius) {
      objects.push({ kind: 'shadow', x, z, radius });
    },
  };
}

/** @typedef {ReturnType<typeof sceneGeometry>} SceneGeometry */

export class SceneBuilder {
  court = buildCourt(DEFAULT_THEME);
  score = 0;
  eventSeq = 0;
  /** @type {VisualEvent[]} */
  events = [];
  impulseTime = -10;

  /** @param {string} id */
  setCourt(id) {
    const key = courtThemeId(id);
    if (this.court.id !== key || this.court.neighborhood) this.court = buildCourt(key);
  }

  /** @param {Parameters<typeof buildNeighborhood>[0]} locations */
  setNeighborhood(locations) {
    this.court = buildNeighborhood(locations);
  }

  /** @param {RenderState} state */
  resetEvents(state) {
    this.score = scoreTotal(state);
    this.eventSeq = state.eventSeq ?? 0;
    this.events = [];
    this.impulseTime = -10;
  }

  /** @param {RenderState} state */
  observeEvents(state) {
    const { time } = state;
    const score = scoreTotal(state);
    if (state.events) {
      for (const event of state.events) {
        if (event.type !== 'ShotScored' || event.seq <= this.eventSeq) continue;
        this.events.push({ type: event.type, id: event.seq, time });
        this.impulseTime = time;
      }
      this.eventSeq = Math.max(this.eventSeq, state.eventSeq ?? 0);
    } else if (score > this.score) {
      this.events.push({ type: 'ShotScored', id: score, time });
      this.impulseTime = time;
    }
    this.score = Math.max(this.score, score);
  }

  /**
   * @param {RenderState} state
   * @param {number} local
   * @param {readonly Record<string, unknown>[]} styles
   * @param {SceneDetail} detail
   * @param {readonly SceneMarker[]} markers
   */
  build(state, local, styles, detail, markers) {
    /** @type {SceneObject[]} */
    const objects = [];
    this.observeEvents(state);
    const events = this.events;
    this.events = [];
    const geometry = sceneGeometry(objects);
    const court = this.court;
    const { ball, time } = state;
    const focus = state.players[local] || state.players[0];
    const team = state.players.length === TEAM_GAME_PLAYERS;
    const localTeam = teamOf(local);
    addEnvironment(geometry, state, court, detail);
    addMarkers(geometry, markers);
    if (!court.neighborhood) addNet(geometry, state, detail, this.impulseTime);
    /** @type {ScenePlayer[]} */
    const players = [];
    for (const player of state.players) {
      if (state.practice && player.id !== 0) continue;
      const isLocal = player.id === local;
      const indicator =
        isLocal || team
          ? {
              thickness: isLocal ? 0.024 : 0.012,
              color: isLocal ? '#f4f4ce' : teamOf(player.id) === localTeam ? '#4af5d0' : '#f18a64',
            }
          : null;
      const pose = poseFor(player, ball);
      const { id, x, z, dir } = player;
      const feedback = state.feedback;
      const model = {
        id,
        x,
        z,
        dir,
        motion: player,
        hasBall: ball.owner === id,
        // Existing shot feedback retains the charge after the simulation clears
        // it. Older snapshots safely omit this optional visual hint.
        releaseCharge:
          feedback?.player === id &&
          feedback.shot === player.action &&
          player.actionT > 0 &&
          Number.isFinite(feedback.timing)
            ? Math.max(0, feedback.timing / 100)
            : undefined,
        pose,
        footYaw: [0, 1].map((index) =>
          pose.jump > 0.01 ? dir : (player.foot?.[index]?.yaw ?? dir),
        ),
        footPitch: [0, 1].map((index) => (pose.jump > 0.01 ? 0 : airborneFootPitch(player, index))),
        headAim: court.neighborhood
          ? [0, 0]
          : headAim(player, ball, pose.points.head[1] + pose.jump),
        palette: characterPalette(id, styles[id]),
        indicator,
      };
      players.push(model);
      addPlayer(geometry, model, detail);
    }

    const ballStyle =
      styles[ball.owner >= 0 ? ball.owner : ball.shooter >= 0 ? ball.shooter : local] || {};
    if (!court.neighborhood) addBall(geometry, ball, time, ballStyle, detail);
    return {
      time,
      court,
      objects,
      players,
      ball: court.neighborhood
        ? null
        : {
            x: ball.x,
            y: ball.y,
            z: ball.z,
            owner: ball.owner,
            shooter: ball.shooter,
            spin: ball.spin,
          },
      events,
      team,
      focus: { x: focus.x, z: focus.z },
    };
  }
}
