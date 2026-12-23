/** @typedef {{adStarted:()=>void,adFinished:()=>void,adError:()=>void}} Events */
/** @typedef {'midgame'|'rewarded'} Kind */
/** @typedef {{requestAd:(kind:Kind,events:Events)=>unknown,available?:(kind:Kind)=>boolean,dispose?:()=>void}} AdProvider */

/** @param {string} provider @param {any} host @returns {AdProvider|undefined} */
export function portalAds(provider, host) {
  if (provider === 'crazygames') return host.CrazyGames?.SDK?.ad;
  if (provider === 'gamepush') {
    const a = host.streetGP?.ads;
    if (!a) return;
    return {
      available: (kind) =>
        kind === 'rewarded' ? a.isRewardedAvailable === true : a.isFullscreenAvailable === true,
      async requestAd(kind, e) {
        e.adStarted();
        if (kind === 'rewarded') {
          if ((await a.showRewardedVideo()) !== true) return e.adError();
        } else await a.showFullscreen();
        e.adFinished();
      },
    };
  }
  if (provider !== 'playgama' || !host.streetBridgeReady) return;
  const sdk = host.bridge,
    a = sdk?.advertisement;
  if (!a) return;
  let dispose = () => {};
  return {
    available: (kind) =>
      kind === 'rewarded' ? a.isRewardedSupported === true : a.isInterstitialSupported === true,
    dispose: () => dispose(),
    requestAd(kind, e) {
      const video = kind === 'rewarded';
      const event = video
        ? sdk.EVENT_NAME.REWARDED_STATE_CHANGED
        : sdk.EVENT_NAME.INTERSTITIAL_STATE_CHANGED;
      if (!event) return e.adError();
      /** @type {ReturnType<typeof setTimeout>|undefined} */
      let closeTimer;
      /** @param {string} state */
      const listener = (state) => {
        if (state === 'opened') e.adStarted();
        if (state === 'rewarded' && video) e.adFinished();
        if (state === 'failed') e.adError();
        if (state === 'closed') {
          if (!video) e.adFinished();
          else if (!closeTimer) closeTimer = setTimeout(e.adError, 1500);
        }
      };
      a.on(event, listener);
      dispose = () => {
        clearTimeout(closeTimer);
        a.off(event, listener);
      };
      return video ? a.showRewarded() : a.showInterstitial();
    },
  };
}

/** @param {()=>AdProvider|undefined} getAd
 * @param {(blocked:boolean,playing:boolean)=>void} update
 * @param {number} timeout */
export function createRematchAds(getAd, update, timeout = 10000) {
  let blocked = false,
    playing = false,
    next = 0;
  /** @param {Kind} kind @param {(success:boolean)=>void} complete */
  function run(kind, complete) {
    if (blocked) return complete(false);
    let ad;
    try {
      ad = getAd();
      if (
        !ad?.requestAd ||
        ad.available?.(kind) === false ||
        (kind === 'midgame' && performance.now() < next)
      )
        return complete(false);
    } catch {
      return complete(false);
    }
    const provider = ad;
    blocked = true;
    let done = false;
    /** @param {boolean} success */
    const finish = (success) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        provider.dispose?.();
      } catch {}
      playing = blocked = false;
      update(false, false);
      complete(success);
    };
    let timer = setTimeout(() => finish(false), timeout);
    try {
      update(true, false);
      next = performance.now() + 180000;
      const result = provider.requestAd(kind, {
        adStarted() {
          if (done || playing) return;
          clearTimeout(timer);
          timer = setTimeout(() => finish(false), 120000);
          playing = true;
          update(true, true);
        },
        adFinished: () => finish(true),
        adError: () => finish(false),
      });
      void Promise.resolve(result).catch(() => finish(false));
    } catch {
      finish(false);
    }
  }
  return {
    get blocked() {
      return blocked;
    },
    get playing() {
      return playing;
    },
    get canReward() {
      try {
        const p = getAd();
        return !blocked && !!p?.requestAd && p.available?.('rewarded') !== false;
      } catch {
        return false;
      }
    },
    /** @param {()=>void} resume */
    request(resume) {
      if (!blocked) run('midgame', resume);
    },
    /** @returns {Promise<boolean>} */
    reward() {
      return new Promise((resolve) => run('rewarded', resolve));
    },
  };
}
