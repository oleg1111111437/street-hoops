/**
 * @typedef {{
 *   quality: string, adaptive: boolean, diagnostics: boolean, reducedMotion: boolean,
 *   volume: number, winByTwo: boolean, keys: Record<string, string>,
 * }} Settings
 */

const settingsKey = 'sh-settings';

/** @param {import('./storage.js').ClientStorage} storage @returns {Settings} */
export function loadSettings(storage) {
  /** @type {Settings} */
  let settings = {
    quality: 'high',
    adaptive: true,
    diagnostics: false,
    reducedMotion: false,
    volume: 0.45,
    winByTwo: true,
    keys: {
      up: 'KeyW',
      down: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      sprint: 'ShiftLeft',
      walk: 'AltLeft',
      double: 'Digit1',
      inout: 'Digit2',
      shamgod: 'Digit3',
      snatch: 'Digit4',
      halfspin: 'Digit5',
      jab: 'Digit6',
      drive: 'Digit7',
      sizeup: 'Digit8',
      escape: 'Digit9',
      shoot: 'Space',
      cross: 'KeyQ',
      spin: 'KeyE',
      step: 'KeyR',
      behind: 'KeyZ',
      legs: 'KeyX',
      hesitate: 'KeyV',
      fake: 'KeyH',
      boost: 'KeyT',
      steal: 'KeyF',
      block: 'KeyG',
      stance: 'KeyC',
      pass: 'KeyB',
      bouncePass: 'KeyN',
      lobPass: 'KeyM',
      screen: 'KeyY',
    },
  };
  try {
    const saved = JSON.parse(storage.getItem(settingsKey) || 'null');
    if (saved) settings = { ...settings, ...saved, keys: { ...settings.keys, ...saved.keys } };
  } catch {}
  return settings;
}

/** @param {import('./storage.js').ClientStorage} storage @param {Settings} settings */
export function saveSettings(storage, settings) {
  try {
    storage.setItem(settingsKey, JSON.stringify(settings));
  } catch {}
}
