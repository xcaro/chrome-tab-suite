import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import manifest from '../../manifest.json' with { type: 'json' };
import ts from 'typescript';
import { registerActionMode } from '@background/action-mode';
import { createFilterState } from '@core/filters';
import { parseDomainLevels } from '@core/urls';
import { installChrome, installGlobal, required, type Changes } from '../helpers/fixtures.ts';

void test('pasted addresses keep the path and optional query or fragment', () => {
  const filter = createFilterState();
  filter.add('https://github.com/org/Repo?tab=readme#intro');
  assert.equal(filter.shouldProcess('https://github.com/org/Repo?tab=readme#intro'), true);
  assert.equal(filter.shouldProcess('https://github.com/org/Repo?tab=readme#different'), false);
  assert.equal(filter.shouldProcess('https://github.com/org/other'), false);
  assert.equal(filter.shouldProcess('https://github.com/org/repo?tab=readme#intro'), false);
});

void test('domain grouping handles private, wildcard, and exception PSL rules', () => {
  assert.equal(parseDomainLevels('img.project.blogspot.com').root, 'project.blogspot.com');
  assert.equal(parseDomainLevels('a.example.foo.ck').root, 'example.foo.ck');
  assert.equal(parseDomainLevels('a.www.ck').root, 'www.ck');
  assert.equal(parseDomainLevels('www.example.com.').sub, null);
});

void test('toolbar applies native side panel behavior and scopes preference updates to sync storage', async (t) => {
  let listener: ((updates: Changes, area: string) => unknown) | undefined;
  let mode = 'sidepanel';
  const changes: (boolean | string)[] = [];
  installChrome(t, {
    storage: {
      sync: { get: async () => ({ uiMode: mode }) },
      onChanged: {
        addListener(fn) {
          listener = fn;
        },
      },
    },
    runtime: { onStartup: { addListener() {} } },
    sidePanel: { setPanelBehavior: async (options) => changes.push(options.openPanelOnActionClick) },
    action: { setPopup: async (options) => changes.push(options.popup) },
  });
  await registerActionMode();
  mode = 'popup';
  await required(listener)({ uiMode: { newValue: mode } }, 'local');
  await required(listener)({ uiMode: { newValue: mode } }, 'sync');
  assert.deepEqual(changes, [true, '', false, 'popup/app.html']);
});

void test('the declared Chrome baseline has valid extension entry points', () => {
  assert.equal(manifest.minimum_chrome_version, '114');
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['tabs', 'bookmarks', 'storage', 'sidePanel']);
  assert.equal('host_permissions' in manifest, false);
  assert.equal(manifest.background.service_worker, 'dist/background/index.js');
  assert.equal(manifest.side_panel.default_path, 'popup/app.html');
  for (const entry of [
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    ...Object.values(manifest.icons),
  ]) {
    assert.ok(readFileSync(new URL('../../' + entry, import.meta.url)).length);
  }
});

void test('Chrome loads self-contained popup, inactive and service worker bundles', () => {
  const manifestUrl = new URL('../../manifest.json', import.meta.url);
  const panelUrl = new URL(manifest.side_panel.default_path, manifestUrl);
  const html = readFileSync(panelUrl, 'utf8');
  const script = html.match(/<script\b[^>]*\bsrc="([^"]+)"/);
  assert.ok(script, 'Missing popup entry point');
  assert.equal(manifest.background.type, 'module');
  const worker = new URL(manifest.background.service_worker, manifestUrl);
  const inactive = new URL('inactive.html', panelUrl);
  for (const entry of [panelUrl, inactive]) {
    const styles = [
      ...readFileSync(entry, 'utf8').matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g),
    ];
    assert.deepEqual(
      styles.map((match) => match[1]),
      ['../dist/popup/styles/app.css'],
    );
    const css = readFileSync(new URL(required(styles[0]?.[1]), entry), 'utf8');
    assert.ok(css.length);
    assert.doesNotMatch(css, /@import/);
  }
  const inactiveScript = readFileSync(inactive, 'utf8').match(/<script\b[^>]*\bsrc="([^"]+)"/);
  assert.equal(script[1], '../dist/popup/app.js');
  assert.equal(inactiveScript?.[1], '../dist/popup/inactive.js');
  for (const url of [worker, new URL(script[1], panelUrl), new URL(inactiveScript[1], inactive)]) {
    // Node's tsx loader can resolve aliases that Chrome cannot.
    const source = readFileSync(url, 'utf8');
    assert.ok(source.length, url.pathname);
    assert.deepEqual(ts.preProcessFile(source).importedFiles, [], url.pathname);
  }
});

void test('the popup element types match every static ID and tag in the shared document', () => {
  const html = readFileSync(new URL('../../popup/app.html', import.meta.url), 'utf8');
  const types = readFileSync(new URL('../../popup/ui/element-types.d.ts', import.meta.url), 'utf8');
  const elements = new Map<string, string>();
  for (const [, tag, id] of html.matchAll(/<([\w-]+)[^>]*?\sid=["']([^"']+)["']/g)) {
    assert.ok(id && tag);
    assert.ok(!elements.has(id), `Duplicate ID ${id}`);
    elements.set(id, tag);
  }

  const declared = new Map<string, string>();
  for (const [, tag, ids] of types.matchAll(/^\s*(\w+):([^;]+);/gm)) {
    for (const [, id] of required(ids).matchAll(/'([^']+)'/g)) {
      assert.ok(id && tag);
      assert.ok(!declared.has(id), `Duplicate declaration for ${id}`);
      declared.set(id, tag);
    }
  }
  assert.deepEqual(declared, elements);
});

void test('a displaced panel waits for its own window and ignores outdated focus checks', async (t) => {
  let focusChanged: ((id: number) => unknown) | undefined;
  let closed = 0;
  type Owner = { id: number; focused: boolean };
  let owner: Owner | Promise<Owner> = { id: 1, focused: false };
  installGlobal(t, 'window', { close: () => closed++ });
  installChrome(t, {
    extension: { getViews: () => [] },
    windows: {
      WINDOW_ID_NONE: -1,
      getCurrent: async () => owner,
      onFocusChanged: {
        addListener(listener) {
          focusChanged = listener;
        },
      },
    },
  });
  await import('@popup/inactive');
  await required(focusChanged)(2);
  assert.equal(closed, 0);

  const { resolve: resolveOwner, promise } = Promise.withResolvers<Owner>();
  owner = promise;
  const firstCheck = required(focusChanged)(1);
  await required(focusChanged)(-1);
  owner = { id: 1, focused: true };
  resolveOwner(owner);
  await firstCheck;
  assert.equal(closed, 0);
  await required(focusChanged)(1);
  assert.equal(closed, 1);
});
