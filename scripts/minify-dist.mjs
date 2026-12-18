import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuildPath = require.resolve('esbuild', {
  paths: ['node_modules', 'node_modules/vite/node_modules'],
});
const esbuild = require(esbuildPath);

const CORE_SCRIPTS = [
  '/shared/data.js',
  '/shared/simulations/math/diffusion-math.js',
  '/shared/simulations/math/mobius-math.js',
  '/shared/simulations/math/lattice-math.js',
  '/shared/simulations/quantum/qsim-math.js',
  '/shared/simulations/blackhole/blackhole-physics.js',
  '/shared/simulations/canvas2d/slides.js',
  '/shared/simulations/core/thread-math.js',
  '/shared/simulations/core/gpu-thread-shaders.js',
  '/shared/simulations/core/gpu-thread-formations.js',
  '/shared/simulations/laniakea/LaniakeaFormation.js',
  '/shared/simulations/math/MathFormations.js',
  '/shared/simulations/physics/PhysicsFormations.js',
  '/shared/simulations/datascience/DataScienceFormation.js',
  '/shared/simulations/quant/QuantCrystalFormation.js',
  '/shared/simulations/cs/QuantumCSFormation.js',
  '/shared/simulations/contact/EarthMoonContactFormation.js',
  '/shared/simulations/core/gpu-thread.js',
];

const STAGE_SCRIPTS = [
  '/shared/simulations/stages/StageManager.js',
  '/shared/simulations/stages/ResearchManifoldStage.js',
  '/shared/simulations/stages/KerrBlackHoleStage.js',
  '/shared/simulations/stages/EarthMoonStage.js',
  '/shared/simulations/hyperspace/HyperspaceEngine.js',
  '/shared/simulations/hyperspace/SpacecraftController.js',
  '/shared/simulations/hyperspace/HyperspaceAudio.js',
  '/shared/simulations/hyperspace/HyperspaceJourneyController.js',
  '/shared/app.js',
];

const POINCARE_SCRIPT = '/shared/simulations/papers/PoincareBallStage.js';

let before = 0;
let after = 0;

function buildBundle(relPaths, outRel) {
  const joined = relPaths
    .map((rel) => {
      const full = path.join('dist', rel.slice(1));
      const src = fs.readFileSync(full, 'utf8');
      before += Buffer.byteLength(src);
      fs.unlinkSync(full);
      return src;
    })
    .join(';\n');

  const res = esbuild.transformSync(joined, { minify: true, loader: 'js' });
  const outPath = path.join('dist', outRel.slice(1));
  fs.writeFileSync(outPath, res.code);
  after += Buffer.byteLength(res.code);
  return crypto.createHash('sha256').update(res.code).digest('hex').slice(0, 8);
}

const coreHash = buildBundle(CORE_SCRIPTS, '/shared/core.bundle.js');
const stagesHash = buildBundle(STAGE_SCRIPTS, '/shared/stages.bundle.js');

// Minify the /papers-only stage in place
const poincarePath = path.join('dist', POINCARE_SCRIPT.slice(1));
if (fs.existsSync(poincarePath)) {
  const src = fs.readFileSync(poincarePath, 'utf8');
  before += Buffer.byteLength(src);
  const res = esbuild.transformSync(src, { minify: true, loader: 'js' });
  fs.writeFileSync(poincarePath, res.code);
  after += Buffer.byteLength(res.code);
}

// Rewrite script tags in all built HTML files
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const scriptTagRe = (rel) =>
  new RegExp(`<script[^>]*\\bsrc="${esc(rel)}(?:\\?[^"]*)?"[^>]*><\\/script>`, 'g');

function walkHtml(dir) {
  let updated = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      updated += walkHtml(full);
    } else if (entry.name.endsWith('.html')) {
      let html = fs.readFileSync(full, 'utf8');
      if (!html.includes('/shared/data.js')) continue;

      CORE_SCRIPTS.forEach((rel, idx) => {
        const rep = idx === 0 ? `<script defer src="/shared/core.bundle.js?v=${coreHash}"></script>` : '';
        html = html.replace(scriptTagRe(rel), rep);
      });
      STAGE_SCRIPTS.forEach((rel, idx) => {
        const rep =
          idx === STAGE_SCRIPTS.length - 1
            ? `<script defer src="/shared/stages.bundle.js?v=${stagesHash}"></script>`
            : '';
        html = html.replace(scriptTagRe(rel), rep);
      });
      fs.writeFileSync(full, html);
      updated++;
    }
  }
  return updated;
}

const htmlCount = walkHtml('dist');
const pct = before > 0 ? Math.round((1 - after / before) * 100) : 0;
console.log(
  `Bundled ${CORE_SCRIPTS.length + STAGE_SCRIPTS.length} scripts into 2 bundles (+1 lazy): ${(before / 1024).toFixed(1)} KB -> ${(after / 1024).toFixed(1)} KB (${pct}% smaller); updated ${htmlCount} HTML pages`
);
