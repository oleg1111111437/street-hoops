/**
 * @param {{
 *   advance: (now: number, elapsed: number) => void,
 *   draw: () => void,
 *   inMenu: () => boolean,
 *   measure: (rafFps: number, fps: number, ms: number) => void,
 * }} frame
 */
export function createFrameLoop(frame) {
  let request = 0;
  let previous = performance.now();
  let lastDraw = 0;
  let elapsed = 0;
  let frames = 0;
  let drawn = 0;
  function resetClock() {
    previous = performance.now();
  }

  /** @param {number} now */
  function render(now) {
    const dt = Math.max(0, (now - previous) / 1000);
    previous = now;
    elapsed += dt;
    frames++;
    frame.advance(now, dt);
    const interval = 1000 / (frame.inMenu() ? 30 : 60);
    if (!lastDraw || now - lastDraw >= interval - 1) {
      lastDraw = now - lastDraw > interval * 2 ? now : Math.min(now, lastDraw + interval);
      drawn++;
      frame.draw();
    }
    if (elapsed >= 1) {
      frame.measure(
        Math.round(frames / elapsed),
        Math.round(drawn / elapsed),
        (1000 * elapsed) / Math.max(1, drawn),
      );
      frames = drawn = elapsed = 0;
    }
    request = requestAnimationFrame(render);
  }

  return {
    start() {
      if (!request) request = requestAnimationFrame(render);
    },
    stop() {
      cancelAnimationFrame(request);
      request = 0;
    },
    resetClock,
  };
}
