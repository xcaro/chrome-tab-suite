import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerWindowActions } from '@background/features/window-actions';
import { registerTabActions } from '@background/features/tab-actions';
import { registerTabSort } from '@background/features/sort-tabs';
import { required, type TestTab } from '../helpers/fixtures.ts';
import { extension, settle, tab } from '../helpers/extension.ts';

async function open(t: TestContext, tabs: TestTab[]) {
  const view = extension(t, tabs);
  registerWindowActions();
  registerTabActions();
  registerTabSort();
  await import('@popup/app?' + encodeURIComponent(t.name));
  await settle();
  return view;
}

void test('startup registers badge, native display mode, defaults and Merge responses', async (t) => {
  const { api: chrome, calls, records } = extension(t, [tab(1, 'a.test'), tab(2, 'a.test')]);
  await import('@background/index');
  await settle();
  assert.deepEqual(calls.badges, ['1']);
  assert.deepEqual(calls.popups, ['']);
  assert.deepEqual(calls.sidePanels, [true]);
  await Promise.all(chrome.runtime.onInstalled.emit({ reason: 'install' }));
  assert.deepEqual(records.local, { autoDetect: false, enabledFeatures: {} });
  assert.deepEqual(records.sync, { uiMode: 'sidepanel' });
  await chrome.storage.sync.set({ uiMode: 'popup' });
  await settle();
  assert.equal(calls.popups.at(-1), 'popup/app.html');
  assert.equal(calls.sidePanels.at(-1), false);
  await chrome.storage.local.set({ autoDetect: true, keepNewest: false, enabledFeatures: { badge: false } });
  const saved = structuredClone(records);
  await Promise.all(chrome.runtime.onInstalled.emit({ reason: 'update' }));
  await Promise.all(chrome.runtime.onStartup.emit());
  assert.deepEqual(records, saved);
  assert.deepEqual(calls.popups, ['', '', 'popup/app.html', 'popup/app.html']);
  // A re-enabled unpacked install can arrive with existing local and sync data.
  await Promise.all(chrome.runtime.onInstalled.emit({ reason: 'install' }));
  assert.deepEqual(records, saved);
  const response = await chrome.runtime.sendMessage({
    type: 'merge-windows',
    sources: [],
    targetWindowId: 99,
  });
  assert.ok(
    response && typeof response === 'object' && 'error' in response && typeof response.error === 'string',
  );
  assert.match(response.error, /destination window has closed/);
});

void test('popup shares Manager filters with Recommendations and persists Settings in the original areas', async (t) => {
  const lastAccessed = Date.now() - 10 * 86400000;
  const { get, filter, records } = await open(t, [
    tab(1, 'one.test', { lastAccessed }),
    tab(2, 'two.test', { lastAccessed }),
  ]);
  assert.equal(get('gTabsOpen').textContent, '2');
  assert.equal(get('closerBadge').textContent, '2');
  filter('closer', 'one.test');
  get('nav-recommendations').click();
  await settle();
  assert.equal(get('recommendationsBadge').textContent, '1');
  assert.equal(get('nav-recommendations')['aria-current'], 'true');
  get('nav-settings').click();
  for (const [name, value] of [
    ['ManagerView', 'tree'],
    ['Theme', 'dark'],
    ['UiMode', 'popup'],
  ] as const) {
    const select = get('settings' + name);
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }
  get('settingsAutoDetect').checked = true;
  get('settingsAutoDetect').dispatchEvent(new Event('change'));
  await settle();
  assert.deepEqual(records.sync, { managerView: 'tree', theme: 'dark', uiMode: 'popup' });
  assert.deepEqual(records.local, { autoDetect: true });
  assert.equal(document.body.dataset.uiMode, 'popup');
  assert.equal(get('settingsAutoStatus').textContent, 'on');
  get('nav-closer').click();
  assert.equal(get('closerBadge').textContent, '1 of 2');
  assert.equal(required(get('managerView').children[1])['aria-pressed'], 'true');
  assert.equal(get('closerList').querySelectorAll('.tree-window').length, 1);
});

void test('Manager switches views in place and keeps the filter and Settings in sync', async (t) => {
  const { get, filter, records } = await open(t, [tab(1, 'one.test'), tab(2, 'two.test')]);
  const [list, tree] = get('managerView').children;
  assert.ok(list && tree);
  const settings = get('settingsManagerView');
  assert.deepEqual([list.textContent, tree.textContent], ['List', 'Tree']);
  assert.equal(list['aria-pressed'], 'true');
  list.click();
  assert.deepEqual(records.sync, {});

  filter('closer', 'one.test');
  tree.click();
  await settle();
  assert.deepEqual(records.sync, { managerView: 'tree' });
  assert.equal(settings.value, 'tree');
  assert.equal(list['aria-pressed'], 'false');
  assert.equal(tree['aria-pressed'], 'true');
  assert.equal(get('closerList').querySelectorAll('.tree-window').length, 1);
  assert.equal(get('closerBadge').textContent, '1 of 2');

  list.click();
  await settle();
  assert.equal(settings.value, 'list');
  assert.equal(get('closerList').querySelector('.tree-window'), null);
  assert.equal(get('closerList').querySelectorAll('.manager-tab-row').length, 1);
});

void test('a failed view change keeps the saved selection and allows retrying', async (t) => {
  const { api: chrome, get } = await open(t, []);
  const [list, tree] = get('managerView').children;
  assert.ok(list && tree);
  t.mock.method(
    chrome.storage.sync,
    'set',
    async () => {
      throw Error('Storage unavailable');
    },
    { times: 1 },
  );
  tree.click();
  await settle();
  assert.match(get('toast').textContent, /Could not save/);
  assert.equal(get('settingsManagerView').value, 'list');
  assert.equal(list['aria-pressed'], 'true');
  tree.click();
  await settle();
  assert.equal(get('settingsManagerView').value, 'tree');
  assert.equal(tree['aria-pressed'], 'true');
});

void test('Recommendations switches between priority and root domain without losing selections or expanded groups', async (t) => {
  const ago = (days: number) => Date.now() - days * 86_400_000;
  const { get, records } = await open(t, [
    tab(1, 'docs.example.co.uk', { lastAccessed: ago(10) }),
    tab(2, 'another.co.uk', { lastAccessed: ago(40) }),
    tab(3, 'www.example.co.uk', { lastAccessed: ago(100) }),
  ]);
  const view = get('settingsRecommendationsView');
  const [priority, byDomain] = get('recommendationsView').children;
  assert.ok(priority && byDomain);
  const list = get('recommendationsList');
  const titles = () => list.querySelectorAll('.tabset-title').map((node) => node.textContent);
  get('nav-recommendations').click();
  await settle();
  assert.equal(view.value, 'priority');
  assert.equal(priority['aria-pressed'], 'true');
  assert.deepEqual(titles(), ['Very stale', 'Stale', 'Review']);
  required(list.children[2]).find('.tabset-header').click();
  const checkbox = required(list.find('.recommendation-selection').firstElementChild);
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change'));

  byDomain.click();
  await settle();
  assert.deepEqual(records.sync, { recommendationsView: 'domain' });
  assert.equal(view.value, 'domain');
  assert.equal(byDomain['aria-pressed'], 'true');
  assert.equal(get('settingsManagerView').value, 'list');
  assert.deepEqual(titles(), ['example.co.uk', 'another.co.uk']);
  assert.equal(get('recommendationsBadge').textContent, '3');
  const domain = required(list.firstElementChild);
  assert.equal(domain.find('.tabset-count').textContent, '2');
  assert.equal(domain.dataset.priority, '1');
  domain.find('.tabset-header').click();
  assert.deepEqual(
    domain.querySelectorAll('.recommendation-reason').map((el) => el.dataset.priority),
    ['1', '3'],
  );
  const selections = domain.querySelectorAll('.recommendation-selection');
  assert.deepEqual(
    selections.map((el) => required(el.firstElementChild).checked),
    [false, true],
  );
  assert.equal(get('recommendationsSelection').textContent, '1 selected');

  get('nav-settings').click();
  view.value = 'priority';
  view.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(records.sync.recommendationsView, 'priority');
  assert.equal(priority['aria-pressed'], 'true');
  assert.equal(byDomain['aria-pressed'], 'false');
  get('nav-recommendations').click();
  await settle();
  assert.deepEqual(titles(), ['Very stale', 'Stale', 'Review']);
  assert.equal(required(list.children[2]?.find('.recommendation-selection').firstElementChild).checked, true);
});

void test('Domain view counts only filtered, non-excluded recommendations and updates the group priority', async (t) => {
  const {
    api: chrome,
    get,
    filter,
  } = await open(t, [
    tab(1, 'old.example.com', { lastAccessed: Date.now() - 100 * 86_400_000 }),
    tab(2, 'docs.example.com', { lastAccessed: Date.now() - 10 * 86_400_000 }),
    tab(3, 'another.test', { lastAccessed: Date.now() - 45 * 86_400_000 }),
  ]);
  await chrome.storage.sync.set({ recommendationsView: 'domain' });
  filter('closer', 'example.com');
  get('nav-recommendations').click();
  await settle();
  const list = get('recommendationsList');
  assert.equal(list.children.length, 1);
  const group = required(list.firstElementChild);
  assert.equal(group.find('.tabset-title').textContent, 'example.com');
  assert.equal(group.dataset.priority, '1');
  group.find('.tabset-header').click();
  await chrome.storage.local.set({ recommendationExcludedDomains: ['old.example.com'] });
  await settle();
  assert.equal(required(list.firstElementChild), group);
  assert.equal(group.dataset.priority, '3');
  assert.equal(group.find('.tabset-count').textContent, '1');
  assert.equal(group.find('.tab-meta-title').textContent, 'docs.example.com');
  assert.equal(get('recommendationsHiddenCount').textContent, '1 tab hidden by exclusions');
});

void test('Settings saves and removes path exclusions alongside existing domains', async (t) => {
  t.mock.getter(globalThis, 'navigator', () => ({
    locks: { request: (_key: string, run: () => Promise<unknown>) => run() },
  }));
  const lastAccessed = Date.now() - 10 * 86400000;
  const {
    api: chrome,
    get,
    records,
  } = await open(t, [
    tab(1, 'www.google.com', { lastAccessed, url: 'https://www.google.com/search?q=tabs' }),
    tab(2, 'www.google.com', { lastAccessed, url: 'https://www.google.com/maps' }),
  ]);
  await chrome.storage.local.set({ recommendationExcludedDomains: ['example.com'] });
  get('nav-settings').click();
  const input = get('excludedDomainsInput');
  input.focus = () => {};
  input.setCustomValidity = (message) => {
    input.validationMessage = message;
  };
  input.reportValidity = () => {};
  async function submit(value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    get('recommendationExclusionsForm').dispatchEvent(new Event('submit'));
    await settle();
  }
  await submit('google.com/search, bad domain/path');
  assert.match(input.validationMessage, /bad domain/);
  assert.deepEqual(records.local.recommendationExcludedDomains, ['example.com']);

  await submit(' Google.COM./search/, google.com/search\nexample.org/Org/Repo ');
  assert.equal(input.value, '');
  assert.deepEqual(records.local.recommendationExcludedDomains, [
    'example.com',
    'google.com/search',
    'example.org/Org/Repo',
  ]);
  const tag = required(get('excludedDomainTags').children[1]);
  assert.equal(required(tag.firstElementChild).textContent, 'google.com/search');
  get('nav-recommendations').click();
  await settle();
  assert.equal(get('recommendationsBadge').textContent, '1');
  get('nav-settings').click();
  tag.find('.tag-remove').click();
  await settle();
  assert.deepEqual(records.local.recommendationExcludedDomains, ['example.com', 'example.org/Org/Repo']);
  get('nav-recommendations').click();
  await settle();
  assert.equal(get('recommendationsBadge').textContent, '2');
});

void test('Vault saves only matching URLs, in a flat folder, before closing eligible tabs', async (t) => {
  const { get, filter, saved, removed } = await open(t, [
    tab(1, 'one.test'),
    tab(2, 'two.test'),
    tab(3, 'one.test', { pinned: true, url: 'https://one.test/p' }),
  ]);
  get('nav-vault').click();
  filter('vault', 'one.test');
  assert.equal(get('vaultMatchBadge').textContent, '2');
  get('closeTabs').checked = true;
  get('saveBtn').click();
  await settle();
  assert.deepEqual(
    saved.map((node) => [node.parentId, node.url ?? node.title]),
    [
      ['1', 'One.test'],
      ['2', 'https://one.test/'],
      ['2', 'https://one.test/p'],
    ],
  );
  assert.deepEqual(removed, [1]);
  assert.equal(get('gTabsOpen').textContent, '2');
  assert.equal(get('saveBtn').disabled, false);
  assert.match(get('toast').textContent, /Saved 2 tabs.*1 closed.*1 kept open/);
});

void test('Vault keeps root and subdomain folders, and skips duplicates, private and pinned tabs', async (t) => {
  const { get, saved, removed } = await open(t, [
    tab(1, 'one.test'),
    tab(2, 'one.test'),
    tab(3, 'blog.one.test'),
    tab(4, 'two.test', { incognito: true }),
    tab(5, 'three.test', { pinned: true }),
  ]);
  get('nav-vault').click();
  get('folderName').value = 'Archive';
  get('skipPinned').checked = get('skipDupes').checked = true;
  get('saveBtn').click();
  await settle();
  assert.deepEqual(
    saved.map((node) => [node.parentId, node.url ?? node.title]),
    [
      ['1', 'Archive'],
      ['2', 'one.test'],
      ['3', 'https://one.test/'],
      ['3', 'blog.one.test'],
      ['5', 'https://blog.one.test/'],
    ],
  );
  assert.deepEqual(removed, []);
});

void test('Manager uses only the reviewed matches when the move dialog is confirmed', async (t) => {
  const { api: chrome, get, filter, live } = await open(t, [tab(1, 'one.test'), tab(2, 'one.test')]);
  const moves: number[] = [];
  chrome.windows.create = async (options) => {
    moves.push(options.tabId);
    return { id: 2 };
  };
  filter('closer', 'one.test');
  get('btnNewWindow').click();
  const dialog = get('moveWindowConfirm');
  assert.equal(dialog.open, true);
  live.set(2, tab(2, 'changed.test'));
  live.set(3, tab(3, 'one.test'));
  dialog.returnValue = 'move';
  dialog.dispatchEvent(new Event('close'));
  await settle();
  assert.deepEqual(moves, [1]);
  assert.match(get('toast').textContent, /Moved 1 tab.*1 skipped/);
});

void test('Dedup confirms the reviewed groups and keep mode before closing duplicates', async (t) => {
  const { get, records, removed, live } = await open(t, [tab(1, 'one.test'), tab(2, 'one.test')]);
  records.session.tabSortOpenedOrder = { last: 2, tabs: { 1: 2, 2: 1 } };
  get('nav-dedup').click();
  assert.equal(get('gDupCount').textContent, '1');
  const button = get('btnDedupeClose');
  const dialog = get('closeTabsConfirm');
  button.click();
  assert.equal(dialog.open, true);
  assert.match(get('closeTabsTitle').textContent, /1 group/);
  assert.match(get('closeTabsNote').textContent, /Active and pinned tabs stay open.*newest/);
  dialog.close('cancel');
  await settle();
  assert.deepEqual(removed, []);
  assert.equal(button.disabled, false);
  button.click();
  get('keepModeToggle').checked = false;
  get('keepModeToggle').dispatchEvent(new Event('change'));
  live.set(3, tab(3, 'two.test', { active: true }));
  live.set(4, tab(4, 'two.test'));
  get('btnDedupeScan').click();
  await settle();
  assert.equal(get('gDupCount').textContent, '2');
  dialog.close('confirm');
  await settle();
  assert.deepEqual(removed, [2]);
  assert.equal(get('gDupCount').textContent, '1');
});

void test('Recommendations only saves and closes the selected stale page after confirmation', async (t) => {
  const lastAccessed = Date.now() - 10 * 86400000;
  const { get, removed, saved } = await open(t, [
    tab(1, 'one.test', { lastAccessed }),
    tab(2, 'two.test', { lastAccessed }),
  ]);
  get('nav-recommendations').click();
  await settle();
  const list = get('recommendationsList');
  list.find('.tabset-header').click();
  const checkbox = required(list.find('.recommendation-selection').firstElementChild);
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change'));
  get('recommendationsSave').click();
  const dialog = get('recommendationsConfirm');
  assert.equal(dialog.open, true);
  assert.deepEqual([...saved], []);
  dialog.returnValue = 'confirm';
  dialog.dispatchEvent(new Event('close'));
  await settle();
  assert.deepEqual(removed, [1]);
  assert.deepEqual(
    saved.filter((node) => node.url).map((node) => node.url),
    ['https://one.test/'],
  );
  assert.match(get('recommendationsResult').textContent, /Saved 1.*Closed 1/);
});

void test('removing a Vault filter during the tab query never expands a running save or close', async (t) => {
  const {
    api: chrome,
    get,
    filter,
    saved,
    removed,
  } = await open(t, [tab(1, 'one.test'), tab(2, 'two.test')]);
  get('nav-vault').click();
  filter('vault', 'one.test');
  get('closeTabs').checked = true;
  const query = chrome.tabs.query;
  const gate = Promise.withResolvers<void>();
  chrome.tabs.query = async (options) => {
    await gate.promise;
    return query(options);
  };
  get('saveBtn').click();
  get('vaultDomainTags').find('.tag-remove').click();
  gate.resolve();
  await settle();
  assert.deepEqual(
    saved.map((node) => node.url ?? node.title),
    ['One.test', 'https://one.test/'],
  );
  assert.deepEqual(removed, [1]);
  assert.match(get('toast').textContent, /Saved 1.*One.test.*\(one.test\)/);
});

void test('Dedup cannot issue conflicting closes after a rescan or re-enable an empty selection', async (t) => {
  const { api: chrome, get, records, removed } = await open(t, [tab(1, 'one.test'), tab(2, 'one.test')]);
  records.session.tabSortOpenedOrder = { last: 2, tabs: { 1: 1, 2: 2 } };
  get('nav-dedup').click();
  const gate = Promise.withResolvers<void>();
  const query = chrome.tabs.query;
  let reads = 0;
  chrome.tabs.query = async (options) => {
    const selection = await query(options);
    if (++reads === 1) await gate.promise;
    return selection;
  };
  const button = get('btnDedupeClose');
  button.click();
  get('closeTabsConfirm').close('confirm');
  await settle();
  get('btnDedupeScan').click();
  await settle();
  const locked = button.disabled;
  get('keepModeToggle').checked = false;
  get('keepModeToggle').dispatchEvent(new Event('change'));
  button.click();
  await settle();
  gate.resolve();
  await settle();
  assert.deepEqual(removed, [1]);
  assert.equal(locked, true);
  assert.equal(button.disabled, true);
});

void test('Manager keeps Close all locked across live renders and derives its final state from the filter', async (t) => {
  const { api: chrome, get, filter, removed } = await open(t, [tab(1, 'one.test'), tab(2, 'two.test')]);
  filter('closer', 'one.test');
  const gate = Promise.withResolvers<void>();
  const query = chrome.tabs.query;
  chrome.tabs.query = async (options) => {
    await gate.promise;
    return query(options);
  };
  const button = get('btnCloserCloseAll');
  button.click();
  const dialog = get('closeTabsConfirm');
  assert.equal(dialog.open, true);
  assert.match(get('closeTabsNote').textContent, /1 tab matching your filter/);
  filter('closer', 'two.test');
  dialog.close('confirm');
  await settle();
  const locked = button.disabled;
  button.click();
  gate.resolve();
  await settle();
  assert.deepEqual(removed, [1]);
  assert.equal(locked, true);
  assert.equal(button.disabled, false);
  button.click();
  dialog.close();
  await settle();
  assert.deepEqual(removed, [1]);
  assert.equal(button.disabled, false);
  button.click();
  dialog.close('confirm');
  await settle();
  assert.deepEqual(removed, [1, 2]);
  assert.equal(button.disabled, true);
});

void test('window buttons limit Manager group closure and drop a tab that changed windows', async (t) => {
  const { get, removed, live } = await open(t, [
    tab(1, 'one.test'),
    tab(2, 'one.test'),
    tab(3, 'one.test', { windowId: 2 }),
  ]);
  const tags = get('closerWindowTags');
  required(tags.firstElementChild).click();
  assert.equal(required(tags.firstElementChild)['aria-pressed'], 'true');
  assert.equal(get('closerBadge').textContent, '2');
  const buttons = get('closerList').querySelectorAll('.tab-group-btn');
  required(buttons.find((button) => button.title.startsWith('Close'))).click();
  const dialog = get('closeTabsConfirm');
  assert.equal(dialog.open, true);
  assert.match(get('closeTabsNote').textContent, /2 tabs in “one.test”/);
  await settle();
  assert.deepEqual(removed, []);
  live.set(2, tab(2, 'one.test', { windowId: 2 }));
  required(tags.firstElementChild).click();
  dialog.close('confirm');
  await settle();
  assert.deepEqual(removed, [1]);
  assert.match(get('toast').textContent, /Closed 1 tab.*1 skipped/);
});

void test('opening a view reads saved preferences without rewriting them or loading hidden panels', async (t) => {
  const { get, records } = extension(t, [tab(1, 'one.test')]);
  Object.assign(records.sync, {
    theme: 'light',
    uiMode: 'popup',
    managerView: 'tree',
    recommendationsView: 'domain',
  });
  records.local.autoDetect = true;
  records.local.keepNewest = false;
  const before = structuredClone(records);
  await import('@popup/app');
  await settle();
  assert.deepEqual(records, before);
  assert.equal(get('settingsTheme').value, 'light');
  assert.equal(get('settingsRecommendationsView').value, 'domain');
  assert.equal(required(get('managerView').children[1])['aria-pressed'], 'true');
  assert.equal(required(get('recommendationsView').children[1])['aria-pressed'], 'true');
  assert.equal(document.body.dataset.uiMode, 'popup');
  assert.equal(get('keepModeToggle').checked, false);
  assert.equal(get('settingsAutoDetect').checked, true);
  assert.equal(get('closerList').querySelectorAll('.tree-window').length, 1);
  assert.equal(get('recommendationsList').children.length, 0);
});

void test('Manager and Dedup still close individual rows without the group dialog', async (t) => {
  const { get, removed } = await open(t, [tab(1, 'one.test'), tab(2, 'one.test'), tab(3, 'one.test')]);
  get('closerList').find('.manager-header').click();
  get('closerList').find('.manager-tab-row').find('.close-tab-btn').click();
  await settle();
  assert.deepEqual(removed, [1]);
  get('nav-dedup').click();
  get('dupList').find('.dedup-header').click();
  get('dupList').find('.dedup-tab-row').find('.close-tab-btn').click();
  await settle();
  assert.deepEqual(removed, [1, 2]);
  assert.ok(!get('closeTabsConfirm').open);
});

void test('the explicit Dedup group action confirms closing pinned and active copies', async (t) => {
  const { get, removed } = await open(t, [
    tab(1, 'one.test', { active: true }),
    tab(2, 'one.test', { pinned: true }),
    tab(3, 'two.test'),
  ]);
  get('nav-dedup').click();
  const button = get('dupList').find('.dedup-header').find('.close-tab-btn');
  const dialog = get('closeTabsConfirm');
  button.click();
  assert.equal(dialog.open, true);
  assert.match(get('closeTabsNote').textContent, /2 tabs in this duplicate group.*active or pinned/);
  dialog.close('cancel');
  await settle();
  assert.deepEqual(removed, []);
  assert.equal(button.disabled, false);
  button.click();
  dialog.close('confirm');
  await settle();
  assert.deepEqual(removed, [1, 2]);
  assert.equal(get('gDupCount').textContent, '0');
});

void test('a failed Vault write leaves the tab open and restores the Save button', async (t) => {
  const { api: chrome, get, removed } = await open(t, [tab(1, 'one.test')]);
  chrome.bookmarks.create = async () => {
    throw new Error('Folder not writable');
  };
  get('nav-vault').click();
  get('closeTabs').checked = true;
  get('saveBtn').click();
  await settle();
  assert.deepEqual(removed, []);
  assert.equal(get('saveBtn').disabled, false);
  assert.match(get('toast').textContent, /Could not save 1 tab/);
});

void test('Sort targets the chosen window and Undo restores its original order through worker messages', async (t) => {
  const {
    api: chrome,
    get,
    live,
  } = await open(t, [
    tab(1, 'first.test'),
    tab(2, 'a.test', { windowId: 2, index: 0 }),
    tab(3, 'b.test', { windowId: 2, index: 1 }),
    tab(4, 'a.test', { windowId: 2, index: 2 }),
  ]);
  const strip = [2, 3, 4];
  chrome.tabs.move = async (id, { index }) => {
    assert.ok(!Array.isArray(id));
    assert.notEqual(id, 1);
    strip.splice(strip.indexOf(id), 1);
    strip.splice(index, 0, id);
    strip.forEach((id, i) => {
      required(live.get(id)).index = i;
    });
    return required(live.get(id));
  };
  const sort = get('sortTabs');
  sort.focus = () => {};
  sort.click();
  await settle();
  const dialog = get('tabSortDialog');
  assert.equal(dialog.open, true);
  assert.equal(get('tabSortWindow').value, '1');
  get('tabSortWindow').value = '2';
  dialog.returnValue = 'sort';
  dialog.dispatchEvent(new Event('close'));
  await settle();
  assert.deepEqual(strip, [2, 4, 3]);
  assert.equal(get('undoTabSort').hidden, false);
  get('undoTabSort').click();
  await settle();
  assert.deepEqual(strip, [2, 3, 4]);
  assert.equal(get('undoTabSort').hidden, true);
  assert.equal(sort.disabled, false);
});

void test('Merge sends only the reviewed source and refreshes its preview after the move', async (t) => {
  const { api: chrome, get, live } = await open(t, [tab(1, 'a.test'), tab(2, 'b.test', { windowId: 2 })]);
  const moved: [number, number][] = [];
  chrome.tabs.move = async (id, { windowId }) => {
    assert.ok(!Array.isArray(id) && windowId !== undefined);
    moved.push([id, windowId]);
    required(live.get(id)).windowId = windowId;
    return required(live.get(id));
  };
  get('mergeDialog').close = () => {
    get('mergeDialog').open = false;
  };
  get('openMerge').click();
  await settle();
  assert.equal(get('mergeSubmit').textContent, 'Move 1 tab');
  live.set(3, tab(3, 'unreviewed.test', { windowId: 2 }));
  get('mergeSubmit').click();
  await settle();
  assert.deepEqual(moved, [[2, 1]]);
  assert.equal(get('gTabsOpen').textContent, '3');
  assert.equal(get('openMerge').disabled, false);
  assert.match(get('toast').textContent, /Moved 1 tab/);
});

void test('Tree branch confirmation preserves pinned ancestors and closes only the reviewed child', async (t) => {
  const {
    api: chrome,
    get,
    removed,
  } = await open(t, [
    tab(1, 'a.test', { pinned: true }),
    tab(2, 'b.test', { openerTabId: 1 }),
    tab(3, 'c.test'),
  ]);
  await chrome.storage.sync.set({ managerView: 'tree' });
  const list = get('closerList');
  list.find('.manager-header').click();
  list.find('.tree-actions').click();
  const dialog = get('branchDialog');
  assert.equal(dialog.open, true);
  assert.equal(get('branchClose').textContent, 'Close 1 tab');
  assert.deepEqual(removed, []);
  dialog.returnValue = 'close';
  dialog.dispatchEvent(new Event('close'));
  await settle();
  assert.deepEqual(removed, [2]);
  assert.equal(get('branchTabs').children.length, 0);
});

void test('system theme follows color scheme changes only while selected', async (t) => {
  const { get, records } = extension(t, []);
  const scheme = Object.assign(new EventTarget(), { matches: false });
  t.mock.method(window, 'matchMedia', () => scheme);
  records.sync.theme = 'system';
  await import('@popup/app?' + encodeURIComponent(t.name));
  await settle();
  const change = (matches: boolean) => {
    scheme.matches = matches;
    scheme.dispatchEvent(Object.assign(new Event('change'), { matches }));
  };
  assert.match(document.body.className, /light-mode/);
  change(true);
  assert.doesNotMatch(document.body.className, /light-mode/);
  const select = get('settingsTheme');
  select.value = 'light';
  select.dispatchEvent(new Event('change'));
  await settle();
  change(false);
  change(true);
  assert.match(document.body.className, /light-mode/);
  assert.equal(records.sync.theme, 'light');
  select.value = 'system';
  select.dispatchEvent(new Event('change'));
  await settle();
  assert.doesNotMatch(document.body.className, /light-mode/);
  change(false);
  assert.match(document.body.className, /light-mode/);
});
