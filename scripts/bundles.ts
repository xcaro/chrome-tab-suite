import type { BuildOptions } from 'esbuild';
import manifest from '../manifest.json' with { type: 'json' };

export type Target = 'chrome' | 'firefox';

export const firefoxManifest = {
  manifest_version: manifest.manifest_version,
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  icons: manifest.icons,
  action: manifest.action,
  permissions: ['tabs', 'bookmarks', 'storage'],
  background: { scripts: [manifest.background.service_worker], type: 'module' },
  sidebar_action: { default_panel: manifest.side_panel.default_path, open_at_install: false },
  browser_specific_settings: {
    gecko: {
      id: '{3d106383-e219-4ed9-950a-4640a163c500}',
      strict_min_version: '153.9.0',
      data_collection_permissions: { required: ['none'] },
    },
  },
};

export function bundleOptions(target: Target) {
  const firefox = target === 'firefox';
  return {
    entryPoints: ['popup/app.ts', 'popup/inactive.ts', 'background/index.ts', 'popup/styles/app.css'],
    minify: true,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: firefox ? 'firefox153' : 'chrome' + manifest.minimum_chrome_version,
    tsconfig: `tsconfig.${target}.json`,
    outbase: '.',
    outdir: 'dist',
    sourcemap: true,
    logLevel: 'info',
  } satisfies BuildOptions;
}
