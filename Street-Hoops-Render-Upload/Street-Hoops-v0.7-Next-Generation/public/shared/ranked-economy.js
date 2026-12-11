import { TEAM_ROSTERS, teamOf } from './game/roster.js';
import { division } from '../competitive.js';

/** @typedef {{ rp: number, peak: number, rewardPeak?: number, wins: number, losses: number, streak: number }} Rating */
/** @typedef {{ date: string, wins: number, claimed: boolean }} Challenge */
/** @typedef {{ rating: Rating, daily?: Partial<Challenge>, weekly?: Partial<Challenge> }} Player */

/**
 * @param {Rating} rating
 * @param {number} expected
 */
function ratingDelta(rating, expected) {
  const k = rating.wins + rating.losses < 5 ? 64 : 40;
  return Math.max(8, Math.round(k * (1 - expected)));
}

/**
 * @param {Partial<Challenge> | undefined} prior
 * @param {string} date
 * @param {boolean} win
 * @param {number} target
 * @returns {{ progress: Challenge, earned: boolean }}
 */
function challenge(prior, date, win, target) {
  const wins = (prior?.date === date ? (prior.wins ?? 0) : 0) + Number(win);
  const claimed = prior?.date === date && prior.claimed === true;
  const earned = wins >= target && !claimed;
  return { progress: { date, wins, claimed: claimed || earned }, earned };
}

/**
 * @param {{
 *   mode: 1 | 2, players: Player[], winner: number, forfeit: boolean,
 *   active: readonly boolean[], leavers: readonly number[], repeated: boolean,
 *   day: string, week: string
 * }} match
 */
export function calculateRankedEconomy(match) {
  const { mode, players, winner, forfeit, active, leavers, repeated, day, week } = match;
  const teamMode = mode === 2;
  const sideRp = TEAM_ROSTERS.map(([captain, teammate]) =>
    teamMode
      ? (players[captain].rating.rp + players[teammate].rating.rp) / 2
      : players[captain].rating.rp,
  );
  const expected = 1 / (1 + 10 ** ((sideRp[1 - winner] - sideRp[winner]) / 400));
  const soloDelta = ratingDelta(players[TEAM_ROSTERS[winner][0]].rating, expected);
  const bothCaptainsActive = TEAM_ROSTERS.every(([captain]) => active[captain]);
  const allActive = active.every(Boolean);
  const eligible = !repeated && !forfeit && allActive;

  return players.map(({ rating: before, daily, weekly }, index) => {
    const win = teamOf(index) === winner;
    const rating = { ...before };
    let coins = 0;
    /** @type {string[]} */
    const bonuses = [];
    // The solo ladder counts inactive losses and active forfeits. Team forfeits penalize only leavers.
    const rated = teamMode ? eligible : !repeated && (!win || bothCaptainsActive);
    if (rated) {
      const delta = teamMode ? ratingDelta(before, expected) : soloDelta;
      rating.rp = Math.max(0, rating.rp + (win ? delta : -delta));
      rating[win ? 'wins' : 'losses']++;
      rating.streak = win ? rating.streak + 1 : 0;
      rating.peak = Math.max(rating.peak, rating.rp);
    } else if (teamMode && forfeit && leavers.includes(index)) {
      rating.rp = Math.max(0, rating.rp - ratingDelta(before, expected));
      rating.losses++;
      rating.streak = 0;
    }

    const rewardPeak = before.rewardPeak ?? 0;
    const getsCoins = teamMode ? eligible : !repeated && !forfeit && bothCaptainsActive;
    if (getsCoins) {
      coins = win ? 100 : 25;
      if (win && [3, 5].includes(rating.streak)) {
        coins += rating.streak === 3 ? 150 : 300;
        bonuses.push('Win streak');
      }
      if (
        win &&
        rating.rp > rewardPeak &&
        division(rating.rp) !== division(rewardPeak) &&
        (teamMode || division(rating.rp) !== division(before.rp))
      ) {
        coins += 500;
        bonuses.push('Promotion');
      }
      if (!teamMode) {
        const dailyClaim = challenge(daily, day, win, 2);
        daily = dailyClaim.progress;
        if (dailyClaim.earned) {
          coins += 200;
          bonuses.push('Daily: 2 wins');
        }
        const weeklyClaim = challenge(weekly, week, win, 10);
        weekly = weeklyClaim.progress;
        if (weeklyClaim.earned) {
          coins += 750;
          bonuses.push('Weekly: 10 wins');
        }
      }
    }
    if (teamMode ? eligible : !repeated) {
      rating.rewardPeak = Math.max(rewardPeak, rating.rp);
      rating.peak = Math.max(rating.peak, rating.rp);
    }
    return {
      rating,
      daily,
      weekly,
      win,
      delta: rating.rp - before.rp,
      coins,
      bonuses,
      eligible,
      xp: eligible ? (win ? 120 : 60) : 0,
    };
  });
}
