import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

const sourceRoutes = new Map([
  ['/index.html', 'index.html'],
  ['/style.css', 'style.css'],
  ['/game.js', 'game.js'],
  ['/simulation.js', 'simulation.js'],
  ['/render.js', 'render.js'],
  ['/motion.js', 'motion.js'],
  ['/competitive.js', 'competitive.js'],
  ['/performance.js', 'performance.js'],
  ['/career.js', 'shared/training.js'],
  ['/shared/training.js', 'shared/training.js'],
  ['/progress.js', 'progress.js'],
  ['/shared/protocol.js', 'shared/protocol.js'],
]);
for (const name of [
  'ai',
  'ball-physics',
  'command',
  'config',
  'defense',
  'events',
  'match-rules',
  'movement',
  'offense',
  'possession',
  'roster',
  'state',
]) {
  const file = 'shared/game/' + name + '.js';
  sourceRoutes.set('/' + file, file);
}
for (const path of [
  'assets/athlete.js',
  'assets/athlete-low.js',
  'graphics/athlete-renderer.js',
  'graphics/athlete-sculpt.js',
  'graphics/athlete-resource.js',
  'graphics/athlete-rig.js',
  'graphics/rig-math.js',
  'client/arcade.js',
  'client/playgama.js',
  'client/audio-output.js',
  'client/crazygames-ads.js',
  'client/build-info.js',
  'client/dialog-focus.js',
  'client/settings.js',
  'client/resolution-policy.js',
  'client/play-feedback.js',
  'client/storage.js',
  'shared/ranked-economy.js',
  'shared/settings.js',
  'graphics/camera.js',
  'graphics/context.js',
  'graphics/characters.js',
  'graphics/court-cache.js',
  'graphics/court-themes.js',
  'graphics/court.js',
  'graphics/effects.js',
  'graphics/geometry.js',
  'graphics/meshes.js',
  'graphics/player-model.js',
  'graphics/quality.js',
  'graphics/scene.js',
  'graphics/software-renderer.js',
  'graphics/webgl-renderer.js',
  'shared/content/chapters.js',
  'shared/content/drills.js',
  'shared/content/moves.js',
  'client/account.js',
  'client/api.js',
  'client/app.js',
  'client/crazygames-lifecycle.js',
  'client/crazygames-user.js',
  'client/crazygames-session.js',
  'client/crazygames-friends.js',
  'client/touch-input.js',
  'client/instant-replay.js',
  'client/audio-cues.js',
  'client/frame-loop.js',
  'client/input.js',
  'client/local-runtime.js',
  'client/match.js',
  'client/navigation.js',
  'client/ranked.js',
  'client/snapshot-view.js',
  'client/transport.js',
  'client/screens/account.js',
  'client/screens/hud.js',
  'client/screens/home.js',
  'client/screens/online.js',
  'client/screens/settings.js',
  'client/screens/solo.js',
  'client/screens/story-presentation.js',
  'client/screens/store.js',
  'client/screens/ui.js',
  'styles/tokens.css',
  'styles/base.css',
  'styles/components.css',
  'styles/screens.css',
  'styles/responsive.css',
  'styles/menu.css',
  'styles/story.css',
  'styles/play.css',
])
  sourceRoutes.set('/' + path, path);
const builtEntrypoints = new Set(['/index.html', '/style.css', '/game.js']);
const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2'],
]);
const buildPath = /^(?:\/[a-z\d][a-z\d_.-]*)+$/i;

/** @param {string} base @param {string} webBase */
export function createStaticFiles(base, webBase) {
  /** @param {string} pathname */
  return async (pathname) => {
    const route = pathname === '/' ? '/index.html' : pathname;
    const type = types.get(path.extname(route));
    if (!type) return null;

    if (base !== webBase && buildPath.test(route)) {
      try {
        const root = await realpath(webBase);
        const file = await realpath(path.join(root, route.slice(1)));
        if (!file.startsWith(root + path.sep)) return null;
        return { data: await readFile(file), type };
      } catch (error) {
        if (builtEntrypoints.has(route)) throw error;
        if (!(
          error instanceof Error &&
          'code' in error &&
          (error.code === 'ENOENT' || error.code === 'ENOTDIR')
        ))
          throw error;
      }
    }

    const sourceFile = sourceRoutes.get(route);
    return sourceFile ? { data: await readFile(path.join(base, sourceFile)), type } : null;
  };
}
