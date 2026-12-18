import { C, PI, TAU, dot, sub } from './geometry.js';
import { BODY_PROFILES } from './meshes.js';
import { CourtBackdrop } from './court-cache.js';
import { resizeCanvas } from './quality.js';

/** @typedef {{kind: string, m: Float32Array, col: number[], glow: number, alpha: number, pattern: number, p: number[], r: number, sx: number, sy: number, sz: number, depth: number}} ProjectedObject */

/**
 * Project the three transformed axes, including perspective foreshortening.
 * The old max(x,z) ellipse ignored orientation: a long shoe always became a
 * horizontal disc and fingers never followed the arm. This is constant work per
 * ellipsoid, not a triangle mesh or a new Canvas skinning path.
 * @param {Float32Array} matrix @param {number[]} relative
 * @param {number[]} right @param {number[]} up @param {number[]} forward
 * @param {number} focal
 */
export function projectEllipsoid(matrix, relative, right, up, forward, focal) {
  const depth = dot(relative, forward);
  if (depth <= 0.12 || !Number.isFinite(depth)) return null;
  const x = dot(relative, right) / depth;
  const y = dot(relative, up) / depth;
  let xx = 0,
    yy = 0,
    xy = 0;
  for (let column = 0; column < 3; column++) {
    const axis = Array.from(matrix.subarray(column * 4, column * 4 + 3));
    const dz = dot(axis, forward);
    const dx = (focal / depth) * (dot(axis, right) - x * dz);
    const dy = -(focal / depth) * (dot(axis, up) - y * dz);
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  const middle = (xx + yy) / 2;
  const spread = Math.hypot((xx - yy) / 2, xy);
  const rx = Math.max(0.6, Math.sqrt(Math.max(0, middle + spread)));
  const ry = Math.max(0.6, Math.sqrt(Math.max(0, middle - spread)));
  const rotation = Math.atan2(2 * xy, xx - yy) / 2;
  if (![rx, ry, rotation].every(Number.isFinite)) return null;
  return { rx, ry, rotation, width: Math.sqrt(xx), height: Math.sqrt(yy) };
}

export class SoftwareRenderer {
  capabilities = Object.freeze({ backend: 'canvas-2d', compact: true });

  /** @type {CanvasRenderingContext2D|null} */
  ctx = null;
  /** @type {ProjectedObject[]} */
  queue = [];
  /** @type {CourtBackdrop|undefined} */
  backdrop;
  sky = [0, 0, 0];
  camera = [0, 0, 0];
  forward = [0, 0, 1];
  right = [1, 0, 0];
  up = [0, 1, 0];
  w = 1;
  h = 1;
  f = 1;
  quality = 'medium';

  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
  }

  initialize() {
    if (this.ctx) return;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw Error('No supported graphics context');
    this.backdrop = new CourtBackdrop(this.canvas.ownerDocument);
  }
  /** @param {number[]} p */
  project(p) {
    let q = sub(p, this.camera),
      d = dot(q, this.forward);
    if (d <= 0.12) return null;
    return [
      this.w / 2 + (dot(q, this.right) * this.f) / d,
      this.h / 2 - (dot(q, this.up) * this.f) / d,
      d,
    ];
  }
  /** @param {Float32Array} m @param {number} x @param {number} y @param {number} z */
  point(m, x, y, z) {
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  }
  /** @param {number[]} c */
  color(c, light = 1, a = 1) {
    return `rgba(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * light * 255)))).join(',')},${a})`;
  }
  /** @param {string} kind @param {Float32Array} m @param {number[]} col */
  draw(kind, m, col, glow = 0, alpha = 1, pattern = 0) {
    const center = [m[12], m[13], m[14]],
      p = this.project(center);
    if (!p) return;
    let r = this.f / p[2],
      sx = Math.hypot(m[0], m[1], m[2]),
      sy = Math.hypot(m[4], m[5], m[6]),
      sz = Math.hypot(m[8], m[9], m[10]);
    if (
      p[0] < -r * (sx + sy + sz) - 30 ||
      p[0] > this.w + r * (sx + sy + sz) + 30 ||
      p[1] < -r * (sx + sy + sz) - 30 ||
      p[1] > this.h + r * (sx + sy + sz) + 30
    )
      return;
    this.queue.push({ kind, m, col, glow, alpha, pattern, depth: p[2], p, r, sx, sy, sz });
  }
  /** @param {ProjectedObject} o */
  drawObject(o) {
    const ctx = this.ctx;
    if (!ctx) return;
    let { kind, m, col, glow, alpha, pattern, p, r, sx, sy, sz } = o;
    let fog = Math.min(0.65, Math.max(0, (p[2] - 22) / 75));
    col = col.map((v, i) => v * (1 - fog) + this.sky[i] * fog);
    if (kind === 'sphere') {
      const ellipse = projectEllipsoid(
        m,
        sub([m[12], m[13], m[14]], this.camera),
        this.right,
        this.up,
        this.forward,
        this.f,
      );
      if (!ellipse) return;
      const { rx, ry, rotation, width, height } = ellipse;
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], rx, ry, rotation, 0, TAU);
      if (rx > 3 && ry > 3 && alpha > 0.9 && this.quality !== 'low') {
        let rr = Math.max(rx, ry),
          g = ctx.createRadialGradient(
            p[0] - width * 0.28,
            p[1] - height * 0.32,
            0,
            p[0] + width * 0.1,
            p[1] + height * 0.12,
            rr * 1.14,
          );
        g.addColorStop(0, this.color(col, 1.23 + glow * 0.2, alpha));
        g.addColorStop(0.52, this.color(col, 0.97 + glow * 0.16, alpha));
        g.addColorStop(1, this.color(col, 0.55, alpha));
        ctx.fillStyle = g;
      } else ctx.fillStyle = this.color(col, 0.92 + glow * 0.3, alpha);
      ctx.fill();
      return;
    }
    const rows = BODY_PROFILES[kind];
    if (rows) {
      let outline = [],
        left = [],
        right = [];
      for (let [t, rx, rz] of rows) {
        let a = this.project(this.point(m, 0, t * 2 - 1, 0)),
          px = this.project(this.point(m, rx, t * 2 - 1, 0)),
          pz = this.project(this.point(m, 0, t * 2 - 1, rz));
        if (!a || !px || !pz) return;
        let bottom = this.project(this.point(m, 0, -1, 0)),
          top = this.project(this.point(m, 0, 1, 0));
        if (!bottom || !top) return;
        let dx = top[0] - bottom[0],
          dy = top[1] - bottom[1],
          len = Math.hypot(dx, dy) || 1,
          nx = dy / len,
          ny = -dx / len,
          w = Math.max(
            0.5,
            Math.hypot(
              (px[0] - a[0]) * nx + (px[1] - a[1]) * ny,
              (pz[0] - a[0]) * nx + (pz[1] - a[1]) * ny,
            ),
          );
        left.push([a[0] - nx * w, a[1] - ny * w]);
        right.push([a[0] + nx * w, a[1] + ny * w]);
      }
      outline = left.concat(right.reverse());
      ctx.beginPath();
      ctx.moveTo(outline[0][0], outline[0][1]);
      for (const [x, y] of outline.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
      let a = left[Math.floor(left.length / 2)],
        b = right[Math.floor(right.length / 2)];
      if (this.quality !== 'low' && Math.hypot(a[0] - b[0], a[1] - b[1]) > 3) {
        let g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
        g.addColorStop(0, this.color(col, 0.69, alpha));
        g.addColorStop(0.4, this.color(col, 1.12, alpha));
        g.addColorStop(1, this.color(col, 0.78, alpha));
        ctx.fillStyle = g;
      } else ctx.fillStyle = this.color(col, 0.94, alpha);
      ctx.fill();
      return;
    }
    if (kind === 'cylinder') {
      let a = this.project(this.point(m, 0, -1, 0)),
        b = this.project(this.point(m, 0, 1, 0));
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineWidth = Math.max(0.65, r * (sx + sz) * 0.87);
      ctx.lineCap = 'round';
      if (this.quality !== 'low' && ctx.lineWidth > 4) {
        let dx = b[0] - a[0],
          dy = b[1] - a[1],
          l = Math.hypot(dx, dy) || 1,
          mx = (a[0] + b[0]) / 2,
          my = (a[1] + b[1]) / 2,
          wx = ((dy / l) * ctx.lineWidth) / 2,
          wy = ((-dx / l) * ctx.lineWidth) / 2,
          g = ctx.createLinearGradient(mx - wx, my - wy, mx + wx, my + wy);
        g.addColorStop(0, this.color(col, 0.65, alpha));
        g.addColorStop(0.38, this.color(col, 1.12 + glow * 0.3, alpha));
        g.addColorStop(1, this.color(col, 0.77, alpha));
        ctx.strokeStyle = g;
      } else ctx.strokeStyle = this.color(col, 0.91 + glow * 0.4, alpha);
      ctx.stroke();
      return;
    }
    // Cull the three back-facing box faces; project eight vertices once instead of 24+.
    let corners = [],
      depths = [],
      projected = [];
    for (let x of [-1, 1])
      for (let y of [-1, 1])
        for (let z of [-1, 1]) {
          let v = this.point(m, x, y, z),
            q = sub(v, this.camera),
            d = dot(q, this.forward);
          corners.push(v);
          depths.push(d);
          projected.push(
            d > 0.16
              ? [
                  this.w / 2 + (dot(q, this.right) * this.f) / d,
                  this.h / 2 - (dot(q, this.up) * this.f) / d,
                  d,
                ]
              : null,
          );
        }
    let eye = sub(this.camera, [m[12], m[13], m[14]]),
      lx = dot(eye, [m[0], m[1], m[2]]) / (sx * sx || 1),
      ly = dot(eye, [m[4], m[5], m[6]]) / (sy * sy || 1),
      lz = dot(eye, [m[8], m[9], m[10]]) / (sz * sz || 1);
    let faces = [
        [0, 1, 3, 2],
        [4, 6, 7, 5],
        [0, 4, 5, 1],
        [2, 3, 7, 6],
        [0, 2, 6, 4],
        [1, 5, 7, 3],
      ],
      visible = [lx < -1, lx > 1, ly < -1, ly > 1, lz < -1, lz > 1],
      lights = [0.75, 0.9, 0.48, 1.12, 0.68, 0.94];
    let polys = [];
    for (let i = 0; i < 6; i++) {
      if (!visible[i] && visible.some(Boolean)) continue;
      let ids = faces[i],
        pts;
      if (ids.every((j) => projected[j])) pts = ids.map((j) => projected[j]);
      else {
        let clipped = [],
          near = 0.16;
        for (let k = 0; k < 4; k++) {
          let j = ids[k],
            n = ids[(k + 1) % 4],
            a = corners[j],
            b = corners[n],
            da = depths[j],
            db = depths[n];
          if (da >= near) clipped.push(a);
          if (da >= near !== db >= near) {
            let q = (near - da) / (db - da);
            clipped.push(a.map((v, k) => v + (b[k] - v) * q));
          }
        }
        pts = clipped.map((v) => this.project(v));
      }
      if (pts.length < 3 || pts.some((v) => !v)) continue;
      const polygon = /** @type {number[][]} */ (pts);
      let d = polygon.reduce((a, b) => a + b[2], 0) / polygon.length;
      polys.push({ pts: polygon, d, i });
    }
    polys.sort((a, b) => b.d - a.d);
    for (let { pts, i } of polys) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let q of pts.slice(1)) ctx.lineTo(q[0], q[1]);
      ctx.closePath();
      ctx.fillStyle = this.color(col, lights[i] + glow * 0.4, alpha);
      ctx.fill();
      if (i === 3 && pattern > 0 && sx > 2 && sz > 2 && sy < 0.1) this.drawSurface(o, pts);
    }
  }
  // Surface detail is painted into CourtBackdrop, so a stationary court reuses it.
  // It uses the same material codes as WebGL and is clipped to the actual floor face.
  /** @param {ProjectedObject} object @param {number[][]} points */
  drawSurface({ m, col, pattern, sx, sz }, points) {
    const ctx = this.ctx;
    if (!ctx || this.quality === 'low') return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const point of points.slice(1)) ctx.lineTo(point[0], point[1]);
    ctx.closePath();
    ctx.clip();
    /** @param {number} x @param {number} z */
    const project = (x, z) => this.project(this.point(m, x / sx, 1.005, z / sz));
    /** @param {number[]} a @param {number[]} b */
    const stroke = (a, b) => {
      const p = project(a[0], a[1]),
        q = project(b[0], b[1]);
      if (!p || !q) return;
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
    };
    if (pattern === 1) {
      ctx.beginPath();
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = this.color(col, 0.45, 0.2);
      let row = 0;
      for (let x = -sx; x <= sx; x += 0.45) {
        stroke([x, -sz], [x, sz]);
        for (let z = -sz + (row % 3) * 1.1; z < sz; z += 3.8)
          stroke([x, z], [Math.min(sx, x + 0.45), z]);
        row++;
      }
      ctx.stroke();
    } else if (pattern === 3) {
      ctx.beginPath();
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = this.color(col, 0.55, 0.13);
      for (let z = -sz + 3.4; z < sz; z += 3.4) stroke([-sx, z], [sx, z]);
      ctx.stroke();
    } else {
      // Sparse, deterministic aggregate marks: no per-frame random shimmer.
      ctx.beginPath();
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = this.color(col, 0.55, 0.14);
      for (let i = 0; i < 60; i++) {
        const x = (((i * 0.61803398875) % 1) * 2 - 1) * sx;
        const z = (((i * 0.41421356237) % 1) * 2 - 1) * sz;
        stroke([x, z], [x + 0.035, z + 0.035]);
      }
      ctx.stroke();
      if (pattern === 4) {
        const low = Math.min(...points.map((p) => p[1])),
          high = Math.max(...points.map((p) => p[1]));
        const sheen = ctx.createLinearGradient(0, low, 0, Math.max(low + 1, high));
        sheen.addColorStop(0, this.color(this.sky, 1.5, 0.18));
        sheen.addColorStop(0.4, this.color(this.sky, 1.25, 0.04));
        sheen.addColorStop(1, this.color(this.sky, 0.8, 0));
        ctx.fillStyle = sheen;
        ctx.fillRect(0, low, this.w, high - low);
      }
    }
    ctx.restore();
  }
  /** @param {number} x @param {number} z @param {number} r */
  shadow(x, z, r) {
    let p = this.project([x, 0.025, z]);
    if (!p) return;
    let a = this.project([x + r, 0.025, z]),
      b = this.project([x, 0.025, z + r]);
    if (!a || !b) return;
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.beginPath();
    ctx.ellipse(
      p[0],
      p[1],
      Math.max(1, Math.abs(a[0] - p[0])),
      Math.max(1, Math.abs(b[1] - p[1])),
      0,
      0,
      TAU,
    );
    let rx = Math.max(1, Math.abs(a[0] - p[0]));
    let grad = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], rx);
    grad.addColorStop(0, '#06132270');
    grad.addColorStop(1, '#06132200');
    ctx.fillStyle = grad;
    ctx.fill();
  }
  /** @param {import('./scene.js').SceneFrame} frame @param {import('./camera.js').CourtCamera} camera @param {string} quality @param {number} adaptiveScale */
  render(frame, camera, quality, adaptiveScale) {
    const ctx = this.ctx;
    if (!ctx || !this.backdrop) return;
    const { w, h } = this.resize(quality, adaptiveScale);
    this.camera = camera.eye;
    this.quality = quality;
    const { forward, right, up } = camera.basis;
    this.forward = forward;
    this.right = right;
    this.up = up;
    this.f = h / (2 * Math.tan(PI / 6.2));
    const court = frame.court;
    this.sky = C(court.theme.sky);
    const nearObjects = this.backdrop.draw(
      ctx,
      court,
      camera,
      quality,
      w,
      h,
      (background, base, distant) => {
        this.ctx = background;
        try {
          this.queue = [];
          for (const o of base) {
            this.draw(o.kind, o.m, o.col, o.glow, o.alpha, o.pattern);
            const item = this.queue.pop();
            if (item) this.drawObject(item);
          }
          for (const o of distant) this.draw(o.kind, o.m, o.col, o.glow, o.alpha, o.pattern);
          this.queue.sort((a, b) => b.depth - a.depth);
          for (const o of this.queue) this.drawObject(o);
        } finally {
          this.ctx = ctx;
        }
      },
    );
    this.queue = [];
    for (const o of nearObjects) this.draw(o.kind, o.m, o.col, o.glow, o.alpha, o.pattern);
    for (const o of frame.objects) {
      if ('radius' in o) this.shadow(o.x, o.z, o.radius);
      else this.draw(o.kind, o.m, o.col, o.glow, o.alpha, o.pattern);
    }
    this.queue.sort((a, b) => b.depth - a.depth);
    for (let o of this.queue) this.drawObject(o);
  }

  /** @param {string} quality @param {number} adaptiveScale */
  resize(quality, adaptiveScale) {
    const size = resizeCanvas(this.canvas, quality, adaptiveScale, true);
    this.w = size.w;
    this.h = size.h;
    return size;
  }

  dispose() {
    this.backdrop?.dispose();
    this.backdrop = undefined;
    this.queue = [];
    this.ctx = null;
  }
}
