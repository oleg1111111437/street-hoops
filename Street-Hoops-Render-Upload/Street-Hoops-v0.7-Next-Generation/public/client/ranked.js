/** @param {() => number} now */
export function createRankedQueue(now) {
  /** @type {{started: number, phase: string, sent: boolean, size: number, partner: string, found: number, needed: number}|null} */
  let search = null;
  return {
    get current() {
      return search;
    },
    /** @param {number} size @param {string} partner */
    begin(size, partner) {
      search = {
        started: now(),
        phase: 'Connecting to ranked matchmaking',
        sent: false,
        size,
        partner,
        found: 1,
        needed: size * 2,
      };
      return search;
    },
    authenticated() {
      if (!search || search.sent) return null;
      search.sent = true;
      search.phase = 'Waiting for ranked players';
      return { type: 'ranked', teamSize: search.size, partner: search.partner };
    },
    /** @param {number} found @param {number} needed */
    progress(found, needed) {
      if (!search) return;
      search.found = found;
      search.needed = needed;
    },
    clear() {
      search = null;
    },
  };
}
