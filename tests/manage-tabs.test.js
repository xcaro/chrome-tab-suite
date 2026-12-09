import assert from 'node:assert/strict';
import test from 'node:test';

import { groupTabsByDomain, mergeWindowsInto, moveTabsToNewWindow, sortedRoots, sortGroups } from '../popup/usecases/manage-tabs.js';

const tabs = [
  { id: 1, url: 'https://older.example.com/a', windowId: 2, lastAccessed: 10 },
  { id: 2, url: 'https://newer.example.com/a', windowId: 1, lastAccessed: 30 },
  { id: 3, url: 'https://docs.github.com/a', windowId: 1, lastAccessed: 20 },
  { id: 4, url: 'https://blog.example.co.uk/a', windowId: 3, lastAccessed: 40 },
];

test('groupTabsByDomain groups by PSL-aware root domains', () => {
  const tree = groupTabsByDomain(tabs);

  assert.deepEqual([...tree.keys()].sort(), ['example.co.uk', 'example.com', 'github.com']);
  assert.deepEqual(tree.get('example.com').map(tab => tab.id), [1, 2]);
});

test('groupTabsByDomain uses the full IPv4 host as the group title', () => {
  const tree = groupTabsByDomain([
    { id: 10, url: 'http://192.168.1.10/admin', windowId: 1, lastAccessed: 10 },
    { id: 11, url: 'http://192.168.1.10/status', windowId: 1, lastAccessed: 20 },
  ]);

  assert.deepEqual([...tree.keys()], ['192.168.1.10']);
});

test('sortGroups orders tabs by most recent window bucket', () => {
  const tree = sortGroups(groupTabsByDomain(tabs));

  assert.deepEqual(tree.get('example.com').map(tab => tab.id), [2, 1]);
});

test('sortedRoots orders domain groups by latest tab access', () => {
  const tree = sortGroups(groupTabsByDomain(tabs));

  assert.deepEqual(sortedRoots(tree), ['example.co.uk', 'example.com', 'github.com']);
});

test('moving a selection rechecks live tabs and opens a compatible window in tab order', async t => {
  const selection = [3, 2, 1, 4, 5].map(id => ({ id, url: 'https://example.com', windowId: 1, index: id }));
  const live = selection.slice(0, 4).map(tab => ({ ...tab, incognito: tab.id === 3 }));
  live.find(tab => tab.id === 4).pendingUrl = 'https://other.example';
  const calls = [];
  globalThis.chrome = {
    windows: { create: async options => { calls.push(options); return { id: 20 }; } },
    tabs: {
      query: async () => live,
      move: async (id, options) => { calls.push({ id, ...options }); return { windowId: options.windowId }; },
    },
  };
  t.after(() => { delete globalThis.chrome; });

  assert.deepEqual(await moveTabsToNewWindow(selection), { moved: 2, skipped: 3, failed: 0 });
  assert.deepEqual(calls, [
    { tabId: 1, focused: false, incognito: false },
    { id: 2, windowId: 20, index: -1 },
  ]);
});

test('merging skips incompatible windows and continues after a failed tab move', async t => {
  const attempts = [];
  globalThis.chrome = { tabs: {
    query: async () => [
      { id: 2, windowId: 1, index: 1 }, { id: 1, windowId: 1, index: 0 },
      { id: 3, windowId: 2, incognito: true }, { id: 4, windowId: 3 },
    ],
    move: async (id, options) => {
      attempts.push({ id, ...options });
      if (id === 1) throw new Error('Tab no longer available');
      return { windowId: options.windowId };
    },
  } };
  t.after(() => { delete globalThis.chrome; });

  const result = await mergeWindowsInto({ sourceWindowIds: [1, 2, 3], targetWindowId: 3 });
  assert.deepEqual(result, { moved: 1, skipped: 1, failed: 1 });
  assert.deepEqual(attempts, [
    { id: 1, windowId: 3, index: -1 },
    { id: 2, windowId: 3, index: -1 },
  ]);
});
