/** @typedef {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} ClientStorage */

/** @param {() => ClientStorage} [getStorage] @returns {ClientStorage} */
export function createStorage(getStorage = () => window.localStorage) {
  /** @type {ClientStorage | undefined} */
  let persistent;
  try {
    persistent = getStorage();
  } catch {}

  /** @type {Map<string, string>} */
  const memory = new Map();
  return {
    getItem(key) {
      try {
        if (persistent) {
          const value = persistent.getItem(key);
          if (value === null) memory.delete(key);
          else memory.set(key, value);
        }
      } catch {
        persistent = undefined;
      }
      return memory.get(key) ?? null;
    },
    setItem(key, value) {
      memory.set(key, value);
      try {
        persistent?.setItem(key, value);
      } catch {
        persistent = undefined;
      }
    },
    removeItem(key) {
      memory.delete(key);
      try {
        persistent?.removeItem(key);
      } catch {
        persistent = undefined;
      }
    },
  };
}
