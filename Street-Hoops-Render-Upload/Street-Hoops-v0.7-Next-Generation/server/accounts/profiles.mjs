import { appearance, division, equippedStyle } from '../../public/competitive.js';
import { freshProgress, ovr } from '../../public/progress.js';
import {
  defaultSettings,
  normalizeSettings,
  validateSettings,
} from '../../public/shared/settings.js';
import { seasonFor } from './calendar.mjs';

function freshTeam() {
  return {
    rp: 0,
    wins: 0,
    losses: 0,
    streak: 0,
    peak: 0,
    rewardPeak: 0,
    history: [],
    seasonHistory: [],
  };
}

/** @param {string} name */
export function newProfile(name) {
  return {
    name,
    season: seasonFor().id,
    progress: freshProgress(),
    team: freshTeam(),
    seasonHistory: [],
    rp: 0,
    hc: 0,
    wins: 0,
    losses: 0,
    streak: 0,
    peak: 0,
    inventory: [],
    equipped: {},
    appearance: appearance(),
    history: [],
    purchases: [],
    daily: {},
    weekly: {},
    settings: defaultSettings(),
  };
}

/** @param {any} p @param {string} season */
function normalizedProfile(p, season) {
  p.progress ??= freshProgress();
  p.team ??= freshTeam();
  if (!p.season) p.season = season;
  if (p.season !== season) {
    p.seasonHistory = [
      {
        season: p.season,
        rp: p.rp,
        peak: p.peak,
        division: division(p.peak),
        wins: p.wins,
        losses: p.losses,
      },
      ...(p.seasonHistory || []),
    ].slice(0, 24);
    if (p.peak >= 1200 && !p.inventory.includes('legend')) p.inventory.push('legend');
    p.team.seasonHistory = [
      {
        season: p.season,
        rp: p.team.rp,
        peak: p.team.peak,
        wins: p.team.wins,
        losses: p.team.losses,
      },
      ...p.team.seasonHistory,
    ].slice(0, 24);
    p.team.rp = Math.floor(p.team.rp * 0.6);
    p.team.wins = p.team.losses = p.team.streak = 0;
    p.team.peak = p.team.rewardPeak = p.team.rp;
    p.rp = Math.floor(p.rp * 0.6);
    p.wins = p.losses = p.streak = 0;
    p.peak = p.rp;
    p.rewardPeak = p.rp;
    p.season = season;
  }
  return p;
}

export class PlayerProfiles {
  #lastRollover = '';

  /** @param {import('./sql-repository.mjs').SQLAccountsRepository} store */
  constructor(store) {
    this.store = store;
  }
  /** @param {string} name @param {string} [season] */
  async get(name, season = seasonFor().id) {
    const p = await this.store.readProfile(name);
    return normalizedProfile(p, season);
  }
  /** @param {{ name: string }} p */
  save(p) {
    return this.store.saveProfile(p);
  }
  /** @param {string} name */
  async profile(name) {
    const season = seasonFor();
    const { profile, version } = await this.store.profileRecord(name);
    const p = normalizedProfile(profile, season.id);
    // The full identity collision guard is internal; do not send it to clients.
    delete p.storeBonus;
    delete p.crazyGamesKey;
    return {
      ...p,
      profileVersion: version,
      settings: p.settings ? normalizeSettings(p.settings) : null,
      division: division(p.rp),
      placement: Math.max(0, 5 - p.wins - p.losses),
      seasonEnds: season.end,
      style: equippedStyle(p),
      ovr: ovr(p.progress),
      team: {
        ...p.team,
        division: division(p.team.rp),
        placement: Math.max(0, 5 - p.team.wins - p.team.losses),
      },
    };
  }
  /** @param {string} name @param {unknown} settings */
  updateSettings(name, settings) {
    const normalized = validateSettings(settings);
    return this.store.transaction(async () => {
      const profile = await this.get(name);
      profile.settings = normalized;
      await this.save(profile);
      return this.profile(name);
    });
  }
  /** @param {string[]} names @param {number} now */
  async matchmakingProfiles(names, now) {
    const season = seasonFor(new Date(now)).id;
    const baseOvr = ovr(freshProgress());
    return new Map(
      (await this.store.matchmakingRows(names)).map((row) => {
        const current = !row.profile_season || row.profile_season === season;
        const soloRp = Number(row.solo_rp);
        const teamRp = Number(row.team_rp);
        const name = String(row.name);
        return [
          name,
          {
            name,
            rp: current ? soloRp : Math.floor(soloRp * 0.6),
            team: { rp: current ? teamRp : Math.floor(teamRp * 0.6) },
            ovr:
              typeof row.attributes === 'string'
                ? ovr({ attributes: JSON.parse(row.attributes) })
                : baseOvr,
          },
        ];
      }),
    );
  }
  async rolloverSeason() {
    const season = seasonFor().id;
    if (season === this.#lastRollover) return;
    // Each player is independent and reads already normalize the season. Keep
    // remote write transactions short; a partial pass can safely resume later.
    for (const name of await this.store.outOfSeason(season))
      await this.store.transaction(async () => {
        await this.save(await this.get(name, season));
      });
    this.#lastRollover = season;
  }
  async leaders(mode = 1) {
    return (await this.store.leaders(seasonFor().id, mode)).map((row) => ({
      ...row,
      division: division(row.rp),
    }));
  }
}
