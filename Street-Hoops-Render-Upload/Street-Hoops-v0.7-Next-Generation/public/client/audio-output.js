/** @param {() => number} readVolume */
export function createAudioOutput(readVolume) {
  /** @type {AudioContext|null} */
  let audio = null;

  /** @param {'green'|'score'|'bounce'|'steal'} type */
  function play(type) {
    const volume = readVolume();
    if (!volume || !audio || audio.state !== 'running') return;
    let t = audio.currentTime,
      osc = audio.createOscillator(),
      gain = audio.createGain();
    osc.connect(gain);
    gain.connect(audio.destination);
    /** @type {[number, number, number, number, OscillatorType]} */
    const p =
      type === 'bounce'
        ? [95, 42, 0.075, 0.22, 'sine']
        : type === 'green'
          ? [880, 1320, 0.18, 0.11, 'sine']
          : type === 'score'
            ? [560, 820, 0.2, 0.13, 'triangle']
            : type === 'steal'
              ? [160, 70, 0.12, 0.1, 'triangle']
              : [340, 180, 0.09, 0.08, 'sine'];
    osc.type = p[4];
    osc.frequency.setValueAtTime(p[0], t);
    osc.frequency.exponentialRampToValueAtTime(p[1], t + p[2]);
    gain.gain.setValueAtTime(Math.max(0.001, p[3] * volume), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + p[2]);
    osc.start(t);
    osc.stop(t + p[2] + 0.01);
  }
  function enable() {
    try {
      audio ??= new (window.AudioContext || Reflect.get(window, 'webkitAudioContext'))();
      audio.resume().catch(() => {});
    } catch {}
  }
  return { play, enable };
}
