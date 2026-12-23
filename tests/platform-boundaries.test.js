import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix as path } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { bundleOptions, firefoxManifest } from '../scripts/bundles.ts';

const root = new URL('../', import.meta.url);
const chromeFiles = ['action', 'bookmarks', 'events', 'index', 'runtime', 'storage', 'tabs', 'views', 'windows'];
const firefoxFiles = ['events', 'index', 'runtime', 'storage', 'tabs'];
const sharedFiles = ['commands', 'storage', 'tab-opening-order', 'views'];
const typeModules = new Set(['@platform/contracts', '@platform/command-types']);

function entries(dir) {
  return readdirSync(new URL(dir, root), { recursive: true }).map(name => name.replaceAll('\\', '/')).sort();
}

test('platform has the exact on-disk layout and four explicit aliases', () => {
  assert.deepEqual(entries('platform'), [
    'chrome', ...chromeFiles.map(name => 'chrome/' + name + '.js'),
    'firefox', ...firefoxFiles.map(name => 'firefox/' + name + '.ts'),
    'shared', ...sharedFiles.map(name => 'shared/' + name + '.js'),
    'shared/command-types.d.ts', 'shared/contracts.d.ts', 'shared/driver.d.ts', 'index.js',
  ].sort());
  const { paths } = JSON.parse(readFileSync(new URL('tsconfig.json', root), 'utf8')).compilerOptions;
  assert.deepEqual(Object.fromEntries(Object.entries(paths).filter(([key]) => key.startsWith('@platform'))), {
    '@platform': ['./platform/index.js'],
    '@platform/driver': ['./platform/shared/driver.d.ts'],
    '@platform/contracts': ['./platform/shared/contracts.d.ts'],
    '@platform/command-types': ['./platform/shared/command-types.d.ts'],
  });
});

test('shared TypeScript resolves the driver contract and only target projects load browser APIs', () => {
  const base = fileURLToPath(root).replaceAll('\\', '/');
  const { paths } = JSON.parse(readFileSync(new URL('tsconfig.json', root), 'utf8')).compilerOptions;
  for (const [file, driver, types, adapters] of [
    ['tsconfig.json', './platform/shared/driver.d.ts', [], []],
    [bundleOptions('chrome').tsconfig, './platform/chrome/index.js', ['chrome'], ['chrome']],
    [bundleOptions('firefox').tsconfig, './platform/firefox/index.ts', ['firefox-webext-browser'], ['firefox']],
  ]) {
    const { config, error } = ts.readConfigFile(base + file, ts.sys.readFile);
    assert.equal(error, undefined);
    const { options, fileNames, errors } = ts.parseJsonConfigFileContent(config, ts.sys, base);
    assert.deepEqual(errors, [], file);
    assert.deepEqual(options.types, types, file);
    assert.deepEqual(options.paths, { ...paths, '@platform/driver': [driver] }, file);
    const included = ['chrome', 'firefox'].filter(name =>
      fileNames.some(path => path.startsWith(base + 'platform/' + name + '/')));
    assert.deepEqual(included, adapters, file);
    for (const name of sharedFiles) {
      const source = base + 'platform/shared/' + name + '.js';
      assert.ok(fileNames.includes(source), source);
      const { resolvedModule } = ts.resolveModuleName('@platform/driver', source, options, ts.sys);
      assert.equal(resolvedModule?.resolvedFileName, path.join(base, driver), file);
    }
  }
});

test('the public platform loads without a browser and exports exactly the twelve runtime names', async () => {
  for (const name of ['chrome', 'browser', 'window', 'document']) assert.equal(name in globalThis, false, name);
  const api = await import('@platform');
  assert.deepEqual(Object.keys(api).sort(), [
    'ActionService', 'BookmarkService', 'RuntimeService', 'StorageService', 'TabsService',
    'ViewsService', 'WindowsService', 'coordinateView', 'getTabOpeningOrder', 'registerCommands',
    'registerTabOpeningOrder', 'runCommand',
  ]);
});

function allowed(file, name, typeOnly) {
  const target = name.startsWith('.') ? path.join(path.dirname(file), name) : path.normalize(name.replace(/^@/, ''));
  if (file.startsWith('core/')) return target.startsWith('core/');
  if (!file.startsWith('platform/')) {
    if (!/^platform(?:[/?#]|$)/.test(target) && !name.startsWith('@platform/')) return true;
    return typeOnly ? typeModules.has(name) : name === '@platform';
  }

  if (file === 'platform/index.js') {
    return !typeOnly && (name === '@platform/driver' || sharedFiles.some(key => name === './shared/' + key + '.js'));
  }
  if (typeOnly) return typeModules.has(name) || name === '@core/types';
  if (file.endsWith('.d.ts')) return false;
  if (file.startsWith('platform/shared/')) return name === '@platform/driver';
  return ['platform/chrome/', 'platform/firefox/'].some(dir =>
    file.startsWith(dir) && name.startsWith('./') && target.startsWith(dir));
}

// A default import or any value specifier makes the declaration a runtime dependency.
function typeOnly(node) {
  if (ts.isJSDocImportTag(node) || node.isTypeOnly || node.importClause?.isTypeOnly) return true;
  const bindings = node.importClause?.namedBindings ?? node.exportClause;
  return !node.importClause?.name && bindings?.elements?.length > 0 && bindings.elements.every(item => item.isTypeOnly);
}

function violations(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const errors = [];
  const testCode = /^(tests|scripts)\//.test(file);
  const nativeGlobal = file.startsWith('platform/chrome/') ? 'chrome'
    : file.startsWith('platform/firefox/') ? 'browser' : null;

  function checkImport(name, types = false) {
    if (!allowed(file, name, types)) errors.push(name);
  }

  if (file === 'platform/index.js') {
    for (const statement of tree.statements) {
      if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier ||
          !statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
        errors.push('only explicit named re-exports are allowed');
      }
    }
  }

  function visit(node) {
    if (!testCode && (ts.isIdentifier(node) ||
        (ts.isStringLiteralLike(node) && ts.isElementAccessExpression(node.parent)))) {
      if ((node.text === 'chrome' || node.text === 'browser') && node.text !== nativeGlobal) errors.push(node.text);
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isJSDocImportTag(node)) {
      if (node.moduleSpecifier) checkImport(node.moduleSpecifier.text, typeOnly(node));
    } else if (ts.isImportTypeNode(node)) {
      checkImport(node.argument.literal.text, true);
    } else if (ts.isExternalModuleReference(node)) {
      checkImport(node.expression.text, node.parent.isTypeOnly);
    } else if (ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.text === 'require')) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) checkImport(arg.text);
      else if (!testCode) errors.push('non-literal import');
    }
    // TypeScript stores JSDoc separately from the ordinary syntax children.
    node.jsDoc?.forEach(visit);
    ts.forEachChild(node, visit);
  }

  visit(tree);
  return errors;
}

test('core stays independent and extension code only uses the public platform modules', () => {
  for (const dir of ['core', 'application', 'background', 'popup', 'platform', 'tests', 'scripts']) {
    for (const name of entries(dir)) {
      const file = dir + '/' + name;
      if (!/\.[cm]?[jt]s$/.test(file)) continue;
      const source = readFileSync(new URL(file, root), 'utf8');
      assert.deepEqual(violations(file, source), [], file);
    }
  }
});

test('boundary check covers types, JSDoc, relative paths, re-exports and globals', () => {
  assert.deepEqual(violations('core/test.js', "import '@platform/tabs'"), ['@platform/tabs']);
  assert.deepEqual(violations('popup/test.ts', "import type { X } from '@platform/driver'"), ['@platform/driver']);
  assert.deepEqual(violations('popup/test.js', `
    /** @import { T } from '@platform/chrome/tabs' */
    /** @type {import('../platform/chrome/storage').Preferences} */
    const prefs = browser.storage.local;
    /** @param {chrome.tabs.Tab} tab */
    function select(tab) { globalThis['chrome'].tabs.get(tab.id); }
    export * from '../platform/chrome/index.js';
    import('@platform/driver');
    const url = 'chrome://history';
  `).sort(), [
    '@platform/chrome/tabs', '../platform/chrome/storage', 'browser', 'chrome', 'chrome',
    '../platform/chrome/index.js', '@platform/driver',
  ].sort());
});

test('platform imports respect the direction of the driver, shared code and type dependencies', () => {
  for (const [file, source] of [
    ['platform/index.js', "export { runCommand } from './shared/commands.js'"],
    ['platform/index.js', "export { TabsService } from '@platform/driver'"],
    ['platform/shared/storage.js', "import { storage } from '@platform/driver'"],
    ['platform/chrome/tabs.js', "import { listen } from './events.js'; chrome.tabs.query({})"],
    ['platform/firefox/index.ts', "import { listen } from './events.ts'; browser.tabs.query({})"],
    ['popup/app.ts', "import type { TabEvent } from '@platform/contracts'"],
    ['popup/app.ts', "import { type SortUndo } from '@platform/command-types'"],
    ['popup/app.js', "/** @import { ManagerView } from '@platform/contracts' */\nimport { runCommand } from '@platform'"],
  ]) assert.deepEqual(violations(file, source), [], source);

  for (const [file, source, specifier] of [
    ['core/test.js', "import '@platform'", '@platform'],
    ['core/test.ts', "import type { TabChanges } from '@platform/contracts'", '@platform/contracts'],
    ['core/test.js', "import '@core/../platform/index.js'", '@core/../platform/index.js'],
    ['popup/app.js', "import { storage } from '@platform/driver'", '@platform/driver'],
    ['application/test.js', "require('../platform/shared/storage.js')", '../platform/shared/storage.js'],
    ['background/index.js', "export * from '../platform/index.js'", '../platform/index.js'],
    ['platform/shared/views.js', "import '@platform'", '@platform'],
    ['platform/shared/views.js', "import('../index.js')", '../index.js'],
    ['platform/shared/storage.js', "import '../chrome/storage.js'", '../chrome/storage.js'],
    ['platform/shared/commands.js', "import '@platform/chrome/runtime'", '@platform/chrome/runtime'],
    ['platform/chrome/index.js', "export * from '../shared/views.js'", '../shared/views.js'],
    ['platform/chrome/index.js', "export * from '../firefox/index.ts'", '../firefox/index.ts'],
    ['platform/firefox/index.ts', "import '../chrome/tabs.js'", '../chrome/tabs.js'],
    ['platform/firefox/tabs.ts', 'chrome.tabs.query({})', 'chrome'],
    ['platform/chrome/tabs.js', 'globalThis["browser"].tabs', 'browser'],
    ['platform/shared/storage.js', 'browser.storage', 'browser'],
    ['platform/shared/views.js', "import '../firefox/runtime.ts'", '../firefox/runtime.ts'],
    ['popup/app.js', "import { TabEvent } from '@platform/contracts'", '@platform/contracts'],
    ['popup/app.ts', "import { type TabEvent, X } from '@platform/contracts'", '@platform/contracts'],
    ['application/test.js', "export * from '@platform/command-types'", '@platform/command-types'],
    ['tests/test.js', "import('@platform/commands')", '@platform/commands'],
  ]) assert.deepEqual(violations(file, source), [specifier], source);

  for (const name of [...sharedFiles, 'action', 'bookmarks', 'runtime', 'tabs', 'windows']) {
    assert.deepEqual(violations('popup/app.js', "import '@platform/" + name + "'"), ['@platform/' + name]);
  }
});

test('the shared build accepts an in-memory driver without either browser adapter', async () => {
  const entryPoints = ['background/index.js', 'popup/app.js', 'popup/inactive.js'];
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
  const { metafile } = await build({
    entryPoints,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'chrome' + manifest.minimum_chrome_version,
    tsconfig: 'tsconfig.json',
    outdir: 'dist',
    write: false,
    metafile: true,
    plugins: [{
      name: 'in-memory-driver',
      setup(builder) {
        builder.onResolve({ filter: /^@platform\/driver$/ }, () => ({ path: 'driver', namespace: 'mock' }));
        builder.onLoad({ filter: /^driver$/, namespace: 'mock' }, () => ({
          contents: `
            export const ActionService = {}, BookmarkService = {}, RuntimeService = {};
            export const TabsService = {}, ViewsService = {}, WindowsService = {};
            export const storage = {}, messaging = {};
          `,
        }));
      },
    }],
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('mock:driver'));
  assert.ok(inputs.includes('platform/index.js'));
  for (const name of sharedFiles) assert.ok(inputs.includes('platform/shared/' + name + '.js'), name);
  assert.deepEqual(inputs.filter(file => /^platform\/(chrome|firefox)\//.test(file)), []);
  assert.deepEqual(Object.values(metafile.outputs).map(output => output.entryPoint).sort(), entryPoints);
});

test('each real build resolves only its own driver and all three extension entries', async () => {
  for (const target of ['chrome', 'firefox']) {
    const options = bundleOptions(target);
    const { metafile, outputFiles } = await build({ ...options, write: false, sourcemap: false,
      metafile: true, logLevel: 'silent' });
    const adapterFiles = Object.keys(metafile.inputs).filter(name => /^platform\/(chrome|firefox)\//.test(name));
    const expected = target === 'chrome' ? chromeFiles.map(key => 'platform/chrome/' + key + '.js')
      : firefoxFiles.map(key => 'platform/firefox/' + key + '.ts');
    assert.deepEqual(adapterFiles.sort(), expected.sort());
    assert.deepEqual(Object.values(metafile.outputs).map(file => file.entryPoint).sort(), [
      'background/index.js', 'popup/app.js', 'popup/inactive.js',
    ]);
    for (const file of outputFiles) assert.deepEqual(ts.preProcessFile(file.text).importedFiles, []);
  }
  assert.deepEqual(firefoxManifest.permissions, ['tabs', 'bookmarks', 'storage']);
  assert.deepEqual(firefoxManifest.background, { scripts: ['dist/background/index.js'], type: 'module' });
  assert.deepEqual(firefoxManifest.sidebar_action, { default_panel: 'popup/app.html', open_at_install: false });
  for (const key of ['minimum_chrome_version', 'side_panel', 'host_permissions']) {
    assert.equal(key in firefoxManifest, false);
  }
  assert.ok(firefoxManifest.browser_specific_settings.gecko.id);
});
