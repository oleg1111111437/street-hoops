// Resolution changes affect presentation only. The simulation always keeps its fixed tick.
export function createAdaptiveResolution() {
  let scale = 1;
  let slowWindows = 0;
  let fastWindows = 0;

  function clearWindows() {
    slowWindows = fastWindows = 0;
  }

  function reset() {
    clearWindows();
    scale = 1;
    return scale;
  }

  /**
   * Count consecutive gameplay measurements only. Pausing measurements preserves
   * the actual scale so opening Settings does not conceal a reduced resolution.
   * Entering the menu or explicitly choosing a new policy calls reset instead.
   * @param {number} fps
   * @param {boolean} [active]
   */
  function sample(fps, active = true) {
    if (!active || !Number.isFinite(fps) || fps < 0) {
      clearWindows();
      return scale;
    }
    if (fps < 48) {
      slowWindows++;
      fastWindows = 0;
    } else if (fps >= 57) {
      fastWindows++;
      slowWindows = 0;
    } else clearWindows();

    if (slowWindows >= 2) {
      scale = Math.max(0.5, scale * 0.86);
      slowWindows = 0;
    }
    if (fastWindows >= 5) {
      scale = Math.min(1, scale * 1.08);
      fastWindows = 0;
    }
    return scale;
  }

  return { reset, sample };
}
