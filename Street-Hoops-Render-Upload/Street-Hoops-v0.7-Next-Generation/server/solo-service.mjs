import { randomBytes } from 'node:crypto';
import { DEFAULT_TARGET } from '../public/shared/game/config.js';
import { CHAPTERS, buildModifiers } from '../public/progress.js';
import { DRILLS, startDrill } from '../public/shared/training.js';
import { createGame } from '../public/simulation.js';

/**
 * @param {ReturnType<import('../accounts.mjs').Accounts['profile']>} profile
 * @param {unknown} kind
 * @param {any} index
 */
export function planSolo(profile, kind, index) {
  const story = kind === 'story';
  const ch = CHAPTERS[index];
  const d = DRILLS[/** @type {keyof typeof DRILLS} */ (index)];
  if (
    story &&
    (!Number.isInteger(index) ||
      !ch ||
      index > profile.progress.chapter ||
      !profile.progress.choices[index])
  ) {
    return { error: 'Select an unlocked chapter and a story choice.' };
  }
  if (!story && (kind !== 'training' || !Object.hasOwn(DRILLS, index))) {
    return { error: 'Unknown training session' };
  }

  return {
    create() {
      const practice = !story && !['match', 'team'].includes(d.kind);
      const teamSize = story ? ch.teamSize : d.kind === 'team' ? 2 : 1;
      const map = story ? ch.map : 'arena';
      const difficulty = story ? ch.difficulty : 'normal';
      const game = createGame({
        teamSize,
        target: DEFAULT_TARGET,
        types: [profile.progress.type, story ? ch.type : 'balanced', 'playmaker', 'defender'],
        modifiers: [buildModifiers(profile.progress, false)],
        practice,
        practiceSpot: practice && 'spot' in d ? d.spot : undefined,
        makeItTakeIt: profile.progress.choices[index] === 'challenge',
        seed: randomBytes(4).readUInt32BE(0),
      });
      if (story) {
        game.phase = 'intro';
        game.pause = 3;
        game.event = 'CHAPTER ' + (index + 1) + ' · ' + ch.name.toUpperCase();
        game.eventT = 3.1;
      }
      return {
        game,
        teamSize,
        map,
        difficulty,
        solo: { kind: /** @type {'story'|'training'} */ (kind), index },
        drill: !story && d.kind !== 'match' ? startDrill(index) : undefined,
        styles: [
          profile.style,
          { jersey: '#e18f47', trim: '#fcddaf' },
          { jersey: profile.style.jersey, trim: profile.style.trim },
          { jersey: '#e18f47', trim: '#fcddaf' },
        ],
      };
    },
  };
}
