import { renderScale } from '../performance.js';

/** @typedef {ReturnType<typeof sceneDetail>} SceneDetail */

// Only the density of decorative geometry changes with quality or backend.
/** @param {string} quality @param {boolean} compact @param {boolean} [skinnedAthletes] */
export function sceneDetail(quality, compact, skinnedAthletes = false) {
  const low = quality === 'low';
  return {
    skinnedAthletes,
    crowd: compact ? (low ? 6 : 14) : low ? 12 : quality === 'medium' ? 30 : Infinity,
    extraEffects: !low,
    rain: compact ? 8 : quality === 'ultra' ? 48 : 24,
    netSegments: compact || low ? 8 : 12,
    ballSegments: compact ? 10 : 16,
    indicatorSegments: compact ? 12 : 20,
    jerseyTrim: !compact && !low,
    jerseyNumber: !low,
    shoeTrim: !compact && (quality === 'high' || quality === 'ultra'),
  };
}

/** @param {HTMLCanvasElement} canvas @param {string} quality @param {number} adaptive @param {boolean} software */
export function resizeCanvas(canvas, quality, adaptive, software) {
  const scale = renderScale(
    quality,
    globalThis.devicePixelRatio,
    canvas.clientWidth,
    canvas.clientHeight,
    adaptive,
    software,
  );
  const w = Math.max(1, Math.floor(canvas.clientWidth * scale));
  const h = Math.max(1, Math.floor(canvas.clientHeight * scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h };
}
