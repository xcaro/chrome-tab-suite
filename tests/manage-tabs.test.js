import assert from 'node:assert/strict';
import test from 'node:test';

import { groupTabsByDomain, mergeWindowsInto, moveTabsToNewWindow, moveTabsToWindowEdge, sortedRoots, sortGroups } from '../popup/usecases/manage-tabs.js';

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

test('moving to either edge uses live strip order and keeps other tabs in relative order', async t => {
  const strip = [10, 11, 12, 13, 14, 15].map(id => ({
    id, windowId: 1, pinned: id === 10, url: 'https://example.com/' + id,
  }));
  const targets = [strip[4], strip[0], strip[2]];
  const ids = () => strip.map(tab => tab.id);
  const moves = [];
  globalThis.chrome = { tabs: {
    query: async query => {
      assert.deepEqual(query, { windowId: 1 });
      return strip.map((tab, index) => ({ ...tab, index })).reverse();
    },
    move: async (tabIds, options) => {
      moves.push({ tabIds, options });
      const moved = tabIds.map(id => strip.splice(strip.findIndex(tab => tab.id === id), 1)[0]);
      strip.splice(options.index === -1 ? strip.length : options.index, 0, ...moved);
      return moved;
    },
  } };
  t.after(() => { delete globalThis.chrome; });

  const result = { moved: 2, skipped: 1, failed: 0 };
  assert.deepEqual(await moveTabsToWindowEdge(targets, 1, 'left'), result);
  assert.deepEqual(ids(), [10, 12, 14, 11, 13, 15]);
  assert.deepEqual(await moveTabsToWindowEdge(targets, 1, 'right'), result);
  assert.deepEqual(ids(), [10, 11, 13, 15, 12, 14]);
  assert.deepEqual(await moveTabsToWindowEdge(targets, 1, 'right'), { ...result, moved: 0 });
  assert.deepEqual(moves, [
    { tabIds: [12, 14], options: { index: 1 } },
    { tabIds: [12, 14], options: { index: -1 } },
  ]);
});

test('edge moves skip stale, navigating and missing tabs and can move a single survivor', async t => {
  const targets = [1, 2, 3, 4].map(id => ({ id, url: 'https://example.com', windowId: 1 }));
  globalThis.chrome = { tabs: {
    query: async () => [
      { ...targets[0], index: 0 },
      { ...targets[1], index: 1, url: 'https://other.com' },
      { ...targets[2], index: 2, pendingUrl: 'https://other.com' },
    ],
    move: async (ids, options) => {
      assert.deepEqual(ids, [1]);
      assert.deepEqual(options, { index: -1 });
      return [{ id: 1, windowId: 1 }];
    },
  } };
  t.after(() => { delete globalThis.chrome; });
  assert.deepEqual(await moveTabsToWindowEdge(targets, 1, 'right'), { moved: 1, skipped: 3, failed: 0 });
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

test('new windows order each pinned and unpinned section by live access time across windows', async t => {
  const live = [
    { id: 1, windowId: 1, index: 0, pinned: true, lastAccessed: 40 },
    { id: 2, windowId: 1, index: 1, lastAccessed: 90 },
    { id: 3, windowId: 1, index: 2, lastAccessed: 30 },
    { id: 4, windowId: 2, index: 0, pinned: true, lastAccessed: 20 },
    { id: 5, windowId: 2, index: 1, lastAccessed: 30 },
    { id: 6, windowId: 2, index: 2 },
  ].map(tab => ({ ...tab, url: 'https://example.com' }));
  const selection = live.map(tab => ({ ...tab, lastAccessed: 0 })).reverse();
  const order = [];
  globalThis.chrome = {
    windows: { create: async ({ tabId }) => { order.push(tabId); return { id: 20 }; } },
    tabs: {
      query: async () => live,
      move: async (id, { windowId }) => { order.push(id); return { windowId }; },
    },
  };
  t.after(() => { delete globalThis.chrome; });

  assert.deepEqual(await moveTabsToNewWindow(selection), { moved: 6, skipped: 0, failed: 0 });
  assert.deepEqual(order, [4, 1, 6, 3, 5, 2]);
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
