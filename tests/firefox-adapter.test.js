import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { register } from 'tsx/esm/api';
import { tab } from './helpers/extension.js';
import { checkAdapter, fixture } from './helpers/adapter-contracts.js';
import { getDuplicateGroups, getDuplicateTabsForUrl } from '@core/duplicates';
import { planTabClosures } from '@core/tab-actions';
import { getRecommendations } from '@core/recommendations';
import { getSearchTabChildren } from '@core/search-tabs';
import { createFilterState } from '@core/filters';
import { buildTabTree } from '@core/tab-tree';

// Use the packaging config before loading any module that imports the platform.
const unregister = register({ tsconfig: 'tsconfig.firefox.json' });
after(() => unregister());
checkAdapter('firefox');

test('Firefox preserves store identity through both Dedup commands and live revalidation', async t => {
  const { live, removed } = fixture(t, 'firefox', tab(1, 'account.test', { active: true }),
    tab(2, 'account.test'), tab(3, 'account.test', { cookieStoreId: 'firefox-container-2', active: true }));
  const { TabsService } = await import('@platform');
  const { registerTabActions } = await import('@background/features/tab-actions');
  const { closeDuplicateGroups, closeEntireDuplicateGroup } = await import('@popup/commands');
  registerTabActions();
  const snapshot = await TabsService.all();
  const groups = getDuplicateGroups(snapshot);
  assert.deepEqual(groups.map(group => group.map(tab => tab.id)), [[1, 2]]);
  assert.deepEqual(getDuplicateTabsForUrl(snapshot, 1, snapshot[0].url), [snapshot[1]]);
  assert.deepEqual(getDuplicateTabsForUrl(snapshot, 1, snapshot[0].url, false, snapshot[2].cookieStoreId), []);
  assert.deepEqual(getDuplicateTabsForUrl(snapshot, 1, snapshot[0].url, true), []);
  live.get(2).cookieStoreId = live.get(3).cookieStoreId;
  assert.equal((await closeDuplicateGroups(groups, { keepNewest: true })).closed, 0);
  assert.equal((await closeEntireDuplicateGroup([snapshot[1], snapshot[2]])).closed, 0);
  assert.deepEqual(removed, []);
  live.get(2).cookieStoreId = snapshot[1].cookieStoreId;
  assert.equal((await closeDuplicateGroups(groups, { keepNewest: true })).closed, 1);
  assert.deepEqual(removed, [2]);
  const unknown = { ...snapshot[0], cookieStoreId: null };
  assert.deepEqual(planTabClosures([unknown], [unknown]), { ids: [], skipped: 1 });
});

test('Firefox checks window, split and pinned positions before reporting a move', async t => {
  const { api, live } = fixture(t, 'firefox',
    tab(1, 'left.test', { splitViewId: 0 }), tab(2, 'right.test', { splitViewId: 0 }),
    tab(3, 'normal.test'), tab(4, 'pinned.test', { pinned: true }));
  const { TabsService, WindowsService } = await import('@platform');
  const calls = [];
  api.tabs.move = async (id, options) => {
    calls.push([id, options]);
    return { ...live.get(id), ...options };
  };
  await assert.rejects(TabsService.moveOneWithinWindow(1, 2), /split view/);
  await assert.rejects(WindowsService.createWithTab(live.get(2)), /split view/);
  assert.deepEqual(await TabsService.moveWithinWindow([1, 3], 0), []);
  api.windows.get = async id => ({ id, incognito: id === 2 });
  await assert.rejects(TabsService.appendToWindow(3, 2), /private/);
  assert.deepEqual(calls, []);
  api.tabs.query = async query => {
    assert.deepEqual(query, { windowId: 3, pinned: true });
    return [{ id: 11, pinned: true }];
  };
  assert.equal((await TabsService.appendToWindow(4, 3)).index, 1);
  assert.equal((await TabsService.moveOneWithinWindow(3, 0)).index, 0);
  assert.deepEqual(calls, [[4, { index: 1, windowId: 3 }], [3, { index: 0 }]]);
  for (const wrong of [{ index: 1 }, { index: 0, windowId: 5 }]) {
    api.tabs.move = async () => ({ ...live.get(3), ...wrong });
    await assert.rejects(TabsService.moveOneWithinWindow(3, 0), /did not move/);
  }
});

test('Firefox rejects external command senders and removes its listener on unsubscribe', async t => {
  const { registerCommands, runCommand } = await import('@platform');
  const { api } = fixture(t, 'firefox');
  let count = 0;
  const off = registerCommands({ 'sort-tabs': () => ({ moved: ++count }) });
  const msg = { type: 'sort-tabs', windowId: 1 };
  assert.deepEqual(api.runtime.onMessage.emit(msg, { id: 'other' }, assert.fail), [undefined]);
  assert.deepEqual(await runCommand('sort-tabs', { windowId: 1 }), { moved: 1 });
  off();
  assert.deepEqual(api.runtime.onMessage.emit(msg, { id: api.runtime.id }, assert.fail), []);
  assert.equal(count, 1);
});

test('Firefox verifies the created window and restores a pin when moving a private tab', async t => {
  const { api, live } = fixture(t, 'firefox',
    tab(7, 'private.test', { incognito: true, pinned: true, cookieStoreId: 'firefox-private' }));
  const { TabsService, WindowsService } = await import('@platform');
  const target = await TabsService.get(7);
  await assert.rejects(WindowsService.createWithTab({ ...target, cookieStoreId: 'other' }), /changed/);
  api.windows.create = async () => ({ id: 2, incognito: true });
  await assert.rejects(WindowsService.createWithTab(target), /did not move/);
  api.windows.create = async options => {
    assert.deepEqual(options, { tabId: 7, incognito: true, focused: false });
    Object.assign(live.get(7), { pinned: false, windowId: 2 });
    return { id: 2, incognito: true, focused: true };
  };
  api.tabs.update = async (id, change) => Object.assign(live.get(id), change);
  assert.equal(await WindowsService.createWithTab(target), 2);
  assert.equal(live.get(7).pinned, true);
});

test('Firefox storage keeps UI settings in sync and bookmark events invalidate the relevant URLs', async t => {
  const { api, records } = fixture(t, 'firefox');
  const { BookmarkService, StorageService } = await import('@platform');
  await StorageService.initDefaults();
  assert.equal(records.local.autoDetect, false);
  assert.equal(records.sync.uiMode, 'sidepanel');
  const views = [];
  const off = StorageService.onManagerViewChanged(value => views.push(value));
  await StorageService.setManagerView('tree');
  await StorageService.setUiMode('popup');
  await StorageService.initDefaults();
  assert.equal((await StorageService.getUiPreferences()).managerView, 'tree');
  assert.equal(await StorageService.getUiMode(), 'popup');
  off();
  await StorageService.setManagerView('list');
  assert.deepEqual(views, ['tree']);

  const urls = [];
  const unsubscribe = BookmarkService.onUrlsChanged(url => urls.push(url));
  const url = 'https://one.test/';
  api.bookmarks.search = async () => [{ url: url + 'other' }];
  assert.equal(await BookmarkService.hasUrl(url), false);
  api.bookmarks.onCreated.emit('a', { url });
  api.bookmarks.onChanged.emit('a', { title: 'Title' });
  api.bookmarks.onChanged.emit('a', { url: url + 'changed' });
  api.bookmarks.onRemoved.emit('a', { node: { url: url + 'changed' } });
  unsubscribe();
  api.bookmarks.onCreated.emit('b', { url });
  assert.deepEqual(urls, [url, undefined, url + 'changed']);
});

test('Firefox recommendations and tree follow only openers in the same known store', async t => {
  const now = Date.now();
  fixture(t, 'firefox',
    tab(1, 'google.com', { url: 'https://google.com/search?q=one', lastAccessed: now - 8 * 86400000 }),
    tab(2, 'keep.test', { openerTabId: 1, lastAccessed: now }),
    tab(3, 'other.test', { openerTabId: 1, lastAccessed: now, cookieStoreId: 'firefox-container-2' }),
    tab(4, 'unknown.test', { openerTabId: 1, lastAccessed: now, cookieStoreId: undefined }),
    tab(5, 'invalid.test', { lastAccessed: -1 }));
  const { TabsService } = await import('@platform');
  const pages = await TabsService.all();
  const candidates = getRecommendations(pages, { now });
  assert.deepEqual(candidates.map(item => [item.id, item.ageDays, item.cookieStoreId]), [[1, 8, 'firefox-default']]);
  assert.deepEqual(getSearchTabChildren(pages, candidates, now).get(1).map(item => item.id), [2]);
  assert.deepEqual(buildTabTree(pages).get(1).map(row => row.depth), [0, 1, 0, 0, 0]);
});

test('Firefox internal pages stay out of filtered results, recommendations and opener branches', async () => {
  const { buildManagerModel } = await import('@application/manage-tabs');
  const pages = ['about:blank', 'about:newtab', 'about:home', 'about:preferences#privacy', 'about:addons'].map(
    (url, index) => ({ id: index + 1, index, windowId: 1, lastAccessed: 1, url, openerTabId: 7 }));
  const model = buildManagerModel(pages);
  assert.deepEqual([...model.tree.keys()], ['Blank tabs', 'about:preferences', 'about:addons']);
  assert.equal(model.tree.get('Blank tabs').length, 3);
  assert.deepEqual(createFilterState(['a.test']).filterTabs(pages), []);
  assert.deepEqual(getRecommendations(pages), []);
  assert.deepEqual(getDuplicateGroups([...pages, ...pages]), []);
  assert.ok(buildTabTree([...pages, tab(7, 'a.test')]).get(1).every(row => row.size === 1));
});
