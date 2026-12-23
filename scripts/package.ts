import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { bundleOptions, firefoxManifest, type Target } from './bundles.ts';

async function packageExtension(target: Target) {
  const root = join('build', target);
  const options = bundleOptions(target);
  const { metafile, outputFiles } = await build({
    ...options,
    outdir: join(root, 'dist'),
    sourcemap: false,
    write: false,
    metafile: true,
  });
  const drivers = new Set(
    Object.keys(metafile.inputs)
      .map((file) => /^platform\/(chrome|firefox)\//.exec(file)?.[1])
      .filter(Boolean),
  );
  if (drivers.size !== 1 || !drivers.has(target)) throw new Error('Wrong adapter in ' + target + ' bundle');

  // Each target owns its output directory. Leave sibling packages and previews alone.
  await rm(root, { recursive: true, force: true });
  await mkdir(join(root, 'popup'), { recursive: true });
  for (const file of outputFiles) {
    await mkdir(dirname(file.path), { recursive: true });
    await writeFile(file.path, file.contents);
  }
  for (const path of ['icons', 'popup/styles', 'popup/inactive.html']) {
    await cp(path, join(root, path), { recursive: true });
  }
  if (target === 'chrome') {
    await cp('manifest.json', join(root, 'manifest.json'));
    await cp('popup/app.html', join(root, 'popup/app.html'));
  } else {
    await writeFile(join(root, 'manifest.json'), JSON.stringify(firefoxManifest, null, 2) + '\n');
    const html = await readFile('popup/app.html', 'utf8');
    await writeFile(
      join(root, 'popup/app.html'),
      html
        .replace('>Side panel<', '>Sidebar<')
        .replace('Show blank tabs and all chrome:// pages', 'Show blank tabs and Firefox pages'),
    );
  }
}

const target = process.argv[2];
if (target === 'all') {
  await Promise.all([packageExtension('chrome'), packageExtension('firefox')]);
} else if (target === 'chrome' || target === 'firefox') {
  await packageExtension(target);
} else {
  throw new Error('Expected chrome, firefox or all');
}
