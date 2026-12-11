/** @typedef {import('./geometry.js').Primitive} Primitive */
/** @typedef {ReturnType<import('./court.js').buildCourt>|ReturnType<import('./court.js').buildNeighborhood>} Court */

export class CourtBackdrop {
  /** @type {Primitive[]|undefined} */
  source;
  base = /** @type {Primitive[]} */ ([]);
  distant = /** @type {Primitive[]} */ ([]);
  near = /** @type {Primitive[]} */ ([]);
  key = '';

  /** @param {Document} document */
  constructor(document) {
    this.canvas = document.createElement('canvas');
  }

  /**
   * @param {CanvasRenderingContext2D} context
   * @param {Court} court
   * @param {import('./camera.js').CourtCamera} camera
   * @param {string} quality
   * @param {number} w
   * @param {number} h
   * @param {(context: CanvasRenderingContext2D, base: Primitive[], distant: Primitive[]) => void} paint
   */
  draw(context, court, camera, quality, w, h, paint) {
    if (this.source !== court.objects) {
      this.source = court.objects;
      this.base = [];
      this.distant = [];
      this.near = [];
      for (const object of court.objects) {
        const layer =
          object.m[13] <= 0.09 ? this.base : object.m[14] < -9 ? this.distant : this.near;
        layer.push(object);
      }
      this.key = '';
    }
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.key = '';
    }
    const key = [w, h, quality, court.id, ...camera.eye, ...camera.target]
      .map((value) => (typeof value === 'number' ? Math.round(value * 100) : value))
      .join('|');
    if (this.key !== key) {
      const bg = this.canvas.getContext('2d', { alpha: false });
      if (!bg) throw Error('No supported court backdrop context');
      const gradient = bg.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, court.theme.sky);
      gradient.addColorStop(1, court.theme.ground);
      bg.fillStyle = gradient;
      bg.fillRect(0, 0, w, h);
      paint(bg, this.base, this.distant);
      this.key = key;
    }
    context.drawImage(this.canvas, 0, 0);
    return this.near;
  }

  dispose() {
    this.canvas.width = this.canvas.height = 0;
    this.source = undefined;
    this.base = [];
    this.distant = [];
    this.near = [];
    this.key = '';
  }
}
