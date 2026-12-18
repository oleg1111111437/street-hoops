import { CourtCamera } from './graphics/camera.js';
import { createContextDiagnostics, createContextProbe } from './graphics/context.js';
import { THEMES } from './graphics/court-themes.js';
import { sceneDetail } from './graphics/quality.js';
import { SceneBuilder } from './graphics/scene.js';
import { SoftwareRenderer } from './graphics/software-renderer.js';
import { WebGLRenderer } from './graphics/webgl-renderer.js';

export { THEMES };

// Application-facing composition. Both adapters draw the same scene contract.
export class Renderer {
  scene = new SceneBuilder();
  camera = new CourtCamera();
  quality = 'high';
  adaptiveScale = 1;
  yaw = 0;
  /** @type {import('./graphics/camera.js').CameraPreview|null} */
  preview = null;
  /** @type {import('./graphics/scene.js').SceneMarker[]} */
  markers = [];
  /** @type {ReturnType<typeof createContextProbe>|undefined} */
  contextProbe;

  /** @param {HTMLCanvasElement} canvas @param {boolean} [software]
   * @param {import('./graphics/context.js').ContextDiagnostics} [contextDiagnostics] */
  constructor(canvas, software = false, contextDiagnostics = createContextDiagnostics()) {
    this.canvas = canvas;
    this.software = software;
    this.contextDiagnostics = contextDiagnostics;
    this.initialize();
    if (this.software) this.quality = 'medium';
  }

  initialize() {
    if (this.backend) return;
    if (!this.software)
      this.contextProbe = createContextProbe(this.canvas, this.contextDiagnostics);
    try {
      const gl = this.contextProbe?.create() ?? null;
      this.software = !gl;
      this.backend = gl ? new WebGLRenderer(this.canvas, gl) : new SoftwareRenderer(this.canvas);
      this.backend.initialize();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  get capabilities() {
    return this.backend?.capabilities;
  }

  get gl() {
    return this.backend instanceof WebGLRenderer ? this.backend.gl : undefined;
  }

  get themeKey() {
    return this.scene.court.id;
  }

  /** @param {keyof typeof THEMES} key */
  setTheme(key) {
    this.scene.setCourt(key);
  }

  /** @param {Parameters<SceneBuilder['setNeighborhood']>[0]} locations */
  setNeighborhood(locations) {
    this.scene.setNeighborhood(locations);
  }

  /** @param {number} x @param {number} y @param {number} z */
  worldLabel(x, y, z) {
    return this.camera.projectLabel([x, y, z], this.canvas.clientWidth, this.canvas.clientHeight);
  }

  /** @param {Parameters<SceneBuilder['resetEvents']>[0]} state */
  resetEvents(state) {
    this.scene.resetEvents(state);
  }

  /** @param {Parameters<SceneBuilder['observeEvents']>[0]} state */
  observeEvents(state) {
    this.scene.observeEvents(state);
  }

  /** @param {Parameters<SceneBuilder['build']>[0]} state @param {readonly Record<string, unknown>[]} [styles] @param {import('./graphics/camera.js').CameraPreview|null} [replayCamera] */
  render(state, local = 0, styles = [], replayCamera = null) {
    if (!this.backend) return;
    const frame = this.scene.build(
      state,
      local,
      styles,
      sceneDetail(
        this.quality,
        this.backend.capabilities.compact,
        this.backend instanceof WebGLRenderer,
      ),
      this.markers,
    );
    const camera = this.camera.follow(
      frame.focus,
      frame.team,
      frame.court.neighborhood,
      this.yaw,
      replayCamera ?? this.preview,
      performance.now(),
    );
    this.backend.render(frame, camera, this.quality, this.adaptiveScale);
  }

  resize() {
    return this.backend?.resize(this.quality, this.adaptiveScale);
  }

  reset() {
    this.dispose();
    this.initialize();
  }

  /** @param {HTMLCanvasElement} canvas */
  useSoftware(canvas) {
    this.dispose();
    this.canvas = canvas;
    this.software = true;
    this.initialize();
  }

  dispose() {
    this.contextProbe?.dispose();
    this.contextProbe = undefined;
    this.backend?.dispose();
    this.backend = undefined;
  }
}
