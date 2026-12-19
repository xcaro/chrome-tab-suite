import { build, context } from 'esbuild';
import manifest from './manifest.json' with { type: 'json' };

const entryPoints = ['popup/app.js', 'background/index.js'];
// Only the browser benchmark imports the cache as a standalone module.
if (process.argv.includes('--benchmark')) entryPoints.push('application/bookmark-cache.js');

const options = {
  entryPoints,
  minify: true,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome' + manifest.minimum_chrome_version,
  tsconfig: 'tsconfig.json',
  outbase: '.',
  outdir: 'dist',
  sourcemap: true,
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const builder = await context(options);
  await builder.watch();
} else {
  await build(options);
}
