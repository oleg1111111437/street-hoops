/**
 * @typedef {{
 *   quality: string, adaptive: boolean, diagnostics: boolean, reducedMotion: boolean,
 *   volume: number, winByTwo: boolean, keys: Record<string, string>,
 * }} Settings
 */

export const DEFAULT_KEY_BINDINGS = Object.freeze({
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
});

const qualities = new Set(['low', 'medium', 'high', 'ultra']);
const booleanFields = /** @type {const} */ ([
  'adaptive',
  'diagnostics',
  'reducedMotion',
  'winByTwo',
]);
const fields = new Set(['quality', ...booleanFields, 'volume', 'keys']);
const keyCodes = new Set([
  'Backquote',
  'Backslash',
  'BracketLeft',
  'BracketRight',
  'Comma',
  'Equal',
  'Minus',
  'Period',
  'Quote',
  'Semicolon',
  'Slash',
  'IntlBackslash',
  'IntlRo',
  'IntlYen',
  'AltLeft',
  'AltRight',
  'CapsLock',
  'ControlLeft',
  'ControlRight',
  'MetaLeft',
  'MetaRight',
  'ShiftLeft',
  'ShiftRight',
  'ContextMenu',
  'Enter',
  'Space',
  'Tab',
  'Backspace',
  'Delete',
  'End',
  'Help',
  'Home',
  'Insert',
  'PageDown',
  'PageUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'Escape',
  'PrintScreen',
  'ScrollLock',
  'Pause',
  'NumLock',
  'NumpadAdd',
  'NumpadBackspace',
  'NumpadClear',
  'NumpadClearEntry',
  'NumpadComma',
  'NumpadDecimal',
  'NumpadDivide',
  'NumpadEnter',
  'NumpadEqual',
  'NumpadHash',
  'NumpadMemoryAdd',
  'NumpadMemoryClear',
  'NumpadMemoryRecall',
  'NumpadMemoryStore',
  'NumpadMemorySubtract',
  'NumpadMultiply',
  'NumpadParenLeft',
  'NumpadParenRight',
  'NumpadStar',
  'NumpadSubtract',
  'Convert',
  'KanaMode',
  'NonConvert',
  'Lang1',
  'Lang2',
  'Lang3',
  'Lang4',
  'Lang5',
  'AudioVolumeDown',
  'AudioVolumeMute',
  'AudioVolumeUp',
  'MediaPlayPause',
  'MediaSelect',
  'MediaStop',
  'MediaTrackNext',
  'MediaTrackPrevious',
  'BrowserBack',
  'BrowserFavorites',
  'BrowserForward',
  'BrowserHome',
  'BrowserRefresh',
  'BrowserSearch',
  'BrowserStop',
  'LaunchApp1',
  'LaunchApp2',
  'LaunchMail',
  'Eject',
  'Power',
  'Sleep',
  'WakeUp',
]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  );
}

/** @param {unknown} code @returns {code is string} */
export function isBindingCode(code) {
  return (
    typeof code === 'string' &&
    (keyCodes.has(code) ||
      /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(code))
  );
}

/** @returns {Settings} */
export function defaultSettings() {
  return {
    quality: 'high',
    adaptive: false,
    diagnostics: false,
    reducedMotion: false,
    volume: 0.45,
    winByTwo: true,
    keys: { ...DEFAULT_KEY_BINDINGS },
  };
}

/** Read old/local settings without trusting arbitrary object properties. @param {unknown} input @returns {Settings} */
export function normalizeSettings(input) {
  const result = defaultSettings();
  if (!record(input)) return result;
  if (
    Object.hasOwn(input, 'quality') &&
    typeof input.quality === 'string' &&
    qualities.has(input.quality)
  )
    result.quality = input.quality;
  for (const key of booleanFields)
    if (Object.hasOwn(input, key) && typeof input[key] === 'boolean') result[key] = input[key];
  if (
    Object.hasOwn(input, 'volume') &&
    typeof input.volume === 'number' &&
    Number.isFinite(input.volume) &&
    input.volume >= 0 &&
    input.volume <= 1
  )
    result.volume = input.volume;
  if (Object.hasOwn(input, 'keys') && record(input.keys)) {
    for (const key of Object.keys(DEFAULT_KEY_BINDINGS))
      if (Object.hasOwn(input.keys, key) && isBindingCode(input.keys[key]))
        result.keys[key] = input.keys[key];
  }
  return result;
}

/** Validate a complete settings write; callers cannot patch other profile fields. @param {unknown} input @returns {Settings} */
export function validateSettings(input) {
  if (
    !record(input) ||
    Object.keys(input).some((key) => !fields.has(key)) ||
    [...fields].some((key) => !Object.hasOwn(input, key))
  )
    throw Error('Configuración incompleta o con campos no permitidos.');
  if (
    typeof input.quality !== 'string' ||
    !qualities.has(input.quality) ||
    booleanFields.some((key) => typeof input[key] !== 'boolean') ||
    typeof input.volume !== 'number' ||
    !Number.isFinite(input.volume) ||
    input.volume < 0 ||
    input.volume > 1
  )
    throw Error('Los valores de configuración no son válidos.');
  const keys = input.keys;
  if (
    !record(keys) ||
    Object.keys(keys).some((key) => !Object.hasOwn(DEFAULT_KEY_BINDINGS, key)) ||
    Object.keys(DEFAULT_KEY_BINDINGS).some(
      (key) => !Object.hasOwn(keys, key) || !isBindingCode(keys[key]),
    )
  )
    throw Error('Los controles de teclado no son válidos.');
  return normalizeSettings(input);
}
