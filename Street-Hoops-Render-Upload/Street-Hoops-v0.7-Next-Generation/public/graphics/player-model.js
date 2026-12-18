import { C, TAU, mat, segMat } from './geometry.js';
import { faceResource, usesBuiltInAthlete } from './characters.js';

/**
 * Emit an articulated player in the shared scene. The rig uses player-local joints.
 * @param {import('./scene.js').SceneGeometry} geometry
 * @param {import('./scene.js').ScenePlayer} player
 * @param {import('./quality.js').SceneDetail} detail
 */
export function addPlayer(geometry, player, detail) {
  const { pose, palette: pal, indicator } = player;
  const { draw, obj, segment, shadow } = geometry;
  let j = pose.points,
    dir = player.dir,
    cs = Math.cos(dir),
    sn = Math.sin(dir);
  /** @param {number[]} point */
  let P = ([x, y, z]) => [player.x + cs * x + sn * z, y + pose.jump, player.z - sn * x + cs * z];
  /** @param {number[]} v @param {number[]} sc @param {string} c */
  let E = (v, sc, c) => obj('sphere', P(v), sc, c, dir);
  /** @param {number[]} a @param {number[]} b @param {number} r @param {string} c */
  let S = (a, b, r, c, rz = r) => segment(P(a), P(b), r, c, rz);
  /** @param {string} kind @param {number[]} a @param {number[]} b @param {number} r @param {string} c */
  let M = (kind, a, b, r, c, rz = r) => draw(kind, segMat(P(a), P(b), r, rz), C(c));
  shadow(player.x, player.z, 0.49);
  if (!detail.skinnedAthletes || !usesBuiltInAthlete(pal)) {
    /** @param {number[]} a @param {number[]} b */
    let center = (a, b, t = 0.5) => a.map((v, i) => v + (b[i] - v) * t);
    /** @param {number[]} v @param {number} x @param {number} y @param {number} z */
    let off = (v, x, y, z) => [v[0] + x, v[1] + y, v[2] + z];
    M('torso', off(j.pelvis, 0, -0.015, 0), off(j.chest, 0, 0.095, 0), 0.237, pal.jersey, 0.157);
    E(j.pelvis, [0.232, 0.119, 0.155], pal.shorts);
    E(off(j.chest, 0, 0.055, 0), [0.225, 0.06, 0.134], pal.jersey);
    M('binding', off(j.pelvis, 0, -0.005, 0), off(j.pelvis, 0, 0.022, 0), 0.219, pal.trim, 0.15);
    M('neck', off(j.chest, 0, 0.105, 0), off(j.head, 0, -0.16, 0), 0.076, pal.skin, 0.074);
    const face = faceResource(pal.face, pal.hairStyle);
    // One head surface avoids the dark overlap ring of a second "jaw ball".
    // Bespoke faces retain their individual jaw/width relationship and features.
    const [headYaw, headPitch] = player.headAim;
    /** @param {number[]} offset @param {number[]} scale @param {string} color */
    const headPart = ([x, y, z], scale, color) => {
      const py = Math.cos(headPitch) * y - Math.sin(headPitch) * z;
      const pz = Math.sin(headPitch) * y + Math.cos(headPitch) * z;
      const local = off(
        j.head,
        Math.cos(headYaw) * x + Math.sin(headYaw) * pz,
        py,
        -Math.sin(headYaw) * x + Math.cos(headYaw) * pz,
      );
      draw('sphere', mat(P(local), scale, dir + headYaw, headPitch), C(color));
    };
    headPart([0, 0, 0], [face.w * 0.8 + face.jaw * 0.2, face.h, 0.124], pal.skin);
    for (const part of face.hair) headPart(part.offset, part.scale, part.color ?? pal.hair);
    if (pal.headband) headPart([0, 0.071, 0], [0.142, 0.022, 0.132], pal.headband);
    if (pal.beard) headPart([0, -0.116, 0.065], [0.102, 0.045, 0.089], pal.hair);
    headPart([0, -0.064, 0.122], [0.035, 0.006, 0.007], '#60423b');
    headPart([0, 0.004, 0.124], [face.nose * 0.67, 0.037, 0.026], pal.skin);
    for (let side of [-1, 1]) {
      headPart([side * face.eye, 0.037, 0.111], [0.017, 0.009, 0.01], '#dbd0c0');
      headPart([side * face.eye, 0.037, 0.121], [0.008, 0.008, 0.004], '#30282b');
      headPart(
        [side * (face.eye + 0.003), 0.063, 0.113],
        [0.027, 0.005, 0.008],
        face.brow ?? pal.hair,
      );
      headPart([side * 0.133, -0.012, 0], [0.019, 0.037, 0.025], pal.skin);
    }
    if (detail.jerseyTrim) {
      for (let side of [-1, 1]) {
        S(
          off(j.pelvis, side * 0.206, 0.07, 0.015),
          off(j.chest, side * 0.226, -0.025, 0.018),
          0.012,
          pal.trim,
        );
        S(
          off(j.chest, side * 0.1, 0.11, 0.14),
          off(j.neck, side * 0.07, -0.12, 0.1),
          0.011,
          pal.trim,
        );
      }
    }
    let number = player.id + 1;
    /** @type {Record<number, number[]>} */
    const segs = { 1: [1, 2], 2: [0, 1, 6, 4, 3], 3: [0, 1, 6, 2, 3], 4: [5, 6, 1, 2] };
    const coords = [
      [
        [-0.044, 0.074],
        [0.044, 0.074],
      ],
      [
        [0.044, 0.074],
        [0.044, 0],
      ],
      [
        [0.044, 0],
        [0.044, -0.074],
      ],
      [
        [-0.044, -0.074],
        [0.044, -0.074],
      ],
      [
        [-0.044, 0],
        [-0.044, -0.074],
      ],
      [
        [-0.044, 0.074],
        [-0.044, 0],
      ],
      [
        [-0.044, 0],
        [0.044, 0],
      ],
    ];
    if (detail.jerseyNumber) {
      let pos = center(j.pelvis, j.chest, 0.63);
      for (let z of [0.165, -0.165])
        for (let n of segs[number] || segs[1]) {
          let [a, b] = coords[n];
          S(off(pos, a[0], a[1], z), off(pos, b[0], b[1], z), 0.009, pal.trim);
        }
    }
    for (let tag of ['L', 'R']) {
      let h = j['hip' + tag],
        k = j['knee' + tag],
        f = j['ankle' + tag],
        sh = j['shoulder' + tag],
        el = j['elbow' + tag],
        hand = j['hand' + tag];
      const footYaw = player.footYaw[tag === 'R' ? 1 : 0];
      const fd = footYaw - dir;
      const pitch = player.footPitch[tag === 'R' ? 1 : 0];
      /** @param {number} x @param {number} y @param {number} z */
      const shoePoint = (x, y, z) => {
        const py = Math.cos(pitch) * y - Math.sin(pitch) * z;
        const pz = Math.sin(pitch) * y + Math.cos(pitch) * z;
        return off(
          f,
          Math.cos(fd) * x + Math.sin(fd) * pz,
          py,
          -Math.sin(fd) * x + Math.cos(fd) * pz,
        );
      };
      /** @param {number[]} v @param {number[]} sc @param {string} c */
      const shoe = (v, sc, c) => draw('sphere', mat(P(v), sc, footYaw, pitch), C(c));
      let cuff = center(h, k, 0.78);
      M('shorts', h, cuff, 0.116, pal.shorts, 0.11);
      // Narrow fabric binding follows the hem instead of a separate thick cuff.
      M('binding', center(h, k, 0.75), cuff, 0.114, pal.trim, 0.108);
      M('thigh', cuff, k, 0.086, pal.skin, 0.083);
      E(k, [0.061, 0.057, 0.061], pal.skin);
      M('calf', k, f, 0.081, pal.skin, 0.083);
      E(off(f, 0, 0.025, 0), [0.059, 0.082, 0.06], '#edf1ee');
      shoe(shoePoint(0, -0.027, 0.069), [0.105, 0.073, 0.19], pal.shoe);
      shoe(shoePoint(0, -0.065, 0.07), [0.106, 0.032, 0.19], '#30313b');
      if (detail.shoeTrim) {
        shoe(shoePoint(0, -0.006, 0.115), [0.076, 0.042, 0.085], pal.trim);
        for (let l = 0; l < 3; l++)
          S(
            shoePoint(-0.047, 0.021, 0.065 + l * 0.038),
            shoePoint(0.047, 0.021, 0.065 + l * 0.038),
            0.006,
            '#e3ddd2',
          );
      }
      E(sh, [0.086, 0.093, 0.081], pal.skin);
      S(center(j.chest, sh, 0.52), center(j.chest, sh, 0.91), 0.009, pal.trim, 0.008);
      M('upperArm', sh, el, 0.087, pal.sleeve && tag === 'R' ? pal.sleeve : pal.skin, 0.082);
      E(el, [0.055, 0.056, 0.055], pal.skin);
      M('forearm', el, hand, 0.071, pal.skin, 0.065);
      const direction = hand.map((value, i) => value - el[i]);
      const length = Math.hypot(...direction) || 1;
      const palmStart = hand.map((value, i) => value - (direction[i] / length) * 0.062);
      const palmEnd = hand.map((value, i) => value + (direction[i] / length) * 0.062);
      M('sphere', palmStart, palmEnd, 0.047, pal.skin, 0.035);
    }
  }
  if (indicator) {
    for (let j = 0, n = detail.indicatorSegments; j < n; j++) {
      let a = (j / n) * TAU,
        b = ((j + 1) / n) * TAU;
      segment(
        [player.x + Math.cos(a) * 0.44, 0.037, player.z + Math.sin(a) * 0.44],
        [player.x + Math.cos(b) * 0.44, 0.037, player.z + Math.sin(b) * 0.44],
        indicator.thickness,
        indicator.color,
      );
    }
  }
}
