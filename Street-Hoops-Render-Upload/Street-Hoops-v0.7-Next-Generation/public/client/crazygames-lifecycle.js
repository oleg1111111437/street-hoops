/** @typedef {{muteAudio?: boolean}} PlatformSettings */
/** @typedef {{
 * settings: PlatformSettings,
 * gameplayStart: () => void,
 * gameplayStop: () => void,
 * addSettingsChangeListener: (listener: (settings: PlatformSettings) => void) => void,
 * removeSettingsChangeListener: (listener: (settings: PlatformSettings) => void) => void,
 * }} PlatformGame */
/** @typedef {{init: () => Promise<void>, game: PlatformGame, user?: {systemInfo?: {device?: {type?: string}}}}} PlatformSDK */

/**
 * SDK adapter, inactive in regular web and standalone builds.
 * The future dedicated platform entry loads the official SDK before game.js.
 * No accounts, ads, or network endpoints are created by this adapter.
 * @param {PlatformSDK|undefined} sdk
 */
export function createCrazyGamesLifecycle(sdk) {
  let desired = false;
  let playing = false;
  let muted = false;
  let disposed = false;
  /** @type {string|undefined} */
  let device;
  /** @type {Promise<void>|undefined} */
  let initializing;
  /** @type {PlatformGame|null} */
  let game = null;
  /** @param {PlatformSettings} next */
  const settingsChanged = (next) => {
    muted = next.muteAudio === true;
  };
  function sync() {
    if (!game || desired === playing) return;
    playing = desired;
    try {
      if (playing) game.gameplayStart();
      else game.gameplayStop();
    } catch {
      // A platform failure must not interrupt the basketball simulation.
    }
  }
  async function initialize() {
    if (!sdk) return;
    try {
      await sdk.init();
      if (disposed) return;
      game = sdk.game;
      settingsChanged(game.settings);
      game.addSettingsChangeListener(settingsChanged);
      sync();
      // System info is a v3 property; it can be unavailable outside the platform.
      try {
        device = sdk.user?.systemInfo?.device?.type;
      } catch {}
    } catch {
      game = null;
      muted = false;
    }
  }
  return {
    init() {
      return (initializing ??= initialize());
    },
    /** @param {boolean} fallback */
    touchControls(fallback) {
      return device === 'desktop'
        ? false
        : device === 'mobile' || device === 'tablet'
          ? true
          : fallback;
    },
    /** @param {boolean} value */
    setPlaying(value) {
      desired = value;
      sync();
    },
    isMuted: () => muted,
    dispose() {
      disposed = true;
      desired = false;
      sync();
      try {
        game?.removeSettingsChangeListener(settingsChanged);
      } catch {}
      game = null;
    },
  };
}
