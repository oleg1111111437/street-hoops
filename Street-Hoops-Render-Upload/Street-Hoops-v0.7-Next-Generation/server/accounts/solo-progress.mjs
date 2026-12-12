import { earn, upgradeBuild, ARCHETYPES } from '../../public/progress.js';
import { CHAPTERS } from '../../public/shared/content/chapters.js';
import { day } from './calendar.mjs';

export class SoloProgress {
  /**
   * @param {import('./sql-repository.mjs').SQLAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
  }
  /** @param {string} name @param {any} key */
  upgradePlayer(name, key) {
    return this.store.transaction(async () => {
      let p = await this.profiles.get(name);
      if (!upgradeBuild(p.progress, key))
        throw Error('Upgrade unavailable: insufficient points or attribute limit');
      await this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {any} type */
  async setBuild(name, type) {
    if (!ARCHETYPES.includes(type)) throw Error('Unknown play style');
    return this.store.transaction(async () => {
      let p = await this.profiles.get(name);
      p.progress.type = type;
      await this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {string} name @param {any} index @param {any} choice */
  chooseStory(name, index, choice) {
    return this.store.transaction(async () => {
      let p = await this.profiles.get(name);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= CHAPTERS.length ||
        index > p.progress.chapter ||
        !CHAPTERS[index].choices.some((c) => c[0] === choice)
      )
        throw Error('Chapter unavailable');
      if (p.progress.cleared.includes(index)) throw Error('Completed decisions are final');
      p.progress.choices[index] = choice;
      await this.profiles.save(p);
      return this.profiles.profile(name);
    });
  }
  /** @param {import('./settlements.mjs').SoloResult} result @param {Date} at */
  async apply({ names: [name], kind, index, summary, passed, stats, grade, engaged }, at) {
    let p = await this.profiles.get(name),
      g = p.progress,
      xp = 0,
      coins = 0,
      first = false;
    if (kind === 'story') {
      first = passed && !g.cleared.includes(index) && index === g.chapter;
      if (first) {
        g.cleared.push(index);
        g.chapter = Math.min(CHAPTERS.length, Number(index) + 1);
        xp = 300;
        coins = 150;
      }
    } else {
      if (g.trainingDay !== day(at)) {
        g.trainingDay = day(at);
        g.trainingXP = 0;
      }
      let best = g.drills[index];
      if (
        !best ||
        ['D', 'C', 'B', 'A', 'S'].indexOf(grade) > ['D', 'C', 'B', 'A', 'S'].indexOf(best.grade)
      )
        g.drills[index] = { grade, summary };
      xp = Math.min(
        Math.max(0, 600 - g.trainingXP),
        passed
          ? grade === 'S'
            ? 160
            : 120
          : engaged
            ? grade === 'B'
              ? 60
              : grade === 'C'
                ? 30
                : 0
            : 0,
      );
      g.trainingXP += xp;
    }
    if (kind === 'story' && passed && !first) xp = 0;
    for (let k of Object.keys(g.stats)) g.stats[k] += Math.max(0, Number(stats[k]) || 0);
    earn(g, xp);
    p.hc += coins;
    g.missions.unshift({ kind, index, summary, passed, grade, date: at.toISOString() });
    g.missions = g.missions.slice(0, 60);
    await this.profiles.save(p);
    return {
      kind,
      index,
      summary,
      passed,
      grade,
      xp,
      coins,
      first,
    };
  }
}
