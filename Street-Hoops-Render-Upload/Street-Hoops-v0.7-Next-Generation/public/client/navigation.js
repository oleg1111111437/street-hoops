/** Owns the current modal identity so that late responses cannot reopen it. */
export function createNavigation() {
  let revision = 0;
  let kind = '';
  return {
    get kind() {
      return kind;
    },
    get revision() {
      return revision;
    },
    /** @param {string} next */
    open(next) {
      kind = next;
      const current = ++revision;
      return () => revision === current;
    },
    close() {
      kind = '';
      revision++;
    },
  };
}
