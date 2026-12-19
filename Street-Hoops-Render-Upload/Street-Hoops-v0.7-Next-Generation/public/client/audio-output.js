/** @param {() => number} readVolume */
export function createAudioOutput(readVolume) {
  /** @type {AudioContext|null} */
  let audio = null;
  /** @type {GainNode|null} */
  let master = null;
  /** @type {Map<string, number>} */
  const last = new Map();
  let active = 0;
  let volume = -1;
  let resuming = false;

  function sync() {
    if (!audio || !master) return;
    const next = Math.max(0, Math.min(1, readVolume() || 0));
    if (next === volume) return;
    volume = next;
    master.gain.cancelScheduledValues(audio.currentTime);
    master.gain.setTargetAtTime(next, audio.currentTime, 0.008);
  }

  /** @param {'green'|'score'|'bounce'|'steal'} type */
  function play(type) {
    sync();
    if (volume <= 0 || !audio || !master || audio.state !== 'running' || active >= 4) return;
    const t = audio.currentTime;
    const interval = type === 'bounce' ? 0.17 : 0.12;
    if (t - (last.get(type) ?? -Infinity) < interval) return;
    last.set(type, t);
    const osc = audio.createOscillator(),
      gain = audio.createGain();
    osc.connect(gain);
    gain.connect(master);
    /** @type {[number, number, number, number, OscillatorType]} */
    const p =
      type === 'bounce'
        ? [95, 42, 0.065, 0.13, 'sine']
        : type === 'green'
          ? [880, 1320, 0.15, 0.09, 'sine']
          : type === 'score'
            ? [560, 820, 0.19, 0.1, 'triangle']
            : [160, 70, 0.1, 0.08, 'triangle'];
    osc.type = p[4];
    osc.frequency.setValueAtTime(p[0], t);
    osc.frequency.exponentialRampToValueAtTime(p[1], t + p[2]);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(p[3], t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, t + p[2]);
    gain.gain.linearRampToValueAtTime(0, t + p[2] + 0.005);
    active++;
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      active--;
    };
    osc.start(t);
    osc.stop(t + p[2] + 0.009);
  }
  function enable() {
    try {
      if (!audio) {
        audio = new (window.AudioContext || Reflect.get(window, 'webkitAudioContext'))();
        master = audio.createGain();
        master.gain.value = 0;
        master.connect(audio.destination);
        volume = -1;
      }
      sync();
      if (audio.state !== 'running' && !resuming) {
        resuming = true;
        void audio
          .resume()
          .catch(() => {})
          .finally(() => {
            resuming = false;
          });
      }
    } catch {}
  }
  function dispose() {
    if (audio) void audio.close().catch(() => {});
    audio = null;
    master = null;
  }
  return { play, enable, sync, dispose };
}
