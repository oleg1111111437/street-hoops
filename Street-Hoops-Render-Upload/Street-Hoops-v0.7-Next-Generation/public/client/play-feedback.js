import { shotWindow } from '../shared/game/offense.js';
import { MAX_SHOT_CHARGE, canDunk, dunkReady, isDunkAction } from '../shared/game/config.js';
import { teamOf } from '../simulation.js';

/** @typedef {ReturnType<import('../simulation.js').createGame>} State */
/** @typedef {NonNullable<State['feedback']>} ShotFeedback */
/** @typedef {number[]|null|undefined} TimingWindow */

/** @param {number} charge */
export function shotPercent(charge) {
  return Math.max(0, Math.min(100, (charge / MAX_SHOT_CHARGE) * 100));
}

/** @param {State} state @param {number} local @param {string} mode @returns {TimingWindow} */
function readWindow(state, local, mode) {
  const player = state.players[local];
  if (Object.hasOwn(player, 'shotWindow')) {
    const window = Reflect.get(player, 'shotWindow');
    if (window === null) return null;
    if (Array.isArray(window) && window.length === 2 && window.every(Number.isFinite)) {
      return [...window];
    }
    return undefined;
  }
  // Current Ranked snapshots omit private modifiers. Never reconstruct their
  // window from guessed player stats; old full snapshots still have clockMax.
  return mode !== 'online' || Object.hasOwn(state, 'clockMax')
    ? shotWindow(state, player)
    : undefined;
}

/**
 * A release card observes the authoritative personal feedback only. Its colour
 * describes timing; the scoreboard remains the confirmation of a made basket.
 */
export function createPlayFeedback() {
  /** @type {ShotFeedback|null} */
  let release = null;
  /** @type {number|null} */
  let seen = null;
  let expires = 0;
  /** @type {TimingWindow} */
  let lastWindow;
  let charging = false;
  return {
    /** @param {State} state @param {number} local */
    reset(state, local) {
      release = null;
      seen = state.feedback?.player === local ? state.feedback.id : null;
      expires = 0;
      lastWindow = undefined;
      charging = false;
    },
    /** @param {State} state @param {number} local @param {string} mode @param {number} now */
    sample(state, local, mode, now) {
      const player = state.players[local];
      const feedback = state.feedback;
      if (feedback?.player === local && feedback.id !== seen) {
        seen = feedback.id;
        release = { ...feedback };
        expires = now + 1800;
        if (!charging) lastWindow = undefined;
      }
      if (player.charging) {
        if (!charging) release = null;
        charging = true;
        lastWindow = readWindow(state, local, mode);
        const inside = lastWindow && player.charge > lastWindow[0] && player.charge < lastWindow[1];
        const late = lastWindow && player.charge >= lastWindow[1];
        const ready = state.ball.owner === local && dunkReady(player, state.ball);
        return {
          visible: true,
          phase: 'charge',
          percent: shotPercent(player.charge),
          window: lastWindow,
          tone: inside ? 'perfect' : late ? 'late' : lastWindow === null ? 'contested' : 'neutral',
          title: inside
            ? ready
              ? 'DUNK READY'
              : 'RELEASE'
            : late
              ? 'LATE'
              : lastWindow === null
                ? 'CONTESTED'
                : 'HOLD',
          hint: lastWindow
            ? inside
              ? ready
                ? 'DUNK READY · RELEASE NOW'
                : 'RELEASE NOW · GREEN TIMING WINDOW'
              : late
                ? 'PAST THE GREEN TIMING WINDOW'
                : 'RELEASE WHEN THE MARKER REACHES GREEN'
            : lastWindow === null
              ? 'CREATE SPACE FOR A GREEN TIMING WINDOW'
              : 'HOLD TO GATHER · RELEASE TO SHOOT',
        };
      }
      charging = false;
      if (release && now < expires) {
        return {
          visible: true,
          phase: 'release',
          percent: shotPercent(release.timing / 100),
          window: lastWindow,
          tone: release.perfect
            ? 'perfect'
            : release.label === 'EARLY'
              ? 'early'
              : release.label === 'LATE'
                ? 'late'
                : 'neutral',
          title: release.label,
          hint: `${isDunkAction(release.shot) ? 'DUNK · ' : ''}YOUR RELEASE · ${release.contest}% CONTEST`,
        };
      }
      return {
        visible: false,
        phase: 'idle',
        percent: 0,
        window: undefined,
        tone: 'neutral',
        title: 'SHOT TIMING',
        hint: '',
      };
    },
  };
}

/** @param {string} code */
export function keyLabel(code) {
  if (code?.startsWith('Arrow')) return code.slice(5).toUpperCase();
  return (code || '—')
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Numpad/, 'NUM ')
    .replace(/Left$/, ' L')
    .replace(/Right$/, ' R')
    .toUpperCase();
}

/** @param {State} state @param {number} local @param {Record<string, string>} bindings */
export function controlHints(state, local, bindings) {
  /** @param {string} action @param {string} label */
  const hint = (action, label) => ({ key: keyLabel(bindings[action]), label });
  const ownBall = state.ball.owner === local;
  const teamBall = state.ball.owner >= 0 && teamOf(state.ball.owner) === teamOf(local) && !ownBall;
  return {
    movement: [
      {
        key: ['up', 'left', 'down', 'right'].map((action) => keyLabel(bindings[action])).join(' '),
        label: 'MOVE',
      },
      hint('sprint', 'SPRINT'),
    ],
    action: ownBall
      ? [
          hint(
            'shoot',
            canDunk(state.players[local])
              ? state.players[local].charging && dunkReady(state.players[local], state.ball)
                ? 'RELEASE · DUNK READY'
                : 'HOLD · DUNK WHEN READY'
              : 'HOLD · RELEASE TO SHOOT',
          ),
          hint('cross', 'CROSS'),
          hint('spin', 'SPIN'),
          hint('fake', 'PUMP FAKE'),
          hint('step', 'STEP BACK'),
        ]
      : teamBall
        ? [hint('screen', 'HOLD TO SCREEN'), hint('sprint', 'GET OPEN')]
        : [hint('stance', 'HOLD TO DEFEND'), hint('steal', 'STEAL'), hint('block', 'BLOCK')],
    team: [
      hint('pass', 'PASS'),
      hint('bouncePass', 'BOUNCE'),
      hint('lobPass', 'LOB'),
      hint('screen', 'SCREEN'),
    ],
  };
}
