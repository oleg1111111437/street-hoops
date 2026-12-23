/** @typedef {{adStarted:()=>void,adFinished:()=>void,adError:()=>void}} Events */
/** @param {()=>{requestAd:(kind:'midgame',events:Events)=>unknown}|undefined} getAd
 * @param {(blocked:boolean,playing:boolean)=>void} update
 * @param {number} timeout */
export function createRematchAds(getAd, update, timeout = 10000) {
  let blocked = false,
    playing = false,
    next = 0;
  return {
    get blocked() {
      return blocked;
    },
    get playing() {
      return playing;
    },
    /** @param {()=>void} resume */
    request(resume) {
      if (blocked) return;
      const ad = getAd();
      if (!ad?.requestAd || performance.now() < next) {
        resume();
        return;
      }
      blocked = true;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        playing = blocked = false;
        update(false, false);
        resume();
      };
      const timer = setTimeout(() => {
        if (!playing) finish();
      }, timeout);
      try {
        update(true, false);
        next = performance.now() + 180000;
        const result = ad.requestAd('midgame', {
          adStarted() {
            if (done || playing) return;
            clearTimeout(timer);
            playing = true;
            update(true, true);
          },
          adFinished: finish,
          adError: finish,
        });
        void Promise.resolve(result).catch(finish);
      } catch {
        finish();
      }
    },
  };
}
