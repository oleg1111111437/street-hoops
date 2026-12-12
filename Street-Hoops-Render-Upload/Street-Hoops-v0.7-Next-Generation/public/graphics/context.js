/** @typedef {{profile: 'preferred'|'compatible', attributes: WebGLContextAttributes,
 * result: 'created'|'unavailable'|'exception', error?: string}} ContextAttempt */
/** @typedef {{attempts: ContextAttempt[], creationErrors: string[]}} ContextDiagnostics */

/** @returns {ContextDiagnostics} */
export function createContextDiagnostics() {
  return { attempts: [], creationErrors: [] };
}

/** @param {HTMLCanvasElement} canvas @param {ContextDiagnostics} diagnostics */
export function createContextProbe(canvas, diagnostics) {
  const onCreationError = (/** @type {Event} */ event) => {
    const message =
      'statusMessage' in event && typeof event.statusMessage === 'string'
        ? event.statusMessage
        : '';
    // Keep browser messages separate: a rejected first request can recover on the next one.
    diagnostics.creationErrors.push(message.slice(0, 500));
    if (diagnostics.creationErrors.length > 8) diagnostics.creationErrors.shift();
  };
  canvas.addEventListener('webglcontextcreationerror', onCreationError);

  return {
    create() {
      for (const profile of /** @type {const} */ (['preferred', 'compatible'])) {
        const preferred = profile === 'preferred';
        /** @type {ContextAttempt} */
        const attempt = {
          profile,
          attributes: {
            antialias: true,
            alpha: false,
            powerPreference: preferred ? 'high-performance' : 'default',
            failIfMajorPerformanceCaveat: preferred,
          },
          result: 'unavailable',
        };
        try {
          const gl = canvas.getContext('webgl', attempt.attributes);
          if (gl) {
            attempt.result = 'created';
            return gl;
          }
          // A null context has not selected a canvas backend. Retry once with normal defaults.
        } catch (error) {
          attempt.result = 'exception';
          attempt.error = String(error instanceof Error ? error.message : error).slice(0, 500);
          // Preserve the application's existing fresh-canvas recovery for exceptions.
          throw error;
        } finally {
          diagnostics.attempts.push(attempt);
          if (diagnostics.attempts.length > 8) diagnostics.attempts.shift();
        }
      }
      return null;
    },
    dispose() {
      canvas.removeEventListener('webglcontextcreationerror', onCreationError);
    },
  };
}

/** @param {WebGLRenderingContext|undefined} gl */
export function readGraphicsDriver(gl) {
  if (!gl)
    return {
      renderer: 'Canvas 2D',
      softwareWebGL: null,
      hardwareAccelerationNote: 'Canvas 2D fallback active. WebGL is not drawing this scene.',
    };
  let renderer = 'WebGL (driver unavailable)';
  try {
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    if (typeof name === 'string' && name) renderer = name;
  } catch {
    // Driver introspection can be unavailable even while a WebGL context is active.
  }
  const softwareWebGL =
    /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render driver|\bwarp\b/i.test(
      renderer,
    )
      ? true
      : null;
  return {
    renderer,
    softwareWebGL,
    hardwareAccelerationNote: softwareWebGL
      ? 'Browser reports a software WebGL renderer; this is not physical GPU acceleration.'
      : 'WebGL active. Physical GPU acceleration is not independently verified.',
  };
}
