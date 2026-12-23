import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { registerActionMode } from '@background/action-mode';
import { createFilterState } from '@core/filters';
import { parseDomainLevels } from '@core/urls';

test('pasted addresses keep the path and optional query or fragment', () => {
  const filter = createFilterState();
  filter.add('https://github.com/org/Repo?tab=readme#intro');
  assert.equal(filter.shouldProcess('https://github.com/org/Repo?tab=readme#intro'), true);
  assert.equal(filter.shouldProcess('https://github.com/org/Repo?tab=readme#different'), false);
  assert.equal(filter.shouldProcess('https://github.com/org/other'), false);
  assert.equal(filter.shouldProcess('https://github.com/org/repo?tab=readme#intro'), false);
});

test('domain grouping handles private, wildcard, and exception PSL rules', () => {
  assert.equal(parseDomainLevels('img.project.blogspot.com').root, 'project.blogspot.com');
  assert.equal(parseDomainLevels('a.example.foo.ck').root, 'example.foo.ck');
  assert.equal(parseDomainLevels('a.www.ck').root, 'www.ck');
  assert.equal(parseDomainLevels('www.example.com.').sub, null);
});

test('toolbar applies native side panel behavior and scopes preference updates to sync storage', async t => {
  let listener;
  let mode = 'sidepanel';
  const changes = [];
  globalThis.chrome = {
    storage: {
      sync: { get: async () => ({ uiMode: mode }) },
      onChanged: { addListener(fn) { listener = fn; } },
    },
    runtime: { onStartup: { addListener() {} } },
    sidePanel: { setPanelBehavior: async options => changes.push(options.openPanelOnActionClick) },
    action: { setPopup: async options => changes.push(options.popup) },
  };
  t.after(() => { delete globalThis.chrome; });
  await registerActionMode();
  mode = 'popup';
  await listener({ uiMode: { newValue: mode } }, 'local');
  await listener({ uiMode: { newValue: mode } }, 'sync');
  assert.deepEqual(changes, [true, '', false, 'popup/app.html']);
});

test('the declared Chrome baseline has valid extension entry points', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
  assert.equal(manifest.minimum_chrome_version, '114');
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['tabs', 'bookmarks', 'storage', 'sidePanel']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.background.service_worker, 'dist/background/index.js');
  assert.equal(manifest.side_panel.default_path, 'popup/app.html');
  for (const entry of [manifest.background.service_worker, manifest.side_panel.default_path, ...Object.values(manifest.icons)]) {
    assert.ok(readFileSync(new URL('../' + entry, import.meta.url)).length);
  }
});

test('Chrome loads self-contained popup, inactive and service worker bundles', () => {
  const manifestUrl = new URL('../manifest.json', import.meta.url);
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));
  const panelUrl = new URL(manifest.side_panel.default_path, manifestUrl);
  const html = readFileSync(panelUrl, 'utf8');
  const script = html.match(/<script\b[^>]*\bsrc="([^"]+)"/);
  assert.ok(script, 'Missing popup entry point');
  assert.equal(manifest.background.type, 'module');
  const worker = new URL(manifest.background.service_worker, manifestUrl);
  const inactive = new URL('inactive.html', panelUrl);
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

test('the popup element types match every static ID and tag in the shared document', () => {
  const html = readFileSync(new URL('../popup/app.html', import.meta.url), 'utf8');
  const types = readFileSync(new URL('../popup/ui/element-types.d.ts', import.meta.url), 'utf8');
  const elements = new Map();
  for (const [, tag, id] of html.matchAll(/<([\w-]+)[^>]*?\sid=["']([^"']+)["']/g)) {
    assert.ok(!elements.has(id), `Duplicate ID ${id}`);
    elements.set(id, tag);
  }

  const declared = new Map();
  for (const [, tag, ids] of types.matchAll(/^\s*(\w+):([^;]+);/gm)) {
    for (const [, id] of ids.matchAll(/'([^']+)'/g)) {
      assert.ok(!declared.has(id), `Duplicate declaration for ${id}`);
      declared.set(id, tag);
    }
  }
  assert.deepEqual(declared, elements);
});

test('a displaced panel waits for its own window and ignores outdated focus checks', async t => {
  let focusChanged;
  let closed = 0;
  let owner = { id: 1, focused: false };
  globalThis.window = { close: () => closed++ };
  globalThis.chrome = {
    extension: { getViews: () => [] },
    windows: {
      WINDOW_ID_NONE: -1,
      getCurrent: async () => owner,
      onFocusChanged: { addListener(listener) { focusChanged = listener; } },
    },
  };
  t.after(() => { delete globalThis.window; delete globalThis.chrome; });
  await import('@popup/inactive');
  await focusChanged(2);
  assert.equal(closed, 0);

  let resolveOwner;
  owner = new Promise(resolve => { resolveOwner = resolve; });
  const firstCheck = focusChanged(1);
  await focusChanged(-1);
  owner = { id: 1, focused: true };
  resolveOwner(owner);
  await firstCheck;
  assert.equal(closed, 0);
  await focusChanged(1);
  assert.equal(closed, 1);
});
