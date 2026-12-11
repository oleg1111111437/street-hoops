const simulation = new URL('../../public/simulation.js', import.meta.url).href;

/** @type {import('node:module').LoadHook} */
export async function load(url, context, next) {
  if (url !== simulation) return next(url, context);
  return {
    format: 'module',
    shortCircuit: true,
    source: `
      export * from '${simulation}?original';
      import { step as play } from '${simulation}?original';
      export function step(game, inputs) {
        play(game, inputs);
        const winner = globalThis[Symbol.for('street-hoops.test.finish')];
        if (game.practice || winner === undefined) return;
        delete globalThis[Symbol.for('street-hoops.test.finish')];
        game.phase = 'over';
        game.winner = winner;
        game.score = winner === 0 ? [11, 0] : [0, 11];
      }`,
  };
}
