import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix as path } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import manifest from '../../manifest.json' with { type: 'json' };
import sharedConfig from '../../tsconfig.json' with { type: 'json' };
import type { Commands } from '@platform/command-types';
import { build } from 'esbuild';
import ts from 'typescript';
import { bundleOptions, firefoxManifest } from '../../scripts/bundles.ts';

const root = new URL('../../', import.meta.url);
const chromeFiles = [
  'action',
  'bookmarks',
  'events',
  'index',
  'runtime',
  'storage',
  'tabs',
  'views',
  'windows',
];
const firefoxFiles = ['events', 'index', 'runtime', 'storage', 'tabs'];
const sharedFiles = ['commands', 'storage', 'tab-opening-order', 'views'];
const typeModules = new Set(['@platform/contracts', '@platform/command-types']);

function entries(dir: string) {
  return readdirSync(new URL(dir, root), { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .sort();
}

void test('platform has the exact on-disk layout and four explicit aliases', () => {
  assert.deepEqual(
    entries('platform'),
    [
      'chrome',
      ...chromeFiles.map((name) => 'chrome/' + name + '.ts'),
      'firefox',
      ...firefoxFiles.map((name) => 'firefox/' + name + '.ts'),
      'shared',
      ...sharedFiles.map((name) => 'shared/' + name + '.ts'),
      'shared/command-types.d.ts',
      'shared/contracts.d.ts',
      'shared/driver.d.ts',
      'index.ts',
    ].sort(),
  );
  const { paths } = sharedConfig.compilerOptions;
  assert.deepEqual(Object.fromEntries(Object.entries(paths).filter(([key]) => key.startsWith('@platform'))), {
    '@platform': ['./platform/index.ts'],
    '@platform/driver': ['./platform/shared/driver.d.ts'],
    '@platform/contracts': ['./platform/shared/contracts.d.ts'],
    '@platform/command-types': ['./platform/shared/command-types.d.ts'],
  });
});

void test('shared TypeScript resolves the driver contract and only target projects load browser APIs', () => {
  const base = fileURLToPath(root).replaceAll('\\', '/');
  const { paths } = sharedConfig.compilerOptions;
  for (const [file, driver, types, adapters] of [
    ['tsconfig.json', './platform/shared/driver.d.ts', [], []],
    [bundleOptions('chrome').tsconfig, './platform/chrome/index.ts', ['chrome'], ['chrome']],
    [
      bundleOptions('firefox').tsconfig,
      './platform/firefox/index.ts',
      ['firefox-webext-browser'],
      ['firefox'],
    ],
  ] as const) {
    const config = ts.readConfigFile(base + file, ts.sys.readFile);
    assert.equal(config.error, undefined);
    const { options, fileNames, errors } = ts.parseJsonConfigFileContent(config.config, ts.sys, base);
    assert.deepEqual(errors, [], file);
    assert.deepEqual(options.types, types, file);
    assert.deepEqual(options.paths, { ...paths, '@platform/driver': [driver] }, file);
    const included = ['chrome', 'firefox'].filter((name) =>
      fileNames.some((path) => path.startsWith(base + 'platform/' + name + '/')),
    );
    assert.deepEqual(included, adapters, file);
    for (const name of sharedFiles) {
      const source = base + 'platform/shared/' + name + '.ts';
      assert.ok(fileNames.includes(source), source);
      const { resolvedModule } = ts.resolveModuleName('@platform/driver', source, options, ts.sys);
      assert.equal(resolvedModule?.resolvedFileName, path.join(base, driver), file);
    }
  }
});

void test('worker handlers cover all eleven typed command names', () => {
  const expected = {
    'sort-tabs': true,
    'merge-windows': true,
    'move-to-window': true,
    'move-to-edge': true,
    'save-vault': true,
    'close-manager-tabs': true,
    'close-duplicates': true,
    'close-duplicate-group': true,
    'close-branch': true,
    'save-branch': true,
    'review-tabs': true,
  } satisfies Record<keyof Commands, true>;
  const names: string[] = [];
  for (const file of entries('background').filter((name) => name.endsWith('.ts'))) {
    const source = readFileSync(new URL('background/' + file, root), 'utf8');
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    function check(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'registerCommands'
      ) {
        const [handlers] = node.arguments;
        assert.ok(handlers && ts.isObjectLiteralExpression(handlers));
        for (const handler of handlers.properties) {
          assert.ok(handler.name && ts.isStringLiteral(handler.name));
          names.push(handler.name.text);
        }
      }
      ts.forEachChild(node, check);
    }
    check(tree);
  }
  assert.deepEqual(names.sort(), Object.keys(expected).sort());
});

void test('the public platform loads without a browser and exports exactly the twelve runtime names', async () => {
  for (const name of ['chrome', 'browser', 'window', 'document'])
    assert.equal(name in globalThis, false, name);
  const api = await import('@platform');
  assert.deepEqual(Object.keys(api).sort(), [
    'ActionService',
    'BookmarkService',
    'RuntimeService',
    'StorageService',
    'TabsService',
    'ViewsService',
    'WindowsService',
    'coordinateView',
    'getTabOpeningOrder',
    'registerCommands',
    'registerTabOpeningOrder',
    'runCommand',
  ]);
});

function allowed(file: string, name: string, typeOnly: boolean) {
  const target = name.startsWith('.')
    ? path.join(path.dirname(file), name)
    : path.normalize(name.replace(/^@/, ''));
  if (/^(core|popup|application|background|platform)\//.test(file)) {
    if (name.startsWith('.') && (!name.startsWith('./') || !name.endsWith('.ts'))) return false;
    if (name.startsWith('@') && /\.[cm]?[jt]s$/.test(name)) return false;
  }
  if (file.startsWith('core/')) return target.startsWith('core/');
  if (file.startsWith('application/') && /^(popup|background)\//.test(target)) return false;
  if (file.startsWith('popup/') && target.startsWith('background/')) return false;
  if (target.startsWith('popup/features/')) {
    if (file.startsWith('popup/ui/')) return false;
    if (file.startsWith('popup/features/') && file.split('/')[2] !== target.split('/')[2]) return false;
  }
  if (file.startsWith('background/') && target.startsWith('popup/')) return false;
  if (!file.startsWith('platform/')) {
    if (!/^platform(?:[/?#]|$)/.test(target) && !name.startsWith('@platform/')) return true;
    return typeOnly ? typeModules.has(name) : name === '@platform';
  }

  if (file === 'platform/index.ts') {
    return (
      !typeOnly &&
      (name === '@platform/driver' || sharedFiles.some((key) => name === './shared/' + key + '.ts'))
    );
  }
  if (typeOnly) return typeModules.has(name) || name === '@core/types';
  if (file.endsWith('.d.ts')) return false;
  if (file.startsWith('platform/shared/')) return name === '@platform/driver';
  return ['platform/chrome/', 'platform/firefox/'].some(
    (dir) => file.startsWith(dir) && name.startsWith('./') && target.startsWith(dir),
  );
}

// A default import or any value specifier makes the declaration a runtime dependency.
function typeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration | ts.JSDocImportTag) {
  if (ts.isJSDocImportTag(node)) return true;
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (clause?.isTypeOnly) return true;
    if (clause?.name || !clause?.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
    const { elements } = clause.namedBindings;
    return elements.length > 0 && elements.every((item) => item.isTypeOnly);
  }
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  return (
    !!clause &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((item) => item.isTypeOnly)
  );
}

function violations(file: string, source: string, record?: (name: string, typeOnly: boolean) => void) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const errors: string[] = [];
  const testCode = /^(tests|scripts)\//.test(file);
  const nativeGlobal = file.startsWith('platform/chrome/')
    ? 'chrome'
    : file.startsWith('platform/firefox/')
      ? 'browser'
      : null;

  function checkImport(name: string, types = false) {
    record?.(name, types);
    if (!allowed(file, name, types)) errors.push(name);
  }

  if (file === 'platform/index.ts') {
    for (const statement of tree.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        !statement.moduleSpecifier ||
        !statement.exportClause ||
        !ts.isNamedExports(statement.exportClause)
      ) {
        errors.push('only explicit named re-exports are allowed');
      }
    }
  }

  function visit(node: ts.Node) {
    if (
      !testCode &&
      (ts.isIdentifier(node) || (ts.isStringLiteralLike(node) && ts.isElementAccessExpression(node.parent)))
    ) {
      if (
        file.startsWith('core/') &&
        ['document', 'window', 'navigator', 'localStorage', 'sessionStorage'].includes(node.text)
      )
        errors.push(node.text);
      if ((node.text === 'chrome' || node.text === 'browser') && node.text !== nativeGlobal)
        errors.push(node.text);
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isJSDocImportTag(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier))
        checkImport(node.moduleSpecifier.text, typeOnly(node));
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal))
        checkImport(node.argument.literal.text, true);
    } else if (ts.isExternalModuleReference(node)) {
      if (ts.isStringLiteral(node.expression) && ts.isImportEqualsDeclaration(node.parent))
        checkImport(node.expression.text, node.parent.isTypeOnly);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) checkImport(arg.text);
      else if (!testCode) errors.push('non-literal import');
    }
    // TypeScript stores JSDoc separately from the ordinary syntax children.
    if ('jsDoc' in node && Array.isArray(node.jsDoc)) node.jsDoc.forEach(visit);
    ts.forEachChild(node, visit);
  }

  visit(tree);
  return errors;
}

void test('core stays independent and extension code only uses the public platform modules', () => {
  for (const dir of ['core', 'application', 'background', 'popup', 'platform', 'tests', 'scripts']) {
    for (const name of entries(dir)) {
      const file = dir + '/' + name;
      assert.doesNotMatch(file, /\.[cm]?js$/);
      if (!file.endsWith('.ts')) continue;
      const source = readFileSync(new URL(file, root), 'utf8');
      assert.deepEqual(violations(file, source), [], file);
    }
  }
});

void test('boundary check covers types, JSDoc, relative paths, re-exports and globals', () => {
  assert.deepEqual(violations('core/test.ts', "import '@platform/tabs'"), ['@platform/tabs']);
  assert.deepEqual(violations('core/test.ts', "document.body; globalThis['window']; navigator.locks;"), [
    'document',
    'window',
    'navigator',
  ]);
  assert.deepEqual(violations('popup/test.ts', "import type { X } from '@platform/driver'"), [
    '@platform/driver',
  ]);
  assert.deepEqual(
    violations(
      'popup/test.ts',
      `
    /** @import { T } from '@platform/chrome/tabs' */
    /** @type {import('../platform/chrome/storage').Preferences} */
    const prefs = browser.storage.local;
    /** @param {chrome.tabs.Tab} tab */
    function select(tab) { globalThis['chrome'].tabs.get(tab.id); }
    export * from '../platform/chrome/index.ts';
    import('@platform/driver');
    const url = 'chrome://history';
  `,
    ).sort(),
    [
      '@platform/chrome/tabs',
      '../platform/chrome/storage',
      'browser',
      'chrome',
      'chrome',
      '../platform/chrome/index.ts',
      '@platform/driver',
    ].sort(),
  );
});

void test('platform imports respect the direction of the driver, shared code and type dependencies', () => {
  for (const [file, source] of [
    ['platform/index.ts', "export { runCommand } from './shared/commands.ts'"],
    ['platform/index.ts', "export { TabsService } from '@platform/driver'"],
    ['platform/shared/storage.ts', "import { storage } from '@platform/driver'"],
    ['platform/chrome/tabs.ts', "import { listen } from './events.ts'; chrome.tabs.query({})"],
    ['platform/firefox/index.ts', "import { listen } from './events.ts'; browser.tabs.query({})"],
    ['popup/app.ts', "import type { TabEvent } from '@platform/contracts'"],
    ['popup/app.ts', "import { type SortUndo } from '@platform/command-types'"],
    [
      'popup/app.ts',
      "/** @import { ManagerView } from '@platform/contracts' */\nimport { runCommand } from '@platform'",
    ],
  ] as const)
    assert.deepEqual(violations(file, source), [], source);

  for (const [file, source, specifier] of [
    ['core/test.ts', "import '@platform'", '@platform'],
    ['popup/app.ts', "import '@background/operations'", '@background/operations'],
    ['background/index.ts', "import '@popup/commands'", '@popup/commands'],
    ['application/test.ts', "import '@popup/ui/elements'", '@popup/ui/elements'],
    ['application/test.ts', "import type { T } from '@background/actions'", '@background/actions'],
    [
      'popup/ui/lists/types.d.ts',
      "import type { T } from '@popup/features/manager/tab-tree'",
      '@popup/features/manager/tab-tree',
    ],
    ['popup/ui/test.ts', "export * from '@popup/features/dedup/list'", '@popup/features/dedup/list'],
    ['popup/features/dedup/list.ts', "import '@popup/features/manager/list'", '@popup/features/manager/list'],
    [
      'popup/features/vault/panel.ts',
      "type T = import('@popup/features/dedup/list').T",
      '@popup/features/dedup/list',
    ],
    ['application/test.ts', "import '../core/filters.ts'", '../core/filters.ts'],
    ['popup/app.ts', "import '@core/urls.ts'", '@core/urls.ts'],
    ['core/test.ts', "import './urls.js'", './urls.js'],
    ['core/test.ts', "import type { TabChanges } from '@platform/contracts'", '@platform/contracts'],
    ['core/test.ts', "import '@core/../platform/index.ts'", '@core/../platform/index.ts'],
    ['popup/app.ts', "import { storage } from '@platform/driver'", '@platform/driver'],
    ['application/test.ts', "require('../platform/shared/storage.ts')", '../platform/shared/storage.ts'],
    ['background/index.ts', "export * from '../platform/index.ts'", '../platform/index.ts'],
    ['platform/shared/views.ts', "import '@platform'", '@platform'],
    ['platform/shared/views.ts', "import('../index.ts')", '../index.ts'],
    ['platform/shared/storage.ts', "import '../chrome/storage.ts'", '../chrome/storage.ts'],
    ['platform/shared/commands.ts', "import '@platform/chrome/runtime'", '@platform/chrome/runtime'],
    ['platform/chrome/index.ts', "export * from '../shared/views.ts'", '../shared/views.ts'],
    ['platform/chrome/index.ts', "export * from '../firefox/index.ts'", '../firefox/index.ts'],
    ['platform/firefox/index.ts', "import '../chrome/tabs.ts'", '../chrome/tabs.ts'],
    ['platform/firefox/tabs.ts', 'chrome.tabs.query({})', 'chrome'],
    ['platform/chrome/tabs.ts', 'globalThis["browser"].tabs', 'browser'],
    ['platform/shared/storage.ts', 'browser.storage', 'browser'],
    ['platform/shared/views.ts', "import '../firefox/runtime.ts'", '../firefox/runtime.ts'],
    ['popup/app.ts', "import { TabEvent } from '@platform/contracts'", '@platform/contracts'],
    ['popup/app.ts', "import { type TabEvent, X } from '@platform/contracts'", '@platform/contracts'],
    ['application/test.ts', "export * from '@platform/command-types'", '@platform/command-types'],
    ['tests/test.ts', "import('@platform/commands')", '@platform/commands'],
  ] as const)
    assert.deepEqual(violations(file, source), [specifier], source);

  for (const name of [...sharedFiles, 'action', 'bookmarks', 'runtime', 'tabs', 'windows']) {
    assert.deepEqual(violations('popup/app.ts', "import '@platform/" + name + "'"), ['@platform/' + name]);
  }
});

void test('the shared build accepts an in-memory driver without either browser adapter', async () => {
  const entryPoints = ['background/index.ts', 'popup/app.ts', 'popup/inactive.ts', 'popup/styles/app.css'];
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
    plugins: [
      {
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
      },
    ],
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('mock:driver'));
  assert.ok(inputs.includes('platform/index.ts'));
  for (const name of sharedFiles) assert.ok(inputs.includes('platform/shared/' + name + '.ts'), name);
  assert.deepEqual(
    inputs.filter((file) => /^platform\/(chrome|firefox)\//.test(file)),
    [],
  );
  assert.deepEqual(
    Object.values(metafile.outputs)
      .map((output) => output.entryPoint)
      .sort(),
    entryPoints,
  );
});

void test('each build uses its own driver and emits three scripts and one shared stylesheet', async () => {
  for (const target of ['chrome', 'firefox'] as const) {
    const options = bundleOptions(target);
    const { metafile, outputFiles } = await build({
      ...options,
      write: false,
      sourcemap: false,
      metafile: true,
      logLevel: 'silent',
    });
    const adapterFiles = Object.keys(metafile.inputs).filter((name) =>
      /^platform\/(chrome|firefox)\//.test(name),
    );
    const expected =
      target === 'chrome'
        ? chromeFiles.map((key) => 'platform/chrome/' + key + '.ts')
        : firefoxFiles.map((key) => 'platform/firefox/' + key + '.ts');
    assert.deepEqual(adapterFiles.sort(), expected.sort());
    assert.deepEqual(
      Object.values(metafile.outputs)
        .map((file) => file.entryPoint)
        .sort(),
      ['background/index.ts', 'popup/app.ts', 'popup/inactive.ts', 'popup/styles/app.css'],
    );
    assert.deepEqual(Object.keys(metafile.outputs).sort(), [
      'dist/background/index.js',
      'dist/popup/app.js',
      'dist/popup/inactive.js',
      'dist/popup/styles/app.css',
    ]);
    for (const file of outputFiles) {
      if (file.path.endsWith('.css')) {
        assert.doesNotMatch(file.text, /@import/);
        for (const rule of ['.manager-header', '.recommendation-marker', '.setting-row', '@media']) {
          assert.ok(file.text.includes(rule), rule);
        }
      } else assert.deepEqual(ts.preProcessFile(file.text).importedFiles, []);
    }
  }
  assert.deepEqual(firefoxManifest.permissions, ['tabs', 'bookmarks', 'storage']);
  assert.deepEqual(firefoxManifest.background, { scripts: ['dist/background/index.js'], type: 'module' });
  assert.deepEqual(firefoxManifest.sidebar_action, {
    default_panel: 'popup/app.html',
    open_at_install: false,
  });
  for (const key of ['minimum_chrome_version', 'side_panel', 'host_permissions']) {
    assert.equal(key in firefoxManifest, false);
  }
  assert.ok(firefoxManifest.browser_specific_settings.gecko.id);
});

type Dependency = { target: string; types: boolean };

function assertAcyclic(graph: Map<string, Dependency[]>, includeTypes: boolean) {
  const done = new Set<string>();
  const stack = new Set<string>();
  function visit(file: string) {
    if (done.has(file)) return;
    assert.ok(!stack.has(file), 'Cycle: ' + [...stack, file].join(' -> '));
    stack.add(file);
    for (const { target, types } of graph.get(file) ?? []) {
      if (includeTypes || !types) visit(target);
    }
    stack.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
}

void test('cycle detection includes mixed runtime and type edges', () => {
  const graph = new Map([
    ['a', [{ target: 'b', types: true }]],
    ['b', [{ target: 'a', types: false }]],
  ]);
  assertAcyclic(graph, false);
  assert.throws(() => assertAcyclic(graph, true), /a -> b -> a/);
  graph.set('a', [{ target: 'b', types: false }]);
  assert.throws(() => assertAcyclic(graph, false), /a -> b -> a/);
});

for (const configFile of [
  'tsconfig.json',
  bundleOptions('chrome').tsconfig,
  bundleOptions('firefox').tsconfig,
]) {
  void test(configFile + ' has no cycles in runtime or combined type and runtime dependencies', () => {
    const base = fileURLToPath(root).replaceAll('\\', '/');
    const config = ts.readConfigFile(base + configFile, ts.sys.readFile);
    assert.equal(config.error, undefined);
    const { options, fileNames, errors } = ts.parseJsonConfigFileContent(config.config, ts.sys, base);
    assert.deepEqual(errors, []);
    const graph = new Map<string, Dependency[]>();
    for (const source of fileNames) {
      const file = path.relative(base, source);
      const edges: Dependency[] = [];
      graph.set(file, edges);
      violations(file, readFileSync(source, 'utf8'), (name, types) => {
        const { resolvedModule } = ts.resolveModuleName(name, source, options, ts.sys);
        assert.ok(resolvedModule, file + ' cannot resolve ' + name);
        edges.push({ target: path.relative(base, resolvedModule.resolvedFileName), types });
      });
    }
    assertAcyclic(graph, false);
    assertAcyclic(graph, true);
  });
}
