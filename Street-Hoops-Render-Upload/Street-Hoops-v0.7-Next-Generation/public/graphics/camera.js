import { PI, cross, dot, norm, sub } from './geometry.js';

/** @typedef {{angle: number, zoom: number, hero?: boolean, court?: boolean, replay?: boolean, dunk?: boolean, x?: number, z?: number}} CameraPreview */

export class CourtCamera {
  eye = [0, 5.6, 13];
  target = [0, 1, -2];
  /** @type {number|undefined} */
  lastFrame;

  /**
   * @param {{x: number, z: number}} focus
   * @param {boolean} team
   * @param {boolean} neighborhood
   * @param {number} yaw
   * @param {CameraPreview|null} preview
   * @param {number} now
   */
  follow(focus, team, neighborhood, yaw, preview, now) {
    const { x, z } = focus;
    const elapsed = Math.min(0.1, Math.max(0.001, (now - (this.lastFrame ?? now - 16.7)) / 1000));
    this.lastFrame = now;
    const blend = 1 - Math.exp(-elapsed * 5.4);
    let eye = [x * 0.48 + Math.sin(yaw) * 4.5, 4.9 + Math.abs(yaw) * 0.5, Math.max(4, z + 6.6)];
    let target = [x * 0.37, 1.45, Math.max(-4.2, z - 3.1)];
    if (team) {
      eye = [x * 0.22 + Math.sin(yaw) * 3.5, 8.4, 11.8 + z * 0.2];
      target = [0, 1.1, -1.7];
    }
    if (neighborhood) {
      eye = [x + Math.sin(yaw) * 4, 5.2, z + 7.7];
      target = [x, 1.0, z - 1.6];
    }
    if (preview) {
      const angle = preview.angle || 0;
      const zoom = preview.zoom || 3.7;
      if (preview.replay) {
        const cx = preview.x ?? x;
        const cz = preview.z ?? z;
        eye = [
          cx + Math.sin(angle) * zoom,
          preview.dunk ? 2.25 : 3.2 + zoom * 0.12,
          cz + Math.cos(angle) * zoom,
        ];
        target = [cx, preview.dunk ? 1.96 : 1.8, cz];
      } else if (preview.court) {
        // A composed venue view for the hub/gallery. Player inspection keeps
        // the close portrait camera, and gameplay never uses this branch.
        eye = [Math.sin(angle) * zoom, preview.hero ? 6.8 : 10.2, Math.cos(angle) * zoom];
        target = [preview.hero ? -2.6 : 0, 0.8, -3.2];
      } else {
        eye = [x + Math.sin(angle) * zoom, 1.65, z + Math.cos(angle) * zoom];
        target = [x - (preview.hero ? 0.7 : 0.65), 1.02, z];
      }
    }
    this.eye = this.eye.map((value, i) => value + (eye[i] - value) * blend);
    this.target = this.target.map((value, i) => value + (target[i] - value) * blend);
    return this;
  }

  get basis() {
    const forward = norm(sub(this.target, this.eye));
    const right = norm(cross(forward, [0, 1, 0]));
    return { forward, right, up: cross(right, forward) };
  }

  /** @param {number[]} point @param {number} w @param {number} h */
  projectLabel(point, w, h) {
    const { forward, right, up } = this.basis;
    const relative = sub(point, this.eye);
    const depth = dot(relative, forward);
    if (depth < 0.4) return null;
    const f = h / (2 * Math.tan(PI / 6.2));
    return [
      w / 2 + (dot(relative, right) * f) / depth,
      h / 2 - (dot(relative, up) * f) / depth,
      depth,
    ];
  }
}
