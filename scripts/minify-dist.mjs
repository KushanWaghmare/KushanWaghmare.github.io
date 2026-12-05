import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuildPath = require.resolve('esbuild', {
  paths: ['node_modules', 'node_modules/vite/node_modules'],
});
const esbuild = require(esbuildPath);

let before = 0;
let after = 0;
let count = 0;

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith('.js')) {
      const src = fs.readFileSync(full, 'utf8');
      before += Buffer.byteLength(src);
      const res = esbuild.transformSync(src, { minify: true, loader: 'js' });
      fs.writeFileSync(full, res.code);
      after += Buffer.byteLength(res.code);
      count++;
    }
  }
}

walk('dist/shared');
const pct = before > 0 ? Math.round((1 - after / before) * 100) : 0;
console.log(
  `Minified ${count} JS files: ${(before / 1024).toFixed(1)} KB -> ${(after / 1024).toFixed(1)} KB (${pct}% smaller)`
);
