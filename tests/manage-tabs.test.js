import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildManagerModel, closeManagerGroup, groupTabsByDomain, moveTabsToNewWindow, moveTabsToWindowEdge, sortedRoots, sortGroups,
} from '@application/manage-tabs';
import { buildMergeWindows, buildWindowChoices, buildWindowContext } from '@core/windows';
import { mergeWindowsInto } from '@application/tab-actions';
import { initMergeDialog } from '@popup/ui/merge-dialog';
import { renderGlobalStats } from '@popup/ui/stats';
import { buildTabRow } from '@popup/ui/tab-row';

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

test('Close group honors the window filter at click time without adding newly matching tabs', async t => {
  const targets = [1, 2].map(id => ({ id, url: 'chrome://newtab/', windowId: 1 }));
  const scope = new Set([1, 2]);
  const closed = [];
  globalThis.chrome = { tabs: {
    query: async () => {
      scope.clear();
      return [{ ...targets[0], windowId: 2 }, { ...targets[1], windowId: 3 }, { ...targets[1], id: 3 }];
    },
    remove: async ids => closed.push(...ids),
  } };
  t.after(() => { delete globalThis.chrome; });
  assert.deepEqual(await closeManagerGroup(targets, scope), { closed: 1, skipped: 1, failed: 0 });
  assert.deepEqual(closed, [1]);
  closed.length = 0;
  assert.deepEqual(await closeManagerGroup(targets, new Set()), { closed: 2, skipped: 0, failed: 0 });
  assert.deepEqual(closed, [1, 2]);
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
      return moved.map(tab => ({ ...tab, index: strip.indexOf(tab) }));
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
      return [{ id: 1, windowId: 1, index: 2 }];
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
      get: async id => live.find(tab => tab.id === id),
      move: async (id, options) => { calls.push({ id, ...options }); return { id, windowId: options.windowId }; },
    },
  };
  t.after(() => { delete globalThis.chrome; });

  assert.deepEqual(await moveTabsToNewWindow(selection), { moved: 2, skipped: 3, failed: 0 });
  assert.deepEqual(calls, [
    { tabId: 1, focused: false, incognito: false },
    { id: 2, windowId: 20, index: -1 },
  ]);
});

test('moving a selection rechecks URLs after creating the new window, while Merge follows tab IDs', async t => {
  const source = [1, 2, 3, 4].map(id => ({ id, index: id - 1, windowId: 1, url: 'chrome://newtab/' }));
  const moved = [];
  globalThis.chrome = {
    windows: { create: async ({ tabId }) => {
      moved.push(tabId);
      source[1].url = 'https://example.org/';
      source[2].pendingUrl = 'https://example.net/';
      return { id: 2 };
    } },
    tabs: {
      query: async () => [...structuredClone(source), { id: 5, windowId: 2 }],
      get: async id => ({ ...source[id - 1] }),
      move: async (id, { windowId }) => { moved.push(id); return { id, windowId }; },
    },
  };
  t.after(() => { delete globalThis.chrome; });
  assert.deepEqual(await moveTabsToNewWindow(structuredClone(source)), { moved: 2, skipped: 2, failed: 0 });
  assert.deepEqual(moved, [1, 4]);
  moved.length = 0;
  await mergeWindowsInto({ sources: [{ id: 1, tabIds: [2, 3] }], targetWindowId: 2 });
  assert.deepEqual(moved, [2, 3]);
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
      get: async id => live.find(tab => tab.id === id),
      move: async (id, { windowId }) => { order.push(id); return { id, windowId }; },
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
    get: async id => ({ id, windowId: 1 }),
    move: async (id, options) => {
      attempts.push({ id, ...options });
      if (id === 1) throw new Error('Tab no longer available');
      return { id, windowId: options.windowId };
    },
  } };
  t.after(() => { delete globalThis.chrome; });

  const result = await mergeWindowsInto({
    sources: [{ id: 1, tabIds: [1, 2] }, { id: 2, tabIds: [3] }, { id: 3, tabIds: [4] }],
    targetWindowId: 3,
  });
  assert.deepEqual(result, { moved: 1, skipped: 1, failed: 1 });
  assert.deepEqual(attempts, [
    { id: 1, windowId: 3, index: -1 },
    { id: 2, windowId: 3, index: -1 },
  ]);
});

test('Manager and Merge count every tab in each window, including windows with only a New Tab', () => {
  const tabs = [
    { id: 1, windowId: 10, url: 'chrome://newtab/' },
    { id: 2, windowId: 20, url: 'https://example.org/', pinned: true },
    { id: 3, windowId: 20, url: 'chrome://settings/' },
    { id: 4, windowId: 20, pendingUrl: 'https://example.net/' },
    { id: 5, windowId: 30, url: 'https://example.org/page' },
  ];
  const windows = [10, 20, 30].map(id => ({ id, type: 'normal' }));
  const { windowContext, totalTabs, visibleTabs } = buildManagerModel(tabs);
  const { windowNames, windowTabCounts } = windowContext;
  const choices = buildMergeWindows(tabs, windows, windowNames);
  assert.equal(choices.length, 3);
  for (const win of choices) {
    assert.equal(windowTabCounts.get(win.id), win.tabIds.length);
    assert.equal(windowNames.get(win.id), win.label);
  }
  assert.equal(totalTabs, 5);
  assert.deepEqual(visibleTabs, tabs);

  for (const groupByDomain of [true, false]) {
    const selected = buildManagerModel(tabs, { groupByDomain, selectedWindowIds: new Set([20]) });
    assert.equal(selected.totalTabs, 3);
    assert.deepEqual(selected.visibleTabs.map(tab => tab.id), [2, 3, 4]);
    const newTab = buildManagerModel(tabs, { groupByDomain, selectedWindowIds: new Set([10]) });
    assert.equal(newTab.totalTabs, 1);
    assert.deepEqual(newTab.visibleTabs, [tabs[0]]);
  }
});

test('blank tabs have their own group until a URL commits', () => {
  const tabs = [
    { id: 1, windowId: 1 },
    { id: 2, windowId: 1, url: '' },
    { id: 3, windowId: 1, url: 'about:blank' },
    { id: 4, windowId: 1, url: 'chrome://newtab/' },
    { id: 5, windowId: 1, url: 'chrome://new-tab-page/' },
    { id: 6, windowId: 1, url: 'chrome://settings/' },
    { id: 7, windowId: 1, url: 'https://example.org/' },
  ];
  const model = buildManagerModel(tabs);
  assert.deepEqual(model.tree.get('Blank tabs'), tabs.slice(0, 5));
  assert.deepEqual(model.tree.get('example.org'), [tabs[6]]);
  assert.equal(model.visibleTabs.length, 7);
  assert.equal(model.totalTabs, 7);
  assert.deepEqual(buildManagerModel(tabs, { hostOnly: true }).visibleTabs, [tabs[6]]);
  tabs[0].url = 'https://example.net/page';
  const updated = buildManagerModel(tabs);
  assert.deepEqual(updated.tree.get('Blank tabs'), tabs.slice(1, 5));
  assert.deepEqual(updated.tree.get('example.net'), [tabs[0]]);
});

test('Manager groups Chrome pages by their full host separately from web domains', () => {
  const tabs = [
    'chrome://settings/', 'chrome://settings/content?search=cookies', 'chrome://history/',
    'chrome://extensions/?id=abc', 'chrome://version/', 'https://settings/',
  ].map((url, id) => ({ id, windowId: 1, url }));
  const { tree, visibleTabs } = buildManagerModel(tabs);
  assert.deepEqual(visibleTabs, tabs);
  assert.deepEqual(tree.get('chrome://settings'), tabs.slice(0, 2));
  assert.deepEqual(tree.get('chrome://history'), [tabs[2]]);
  assert.deepEqual(tree.get('chrome://extensions'), [tabs[3]]);
  assert.deepEqual(tree.get('chrome://version'), [tabs[4]]);
  assert.deepEqual(tree.get('settings'), [tabs[5]]);
  assert.deepEqual(buildManagerModel(tabs, { hostOnly: true }).visibleTabs, [tabs[5]]);
  const blank = buildManagerModel(tabs, { blankOnly: true });
  assert.deepEqual(blank.visibleTabs, tabs.slice(0, 5));
  assert.deepEqual(blank.tree.get('chrome://settings'), tabs.slice(0, 2));
  assert.equal(blank.tree.has('settings'), false);
});

test('Manager rows identify blank tabs by position and preserve Chrome URLs', t => {
  class Element extends EventTarget {
    style = {};
    append(...items) { this.children = items; }
    appendChild() {}
  }
  globalThis.document = { createElement: () => new Element() };
  t.after(() => { delete globalThis.document; });
  const tab = Object.freeze({ id: 8, index: 2, windowId: 1 });
  let focused;
  const row = buildTabRow(tab, { onFocus: item => { focused = item; } });
  const [title, detail] = row.children[1].children;
  assert.equal(title.textContent, 'New Tab');
  assert.equal(detail.textContent, 'Tab 3 · No URL');
  row.dispatchEvent(new Event('click'));
  assert.equal(focused, tab);
  const url = 'chrome://settings/content';
  const settings = buildTabRow({ url, title: 'Settings' });
  assert.equal(settings.children[1].children[1].textContent, url);
  assert.equal(settings.children[1].children[1].title, url);
});

test('Open tabs includes internal pages without treating them as duplicate web tabs', t => {
  const elements = { gWindowsOpen: {}, gTabsOpen: {}, gDupCount: { classList: { toggle() {} } } };
  globalThis.document = { getElementById: id => elements[id] };
  t.after(() => { delete globalThis.document; });
  const tabs = ['chrome://newtab/', 'chrome://newtab/', 'https://example.org/', 'https://example.org/']
    .map((url, id) => ({ id, url }));
  renderGlobalStats({ tabs, windowCount: 2 });
  assert.equal(elements.gTabsOpen.textContent, '4');
  assert.equal(elements.gDupCount.textContent, '1');
});

test('an open Merge preview tracks both windows without silently selecting new source tabs', async t => {
  class Element extends EventTarget {
    style = { setProperty() {} };
    append(...items) {
      if (typeof items[0] === 'string') this.textContent += items[0];
      else this.children = items;
    }
    prepend(text) { this.textContent = text + this.textContent; }
    replaceChildren(...items) { this.children = items; }
    showModal() { this.open = true; }
    click() { this.dispatchEvent(new Event('click')); }
  }
  const ui = {};
  globalThis.document = { getElementById: id => ui[id] ??= new Element(), createElement: () => new Element() };
  globalThis.Option = Element;
  globalThis.chrome = { windows: { getCurrent: async () => ({ id: 1 }) } };
  t.after(() => { delete globalThis.document; delete globalThis.Option; delete globalThis.chrome; });

  const windows = [1, 2].map(id => ({ id, type: 'normal' }));
  const tabs = [
    { id: 1, windowId: 1, url: 'https://example.com/' },
    { id: 2, windowId: 2, url: 'https://example.org/' },
    { id: 3, windowId: 2, url: 'chrome://newtab/' },
  ];
  const render = initMergeDialog({ current: { tabs, windows } });
  const refresh = () => render(buildWindowContext(tabs).windowNames);
  const source = () => ui.mergeSources.children[0].children;
  refresh();
  ui.openMerge.click();
  await Promise.resolve();
  assert.equal(ui.mergeSubmit.textContent, 'Move 2 tabs');
  assert.equal(ui.mergeTotal.textContent, 'WINDOW 1 will have 3 tabs.');

  tabs[1].groupId = 0;
  refresh();
  assert.match(ui.mergeNotice.textContent, /leave their Chrome tab groups/);
  assert.equal(source()[0].checked, true);
  tabs[1].groupId = -1;
  refresh();
  assert.doesNotMatch(ui.mergeNotice.textContent, /leave their Chrome tab groups/);

  tabs.pop();
  tabs.push({ id: 4, windowId: 1, url: 'chrome://settings/' });
  refresh();
  assert.equal(ui.mergeTargetDetails.textContent, '2 tabs');
  assert.equal(source()[2].textContent, '1 tab');
  assert.equal(ui.mergeSubmit.textContent, 'Move 1 tab');
  assert.equal(ui.mergeTotal.textContent, 'WINDOW 1 will have 3 tabs.');

  tabs.push({ id: 5, windowId: 2, url: 'chrome://newtab/' });
  refresh();
  assert.equal(source()[2].textContent, '2 tabs');
  assert.equal(source()[0].checked, false);
  assert.equal(ui.mergeSubmit.disabled, true);
  assert.equal(ui.mergeTotal.textContent, 'WINDOW 1 will have 2 tabs.');
});

test('merge choices include internal tabs and keep Manager labels, excluding incompatible window types and modes', () => {
  const tabs = [
    { id: 1, windowId: 1, url: 'chrome://newtab/', active: true, title: 'New Tab' },
    { id: 2, windowId: 2, url: 'https://example.org', pinned: true },
    { id: 3, windowId: 2, url: 'chrome://settings', active: true, title: 'Settings' },
    { id: 4, windowId: 3 }, { id: 5, windowId: 4 },
  ];
  const windows = [
    { id: 1, type: 'normal' }, { id: 2, type: 'normal' },
    { id: 3, type: 'normal', incognito: true }, { id: 4, type: 'popup' },
  ];
  const { windowNames } = buildWindowContext(tabs);
  assert.deepEqual(buildWindowChoices(tabs, windows, windowNames).map(({ id, label, title, incognito }) =>
    [id, label, title, incognito]), [
    [1, 'WINDOW 2', 'New Tab', false],
    [2, 'WINDOW 1', 'Settings', false],
    [3, 'WINDOW 3', '', true],
  ]);
  assert.deepEqual(buildMergeWindows(tabs, windows, windowNames).map(({ label, title, tabIds }) =>
    [label, title, tabIds]), [['WINDOW 2', 'New Tab', [1]], ['WINDOW 1', 'Settings', [2, 3]]]);
});

test('merge only moves confirmed tabs still in their original source', async t => {
  const moved = [];
  globalThis.chrome = { tabs: {
    query: async () => [
      { id: 1, windowId: 10 }, { id: 2, windowId: 11 }, { id: 4, windowId: 10 }, { id: 5, windowId: 20 },
    ],
    get: async id => ({ id, windowId: 10 }),
    move: async (id, options) => { moved.push(id); return { id, windowId: options.windowId }; },
  } };
  t.after(() => { delete globalThis.chrome; });
  const sources = [{ id: 10, tabIds: [1, 2, 3] }];
  assert.deepEqual(await mergeWindowsInto({ sources, targetWindowId: 20 }), { moved: 1, skipped: 2, failed: 0 });
  await assert.rejects(mergeWindowsInto({ sources, targetWindowId: 99 }), /destination window has closed/);
  assert.deepEqual(moved, [1]);
});

test('merge skips tabs moved or closed while an earlier move is in flight', async t => {
  const live = new Map([1, 2, 3, 4, 5].map(id => [
    id, { id, index: id, windowId: id === 5 ? 20 : 10 },
  ]));
  const attempts = [];
  globalThis.chrome = { tabs: {
    query: async () => structuredClone([...live.values()]),
    get: async id => {
      if (!live.has(id)) throw new Error('No tab with id ' + id);
      return { ...live.get(id) };
    },
    move: async (id, { windowId }) => {
      attempts.push(id);
      if (id === 1) {
        live.get(2).windowId = 30;
        live.delete(3);
      }
      return { id, windowId };
    },
  } };
  t.after(() => { delete globalThis.chrome; });
  const result = await mergeWindowsInto({
    sources: [{ id: 10, tabIds: [1, 2, 3, 4] }], targetWindowId: 20,
  });
  assert.deepEqual(attempts, [1, 4]);
  assert.deepEqual(result, { moved: 2, skipped: 2, failed: 0 });
});

test('merge restores a pin when Chrome unpins a tab appended to the destination', async t => {
  const pins = [];
  globalThis.chrome = { tabs: {
    query: async () => [
      { id: 1, windowId: 10, pinned: true }, { id: 2, windowId: 10 }, { id: 3, windowId: 20 },
    ],
    get: async id => ({ id, windowId: 10, pinned: id === 1 }),
    move: async (id, { windowId }) => ({ id, windowId, pinned: false }),
    update: async (id, options) => { pins.push([id, options]); },
  } };
  t.after(() => { delete globalThis.chrome; });
  const result = await mergeWindowsInto({ sources: [{ id: 10, tabIds: [1, 2] }], targetWindowId: 20 });
  assert.deepEqual(result, { moved: 2, skipped: 0, failed: 0 });
  assert.deepEqual(pins, [[1, { pinned: true }]]);
});

test('merge respects pin and unpin changes made while waiting for another tab', async t => {
  const source = [1, 2, 3].map(id => ({ id, index: id - 1, windowId: 10, pinned: id <= 2 }));
  const pins = [];
  globalThis.chrome = { tabs: {
    query: async () => [...structuredClone(source), { id: 4, windowId: 20 }],
    get: async id => ({ ...source.find(tab => tab.id === id) }),
    move: async (id, { windowId }) => {
      if (id === 1) {
        source[1].pinned = false;
        source[2].pinned = true;
      }
      return { id, windowId, pinned: false };
    },
    update: async (id, options) => { pins.push([id, options]); },
  } };
  t.after(() => { delete globalThis.chrome; });
  const result = await mergeWindowsInto({ sources: [{ id: 10, tabIds: [1, 2, 3] }], targetWindowId: 20 });
  assert.deepEqual(result, { moved: 3, skipped: 0, failed: 0 });
  assert.deepEqual(pins, [[1, { pinned: true }], [3, { pinned: true }]]);
});

test('bulk moves count only reviewed IDs in the destination window and edge', async t => {
  const strip = Array.from({ length: 5 }, (_, index) => ({ id: index, windowId: 1, index }));
  let result = [strip[0], { ...strip[1], index: 4, windowId: 2 }, strip[4]];
  globalThis.chrome = { tabs: { query: async () => strip, move: async () => result } };
  t.after(() => { delete globalThis.chrome; });
  const move = () => moveTabsToWindowEdge(strip.slice(0, 2), 1, 'right');
  assert.deepEqual(await move(), { moved: 0, skipped: 0, failed: 2 });
  result = [{ ...strip[0], index: 4 }, { ...strip[1], index: 4 }];
  assert.deepEqual(await move(), { moved: 2, skipped: 0, failed: 0 });
});
