import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';
import { init as initManager } from '@popup/features/manager/panel';
import { init as initDedup } from '@popup/features/dedup/panel';
import { init as initVault } from '@popup/features/vault/panel';
import { init as initRecommendations } from '@popup/features/recommendations/panel';
import type { ManagerView } from '@platform/contracts';
import { buildTabGroup } from '@popup/ui/lists/tab-group';
import { installChrome, makeTab, required, type TestTab } from '../helpers/fixtures.ts';
import { snapshotOf } from '../helpers/snapshot.ts';
import { mockDocument, mockElement } from '../helpers/dom.ts';

const tab = (id: number, overrides: Partial<TestTab> = {}) =>
  makeTab({ id, windowId: 1, index: id, url: 'https://site.test/' + id, ...overrides });
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(t: TestContext, tabs: TestTab[], view: ManagerView = 'list') {
  const get = mockDocument(t);
  const urls = new Set<string | undefined>();
  const searches: string[] = [];
  installChrome(t, {
    storage: { local: { get: async (defaults) => defaults } },
    bookmarks: {
      search: async ({ url }) => {
        searches.push(url);
        return urls.has(url) ? [{ url }] : [];
      },
    },
  });
  const snapshot = snapshotOf(tabs);
  const filters = createFilterState();
  const render = initManager(filters, snapshot, () => view);
  return { get, searches, urls, filters, snapshot, render, list: get('closerList') };
}

void test('group headers and tab rows skip Chrome favicons and refresh when a web icon arrives', (t) => {
  mockDocument(t);
  const state = {};
  const draw = (item: TestTab) =>
    mockElement(buildTabGroup({ tabs: [item], initiallyExpanded: true }, state));
  const group = draw(
    tab(1, { url: 'chrome://settings/', favIconUrl: 'chrome://theme/current-channel-logo' }),
  );
  assert.equal(required(group.find('.tabset-header').firstElementChild).textContent, '🌐');
  assert.equal(required(group.find('.tabset-tab-row').firstElementChild).textContent, '🌐');

  const favIconUrl = 'https://site.test/favicon.ico';
  draw(tab(1, { favIconUrl }));
  assert.deepEqual(
    group.querySelectorAll('.tabset-favicon').map((img) => img.src),
    [favIconUrl, favIconUrl],
  );
});

void test('Manager reuses an expanded 500-tab group, changing only affected rows and edge buttons', (t) => {
  const tabs = Array.from({ length: 500 }, (_, id) => tab(id, { url: 'chrome://newtab/' }));
  const { get, render, list, snapshot, searches } = setup(t, tabs);
  get('closerBlankOnlyToggle').checked = true;
  render();
  const header = list.find('.manager-header');
  const block = list.find('.window-block');
  const rows = [...block.children];
  assert.equal(rows.length, 500);
  const allocated = get.doc.created;
  snapshot.current.tabs = structuredClone(tabs);
  render();
  assert.equal(get.doc.created, allocated);
  assert.equal(list.find('.window-edge-btn').disabled, true);

  required(snapshot.current.tabs[15]).title = 'Changed';
  render();
  assert.equal(list.find('.manager-header'), header);
  assert.equal(list.find('.window-block'), block);
  assert.equal(block.children.filter((row, i) => row === rows[i]).length, 499);
  assert.equal(required(block.children[15]).find('.tab-meta-title').textContent, 'Changed');

  snapshot.current.tabs = [
    tab(501, { index: 0 }),
    ...tabs.map((item) => ({ ...item, index: item.index + 1 })),
  ];
  render();
  assert.equal(list.find('.window-edge-btn').disabled, false);
  assert.equal(required(block.firstElementChild).find('.tab-meta-url').title, 'Tab 2 · chrome://newtab/');
  assert.deepEqual(searches, []);
});

void test('Manager refreshes affected ribbons and preserves remaining rows across filters and reordering', async (t) => {
  const tabs = [tab(1), tab(2), tab(3)];
  const { render, list, filters, snapshot, urls, searches } = setup(t, tabs);
  urls.add(required(tabs[0]).url);
  urls.add(required(tabs[1]).url);
  render();
  const header = list.find('.manager-header');
  header.click();
  await settle();
  const block = list.find('.window-block');
  const [first, second, third] = block.children;
  assert.ok(first && second && third);
  assert.equal(header.querySelector('.bookmark-ribbon'), null);
  assert.ok(first.find('.bookmark-ribbon'));
  assert.equal(third.querySelector('.bookmark-ribbon'), null);
  assert.equal(searches.length, 3);

  urls.add(required(tabs[2]).url);
  snapshot.bookmarks.invalidate(required(tabs[2]).url);
  render();
  await settle();
  assert.ok(header.find('.bookmark-ribbon'));
  assert.equal(block.children[0], first);
  assert.equal(block.children[1], second);
  assert.ok(required(block.children[2]).find('.bookmark-ribbon'));
  assert.equal(searches.length, 4);

  urls.clear();
  snapshot.bookmarks.invalidate(required(tabs[1]).url);
  render();
  await settle();
  assert.equal(header.querySelector('.bookmark-ribbon'), null);
  assert.equal(required(block.children[1]).querySelector('.bookmark-ribbon'), null);

  filters.add('site.test');
  render();
  const flat = [...list.children];
  snapshot.current.tabs = [tab(3), tab(1), tab(4)];
  render();
  assert.equal(list.children[0], flat[2]);
  assert.equal(list.children[1], flat[0]);
  assert.equal(list.contains(required(flat[1])), false);
  filters.clear();
  render();
  assert.equal(list.find('.window-block').children.length, 3);
});

void test('Tree reuses parents with new descendants and keeps fold, action targets and lazy windows current', (t) => {
  const tabs = [tab(1), tab(2, { openerTabId: 1 }), tab(3, { windowId: 2 })];
  const { get, render, list, snapshot, searches } = setup(t, tabs, 'tree');
  render();
  assert.equal(searches.length, 0);
  list.find('.manager-header').click();
  const block = list.find('.tab-tree');
  const [parent, child] = block.children;
  assert.ok(parent && child);
  assert.equal(searches.length, 2);
  snapshot.current.tabs = structuredClone(tabs);
  render();
  assert.equal(block.children[1], child);
  assert.equal(searches.length, 2);
  parent.find('.tree-toggle').click();
  assert.equal(block.children.length, 1);
  snapshot.current.tabs = [tab(0), tab(1), tab(4, { openerTabId: 1, title: 'New child' }), required(tabs[2])];
  render();
  assert.equal(block.children.length, 2);
  assert.equal(block.children[1], parent);
  parent.find('.tree-toggle').click();
  assert.equal(required(block.children[2]).find('.tab-meta-title').textContent, 'New child');
  parent.find('.tree-actions').click();
  assert.deepEqual(
    get('branchTabs').children.map((row) => row.title),
    [required(tabs[0]).url, 'https://site.test/4'],
  );
  assert.equal(required(list.children[1]).querySelector('.tab-tree'), null);
  required(list.children[1]).find('.manager-header').click();
  assert.equal(required(list.children[1]).find('.tab-tree').children.length, 1);
});

void test('Dedup and Vault retain unchanged rows and replace moved or renamed matches', (t) => {
  const tabs = [tab(1), tab(2, { url: tab(1).url }), tab(3)];
  const { get, snapshot } = setup(t, tabs);
  const dedup = initDedup(snapshot);
  const vault = initVault(snapshot);
  get('vaultDomainInput').value = 'site.test';
  get('vaultDomainInput').focus = () => {};
  get('vaultAddDomainBtn').click();
  dedup();
  const header = get('dupList').find('.dedup-header');
  header.click();
  const dupRows = get('dupList').find('.window-block');
  const dup = [...dupRows.children];
  const matches = get('vaultMatchList');
  const before = [...matches.children];
  assert.equal(before.length, 3);
  snapshot.current.tabs = [tab(1), tab(4, { url: tab(1).url }), tab(3, { title: 'Updated' })];
  dedup();
  vault();
  assert.equal(get('dupList').find('.dedup-header'), header);
  assert.equal(dupRows.children[0], dup[0]);
  assert.notEqual(dupRows.children[1], dup[1]);
  assert.equal(matches.children[0], before[0]);
  assert.notEqual(matches.children[1], before[1]);
  assert.equal(required(matches.children[2]).find('.tab-meta-title').textContent, 'Updated');
});

void test('Recommendations preserves a selected row across ribbon updates, then forgets a changed URL', async (t) => {
  const lastAccessed = Date.now() - 10 * 86_400_000;
  const tabs = [tab(1, { lastAccessed }), tab(2, { lastAccessed })];
  const { get, filters, snapshot, urls } = setup(t, tabs);
  const render = initRecommendations(filters, snapshot);
  const list = get('recommendationsList');
  await render();
  list.find('.tabset-header').click();
  const rows = list.find('.tabset-tab-list');
  const [first, second] = rows.children;
  assert.ok(first && second);
  const checkbox = required(first.find('.recommendation-selection').firstElementChild);
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change'));
  assert.equal(get('recommendationsSelection').textContent, '1 selected');
  urls.add(required(tabs[1]).url);
  snapshot.bookmarks.invalidate(required(tabs[1]).url);
  await render();
  assert.equal(required(rows.firstElementChild), first);
  assert.equal(checkbox.checked, true);
  assert.notEqual(rows.children[1], second);
  assert.ok(required(rows.children[1]).find('.bookmark-ribbon'));
  snapshot.current.tabs = [tab(1, { lastAccessed, url: 'https://another.test/' }), required(tabs[1])];
  await render();
  assert.notEqual(rows.firstElementChild, first);
  assert.equal(
    required(rows.firstElementChild?.find('.recommendation-selection').firstElementChild).checked,
    false,
  );
  assert.equal(get('recommendationsSelection').textContent, '0 selected');
});

void test('unchanged group and divider buttons operate on the latest tabs even after a lazy refresh', (t) => {
  mockDocument(t);
  const state = {};
  const calls: number[] = [];
  function draw(tabs: TestTab[], expanded: boolean) {
    return mockElement(
      buildTabGroup(
        {
          title: 'site.test',
          tabs,
          initiallyExpanded: expanded,
          windowNames: new Map([[1, 'Window 1']]),
          headerActions: [
            { label: 'Close', className: 'close', onClick: () => calls.push(required(tabs[1]).id) },
          ],
          windowActions: () => [
            { label: 'Move', className: 'move', onClick: () => calls.push(required(tabs[1]).id) },
          ],
          rowActions: (item) => [
            {
              label: 'Remove',
              className: 'remove',
              onClick({ removeTabRow }) {
                calls.push(required(tabs[1]).id);
                calls.push(item.id);
                removeTabRow();
              },
            },
          ],
        },
        state,
      ),
    );
  }
  const group = draw([tab(1), tab(2)], false);
  const close = group.find('.close');
  draw([tab(1), tab(3)], false);
  assert.equal(group.querySelector('.window-block'), null);
  required(group.firstElementChild).click();
  const move = group.find('.move');
  const remove = group.find('.remove');
  draw([tab(1), tab(4)], true);
  assert.equal(group.find('.close'), close);
  assert.equal(group.find('.move'), move);
  close.click();
  move.click();
  remove.click();
  assert.deepEqual(calls, [4, 4, 4, 1]);
  assert.equal(group.find('.window-block').children.length, 1);
});

void test('a slower recommendation scan cannot replace a newer list or its selection', async (t) => {
  const lastAccessed = Date.now() - 10 * 86400000;
  const { snapshot, filters, get } = setup(t, [tab(1, { lastAccessed, title: 'Old' })]);
  const gate = Promise.withResolvers<boolean>();
  t.mock.method(snapshot.bookmarks, 'has', () => gate.promise, { times: 1 });
  const render = initRecommendations(filters, snapshot);
  const old = render();
  await settle();
  snapshot.current.tabs = [tab(2, { lastAccessed, title: 'Current' })];
  await render();
  const list = get('recommendationsList');
  list.find('.tabset-header').click();
  const checkbox = required(list.find('.recommendation-selection').firstElementChild);
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change'));
  gate.resolve(true);
  await old;
  assert.equal(list.find('.tab-meta-title').textContent, 'Current');
  assert.equal(list.find('.recommendation-selection').firstElementChild, checkbox);
  assert.equal(get('recommendationsSelection').textContent, '1 selected');
});

void test('canceling a recommendation review applies deferred changes without closing any tabs', async (t) => {
  const lastAccessed = Date.now() - 10 * 86400000;
  const { snapshot, filters, get } = setup(t, [tab(1, { lastAccessed, title: 'Reviewed' })]);
  const render = initRecommendations(filters, snapshot);
  await render();
  const list = get('recommendationsList');
  list.find('.tabset-header').click();
  list.find('.close-tab-btn').click();
  const dialog = get('recommendationsConfirm');
  assert.equal(dialog.open, true);
  snapshot.current.tabs = [tab(2, { lastAccessed, title: 'Replacement' })];
  await render();
  assert.equal(get('recommendationsConfirmNote').textContent, 'Reviewed');
  assert.equal(list.find('.tab-meta-title').textContent, 'Reviewed');
  dialog.close('cancel');
  await settle();
  assert.equal(list.find('.tab-meta-title').textContent, 'Replacement');
  assert.equal(get('recommendationsResult').textContent, '');
});
