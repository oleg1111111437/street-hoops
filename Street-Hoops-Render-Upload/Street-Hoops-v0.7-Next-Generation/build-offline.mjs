import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
let root = path.dirname(fileURLToPath(import.meta.url));
let get = (f) => readFile(path.join(root, 'public', f), 'utf8');
let [html, css, motion, sim, render, career, game, competitive, performance, progress] =
  await Promise.all(
    [
      'index.html',
      'style.css',
      'motion.js',
      'simulation.js',
      'render.js',
      'career.js',
      'game.js',
      'competitive.js',
      'performance.js',
      'progress.js',
    ].map(get),
  );
let strip = (s) =>
  s
    .replace(/import\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];\s*/g, '')
    .replace(/\bexport (const|function|class) /g, '$1 ');
let wrap = (name, code, imports, exports) =>
  `const ${name}=(()=>{${imports}\n${strip(code)}\nreturn {${exports}};})();`;
let motionExports =
    'MOVES,movePhase,moveBody,heldBall,localToWorld,worldToLocal,resetMotion,gaitUpdate,poseFor,blendMotion',
  simExports = 'createGame,step,aiInput,blankInput,TYPES,teamOf';
let careerExports =
  'ATTRIBUTES,COACHES,STAGES,DRILLS,CONES,SHOP,BADGES,HUB,createCareer,overall,unlockedBadges,currentStage,requirements,upgrade,cosmetics,purchase,modifiers,recordMatch,recordDrill,recover,advanceStage,acceptContract,talk,validateSave,startDrill,tickDrill';
let progExports = 'ATTRS,BUILD_BUDGET,CHAPTERS,ARCHETYPES,spent,buildModifiers,recommendation';
let chunks = [
  wrap('PROGRESS', progress, '', progExports),
  wrap('CAREER', career, '', careerExports),
  wrap('MOTION', motion, '', motionExports),
  wrap('COMPETITIVE', competitive, '', 'ITEMS,division,appearance,equippedStyle'),
  wrap('PERFORMANCE', performance, '', 'frameBudget,renderScale'),
  wrap('SIM', sim, `const {${motionExports}}=MOTION;`, simExports),
  wrap(
    'RENDER',
    render,
    'const {poseFor}=MOTION;const {renderScale}=PERFORMANCE;',
    'Renderer,THEMES',
  ),
  `const {${progExports}}=PROGRESS;const {DRILLS,CONES}=CAREER;const {${simExports}}=SIM;const {Renderer,THEMES}=RENDER;const {MOVES,movePhase,heldBall,localToWorld,gaitUpdate,blendMotion}=MOTION;const {ITEMS,division,appearance,equippedStyle}=COMPETITIVE;const {frameBudget,renderScale}=PERFORMANCE;\n${strip(game)}`,
];
let output = html
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace(
    '<script type="module" src="game.js"></script>',
    () => `<script type="module">${chunks.join('\n')}</script>`,
  );
await writeFile(path.join(root, 'Street-Hoops-Offline.html'), output);
console.log('Built standalone HTML');
