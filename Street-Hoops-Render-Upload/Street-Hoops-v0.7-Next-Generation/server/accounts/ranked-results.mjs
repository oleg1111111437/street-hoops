import { TEAM_ROSTERS, teamOf } from '../../public/shared/game/roster.js';
import { division } from '../../public/competitive.js';
import { earn } from '../../public/progress.js';
import { calculateRankedEconomy } from '../../public/shared/ranked-economy.js';
import { day, week } from './calendar.mjs';

export class RankedResults {
  /**
   * @param {import('./sql-repository.mjs').SQLAccountsRepository} store
   * @param {import('./profiles.mjs').PlayerProfiles} profiles
   */
  constructor(store, profiles) {
    this.store = store;
    this.profiles = profiles;
  }
  /** @param {string} a @param {string} b */
  pairCount(a, b) {
    return this.store.pairCount(1, a, b, day());
  }
  /** @param {string} a @param {string} b */
  teamPairCount(a, b) {
    return this.store.pairCount(2, a, b, day());
  }

  /** @param {1|2} mode @param {string[]} names @param {number} now */
  blockedPairs(mode, names, now) {
    return this.store.blockedPairs(mode, names, day(new Date(now)));
  }

  /** @param {import('./settlements.mjs').RankedResult} result @param {Date} at */
  async apply({ id, teamSize, names, winner, score, forfeit, active, leavers }, at) {
    const teamMode = teamSize === 2;
    const date = day(at);
    const players = [];
    for (const name of names) players.push(await this.profiles.get(name));
    let repeated = false;
    if (!teamMode) {
      repeated = (await this.store.pairCount(1, names[0], names[1], date)) >= 3;
    } else if (!forfeit && active.every(Boolean)) {
      for (const a of TEAM_ROSTERS[0]) {
        for (const b of TEAM_ROSTERS[1]) {
          if ((await this.store.pairCount(2, names[a], names[b], date)) >= 3) repeated = true;
          if (repeated) break;
        }
        if (repeated) break;
      }
    }
    const changes = calculateRankedEconomy({
      mode: teamMode ? 2 : 1,
      players: players.map((player) =>
        teamMode
          ? { rating: player.team }
          : { rating: player, daily: player.daily, weekly: player.weekly },
      ),
      winner,
      forfeit,
      active,
      leavers,
      repeated,
      day: date,
      week: week(at),
    });
    const entries = [];
    for (const [index, player] of players.entries()) {
      const { rating, daily, weekly, win, delta, coins, bonuses, eligible, xp } = changes[index];
      const ladder = teamMode
        ? Object.assign(player.team, rating)
        : Object.assign(player, rating, { daily, weekly });
      player.hc += coins;
      if (xp) earn(player.progress, xp);
      const entry = {
        id,
        date: at.toISOString(),
        mode: teamSize,
        opponent: teamMode
          ? names.filter((_, n) => teamOf(n) !== teamOf(index)).join(' & ')
          : names[1 - index],
        score: score.join('–'),
        win,
        forfeit,
        delta,
        coins,
        division: division(ladder.rp),
        bonuses,
        eligible,
      };
      ladder.history.unshift(entry);
      ladder.history = ladder.history.slice(0, 100);
      await this.profiles.save(player);
      entries.push(entry);
    }
    if (!teamMode) {
      await this.store.insertSoloRankedPair(id, names, date);
    } else if (changes[0].eligible) {
      for (const a of TEAM_ROSTERS[0])
        for (const b of TEAM_ROSTERS[1])
          await this.store.insertTeamPair(id, names[a], names[b], date);
    }
    return entries;
  }
}
