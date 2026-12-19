import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';
import { init as initManager } from '@popup/panels/manager';
import { init as initDedup } from '@popup/panels/dedup';
import { init as initVault } from '@popup/panels/vault';
import { init as initRecommendations } from '@popup/panels/recommendations';
import { createBookmarkCache } from '@application/bookmark-cache';
import { buildExpandableGroup } from '@popup/ui/expandable-group';
import { mockDocument } from './helpers/dom.js';

const tab = (id, overrides) => ({ id, windowId: 1, index: id, url: 'https://site.test/' + id, ...overrides });
const settle = () => new Promise(resolve => setImmediate(resolve));

function setup(t, tabs, view = 'list') {
  const get = mockDocument(t);
  const urls = new Set();
  const searches = [];
  globalThis.chrome = {
    storage: { local: { get: async defaults => defaults } },
    bookmarks: { search: async ({ url }) => {
      searches.push(url);
      return urls.has(url) ? [{ url }] : [];
    } },
  };
  t.after(() => { delete globalThis.chrome; });
  const snapshot = { current: { tabs, windows: [] }, bookmarks: createBookmarkCache() };
  const filters = createFilterState();
  const render = initManager(filters, snapshot, () => view);
  return { get, searches, urls, filters, snapshot, render, list: get('closerList') };
}

test('group headers and tab rows skip Chrome favicons and refresh when a web icon arrives', t => {
  mockDocument(t);
  const state = {};
  const draw = item => buildExpandableGroup({ tabs: [item], initiallyExpanded: true }, state);
  const group = draw(tab(1, { url: 'chrome://settings/', favIconUrl: 'chrome://theme/current-channel-logo' }));
  assert.equal(group.querySelector('.tabset-header').firstElementChild.textContent, '🌐');
  assert.equal(group.querySelector('.tabset-tab-row').firstElementChild.textContent, '🌐');

  const favIconUrl = 'https://site.test/favicon.ico';
  draw(tab(1, { favIconUrl }));
  assert.deepEqual(group.querySelectorAll('.tabset-favicon').map(img => img.src), [favIconUrl, favIconUrl]);
});

test('Manager reuses an expanded 500-tab group, changing only affected rows and edge buttons', t => {
  const tabs = Array.from({ length: 500 }, (_, id) => tab(id, { url: 'chrome://newtab/' }));
  const { get, render, list, snapshot, searches } = setup(t, tabs);
  get('closerBlankOnlyToggle').checked = true;
  render();
  const header = list.querySelector('.manager-header');
  const block = list.querySelector('.window-block');
  const rows = [...block.children];
  assert.equal(rows.length, 500);
  const allocated = document.created;
  snapshot.current.tabs = structuredClone(tabs);
  render();
  assert.equal(document.created, allocated);
  assert.equal(list.querySelector('.window-edge-btn').disabled, true);

  snapshot.current.tabs[15].title = 'Changed';
  render();
  assert.equal(list.querySelector('.manager-header'), header);
  assert.equal(list.querySelector('.window-block'), block);
  assert.equal(block.children.filter((row, i) => row === rows[i]).length, 499);
  assert.equal(block.children[15].querySelector('.tab-meta-title').textContent, 'Changed');

  snapshot.current.tabs = [tab(501, { index: 0 }), ...tabs.map(item => ({ ...item, index: item.index + 1 }))];
  render();
  assert.equal(list.querySelector('.window-edge-btn').disabled, false);
  assert.equal(block.firstElementChild.querySelector('.tab-meta-url').title, 'Tab 2 · chrome://newtab/');
  assert.deepEqual(searches, []);
});

test('Manager refreshes affected ribbons and preserves remaining rows across filters and reordering', async t => {
  const tabs = [tab(1), tab(2), tab(3)];
  const { render, list, filters, snapshot, urls, searches } = setup(t, tabs);
  urls.add(tabs[0].url);
  urls.add(tabs[1].url);
  render();
  const header = list.querySelector('.manager-header');
  header.click();
  await settle();
  const block = list.querySelector('.window-block');
  const [first, second, third] = block.children;
  assert.equal(header.querySelector('.bookmark-ribbon'), null);
  assert.ok(first.querySelector('.bookmark-ribbon'));
  assert.equal(third.querySelector('.bookmark-ribbon'), null);
  assert.equal(searches.length, 3);

  urls.add(tabs[2].url);
  snapshot.bookmarks.invalidate(tabs[2].url);
  render();
  await settle();
  assert.ok(header.querySelector('.bookmark-ribbon'));
  assert.equal(block.children[0], first);
  assert.equal(block.children[1], second);
  assert.ok(block.children[2].querySelector('.bookmark-ribbon'));
  assert.equal(searches.length, 4);

  urls.clear();
  snapshot.bookmarks.invalidate(tabs[1].url);
  render();
  await settle();
  assert.equal(header.querySelector('.bookmark-ribbon'), null);
  assert.equal(block.children[1].querySelector('.bookmark-ribbon'), null);

  filters.add('site.test');
  render();
  const flat = [...list.children];
  snapshot.current.tabs = [tab(3), tab(1), tab(4)];
  render();
  assert.equal(list.children[0], flat[2]);
  assert.equal(list.children[1], flat[0]);
  assert.equal(list.contains(flat[1]), false);
  filters.clear();
  render();
  assert.equal(list.querySelector('.window-block').children.length, 3);
});

test('Tree reuses parents with new descendants and keeps fold, action targets and lazy windows current', t => {
  const tabs = [tab(1), tab(2, { openerTabId: 1 }), tab(3, { windowId: 2 })];
  const { get, render, list, snapshot, searches } = setup(t, tabs, 'tree');
  render();
  assert.equal(searches.length, 0);
  list.querySelector('.manager-header').click();
  const block = list.querySelector('.tab-tree');
  const [parent, child] = block.children;
  assert.equal(searches.length, 2);
  snapshot.current.tabs = structuredClone(tabs);
  render();
  assert.equal(block.children[1], child);
  assert.equal(searches.length, 2);
  parent.querySelector('.tree-toggle').click();
  assert.equal(block.children.length, 1);
  snapshot.current.tabs = [tab(0), tab(1), tab(4, { openerTabId: 1, title: 'New child' }), tabs[2]];
  render();
  assert.equal(block.children.length, 2);
  assert.equal(block.children[1], parent);
  parent.querySelector('.tree-toggle').click();
  assert.equal(block.children[2].querySelector('.tab-meta-title').textContent, 'New child');
  parent.querySelector('.tree-actions').click();
  assert.deepEqual(get('branchTabs').children.map(row => row.title), [tabs[0].url, 'https://site.test/4']);
  assert.equal(list.children[1].querySelector('.tab-tree'), null);
  list.children[1].querySelector('.manager-header').click();
  assert.equal(list.children[1].querySelector('.tab-tree').children.length, 1);
});

test('Dedup and Vault retain unchanged rows and replace moved or renamed matches', t => {
  const tabs = [tab(1), tab(2, { url: tab(1).url }), tab(3)];
  const { get, snapshot } = setup(t, tabs);
  const dedup = initDedup(snapshot);
  const vault = initVault(snapshot);
  get('vaultDomainInput').value = 'site.test';
  get('vaultDomainInput').focus = () => {};
  get('vaultAddDomainBtn').click();
  dedup();
  const header = get('dupList').querySelector('.dedup-header');
  header.click();
  const dupRows = get('dupList').querySelector('.window-block');
  const dup = [...dupRows.children];
  const matches = get('vaultMatchList');
  const before = [...matches.children];
  assert.equal(before.length, 3);
  snapshot.current.tabs = [tab(1), tab(4, { url: tab(1).url }), tab(3, { title: 'Updated' })];
  dedup();
  vault();
  assert.equal(get('dupList').querySelector('.dedup-header'), header);
  assert.equal(dupRows.children[0], dup[0]);
  assert.notEqual(dupRows.children[1], dup[1]);
  assert.equal(matches.children[0], before[0]);
  assert.notEqual(matches.children[1], before[1]);
  assert.equal(matches.children[2].querySelector('.tab-meta-title').textContent, 'Updated');
});

test('Recommendations preserves a selected row across ribbon updates, then forgets a changed URL', async t => {
  const lastAccessed = Date.now() - 10 * 86_400_000;
  const tabs = [tab(1, { lastAccessed }), tab(2, { lastAccessed })];
  const { get, filters, snapshot, urls } = setup(t, tabs);
  const render = initRecommendations(filters, snapshot);
  const list = get('recommendationsList');
  await render();
  list.querySelector('.tabset-header').click();
  const rows = list.querySelector('.tabset-tab-list');
  const [first, second] = rows.children;
  const checkbox = first.querySelector('.recommendation-selection').firstElementChild;
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change'));
  assert.equal(get('recommendationsSelection').textContent, '1 selected');
  urls.add(tabs[1].url);
  snapshot.bookmarks.invalidate(tabs[1].url);
  await render();
  assert.equal(rows.firstElementChild, first);
  assert.equal(checkbox.checked, true);
  assert.notEqual(rows.children[1], second);
  assert.ok(rows.children[1].querySelector('.bookmark-ribbon'));
  snapshot.current.tabs = [tab(1, { lastAccessed, url: 'https://another.test/' }), tabs[1]];
  await render();
  assert.notEqual(rows.firstElementChild, first);
  assert.equal(rows.firstElementChild.querySelector('.recommendation-selection').firstElementChild.checked, false);
  assert.equal(get('recommendationsSelection').textContent, '0 selected');
});

test('unchanged group and divider buttons operate on the latest tabs even after a lazy refresh', t => {
  mockDocument(t);
  const state = {};
  const calls = [];
  function draw(tabs, expanded) {
    return buildExpandableGroup({
      title: 'site.test', tabs, initiallyExpanded: expanded,
      windowNames: new Map([[1, 'Window 1']]),
      headerActions: [{ label: 'Close', className: 'close', onClick: () => calls.push(tabs[1].id) }],
      windowActions: () => [{ label: 'Move', className: 'move', onClick: () => calls.push(tabs[1].id) }],
      rowActions: item => [{
        label: 'Remove', className: 'remove',
        onClick({ removeTabRow }) { calls.push(item.id); removeTabRow(); },
      }],
    }, state);
  }
  const group = draw([tab(1), tab(2)], false);
  const close = group.querySelector('.close');
  draw([tab(1), tab(3)], false);
  assert.equal(group.querySelector('.window-block'), null);
  group.firstElementChild.click();
  const move = group.querySelector('.move');
  const remove = group.querySelector('.remove');
  draw([tab(1), tab(4)], true);
  assert.equal(group.querySelector('.close'), close);
  assert.equal(group.querySelector('.move'), move);
  close.click();
  move.click();
  remove.click();
  assert.deepEqual(calls, [4, 4, 1]);
  assert.equal(group.querySelector('.window-block').children.length, 1);
});
