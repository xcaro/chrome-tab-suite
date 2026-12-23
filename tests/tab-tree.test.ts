import assert from 'node:assert/strict';
import test from 'node:test';
import { createManagerState } from '@popup/features/manager/state';
import { createFilterState } from '@core/filters';
import { buildTabTree } from '@core/tab-tree';
import { StorageService } from '@platform';
import { renderTabTree } from '@popup/features/manager/tab-tree';
import { buildManagerModel } from '@application/manage-tabs';
import {
  installChrome,
  makeTab,
  required,
  type Changes,
  type TestTab,
  type Values,
} from './helpers/fixtures.ts';
import { mockDocument, mockElement } from './helpers/dom.ts';

function tab(id: number, openerTabId?: number, overrides: Partial<TestTab> = {}) {
  return makeTab({ id, index: id, windowId: 1, url: 'https://site.test/' + id, openerTabId, ...overrides });
}

void test('Tree keeps strip order among siblings and roots even when the opener follows its children', () => {
  const tabs = Object.freeze(
    [tab(3, 2), tab(4), tab(2, 4), tab(1, 4), tab(5)].map((item) => Object.freeze(item)),
  );
  const rows = required(buildTabTree(tabs).get(1));
  assert.deepEqual(
    rows.map(({ tab, depth, size }) => [tab.id, depth, size]),
    [
      [4, 0, 4],
      [1, 1, 1],
      [2, 1, 2],
      [3, 2, 1],
      [5, 0, 1],
    ],
  );
  assert.deepEqual(
    tabs.map((t) => t.id),
    [3, 4, 2, 1, 5],
  );
});

void test('Tree never links windows or privacy modes, and missing or internal openers leave roots', () => {
  const tabs = [
    tab(1),
    tab(2, 1, { windowId: 2 }),
    tab(3, 1, { incognito: true }),
    tab(4, 3, { incognito: true }),
    tab(5, 99),
    tab(6, 1, { url: 'chrome://settings' }),
    tab(7, 6),
  ];
  const tree = buildTabTree(tabs);
  assert.deepEqual(
    required(tree.get(1)).map((row) => [row.tab.id, row.depth]),
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [5, 0],
      [6, 0],
      [7, 0],
    ],
  );
  assert.deepEqual(
    required(tree.get(2)).map((row) => [row.tab.id, row.depth]),
    [[2, 0]],
  );
});

void test('blank and Chrome tabs appear as standalone rows and stay outside filtered results and web branches', () => {
  const tabs = [
    tab(1),
    tab(2, 1, { url: '' }),
    tab(3, 2),
    tab(4, 3, { url: 'about:blank' }),
    tab(5, undefined, { windowId: 2, url: 'chrome://newtab/' }),
    tab(6, 5, { windowId: 2, url: 'chrome://history/' }),
  ];
  const model = createManagerState(createFilterState()).update(tabs, {
    treeView: true,
    hostOnly: false,
    blankOnly: false,
  });
  const tree = buildTabTree(tabs, model.visibleTabs);
  assert.deepEqual(
    required(tree.get(1)).map((row) => [row.tab.id, row.size]),
    [
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ],
  );
  assert.deepEqual(
    required(tree.get(2)).map((row) => [row.tab.id, row.depth]),
    [
      [5, 0],
      [6, 0],
    ],
  );
  const filterState = createFilterState(['site.test']);
  const filtered = buildManagerModel(tabs, { filterState, groupByDomain: false });
  assert.deepEqual(
    filtered.visibleTabs.map((tab) => tab.id),
    [1, 3],
  );
  const matches = buildTabTree(tabs, filtered.visibleTabs);
  assert.deepEqual(
    required(matches.get(1)).map((row) => row.tab.id),
    [1, 3],
  );
  assert.equal(matches.has(2), false);
});

void test('Blank tabs filters List and Tree within the selected windows and combines with Host-only tabs', () => {
  const tabs = [
    undefined,
    '',
    'about:blank',
    'chrome://newtab/',
    'chrome://new-tab-page/',
    'chrome://settings/',
    'https://site.test/',
    'https://site.test/path',
    'about:blank',
  ].map((url, id) => tab(id, undefined, { url, windowId: id === 8 ? 2 : 1 }));
  const options = { blankOnly: true, selectedWindowIds: new Set([1]) };
  const list = buildManagerModel(tabs, options);
  const tree = buildManagerModel(tabs, { ...options, groupByDomain: false });
  assert.equal(list.totalTabs, 8);
  assert.deepEqual(list.visibleTabs, tabs.slice(0, 6));
  assert.deepEqual(required(list.tree).get('Blank tabs'), tabs.slice(0, 5));
  assert.deepEqual(required(list.tree).get('chrome://settings'), [required(tabs[5])]);
  assert.deepEqual(tree.visibleTabs, list.visibleTabs);
  const rows = buildTabTree(tabs, tree.visibleTabs);
  assert.deepEqual(
    required(rows.get(1)).map((row) => row.tab),
    list.visibleTabs,
  );
  assert.equal(rows.has(2), false);

  const both = buildManagerModel(tabs, { ...options, hostOnly: true });
  assert.deepEqual(both.visibleTabs, [...list.visibleTabs, required(tabs[6])]);
  const filterState = createFilterState(['site.test']);
  assert.deepEqual(buildManagerModel(tabs, { blankOnly: true, filterState }).visibleTabs, []);
  required(tabs[0]).url = 'https://site.test/loaded';
  assert.deepEqual(buildManagerModel(tabs, options).visibleTabs, tabs.slice(1, 6));
});

void test('self-links and cycles cannot hide, duplicate or group unrelated tabs', () => {
  const tabs = [tab(1, 3), tab(2, 3), tab(3, 4), tab(4, 2), tab(5, 5)];
  const rows = required(buildTabTree(tabs).get(1));
  assert.deepEqual(
    rows.map((row) => [row.tab.id, row.size]),
    [
      [2, 1],
      [3, 2],
      [1, 1],
      [4, 1],
      [5, 1],
    ],
  );
  assert.deepEqual(
    required(buildTabTree(tabs, [required(tabs[0])]).get(1)).map((row) => row.tab.id),
    [3, 1],
  );
});

void test('deep branches are not truncated or limited by the JS call stack', () => {
  const tabs = Array.from({ length: 10000 }, (_, i) => tab(i + 1, i));
  const rows = required(buildTabTree(tabs).get(1));
  assert.equal(rows.length, tabs.length);
  assert.equal(required(rows[0]).size, tabs.length);
  assert.equal(required(rows.at(-1)).depth, tabs.length - 1);
});

void test('Tree windows use the List disclosure, defer rows and retain expansion through filters and refreshes', (t) => {
  mockDocument(t);
  const tabs = Array.from({ length: 240 }, (_, id) =>
    tab(id, undefined, { windowId: 1 + Math.floor(id / 80) }),
  );
  tabs.push(tab(240, undefined, { windowId: 2, url: 'chrome-extension://abc/options.html' }));
  const model = createManagerState(createFilterState()).update(tabs, {
    treeView: true,
    hostOnly: false,
    blankOnly: false,
  });
  const list = document.createElement('div');
  const dom = mockElement(list);
  const expandedWindows = new Set<number>();
  const rendered: number[] = [];
  function refresh(filtered = false) {
    rendered.length = 0;
    renderTabTree(list, model, {
      filtered,
      expandedWindows,
      collapsed: new Set(),
      onBranch() {},
      renderRow(item) {
        rendered.push(item.windowId);
        return document.createElement('div');
      },
    });
  }

  refresh();
  assert.equal(rendered.length, 0);
  const header = required(dom.children[1]).find('.manager-header');
  assert.equal(header.find('.manager-count').textContent, '80 of 81');
  header.click();
  assert.deepEqual(rendered, Array(80).fill(2));
  header.click();
  assert.equal(required(header.children.at(-1))['aria-expanded'], 'false');
  header.click();
  assert.equal(rendered.length, 80);
  refresh(true);
  assert.equal(rendered.length, 240);
  refresh();
  assert.deepEqual(rendered, Array(80).fill(2));
  required(dom.children[0]).find('.manager-header').click();
  assert.deepEqual(expandedWindows, new Set([1, 2]));
  required(dom.children[1]).find('.manager-header').click();
  assert.deepEqual(expandedWindows, new Set([1]));
  assert.equal(model.visibleTabs.length, 240);
});

void test('filtered ancestors are context only and Manager targets never change between views', () => {
  const tabs = [
    tab(1),
    tab(2, 1),
    tab(3, 2, { url: 'https://other.test/' }),
    tab(4, 1),
    tab(5, 2, { url: 'https://other.test/path' }),
    tab(6, 3, { windowId: 2 }),
  ];
  const filterState = createFilterState();
  filterState.add('other.test');
  for (const options of [{ filterState }, { hostOnly: true }, { selectedWindowIds: new Set([2]) }, {}]) {
    const domain = buildManagerModel(tabs, options);
    const tree = buildManagerModel(tabs, { ...options, groupByDomain: false });
    assert.equal(tree.tree, null);
    assert.deepEqual(tree.visibleTabs, domain.visibleTabs);
    assert.deepEqual(tree.windowContext, domain.windowContext);
    const rows = [...buildTabTree(tabs, tree.visibleTabs).values()].flat();
    const targets = rows.filter((row) => !row.contextOnly).map((row) => row.tab.id);
    assert.deepEqual(targets.sort(), domain.visibleTabs.map((t) => t.id).sort());
    if (options.filterState) {
      assert.deepEqual(
        rows.map((row) => [row.tab.id, row.contextOnly]),
        [
          [1, true],
          [2, true],
          [3, false],
          [5, false],
        ],
      );
    }
  }
  assert.equal(buildTabTree(tabs, []).size, 0);
  assert.deepEqual([...required(buildManagerModel(tabs).tree).keys()], ['site.test', 'other.test']);
});

void test('Manager defaults to List and syncs only the view preference across extension views', async (t) => {
  const values: Values = { theme: 'dark', uiMode: 'popup' };
  const received: string[] = [];
  let notify: ((changes: Changes) => void) | undefined;
  installChrome(t, {
    storage: {
      sync: {
        get: async (defaults) => ({ ...defaults, ...values }),
        set: async (update) => Object.assign(values, update),
        onChanged: {
          addListener(fn) {
            notify = fn;
          },
        },
      },
    },
  });
  assert.equal((await StorageService.getUiPreferences()).managerView, 'list');
  await StorageService.setManagerView('tree');
  assert.deepEqual(await StorageService.getUiPreferences(), {
    theme: 'dark',
    uiMode: 'popup',
    managerView: 'tree',
    recommendationsView: 'priority',
  });
  values.managerView = 'unsupported';
  assert.equal((await StorageService.getUiPreferences()).managerView, 'list');
  StorageService.onManagerViewChanged((value) => received.push(value));
  required(notify)({ theme: { newValue: 'light' } });
  required(notify)({ managerView: { newValue: 'tree' } });
  required(notify)({ managerView: { oldValue: 'tree' } });
  assert.deepEqual(received, ['tree', 'list']);
});
