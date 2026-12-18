import { CHAPTERS } from '../../shared/content/chapters.js';
import { THEMES, courtThemeId } from '../../graphics/court-themes.js';
import { esc, messageOf } from './ui.js';

/** @param {Record<string, any> | null | undefined} progress */
export function storyProgress(progress) {
  const savedChapter = progress?.chapter;
  const cleared = new Set(
    (Array.isArray(progress?.cleared) ? progress.cleared : []).filter(
      (index) => Number.isInteger(index) && index >= 0 && index < CHAPTERS.length,
    ),
  );
  const chapter = Math.max(
    0,
    Math.min(
      CHAPTERS.length,
      typeof savedChapter === 'number' && Number.isInteger(savedChapter) ? savedChapter : 0,
    ),
  );
  return {
    chapter,
    current: Math.min(chapter, CHAPTERS.length - 1),
    completed: cleared.size,
    finished: cleared.size === CHAPTERS.length,
    /** @param {number} index */
    status(index) {
      return cleared.has(index) ? 'complete' : index <= chapter ? 'open' : 'locked';
    },
  };
}

/** @param {boolean} makeItTakeIt */
export function storyRule(makeItTakeIt) {
  return makeItTakeIt
    ? {
        title: 'SCORER KEEPS THE BALL',
        detail: 'A basket keeps possession with the scoring team. It works for your rival too.',
      }
    : {
        title: 'ALTERNATE AFTER A BASKET',
        detail:
          'After a basket, possession goes to the other team. Earn your next turn on defense.',
      };
}

/**
 * @param {import('../../shared/content/chapters.js').StoryChapter} chapter
 * @param {unknown} choice
 */
export function savedStoryApproach(chapter, choice) {
  if (typeof choice !== 'string' || !chapter.choices.some(([id]) => id === choice)) return null;
  return chapter.approaches[choice] ?? null;
}

/**
 * Older completed chapters can use an unrecognized but present decision. The server
 * permits that replay with alternating possession. A missing decision stays blocked.
 * @param {import('../../shared/content/chapters.js').StoryChapter} chapter
 * @param {unknown} selected
 * @param {boolean} completed
 */
export function storyMatchApproach(chapter, selected, completed) {
  const choice = chapter.choices.find(([id]) => id === selected);
  const approach = savedStoryApproach(chapter, selected);
  if (choice && approach) {
    return {
      id: choice[0],
      title: approach.title,
      playerLine: choice[1],
      response: approach.response,
      makeItTakeIt: choice[2],
      legacy: false,
    };
  }
  if (!completed || !selected) return null;
  return {
    id: null,
    title: 'EARLIER CHAPTER',
    playerLine: null,
    response: null,
    makeItTakeIt: false,
    legacy: true,
  };
}

/**
 * @param {import('../../shared/content/chapters.js').StoryChapter} chapter
 * @param {unknown} choice
 * @param {boolean} passed
 */
export function storyAftermath(chapter, choice, passed) {
  if (!passed) return { text: chapter.loss.line, note: chapter.loss.tip };
  const approach = savedStoryApproach(chapter, choice);
  if (!approach) {
    return {
      text: 'Chapter complete. Your earlier result stays saved.',
      note: choice
        ? 'The approach in your earlier save is not part of the current story.'
        : 'Your earlier save has no recorded approach for this chapter.',
    };
  }
  return {
    text: approach.epilogue,
    note: chapter.after,
  };
}

/**
 * @param {import('../../shared/content/chapters.js').StoryChapter} chapter
 * @param {ReturnType<typeof import('../../simulation.js').createGame>} state
 */
export function storyCourtside(chapter, state) {
  const [ours, theirs] = state.score;
  if (Math.max(ours, theirs) >= state.target - 3) return chapter.courtside.closing;
  if (theirs - ours >= 3) return chapter.courtside.trailing;
  if (ours - theirs >= 3) return chapter.courtside.leading;
  return chapter.courtside.opening;
}

/**
 * A choice writes once, then starts only while its confirmation is still on screen.
 * Closing/navigating cannot cancel a completed server write, but it does cancel launch.
 * @param {{isActive: () => boolean, save: (choice: string) => Promise<boolean>,
 * launch: () => Promise<void>, setBusy: (busy: boolean) => void,
 * showError: (message: string) => void}} actions
 */
export function createStorySubmission(actions) {
  let pending = false;
  /** @param {string} choice */
  return async (choice) => {
    if (pending || !actions.isActive()) return false;
    pending = true;
    actions.setBusy(true);
    try {
      if (!(await actions.save(choice)) || !actions.isActive()) return false;
      await actions.launch();
      return true;
    } catch (error) {
      if (actions.isActive()) actions.showError(messageOf(error));
      return false;
    } finally {
      pending = false;
      if (actions.isActive()) actions.setBusy(false);
    }
  };
}

/**
 * @param {import('../../shared/content/chapters.js').StoryChapter} chapter
 * @param {number} index
 */
export function storyCourtArt(chapter, index) {
  const theme = THEMES[courtThemeId(chapter.map)];
  return `<div class="story-court-art" data-court="${esc(chapter.map)}" style="--story-sky:${esc(theme.sky)};--story-floor:${esc(theme.floor)};--story-paint:${esc(theme.paint)};--story-light:${esc(theme.accent)};--story-wall:${esc(theme.wall)}" aria-hidden="true"><div class="story-art-skyline"><i></i><i></i><i></i><i></i><i></i></div><div class="story-art-floodlight"></div><div class="story-art-floor"><i class="story-art-key"></i><i class="story-art-arc"></i><i class="story-art-circle"></i></div><div class="story-art-hoop"><i></i></div><span class="story-art-number">${String(index + 1).padStart(2, '0')}</span><span class="story-art-location">${esc(chapter.place)}</span></div>`;
}

/** @param {import('../../shared/content/chapters.js').StoryLine} line */
export function storyDialogue(line) {
  const initials = line.speaker
    .split(' ')
    .map((word) => word[0])
    .slice(0, 2)
    .join('');
  return `<figure class="story-dialogue"><figcaption><span class="story-voice-mark" aria-hidden="true">${esc(initials)}</span><span><strong>${esc(line.speaker)}</strong><small>${esc(line.role)}</small></span></figcaption><blockquote>“${esc(line.text)}”</blockquote></figure>`;
}

/** Side challenges use only stats already present in all supported snapshots.
 * @type {{title:string,description:string,goals:[keyof import('../../shared/game/state.js').GameState['players'][number]['stats']|'stops',number,string][]}[]}
 */
export const STORY_CHALLENGES = [
  {
    title: 'EARN THEIR RESPECT',
    description: 'Make three baskets and steal the ball once.',
    goals: [
      ['made', 3, 'Baskets'],
      ['steals', 1, 'Steals'],
    ],
  },
  {
    title: 'BREAK THE SCOUTING REPORT',
    description: 'Make three baskets and block a rival’s attempt.',
    goals: [
      ['blocks', 1, 'Blocks'],
      ['made', 3, 'Baskets'],
    ],
  },
  {
    title: 'TRUST YOUR CREW',
    description: 'Set up a teammate and complete three passes.',
    goals: [
      ['assists', 1, 'Assists'],
      ['passes', 3, 'Passes'],
    ],
  },
  {
    title: 'HANDLE THE PRESSURE',
    description: 'Make four baskets and contest the rival with a block or steal.',
    goals: [
      ['made', 4, 'Baskets'],
      ['stops', 1, 'Stops'],
    ],
  },
  {
    title: 'GIVE THE BLOCK A SHOW',
    description: 'Make five baskets and record a defensive stop.',
    goals: [
      ['made', 5, 'Baskets'],
      ['stops', 1, 'Stops'],
    ],
  },
];

/** @param {number} index @param {import('../../shared/game/state.js').GameState['players'][number]['stats']} stats */
export function storyChallenge(index, stats) {
  const challenge = STORY_CHALLENGES[index];
  if (!challenge) return null;
  const progress = challenge.goals.map(([key, target, label]) => {
    const value = key === 'stops' ? stats.steals + stats.blocks : Number(stats[key]) || 0;
    return { label, target: Number(target), value };
  });
  return { ...challenge, progress, complete: progress.every((item) => item.value >= item.target) };
}
