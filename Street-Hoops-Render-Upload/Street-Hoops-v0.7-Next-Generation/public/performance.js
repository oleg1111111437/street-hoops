import { DT, TICK_HZ } from './shared/game/config.js';

// Fixed 60 Hz simulation independent from rendering; bounded recovery after stalls.
export const STEP = DT;
export function frameBudget(acc, elapsed) {
  let total = Math.max(0, acc) + Math.max(0, Math.min(0.5, elapsed)),
    ticks = Math.min(TICK_HZ / 2, Math.floor((total + 1e-9) / STEP));
  return { ticks, acc: Math.max(0, total - ticks * STEP), dropped: Math.max(0, elapsed - 0.5) };
}
export function renderScale(quality, dpr, width, height, adaptive = 1, software = false) {
  let preset = { low: 0.7, medium: 1, high: 1.35, ultra: 2 }[quality] || 1;
  let pixelCap = software
    ? 900000
    : { low: 1000000, medium: 1700000, high: 2700000, ultra: 4200000 }[quality] || 1700000;
  return Math.max(
    0.25,
    Math.min(
      preset,
      Math.max(1, dpr || 1),
      Math.sqrt(pixelCap / Math.max(1, width * height)),
      software ? 1 : 2,
    ) * Math.max(0.5, Math.min(1, adaptive)),
  );
}
