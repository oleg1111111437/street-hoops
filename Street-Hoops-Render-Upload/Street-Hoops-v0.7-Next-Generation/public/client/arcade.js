/** Local exhibition only. No account tokens, cross-site cookies or external game server.
 * @param {string} name
 * @param {(value:boolean)=>void} onPause
 */
export function arcadePlatform(name, onPause) {
  let quiet = false;
  let paused = false,
    desired = false,
    running = false,
    started = false,
    disposed = false;
  const api = Reflect.get(
    window,
    name === 'gamepush'
      ? 'streetGP'
      : name === 'gamesnacks'
        ? 'GameSnacks'
        : name === 'playgama'
          ? 'bridge'
          : name === 'poki'
            ? 'PokiSDK'
            : name === 'gamepix'
              ? 'GamePix'
              : 'YaGames',
  );
  /** @type {(()=>void)|undefined} */
  let begin;
  /** @type {(()=>void)|undefined} */
  let stop;
  function sync() {
    const next = desired && !disposed && !paused;
    if (next === running || !begin) return;
    running = next;
    try {
      if (next) begin();
      else stop?.();
    } catch {}
  }
  /** @param {boolean} value */
  function pause(value) {
    if (paused === value || disposed) return;
    paused = value;
    onPause(value);
    sync();
  }
  const freeze = () => pause(true),
    resume = () => pause(false);
  /** @type {Array<()=>void>} */
  const off = [];
  async function init() {
    if (!api) return;
    try {
      if (name === 'gamepush') {
        await api.player.ready;
        if (disposed) return;
        api.game?.on?.('pause', freeze);
        api.game?.on?.('resume', resume);
        off.push(
          () => api.game?.off?.('pause', freeze),
          () => api.game?.off?.('resume', resume),
        );
        api.game?.ready?.();
      } else if (name === 'gamesnacks') {
        api.game.onPause(freeze);
        api.game.onResume(resume);
        quiet = !api.audio.isEnabled();
        api.audio.subscribe((/** @type {boolean} */ enabled) => {
          quiet = !enabled;
          onPause(paused);
        });
        api.game.firstFrameReady();
        requestAnimationFrame(() => {
          if (!disposed) api.game.ready();
        });
      } else if (name === 'playgama' && Reflect.get(window, 'streetBridgeReady')) {
        const { platform, EVENT_NAME } = api;
        quiet = platform.isAudioEnabled === false;
        const audioChanged = (/** @type {boolean} */ enabled) => {
          if (!disposed) {
            quiet = !enabled;
            onPause(paused);
          }
        };
        platform.on(EVENT_NAME.AUDIO_STATE_CHANGED, audioChanged);
        platform.on(EVENT_NAME.PAUSE_STATE_CHANGED, pause);
        off.push(
          () => platform.off(EVENT_NAME.AUDIO_STATE_CHANGED, audioChanged),
          () => platform.off(EVENT_NAME.PAUSE_STATE_CHANGED, pause),
        );
        if (platform.language === 'es') {
          const play = document.getElementById('homeQuickPlay'),
            practice = document.getElementById('previewPractice');
          if (play) play.textContent = 'JUGAR · 1V1 CONTRA LA CPU';
          if (practice) practice.textContent = 'PRÁCTICA LIBRE';
        }
        api.setGameLoadingProgress(100);
        requestAnimationFrame(() => {
          if (!disposed) api.platform.sendMessage('game_ready');
        });
        begin = () => api.platform.sendMessage(started ? 'level_resumed' : 'level_started');
        stop = () => {
          started = true;
          api.platform.sendMessage('level_paused');
        };
      } else if (name === 'gamepix') {
        for (const [event, callback] of /** @type {const} */ ([
          ['pause', freeze],
          ['resume', resume],
        ])) {
          const unsubscribe = api.events.on(event, callback);
          if (typeof unsubscribe === 'function') off.push(unsubscribe);
        }
        api.lifecycle.loading(100);
        await api.lifecycle.loaded();
        begin = () => {
          if (!started) {
            api.lifecycle.gameStart();
            started = true;
          }
        };
      } else if (name === 'poki') {
        await api.init();
        if (disposed) return;
        api.gameLoadingFinished();
        begin = () => api.gameplayStart();
        stop = () => api.gameplayStop();
      } else if (name === 'yandex') {
        const sdk = await api.init();
        if (disposed) return;
        sdk.on('game_api_pause', freeze);
        sdk.on('game_api_resume', resume);
        off.push(
          () => sdk.off('game_api_pause', freeze),
          () => sdk.off('game_api_resume', resume),
        );
        sdk.features.LoadingAPI.ready();
        begin = () => sdk.features.GameplayAPI.start();
        stop = () => sdk.features.GameplayAPI.stop();
      }
      sync();
    } catch {
      resume();
    }
  }
  /** @type {Promise<void>|undefined} */
  let ready;
  return {
    init: () => (ready ??= init()),
    isMuted: () => paused || quiet,
    /** @param {boolean} fallback */ touchControls: (fallback) => fallback,
    /** @param {boolean} value */ setPlaying(value) {
      desired = value;
      sync();
    },
    dispose() {
      disposed = true;
      sync();
      for (const f of off)
        try {
          f();
        } catch {}
    },
  };
}
