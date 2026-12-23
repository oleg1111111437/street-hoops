const bridge = () => Reflect.get(window, 'bridge');
const snapshot = () => Reflect.get(window, 'streetSave');
/** @type {Promise<string|null>|undefined} */
let pending;
/** Reuse the anonymous profile only if its private key is in Bridge storage. */
export async function saveKey() {
  const data = snapshot();
  if (!data) return null;
  if (data[0] !== null)
    return typeof data[0] === 'string' && /^[a-f0-9]{64}$/.test(data[0]) ? data[0] : null;
  if (!pending)
    pending = (async () => {
      const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join('');
      await bridge().storage.set(['sh_save_v1'], [key]);
      const [saved] = await bridge().storage.get(['sh_save_v1']);
      if (saved !== key) return null;
      data[0] = key;
      return key;
    })()
      .catch(() => null)
      .finally(() => {
        pending = undefined;
      });
  return pending;
}
/** @returns {import('./storage.js').ClientStorage} */
export function bridgeSettings() {
  const data = snapshot();
  if (!data) throw Error('Bridge storage unavailable');
  const keys = ['', 'sh-settings', 'sh-appearance'];
  return {
    getItem(k) {
      const i = keys.indexOf(k);
      return i > 0 && typeof data[i] === 'string' ? data[i] : null;
    },
    setItem(k, v) {
      const i = keys.indexOf(k);
      if (i <= 0 || data[i] === v) return;
      data[i] = v;
      Promise.resolve(bridge().storage.set([k.replace('-', '_')], [v])).catch(() => {});
    },
    removeItem(k) {
      if (keys.indexOf(k) > 0) this.setItem(k, '');
    },
  };
}
const posted = new Map();
/** @param {Record<string,any>|null} profile */
export function publishRanks(profile) {
  const boards = bridge()?.leaderboards;
  if (!profile || !boards || !['native', 'in_game', 'native_popup'].includes(boards.type)) return;
  for (const [id, p] of [
    ['ranked_solo', profile],
    ['ranked_team', profile.team],
  ]) {
    if (!p?.history?.length || !Number.isSafeInteger(p.rp)) continue;
    const tag = profile.name + ':' + id;
    if (posted.get(tag) === p.rp) continue;
    posted.set(tag, p.rp);
    Promise.resolve()
      .then(() => boards.setScore(id, p.rp))
      .catch(() => posted.delete(tag));
  }
}
