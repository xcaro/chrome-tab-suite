import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '../core/filters.js';
import { getDuplicateGroups } from '../core/duplicates.js';
import { closeDuplicateGroups, closeEntireDuplicateGroup } from '../popup/usecases/dedupe-tabs.js';
import { saveVault } from '../popup/usecases/save-vault.js';

const url = 'https://example.com/work';

function mockChrome(t, value) {
  globalThis.chrome = value;
  t.after(() => { delete globalThis.chrome; });
}

function event() {
  return {
    listeners: [],
    addListener(listener) { this.listeners.push(listener); },
    dispatch(...values) { return Promise.all(this.listeners.map(listener => listener(...values))); },
  };
}

test('Auto Dedup receives cold-start events, serializes a group, and protects pinned/active copies', async t => {
  let completeSettings;
  const preferences = new Promise(resolve => { completeSettings = resolve; });
  const updated = event();
  const tabs = [
    { id: 1, url },
    { id: 2, url },
    { id: 3, url, active: true },
    { id: 4, url, pinned: true },
    { id: 5, url, incognito: true },
    { id: 6, url: url + '/second' },
    { id: 7, url: url + '/second' },
  ];
  const live = new Map(tabs.map(tab => [tab.id, tab]));
  mockChrome(t, {
    storage: { local: { get: () => preferences }, onChanged: event() },
    tabs: {
      onCreated: event(), onUpdated: updated,
      query: async () => [...live.values()],
      remove: async ids => ids.forEach(id => live.delete(id)),
    },
  });
  const { registerAutoDedup } = await import('../background/features/auto-dedup.js');
  registerAutoDedup();
  const started = Promise.all(tabs.map(tab => updated.dispatch(tab.id, { status: 'complete' }, tab)));
  completeSettings({ autoDetect: true, keepNewest: true, enabledFeatures: {} });
  await started;
  assert.deepEqual([...live.keys()], [3, 4, 5, 7]);
});

test('manual Dedup ignores navigated tabs and reports a rejected remove', async t => {
  const selected = [1, 2, 3, 4].map(id => ({ id, url }));
  const calls = [];
  const live = selected.map(tab => tab.id === 2 ? { ...tab, pendingUrl: url + '/later' } : tab);
  mockChrome(t, { tabs: {
    query: async () => live,
    remove: async ([id]) => {
      calls.push(id);
      if (id === 3) throw new Error('Tab unavailable');
    },
  } });
  assert.deepEqual(await closeDuplicateGroups([selected], { keepNewest: true }), {
    closed: 1, skipped: 1, failed: 1,
  });
  assert.deepEqual(calls, [1, 3]);
  assert.equal(getDuplicateGroups([{ id: 1, url }, { id: 5, url, incognito: true }]).length, 0);
});

test('closing an entire Dedup group closes active and pinned copies from that group', async t => {
  const group = [{ id: 1, url, active: true }, { id: 2, url, pinned: true }, { id: 3, url }];
  const live = new Map([
    ...group.slice(0, 2),
    { id: 3, url: url + '/navigated' },
    { id: 4, url: url + '/other' },
    { id: 5, url },
  ].map(tab => [tab.id, tab]));
  mockChrome(t, { tabs: {
    query: async () => [...live.values()],
    remove: async ids => ids.forEach(id => live.delete(id)),
  } });

  assert.deepEqual(await closeEntireDuplicateGroup(group), { closed: 2, skipped: 1, failed: 0 });
  assert.deepEqual([...live.keys()], [3, 4, 5]);
});

test('Vault closes only saved tabs that keep their URL and remain inactive and unpinned', async t => {
  const tabs = [1, 2, 3, 4, 5, 6].map(id => ({
    id, url: url + '/' + id, incognito: id === 6,
  }));
  const live = tabs.map(tab => ({ ...tab }));
  const written = [];
  const removed = [];
  mockChrome(t, {
    bookmarks: { create: async node => {
      if (node.url === tabs[4].url) throw new Error('Bookmark rejected');
      if (node.url) written.push(node.url);
      if (node.url === tabs[0].url) {
        live[0].url += '/new';
        live[2].active = true;
        live[3].pinned = true;
      }
      return { id: 'bookmarks' };
    } },
    tabs: {
      query: async () => live.map(tab => ({ ...tab })),
      remove: async ids => removed.push(...ids),
    },
  });
  const result = await saveVault({ filterState: createFilterState(), folderName: 'Test', closeTabs: true });
  assert.equal(result.savedCount, 4);
  assert.equal(result.saveFailed, 1);
  assert.deepEqual(result.closure, { closed: 1, skipped: 3, failed: 0 });
  assert.deepEqual(written, tabs.slice(0, 4).map(tab => tab.url));
  assert.deepEqual(removed, [2]);
});
