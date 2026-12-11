import { monitorEventLoopDelay } from 'node:perf_hooks';

function durations() {
  let total = 0;
  let max = 0;
  let count = 0;
  return {
    /** @param {number} ms */
    observe(ms) {
      total += ms;
      max = Math.max(max, ms);
      count++;
    },
    drain() {
      const result = { count, meanMs: count ? total / count : 0, maxMs: max };
      total = 0;
      max = 0;
      count = 0;
      return result;
    },
  };
}

/** @param {{
 *   readCounts: () => object,
 *   sampleTraffic: () => void,
 *   intervalMs: number,
 *   report: (line:string) => void
 * }} options */

export function createMetrics({ readCounts, sampleTraffic, intervalMs, report }) {
  const lag = monitorEventLoopDelay({ resolution: 10 });
  const tick = durations();
  const auth = durations();
  let rx = 0;
  let tx = 0;
  let last = performance.now();

  function write(event = 'server-metrics') {
    sampleTraffic();
    const now = performance.now();
    const seconds = Math.max((now - last) / 1000, 0.001);
    report(
      JSON.stringify({
        event,
        time: new Date().toISOString(),
        ...readCounts(),
        tick: tick.drain(),
        auth: auth.drain(),
        eventLoopP99Ms: lag.count ? lag.percentile(99) / 1e6 : 0,
        rssBytes: process.memoryUsage.rss(),
        wsRxBytesPerSecond: Math.round(rx / seconds),
        wsTxBytesPerSecond: Math.round(tx / seconds),
      }),
    );
    rx = 0;
    tx = 0;
    last = now;
    lag.reset();
  }

  lag.enable();
  const timer = setInterval(write, intervalMs).unref();
  return {
    observeTick: tick.observe,
    observeAuth: auth.observe,
    /** @param {number} bytes */
    received(bytes) {
      rx += bytes;
    },
    /** @param {number} bytes */
    sent(bytes) {
      tx += bytes;
    },
    stop() {
      clearInterval(timer);
      lag.disable();
      write('server-stopped');
    },
  };
}
