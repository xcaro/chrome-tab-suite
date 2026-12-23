import { build, context } from 'esbuild';
import { bundleOptions } from './scripts/bundles.ts';

const options = bundleOptions('chrome');
if (process.argv.includes('--benchmark')) options.entryPoints.push('application/bookmark-cache.ts');

if (process.argv.includes('--watch')) {
  const builder = await context(options);
  await builder.watch();
} else {
  await build(options);
}
