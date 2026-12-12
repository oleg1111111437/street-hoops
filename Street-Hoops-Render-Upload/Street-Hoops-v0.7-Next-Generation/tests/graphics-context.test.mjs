import assert from 'node:assert/strict';
import test from 'node:test';
import { Renderer } from '../public/render.js';
import { WebGLRenderer } from '../public/graphics/webgl-renderer.js';
import { createContextDiagnostics, readGraphicsDriver } from '../public/graphics/context.js';
import { graphicsLabel } from '../public/client/build-info.js';

/** @param {(attributes: WebGLContextAttributes) => object|null} request */
function contextCanvas(request) {
  const target = new EventTarget();
  /** @type {{type: string, attributes: WebGLContextAttributes}[]} */
  const calls = [];
  const canvas = /** @type {HTMLCanvasElement} */ (
    /** @type {unknown} */ (
      Object.assign(target, {
        ownerDocument: { createElement: () => ({}) },
        getContext(/** @type {string} */ type, /** @type {WebGLContextAttributes} */ attributes) {
          calls.push({ type, attributes });
          return type === '2d' ? {} : request(attributes);
        },
      })
    )
  );
  return {
    canvas,
    calls,
    creationError(/** @type {string} */ statusMessage) {
      canvas.dispatchEvent(
        Object.assign(new Event('webglcontextcreationerror'), { statusMessage }),
      );
    },
  };
}

test('a successful preferred context keeps the existing WebGL path and requests no retry', (t) => {
  // This checks the application's backend selection, not GPU drawing in a browser.
  t.mock.method(WebGLRenderer.prototype, 'initialize', () => {});
  const gl = {};
  const target = contextCanvas(() => gl);
  const renderer = new Renderer(target.canvas);
  assert.equal(renderer.gl, gl);
  assert.equal(renderer.software, false);
  assert.equal(renderer.capabilities?.backend, 'webgl');
  assert.deepEqual(target.calls, [
    {
      type: 'webgl',
      attributes: {
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: true,
      },
    },
  ]);
  assert.deepEqual(
    renderer.contextDiagnostics.attempts.map(({ result }) => result),
    ['created'],
  );
  renderer.dispose();
});

test('strict rejection recovers with one ordinary WebGL request and retains its reason separately', async (t) => {
  t.mock.method(WebGLRenderer.prototype, 'initialize', () => {});
  const gl = {};
  const target = contextCanvas((attributes) => {
    if (attributes.failIfMajorPerformanceCaveat) {
      target.creationError('Preferred context unavailable');
      return null;
    }
    return gl;
  });
  const renderer = new Renderer(target.canvas);
  assert.equal(renderer.gl, gl);
  assert.equal(renderer.software, false);
  assert.deepEqual(
    target.calls.map(({ type }) => type),
    ['webgl', 'webgl'],
  );
  assert.deepEqual(target.calls[1].attributes, {
    antialias: true,
    alpha: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
  });
  assert.deepEqual(
    renderer.contextDiagnostics.attempts.map(({ profile, result }) => ({ profile, result })),
    [
      { profile: 'preferred', result: 'unavailable' },
      { profile: 'compatible', result: 'created' },
    ],
  );
  assert.deepEqual(renderer.contextDiagnostics.creationErrors, ['Preferred context unavailable']);
  // Retain a delayed implementation message too, without replacing the active backend.
  await Promise.resolve();
  target.creationError('Late browser detail');
  assert.equal(renderer.capabilities?.backend, 'webgl');
  assert.deepEqual(renderer.contextDiagnostics.creationErrors, [
    'Preferred context unavailable',
    'Late browser detail',
  ]);
  renderer.dispose();
  target.creationError('After disposal');
  assert.equal(renderer.contextDiagnostics.creationErrors.length, 2);
});

test('two null WebGL requests keep the real Canvas 2D backend and preserve diagnostics across fallback', () => {
  const target = contextCanvas(() => null);
  const diagnostics = createContextDiagnostics();
  const renderer = new Renderer(target.canvas, false, diagnostics);
  assert.equal(renderer.software, true);
  assert.equal(renderer.gl, undefined);
  assert.equal(renderer.capabilities?.backend, 'canvas-2d');
  assert.deepEqual(
    target.calls.map(({ type }) => type),
    ['webgl', 'webgl', '2d'],
  );
  assert.deepEqual(
    diagnostics.attempts.map(({ result }) => result),
    ['unavailable', 'unavailable'],
  );
  for (let i = 0; i < 10; i++) target.creationError('x'.repeat(700));
  assert.equal(diagnostics.creationErrors.length, 8);
  assert.ok(diagnostics.creationErrors.every((message) => message.length === 500));
  const snapshot = structuredClone(diagnostics);
  const replacement = contextCanvas(() => {
    throw Error('Explicit fallback must not request WebGL');
  });
  renderer.useSoftware(replacement.canvas);
  target.creationError('Old canvas');
  assert.deepEqual(diagnostics, snapshot);
  assert.deepEqual(
    replacement.calls.map(({ type }) => type),
    ['2d'],
  );
  renderer.dispose();
});

test('context exceptions preserve the original error and history for fresh-canvas recovery', () => {
  const error = Error('Context creation exception');
  const target = contextCanvas(() => {
    target.creationError('Browser creation detail');
    throw error;
  });
  const diagnostics = createContextDiagnostics();
  assert.throws(
    () => new Renderer(target.canvas, false, diagnostics),
    (caught) => caught === error,
  );
  assert.deepEqual(
    target.calls.map(({ type }) => type),
    ['webgl'],
  );
  assert.equal(diagnostics.attempts[0].result, 'exception');
  assert.equal(diagnostics.attempts[0].error, error.message);
  const snapshot = structuredClone(diagnostics);
  target.creationError('Must be detached after constructor failure');
  const replacement = contextCanvas(() => {
    throw Error('Fresh software canvas must not request WebGL');
  });
  const fallback = new Renderer(replacement.canvas, true, diagnostics);
  assert.equal(fallback.capabilities?.backend, 'canvas-2d');
  assert.deepEqual(diagnostics, snapshot);
  fallback.dispose();
});

test('a WebGL resource failure cleans its observer and does not retry an already acquired context', (t) => {
  const error = Error('Shader compilation failed');
  t.mock.method(WebGLRenderer.prototype, 'initialize', () => {
    throw error;
  });
  const target = contextCanvas(() => ({}));
  const diagnostics = createContextDiagnostics();
  assert.throws(
    () => new Renderer(target.canvas, false, diagnostics),
    (caught) => caught === error,
  );
  assert.equal(target.calls.length, 1);
  assert.equal(diagnostics.attempts[0].result, 'created');
  target.creationError('After failed resource initialization');
  assert.deepEqual(diagnostics.creationErrors, []);
});

/** @param {string|null} name @param {boolean} [unmasked] */
function driver(name, unmasked = true) {
  return /** @type {WebGLRenderingContext} */ (
    /** @type {unknown} */ ({
      RENDERER: 1,
      getExtension: () => (unmasked ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
      getParameter: () => name,
    })
  );
}

test('driver reports identify software WebGL without inferring physical GPU from generic or hidden names', () => {
  for (const name of [
    'ANGLE (Google, Vulkan (SwiftShader Device), SwiftShader driver)',
    'llvmpipe (LLVM 17.0.6)',
    'Microsoft Basic Render Driver',
    'D3D11 WARP',
  ]) {
    const report = readGraphicsDriver(driver(name));
    assert.equal(report.renderer, name);
    assert.equal(report.softwareWebGL, true);
    assert.match(report.hardwareAccelerationNote, /software WebGL/);
  }
  for (const name of ['ANGLE (NVIDIA, GeForce RTX)', 'WebKit WebGL', null]) {
    const report = readGraphicsDriver(driver(name, false));
    assert.equal(report.softwareWebGL, null);
    assert.match(report.hardwareAccelerationNote, /not independently verified/);
  }
  const canvas = readGraphicsDriver(undefined);
  assert.equal(canvas.renderer, 'Canvas 2D');
  assert.equal(canvas.softwareWebGL, null);
  assert.match(canvas.hardwareAccelerationNote, /not drawing this scene/);
  const blocked = driver(null);
  blocked.getExtension = () => {
    throw Error('Driver introspection unavailable');
  };
  assert.equal(readGraphicsDriver(blocked).renderer, 'WebGL (driver unavailable)');
  const label = graphicsLabel({
    ...readGraphicsDriver(driver('SwiftShader')),
    renderPath: 'WebGL',
    quality: 'high',
    resolution: [1280, 720],
    canvasCss: [1280, 720],
    effectiveDpr: [1, 1],
    dpr: 1,
  });
  assert.match(label, /software WebGL/);
  assert.match(label, /not physical GPU acceleration/);
});
