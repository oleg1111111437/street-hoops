import { COURT, isDunkAction } from '../shared/game/config.js';
import { TAU } from './geometry.js';

/** @param {import('./scene.js').SceneGeometry} geometry @param {import('./scene.js').RenderState} state @param {import('./quality.js').SceneDetail} detail @param {number} impulseTime */
export function addNet(geometry, state, detail, impulseTime) {
  const { segment } = geometry;
  const { ball: b, time } = state;
  let age = time - impulseTime,
    impulse = age >= 0 && age < 1.3 ? Math.exp(-age * 3.1) * Math.sin(age * 16) : 0;
  let contact =
    b.owner < 0 &&
    Math.hypot(b.x - COURT.hoopX, b.z - COURT.hoopZ) < 0.34 &&
    b.y > 2.65 &&
    b.y < 3.12
      ? 0.08
      : 0;
  const slam = state.feedback && isDunkAction(state.feedback.shot);
  const wave = impulse * (slam ? 1.8 : 1);
  const drift = wave * 0.07;
  let n = detail.netSegments;
  for (let j = 0; j < n; j++) {
    let a = (j / n) * TAU,
      q = a + TAU / n;
    /** @param {number} angle @param {number} r @param {number} y */
    let pt = (angle, r, y) => [
      COURT.hoopX + Math.cos(angle) * r,
      y,
      COURT.hoopZ + Math.sin(angle) * r,
    ];
    let low = 0.155 + contact + 0.035 * wave,
      drop = 2.7 - 0.092 * wave;
    if (detail.extraEffects) {
      const offset = drift * Math.cos(a);
      const mid = pt(
        (a + q) * 0.5,
        0.178 + contact * 0.58 + wave * 0.018,
        (drop + COURT.rimY) * 0.5,
      );
      const end = pt(a, low + offset, drop);
      const other = pt(q, low + drift * Math.cos(q), drop);
      segment(pt(a, COURT.rimR, COURT.rimY - 0.015), mid, 0.007, '#fff6df');
      segment(pt(q, COURT.rimR, COURT.rimY - 0.015), mid, 0.007, '#d7e5df');
      segment(mid, end, 0.006, '#e6f0fa');
      segment(mid, other, 0.006, '#bccfde');
      continue;
    }
    segment(pt(a, COURT.rimR, COURT.rimY - 0.015), pt(q, low, drop), 0.008, '#d7e5df');
    segment(pt(q, COURT.rimR, COURT.rimY - 0.015), pt(a, low, drop), 0.008, '#d7e5df');
  }
}
/** @param {import('./scene.js').SceneGeometry} geometry @param {readonly import('./scene.js').SceneMarker[]} markers */
export function addMarkers({ obj }, markers) {
  for (let m of markers) {
    let c = m.done ? '#516c6d' : m.active ? '#f0bd68' : '#61919b';
    obj('cylinder', [m.x, 0.035, m.z], [0.36, 0.018, 0.36], c, 0, m.active ? 0.4 : 0);
    if (!m.done) {
      obj('cylinder', [m.x, 0.13, m.z], [0.12, 0.1, 0.12], c, 0, m.active ? 0.4 : 0);
      obj('sphere', [m.x, 0.245, m.z], [0.08, 0.04, 0.08], c, 0, 0.25);
    }
  }
}
/** @param {import('./scene.js').SceneGeometry} geometry @param {import('./scene.js').RenderState} state @param {import('./court-cache.js').Court} court @param {import('./quality.js').SceneDetail} detail */
export function addEnvironment({ obj, segment }, { time, phase }, court, detail) {
  if (court.neighborhood) {
    for (let j = 0; j < 3; j++) {
      let x = -9 + ((time * (0.8 + j * 0.2) + j * 6) % 18),
        z = -10.3;
      obj('box', [x, 0.32, z], [0.75, 0.28, 0.36], ['#637e8a', '#a45a43', '#bcb7a5'][j]);
      obj('box', [x, 0.69, z], [0.4, 0.15, 0.32], '#667d87');
    }
    return;
  }
  const count = Math.min(detail.crowd, court.crowd.length);
  for (let j = 0; j < count; j++) {
    let k = court.crowd[j],
      a = Math.sin(time * 1.7 + k.phase),
      cheer = phase === 'scored' || phase === 'over',
      up = cheer ? 0.14 * Math.abs(a) : 0.025 * a;
    obj('sphere', [k.x, k.y + 0.24 + up, k.z], [0.165, 0.225, 0.14], k.color);
    obj('sphere', [k.x, k.y + 0.51 + up, k.z], [0.095, 0.115, 0.095], k.skin);
    if (cheer && j % 3 === 0 && detail.extraEffects) {
      for (let side of [-1, 1])
        segment(
          [k.x + side * 0.12, k.y + 0.36 + up, k.z],
          [k.x + side * 0.24, k.y + 0.69 + up + 0.04 * a, k.z + 0.07],
          0.045,
          k.skin,
        );
    }
  }
  if (court.theme.ambience === 'traffic') {
    for (let j = 0; j < 2; j++) {
      let x = -16 + ((time * (1.9 + j * 0.35) + j * 15) % 32),
        z = -10.1 - j * 0.8;
      obj('box', [x, 0.24, z], [0.76, 0.22, 0.33], j ? '#596d7d' : '#964b45');
      obj('box', [x - 0.09, 0.54, z], [0.4, 0.13, 0.29], '#6b8795');
      for (let side of [-1, 1])
        obj(
          'box',
          [x + side * 0.65, 0.24, z + 0.32],
          [0.09, 0.07, 0.025],
          side > 0 ? '#fff0b0' : '#b74232',
          0,
          0.6,
        );
    }
  }
  if (court.theme.ambience === 'snow' && detail.extraEffects) {
    for (let i = 0; i < 18; i++) {
      let x = ((i * 3.19 + time * 0.19) % 20) - 10,
        z = ((i * 5.13) % 17) - 9,
        y = 5 - ((time * 0.48 + i * 0.63) % 5);
      obj('sphere', [x, y, z], [0.026, 0.026, 0.026], '#edf7ff', 0, 0.3);
    }
  }
  if (court.theme.ambience === 'rain' && detail.extraEffects) {
    let count = detail.rain;
    for (let i = 0; i < count; i++) {
      let x = ((i * 3.13 + time * 0.6) % 18) - 9,
        z = ((i * 4.97) % 18) - 9,
        y = 5 - ((time * 4.1 + i * 0.83) % 5);
      segment([x, y, z], [x - 0.025, y - 0.18, z + 0.018], 0.004, '#a1bdcc');
    }
  }
}
/** @param {import('./scene.js').SceneGeometry} geometry @param {import('./scene.js').RenderBall} b @param {number} time @param {import('./scene.js').BallStyle} style @param {import('./quality.js').SceneDetail} detail */
export function addBall({ shadow, obj, segment }, b, time, style, detail) {
  shadow(b.x, b.z, 0.18);
  obj(
    'sphere',
    [b.x, b.y, b.z],
    [COURT.ballR, COURT.ballR, COURT.ballR],
    style?.ball || '#e88b44',
    b.spin || time * 3,
  );
  for (let ring = 0; ring < 2; ring++) {
    for (let j = 0, n = detail.ballSegments; j < n; j++) {
      let a = (j / n) * TAU,
        beta = ((j + 1) / n) * TAU;
      /** @param {number} q */
      let point = (q) => {
        let u = Math.cos(q) * (COURT.ballR + 0.001),
          v = Math.sin(q) * (COURT.ballR + 0.001),
          ang = b.spin || time * 3,
          c = Math.cos(ang),
          s = Math.sin(ang);
        return ring === 0
          ? [b.x + u * c, b.y + v, b.z - u * s]
          : [b.x + v * s, b.y + u, b.z + v * c];
      };
      segment(point(a), point(beta), 0.006, style?.seam || '#623c29');
    }
  }
}
