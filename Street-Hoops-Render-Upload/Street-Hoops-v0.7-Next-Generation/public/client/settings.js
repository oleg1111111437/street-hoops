import { normalizeSettings } from '../shared/settings.js';

/** @typedef {import('../shared/settings.js').Settings} Settings */
const settingsKey = 'sh-settings';

/** @param {import('./storage.js').ClientStorage} storage @returns {Settings} */
export function loadSettings(storage) {
  try {
    return normalizeSettings(JSON.parse(storage.getItem(settingsKey) || 'null'));
  } catch {
    return normalizeSettings(null);
  }
}

/** @param {import('./storage.js').ClientStorage} storage @param {Settings} settings */
export function saveSettings(storage, settings) {
  try {
    storage.setItem(settingsKey, JSON.stringify(normalizeSettings(settings)));
  } catch {}
}
