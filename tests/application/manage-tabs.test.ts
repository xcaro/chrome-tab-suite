import assert from 'node:assert/strict';
import test from 'node:test';
import { buildManagerModel, groupTabsByDomain, sortedRoots, sortGroups } from '@core/manager-model';
import { closeManagerGroup, moveTabsToNewWindow, moveTabsToWindowEdge } from '@application/manage-tabs';
import { mergeWindowChoices, buildWindowChoices, buildWindowContext } from '@core/windows';
import { mergeWindowsInto } from '@application/tab-actions';
import { initMergeDialog } from '@popup/features/manager/merge-dialog';
import { renderGlobalStats } from '@popup/ui/stats';
import { buildTabRow } from '@popup/ui/lists/tab-row';
import {
  installChrome,
  makeTab,
  required,
  type MoveOptions,
  type TestTab,
  type WindowOptions,
} from '../helpers/fixtures.ts';
import { mockDocument, mockElement } from '../helpers/dom.ts';
import { snapshotOf } from '../helpers/snapshot.ts';
import { settle } from '../helpers/extension.ts';

const tabs = [
  makeTab({ id: 1, url: 'https://older.example.com/a', windowId: 2, lastAccessed: 10 }),
  makeTab({ id: 2, url: 'https://newer.example.com/a', windowId: 1, lastAccessed: 30 }),
  makeTab({ id: 3, url: 'https://docs.github.com/a', windowId: 1, lastAccessed: 20 }),
  makeTab({ id: 4, url: 'https://blog.example.co.uk/a', windowId: 3, lastAccessed: 40 }),
];

void test('groupTabsByDomain groups by PSL-aware root domains', () => {
  const tree = groupTabsByDomain(tabs);

  assert.deepEqual([...tree.keys()].sort(), ['example.co.uk', 'example.com', 'github.com']);
  assert.deepEqual(
    required(tree.get('example.com')).map((tab) => tab.id),
    [1, 2],
  );
});

void test('groupTabsByDomain uses the full IPv4 host as the group title', () => {
  const tree = groupTabsByDomain([
    makeTab({ id: 10, url: 'http://192.168.1.10/admin', windowId: 1, lastAccessed: 10 }),
    makeTab({ id: 11, url: 'http://192.168.1.10/status', windowId: 1, lastAccessed: 20 }),
  ]);

  assert.deepEqual([...tree.keys()], ['192.168.1.10']);
});

void test('sortGroups orders tabs by most recent window bucket', () => {
  const tree = sortGroups(groupTabsByDomain(tabs));

  assert.deepEqual(
    required(tree.get('example.com')).map((tab) => tab.id),
    [2, 1],
  );
});

void test('Close group honors the window filter at click time without adding newly matching tabs', async (t) => {
  const targets = [1, 2].map((id) => makeTab({ id, url: 'chrome://newtab/', windowId: 1 }));
  const scope = new Set([1, 2]);
  const closed: number[] = [];
  installChrome(t, {
    tabs: {
      query: async () => {
        scope.clear();
        return [
          { ...required(targets[0]), windowId: 2 },
          { ...required(targets[1]), windowId: 3 },
          { ...required(targets[1]), id: 3 },
        ];
      },
      remove: async (ids) => closed.push(...ids),
    },
  });
  assert.deepEqual(await closeManagerGroup(targets, scope), { closed: 1, skipped: 1, failed: 0 });
  assert.deepEqual(closed, [1]);
  closed.length = 0;
  assert.deepEqual(await closeManagerGroup(targets, new Set()), { closed: 2, skipped: 0, failed: 0 });
  assert.deepEqual(closed, [1, 2]);
});

void test('moving to either edge uses live strip order and keeps other tabs in relative order', async (t) => {
  const strip = [10, 11, 12, 13, 14, 15].map((id) =>
    makeTab({
      id,
      windowId: 1,
      pinned: id === 10,
      url: 'https://example.com/' + id,
    }),
  );
  const targets = [required(strip[4]), required(strip[0]), required(strip[2])];
  const ids = () => strip.map((tab) => tab.id);
  const moves: { tabIds: number[]; options: MoveOptions }[] = [];
  installChrome<number[]>(t, {
    tabs: {
      query: async (query) => {
        assert.deepEqual(query, { windowId: 1 });
        return strip.map((tab, index) => ({ ...tab, index })).reverse();
      },
      move: async (tabIds, options) => {
        moves.push({ tabIds, options });
        const moved = tabIds.map((id) =>
          required(
            strip.splice(
              strip.findIndex((tab) => tab.id === id),
              1,
            )[0],
          ),
        );
        strip.splice(options.index === -1 ? strip.length : options.index, 0, ...moved);
        return moved.map((tab) => ({ ...tab, index: strip.indexOf(tab) }));
      },
    },
  });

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

void test('edge moves skip stale, navigating and missing tabs and can move a single survivor', async (t) => {
  const targets = [1, 2, 3, 4].map((id) => makeTab({ id, url: 'https://example.com', windowId: 1 }));
  installChrome<number[]>(t, {
    tabs: {
      query: async () => [
        { ...required(targets[0]), index: 0 },
        { ...required(targets[1]), index: 1, url: 'https://other.com' },
        { ...required(targets[2]), index: 2, pendingUrl: 'https://other.com' },
      ],
      move: async (ids, options) => {
        assert.deepEqual(ids, [1]);
        assert.deepEqual(options, { index: -1 });
        return [makeTab({ id: 1, windowId: 1, index: 2 })];
      },
    },
  });
  assert.deepEqual(await moveTabsToWindowEdge(targets, 1, 'right'), { moved: 1, skipped: 3, failed: 0 });
});

void test('sortedRoots orders domain groups by latest tab access', () => {
  const tree = sortGroups(groupTabsByDomain(tabs));

  assert.deepEqual(sortedRoots(tree), ['example.co.uk', 'example.com', 'github.com']);
});

void test('moving a selection rechecks live tabs and opens a compatible window in tab order', async (t) => {
  const selection = [3, 2, 1, 4, 5].map((id) =>
    makeTab({ id, url: 'https://example.com', windowId: 1, index: id }),
  );
  const live = selection.slice(0, 4).map((tab) => ({ ...tab, incognito: tab.id === 3 }));
  required(live.find((tab) => tab.id === 4)).pendingUrl = 'https://other.example';
  const calls: (WindowOptions | ({ id: number } & MoveOptions))[] = [];
  installChrome(t, {
    windows: {
      create: async (options) => {
        calls.push(options);
        return { id: 20 };
      },
    },
    tabs: {
      query: async () => live,
      get: async (id) => required(live.find((tab) => tab.id === id)),
      move: async (id, options) => {
        calls.push({ id, ...options });
        return { id, windowId: options.windowId };
      },
    },
  });

  assert.deepEqual(await moveTabsToNewWindow(selection), { moved: 2, skipped: 3, failed: 0 });
  assert.deepEqual(calls, [
    { tabId: 1, focused: false, incognito: false },
    { id: 2, windowId: 20, index: -1 },
  ]);
});

void test('moving a selection rechecks URLs after creating the new window, while Merge follows tab IDs', async (t) => {
  const source = [1, 2, 3, 4].map((id) =>
    makeTab({ id, index: id - 1, windowId: 1, url: 'chrome://newtab/' }),
  );
  const moved: number[] = [];
  installChrome(t, {
    windows: {
      create: async ({ tabId }) => {
        moved.push(tabId);
        required(source[1]).url = 'https://example.org/';
        required(source[2]).pendingUrl = 'https://example.net/';
        return { id: 2 };
      },
    },
    tabs: {
      query: async () => [...structuredClone(source), makeTab({ id: 5, windowId: 2 })],
      get: async (id) => ({ ...required(source[id - 1]) }),
      move: async (id, { windowId }) => {
        moved.push(id);
        return { id, windowId };
      },
    },
  });
  assert.deepEqual(await moveTabsToNewWindow(structuredClone(source)), { moved: 2, skipped: 2, failed: 0 });
  assert.deepEqual(moved, [1, 4]);
  moved.length = 0;
  await mergeWindowsInto({ sources: [{ id: 1, tabIds: [2, 3] }], targetWindowId: 2 });
  assert.deepEqual(moved, [2, 3]);
});

void test('new windows order each pinned and unpinned section by live access time across windows', async (t) => {
  const live = [
    makeTab({ id: 1, windowId: 1, index: 0, pinned: true, lastAccessed: 40 }),
    makeTab({ id: 2, windowId: 1, index: 1, lastAccessed: 90 }),
    makeTab({ id: 3, windowId: 1, index: 2, lastAccessed: 30 }),
    makeTab({ id: 4, windowId: 2, index: 0, pinned: true, lastAccessed: 20 }),
    makeTab({ id: 5, windowId: 2, index: 1, lastAccessed: 30 }),
    makeTab({ id: 6, windowId: 2, index: 2 }),
  ].map((tab) => ({ ...tab, url: 'https://example.com' }));
  const selection = live.map((tab) => ({ ...tab, lastAccessed: 0 })).reverse();
  const order: number[] = [];
  installChrome(t, {
    windows: {
      create: async ({ tabId }) => {
        order.push(tabId);
        return { id: 20 };
      },
    },
    tabs: {
      query: async () => live,
      get: async (id) => required(live.find((tab) => tab.id === id)),
      move: async (id, { windowId }) => {
        order.push(id);
        return { id, windowId };
      },
    },
  });

  assert.deepEqual(await moveTabsToNewWindow(selection), { moved: 6, skipped: 0, failed: 0 });
  assert.deepEqual(order, [4, 1, 6, 3, 5, 2]);
});

void test('merging skips incompatible windows and continues after a failed tab move', async (t) => {
  const attempts: ({ id: number } & MoveOptions)[] = [];
  installChrome(t, {
    tabs: {
      query: async () => [
        makeTab({ id: 2, windowId: 1, index: 1 }),
        makeTab({ id: 1, windowId: 1, index: 0 }),
        makeTab({ id: 3, windowId: 2, incognito: true }),
        makeTab({ id: 4, windowId: 3 }),
      ],
      get: async (id) => makeTab({ id, windowId: 1 }),
      move: async (id, options) => {
        attempts.push({ id, ...options });
        if (id === 1) throw new Error('Tab no longer available');
        return { id, windowId: options.windowId };
      },
    },
  });

  const result = await mergeWindowsInto({
    sources: [
      { id: 1, tabIds: [1, 2] },
      { id: 2, tabIds: [3] },
      { id: 3, tabIds: [4] },
    ],
    targetWindowId: 3,
  });
  assert.deepEqual(result, { moved: 1, skipped: 1, failed: 1 });
  assert.deepEqual(attempts, [
    { id: 1, windowId: 3, index: -1 },
    { id: 2, windowId: 3, index: -1 },
  ]);
});

void test('Manager and Merge count every tab in each window, including windows with only a New Tab', () => {
  const tabs = [
    makeTab({ id: 1, windowId: 10, url: 'chrome://newtab/' }),
    makeTab({ id: 2, windowId: 20, url: 'https://example.org/', pinned: true }),
    makeTab({ id: 3, windowId: 20, url: 'chrome://settings/' }),
    makeTab({ id: 4, windowId: 20, pendingUrl: 'https://example.net/' }),
    makeTab({ id: 5, windowId: 30, url: 'https://example.org/page' }),
  ];
  const windows = [10, 20, 30].map((id) => ({ incognito: false, id, type: 'normal' }));
  const { windowContext, totalTabs, visibleTabs } = buildManagerModel(tabs);
  const { windowNames, windowTabCounts } = windowContext;
  const choices = mergeWindowChoices(buildWindowChoices(tabs, windows, windowNames));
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
    assert.deepEqual(
      selected.visibleTabs.map((tab) => tab.id),
      [2, 3, 4],
    );
    const newTab = buildManagerModel(tabs, { groupByDomain, selectedWindowIds: new Set([10]) });
    assert.equal(newTab.totalTabs, 1);
    assert.deepEqual(newTab.visibleTabs, [required(tabs[0])]);
  }
});

void test('blank tabs have their own group until a URL commits', () => {
  const tabs = [
    makeTab({ id: 1, windowId: 1 }),
    makeTab({ id: 2, windowId: 1, url: '' }),
    makeTab({ id: 3, windowId: 1, url: 'about:blank' }),
    makeTab({ id: 4, windowId: 1, url: 'chrome://newtab/' }),
    makeTab({ id: 5, windowId: 1, url: 'chrome://new-tab-page/' }),
    makeTab({ id: 6, windowId: 1, url: 'chrome://settings/' }),
    makeTab({ id: 7, windowId: 1, url: 'https://example.org/' }),
  ];
  const model = buildManagerModel(tabs);
  assert.deepEqual(required(model.tree).get('Blank tabs'), tabs.slice(0, 5));
  assert.deepEqual(required(model.tree).get('example.org'), [required(tabs[6])]);
  assert.equal(model.visibleTabs.length, 7);
  assert.equal(model.totalTabs, 7);
  assert.deepEqual(buildManagerModel(tabs, { hostOnly: true }).visibleTabs, [required(tabs[6])]);
  required(tabs[0]).url = 'https://example.net/page';
  const updated = buildManagerModel(tabs);
  assert.deepEqual(required(updated.tree).get('Blank tabs'), tabs.slice(1, 5));
  assert.deepEqual(required(updated.tree).get('example.net'), [required(tabs[0])]);
});

void test('Manager groups Chrome pages by their full host separately from web domains', () => {
  const tabs = [
    'chrome://settings/',
    'chrome://settings/content?search=cookies',
    'chrome://history/',
    'chrome://extensions/?id=abc',
    'chrome://version/',
    'https://settings/',
  ].map((url, id) => makeTab({ id, windowId: 1, url }));
  const { tree, visibleTabs } = buildManagerModel(tabs);
  assert.ok(tree);
  assert.deepEqual(visibleTabs, tabs);
  assert.deepEqual(tree.get('chrome://settings'), tabs.slice(0, 2));
  assert.deepEqual(tree.get('chrome://history'), [required(tabs[2])]);
  assert.deepEqual(tree.get('chrome://extensions'), [required(tabs[3])]);
  assert.deepEqual(tree.get('chrome://version'), [required(tabs[4])]);
  assert.deepEqual(tree.get('settings'), [required(tabs[5])]);
  assert.deepEqual(buildManagerModel(tabs, { hostOnly: true }).visibleTabs, [required(tabs[5])]);
  const blank = buildManagerModel(tabs, { blankOnly: true });
  assert.deepEqual(blank.visibleTabs, tabs.slice(0, 5));
  assert.deepEqual(required(blank.tree).get('chrome://settings'), tabs.slice(0, 2));
  assert.equal(required(blank.tree).has('settings'), false);
});

void test('Manager rows identify blank tabs by position and preserve Chrome URLs', (t) => {
  mockDocument(t);
  const tab = Object.freeze(makeTab({ id: 8, index: 2, windowId: 1 }));
  let focused;
  const row = buildTabRow(tab, {
    onFocus: (item) => {
      focused = item;
    },
  });
  const [title, detail] = required(row.children[1]).children;
  assert.ok(title && detail);
  assert.equal(title.textContent, 'New Tab');
  assert.equal(detail.textContent, 'Tab 3 · No URL');
  row.dispatchEvent(new Event('click'));
  assert.equal(focused, tab);
  const url = 'chrome://settings/content';
  const settings = mockElement(buildTabRow(makeTab({ id: 9, url, title: 'Settings' })));
  assert.equal(required(settings.children[1]?.children[1]).textContent, url);
  assert.equal(required(settings.children[1]?.children[1]).title, url);
});

void test('Open tabs includes internal pages without treating them as duplicate web tabs', (t) => {
  const get = mockDocument(t);
  const tabs = ['chrome://newtab/', 'chrome://newtab/', 'https://example.org/', 'https://example.org/'].map(
    (url, id) => makeTab({ id, url }),
  );
  renderGlobalStats({ ...snapshotOf(tabs).current, windowCount: 2 });
  assert.equal(get('gTabsOpen').textContent, '4');
  assert.equal(get('gDupCount').textContent, '1');
});

void test('an open Merge preview tracks both windows without silently selecting new source tabs', async (t) => {
  const get = mockDocument(t);
  installChrome(t, { windows: { getCurrent: async () => ({ id: 1 }) } });

  const windows = [1, 2].map((id) => ({ incognito: false, id, type: 'normal' }));
  const tabs = [
    makeTab({ id: 1, windowId: 1, url: 'https://example.com/' }),
    makeTab({ id: 2, windowId: 2, url: 'https://example.org/' }),
    makeTab({ id: 3, windowId: 2, url: 'chrome://newtab/' }),
  ];
  const render = initMergeDialog(snapshotOf(tabs, windows));
  const refresh = () => render(buildWindowChoices(tabs, windows));
  const source = () => required(get('mergeSources').children[0]).children;
  refresh();
  get('openMerge').click();
  await settle();
  assert.equal(get('mergeSubmit').textContent, 'Move 2 tabs');
  assert.equal(get('mergeTotal').textContent, 'WINDOW 1 will have 3 tabs.');

  required(tabs[1]).groupId = 0;
  refresh();
  assert.match(get('mergeNotice').textContent, /leave their Chrome tab groups/);
  assert.equal(required(source()[0]).checked, true);
  required(tabs[1]).groupId = -1;
  refresh();
  assert.doesNotMatch(get('mergeNotice').textContent, /leave their Chrome tab groups/);

  tabs.pop();
  tabs.push(makeTab({ id: 4, windowId: 1, url: 'chrome://settings/' }));
  refresh();
  assert.equal(get('mergeTargetDetails').textContent, '2 tabs');
  assert.equal(required(source()[2]).textContent, '1 tab');
  assert.equal(get('mergeSubmit').textContent, 'Move 1 tab');
  assert.equal(get('mergeTotal').textContent, 'WINDOW 1 will have 3 tabs.');

  tabs.push(makeTab({ id: 5, windowId: 2, url: 'chrome://newtab/' }));
  refresh();
  assert.equal(required(source()[2]).textContent, '2 tabs');
  assert.equal(required(source()[0]).checked, false);
  assert.equal(get('mergeSubmit').disabled, true);
  assert.equal(get('mergeTotal').textContent, 'WINDOW 1 will have 2 tabs.');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  windows.shift();
  refresh();
  assert.equal(get('mergeDialog').open, false);
  assert.equal(get('openMerge').hidden, true);
  assert.match(get('toast').textContent, /destination is no longer available/);
});

void test('merge choices include internal tabs and keep Manager labels, excluding incompatible window types and modes', () => {
  const tabs = [
    makeTab({ id: 1, windowId: 1, url: 'chrome://newtab/', active: true, title: 'New Tab' }),
    makeTab({ id: 2, windowId: 2, url: 'https://example.org', pinned: true }),
    makeTab({ id: 3, windowId: 2, url: 'chrome://settings', active: true, title: 'Settings' }),
    makeTab({ id: 4, windowId: 3 }),
    makeTab({ id: 5, windowId: 4 }),
  ];
  const windows = [
    { incognito: false, id: 1, type: 'normal' },
    { incognito: false, id: 2, type: 'normal' },
    { id: 3, type: 'normal', incognito: true },
    { incognito: false, id: 4, type: 'popup' },
  ];
  const { windowNames } = buildWindowContext(tabs);
  assert.deepEqual(
    buildWindowChoices(tabs, windows, windowNames).map(({ id, label, title, incognito }) => [
      id,
      label,
      title,
      incognito,
    ]),
    [
      [1, 'WINDOW 2', 'New Tab', false],
      [2, 'WINDOW 1', 'Settings', false],
      [3, 'WINDOW 3', '', true],
    ],
  );
  assert.deepEqual(
    mergeWindowChoices(buildWindowChoices(tabs, windows, windowNames)).map(({ label, title, tabIds }) => [
      label,
      title,
      tabIds,
    ]),
    [
      ['WINDOW 2', 'New Tab', [1]],
      ['WINDOW 1', 'Settings', [2, 3]],
    ],
  );
});

void test('merge only moves confirmed tabs still in their original source', async (t) => {
  const moved: number[] = [];
  installChrome(t, {
    tabs: {
      query: async () => [
        makeTab({ id: 1, windowId: 10 }),
        makeTab({ id: 2, windowId: 11 }),
        makeTab({ id: 4, windowId: 10 }),
        makeTab({ id: 5, windowId: 20 }),
      ],
      get: async (id) => makeTab({ id, windowId: 10 }),
      move: async (id, options) => {
        moved.push(id);
        return { id, windowId: options.windowId };
      },
    },
  });
  const sources = [{ id: 10, tabIds: [1, 2, 3] }];
  assert.deepEqual(await mergeWindowsInto({ sources, targetWindowId: 20 }), {
    moved: 1,
    skipped: 2,
    failed: 0,
  });
  await assert.rejects(mergeWindowsInto({ sources, targetWindowId: 99 }), /destination window has closed/);
  assert.deepEqual(moved, [1]);
});

void test('merge skips tabs moved or closed while an earlier move is in flight', async (t) => {
  const live = new Map(
    [1, 2, 3, 4, 5].map((id) => [id, makeTab({ id, index: id, windowId: id === 5 ? 20 : 10 })]),
  );
  const attempts: number[] = [];
  installChrome(t, {
    tabs: {
      query: async () => structuredClone([...live.values()]),
      get: async (id) => {
        if (!live.has(id)) throw new Error('No tab with id ' + id);
        return { ...required(live.get(id)) };
      },
      move: async (id, { windowId }) => {
        attempts.push(id);
        if (id === 1) {
          required(live.get(2)).windowId = 30;
          live.delete(3);
        }
        return { id, windowId };
      },
    },
  });
  const result = await mergeWindowsInto({
    sources: [{ id: 10, tabIds: [1, 2, 3, 4] }],
    targetWindowId: 20,
  });
  assert.deepEqual(attempts, [1, 4]);
  assert.deepEqual(result, { moved: 2, skipped: 2, failed: 0 });
});

void test('merge restores a pin when Chrome unpins a tab appended to the destination', async (t) => {
  const pins: [number, Partial<TestTab>][] = [];
  installChrome(t, {
    tabs: {
      query: async () => [
        makeTab({ id: 1, windowId: 10, pinned: true }),
        makeTab({ id: 2, windowId: 10 }),
        makeTab({ id: 3, windowId: 20 }),
      ],
      get: async (id) => makeTab({ id, windowId: 10, pinned: id === 1 }),
      move: async (id, { windowId }) => ({ id, windowId, pinned: false }),
      update: async (id, options) => {
        pins.push([id, options]);
      },
    },
  });
  const result = await mergeWindowsInto({ sources: [{ id: 10, tabIds: [1, 2] }], targetWindowId: 20 });
  assert.deepEqual(result, { moved: 2, skipped: 0, failed: 0 });
  assert.deepEqual(pins, [[1, { pinned: true }]]);
});

void test('merge respects pin and unpin changes made while waiting for another tab', async (t) => {
  const source = [1, 2, 3].map((id) => makeTab({ id, index: id - 1, windowId: 10, pinned: id <= 2 }));
  const pins: [number, Partial<TestTab>][] = [];
  installChrome(t, {
    tabs: {
      query: async () => [...structuredClone(source), makeTab({ id: 4, windowId: 20 })],
      get: async (id) => ({ ...source.find((tab) => tab.id === id) }),
      move: async (id, { windowId }) => {
        if (id === 1) {
          required(source[1]).pinned = false;
          required(source[2]).pinned = true;
        }
        return { id, windowId, pinned: false };
      },
      update: async (id, options) => {
        pins.push([id, options]);
      },
    },
  });
  const result = await mergeWindowsInto({ sources: [{ id: 10, tabIds: [1, 2, 3] }], targetWindowId: 20 });
  assert.deepEqual(result, { moved: 3, skipped: 0, failed: 0 });
  assert.deepEqual(pins, [
    [1, { pinned: true }],
    [3, { pinned: true }],
  ]);
});

void test('bulk moves count only reviewed IDs in the destination window and edge', async (t) => {
  const strip = Array.from({ length: 5 }, (_, index) => makeTab({ id: index, windowId: 1, index }));
  let result = [required(strip[0]), { ...required(strip[1]), index: 4, windowId: 2 }, required(strip[4])];
  installChrome(t, { tabs: { query: async () => strip, move: async () => result } });
  const move = () => moveTabsToWindowEdge(strip.slice(0, 2), 1, 'right');
  assert.deepEqual(await move(), { moved: 0, skipped: 0, failed: 2 });
  result = [
    { ...required(strip[0]), index: 4 },
    { ...required(strip[1]), index: 4 },
  ];
  assert.deepEqual(await move(), { moved: 2, skipped: 0, failed: 0 });
});
