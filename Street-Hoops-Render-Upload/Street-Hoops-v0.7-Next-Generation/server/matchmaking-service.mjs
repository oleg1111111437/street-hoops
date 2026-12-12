import { TEAM_COUNT } from '../public/shared/game/roster.js';
/** @typedef {ReturnType<typeof import('./account-services.mjs').createAccountServices>['economy']} Economy */
/** @typedef {{ name: string, rp: number, team: { rp: number }, ovr: number }} MatchProfile */
/**
 * @template {{ size: number, phase: string, partner: string, joinedAt: number, peer: { account: string, closed: boolean, available: () => boolean } }} Entry
 * @param {Iterable<Entry>} queue
 * @param {Pick<Economy,'matchmakingProfiles'|'blockedPairs'>} economy
 * @param {number} now
 * @param {(entry: Entry, found: number, needed: number) => void} reportSearch
 * @param {(entries: Entry[], size: number) => void | Promise<void>} startRanked
 */
export async function matchQueuedPlayers(queue, economy, now, reportSearch, startRanked) {
  const entries = [...queue];
  /** @param {Entry} entry */
  const available = (entry) =>
    entry.phase === 'queued' && !entry.peer.closed && entry.peer.available();
  for (const size of /** @type {const} */ ([1, 2])) {
    const waiting = entries.filter((entry) => entry.size === size && available(entry));
    if (!waiting.length) continue;
    if (waiting.length === 1) {
      reportSearch(waiting[0], 1, size * TEAM_COUNT);
      continue;
    }
    const byName = new Map(waiting.map((entry) => [entry.peer.account, entry]));
    const [data, pairs] = await Promise.all([
      economy.matchmakingProfiles([...byName.keys()], now),
      economy.blockedPairs(size, [...byName.keys()], now),
    ]);
    /** @type {Map<string, Set<string>>} */
    const blocked = new Map();
    for (const [first, second] of pairs) {
      if (!blocked.has(first)) blocked.set(first, new Set());
      blocked.get(first)?.add(second);
    }
    /** @param {MatchProfile} p */
    const rating = (p) => (size === 2 ? p.team.rp : p.rp);
    /** @param {Entry} entry @returns {MatchProfile} */
    function profileFor(entry) {
      const profile = data.get(entry.peer.account);
      if (!profile) throw Error('Missing profile for queued player');
      return profile;
    }
    /** @param {Entry} r */
    const limit = (r) => Math.min(600, 150 + (now - r.joinedAt) / 200);
    /** @param {Entry} r */
    const ovrLimit = (r) => Math.min(39, 10 + (now - r.joinedAt) / 2500);
    /** @param {Entry} x @param {Entry} y */
    const compatible = (x, y) => {
      let p = profileFor(x),
        q = profileFor(y);
      return (
        p.name !== q.name &&
        Math.abs(rating(p) - rating(q)) <= Math.min(limit(x), limit(y)) &&
        Math.abs(p.ovr - q.ovr) <= Math.min(ovrLimit(x), ovrLimit(y)) &&
        !blocked.get(p.name)?.has(q.name) &&
        !blocked.get(q.name)?.has(p.name)
      );
    };
    for (let a of waiting) {
      if (!available(a)) continue;
      let sa = profileFor(a),
        choices = waiting
          .filter((b) => b !== a && available(b) && compatible(a, b))
          .sort(
            (x, y) =>
              Math.abs(rating(profileFor(x)) - rating(sa)) -
              Math.abs(rating(profileFor(y)) - rating(sa)),
          );
      let found = [a],
        chosen = null;
      if (size === 1) {
        if (choices[0]) chosen = [a, choices[0]];
      } else {
        /** @param {Entry} entry */
        const mate = (entry) => {
          const candidate = byName.get(entry.partner);
          return candidate && available(candidate) && candidate.partner === entry.peer.account
            ? candidate
            : null;
        };
        /** @param {Entry} entry @param {Entry} candidate */
        const canMate = (entry, candidate) =>
          entry !== candidate &&
          available(candidate) &&
          ((!entry.partner && !candidate.partner) || mate(entry) === candidate);
        const preferred = mate(a);
        const mates = a.partner
          ? preferred
            ? [preferred]
            : []
          : choices.filter((b) => canMate(a, b));
        for (let m of mates) {
          if (!canMate(a, m) || !compatible(a, m)) continue;
          found = [a, m];
          for (let b of choices) {
            if (b === m || !compatible(m, b)) continue;
            found = [a, m, b];
            let opp = choices.find(
              (c) => c !== m && c !== b && canMate(b, c) && compatible(m, c) && compatible(b, c),
            );
            if (opp) {
              chosen = [a, b, m, opp];
              break;
            }
          }
          if (chosen) break;
        }
      }
      if (!chosen) {
        let n = size === 2 ? Math.max(found.length, 1) : 1;
        reportSearch(a, n, size * TEAM_COUNT);
        continue;
      }
      if (size === 2 && chosen.every((r) => !r.partner)) {
        let sorted = chosen
            .slice()
            .sort(
              (x, y) =>
                rating(profileFor(x)) +
                profileFor(x).ovr * 4 -
                rating(profileFor(y)) -
                profileFor(y).ovr * 4,
            ),
          mate = sorted[3 - sorted.indexOf(a)],
          opp = sorted.filter((r) => r !== a && r !== mate);
        chosen = [a, opp[0], mate, opp[1]];
      }
      if (chosen.every(available)) await startRanked(chosen, size);
    }
  }
}
