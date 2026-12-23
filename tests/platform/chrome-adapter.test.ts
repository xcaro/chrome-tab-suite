import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  BookmarkService,
  getTabOpeningOrder,
  registerCommands,
  runCommand,
  StorageService,
  TabsService,
  WindowsService,
} from '@platform';
import { createTabSnapshot } from '@popup/state/live-tab-refresh';
import { installChrome, required, type MessageListener } from '../helpers/fixtures.ts';
import { extension, settle, tab } from '../helpers/extension.ts';

void test('single moves require the requested ID and bulk moves report each returned requested tab once', async (t) => {
  const seven = { id: 7, windowId: 1, index: 2 };
  const eight = { ...seven, id: 8 };
  let result: unknown;
  installChrome(t, { tabs: { move: async () => result } });
  for (const move of [() => TabsService.moveOneWithinWindow(7, 2), () => TabsService.appendToWindow(7, 1)]) {
    for (result of [seven, [seven], [eight, seven]]) assert.deepEqual(await move(), seven);
    for (result of [eight, [eight], [], { windowId: 1 }, undefined]) {
      await assert.rejects(move(), /did not move/);
    }
  }
  for (result of [seven, [seven, seven, eight, { id: 10 }]]) {
    assert.deepEqual(await TabsService.moveWithinWindow([7, 9], -1), [seven]);
  }
  result = [];
  assert.deepEqual(await TabsService.moveWithinWindow([7, 9], -1), []);
});

void test('live tab and window access preserves private context and focuses the owning window', async (t) => {
  const page = { ...tab(7, 'example.org'), windowId: 4, incognito: true };
  const { api: chrome, live, removed } = extension(t, [page]);
  const calls: unknown[] = [];
  chrome.tabs.update = async (...args) => calls.push(args);
  chrome.windows.update = async (...args) => calls.push(args);
  chrome.windows.create = async (options) => {
    calls.push(options);
    return { id: 5 };
  };
  assert.deepEqual(await TabsService.all(), [page]);
  assert.deepEqual(await TabsService.inWindow(1), []);
  assert.deepEqual(await TabsService.get(7), page);
  await TabsService.focus(7);
  await TabsService.pin(7);
  assert.equal(await WindowsService.createWithTab(page), 5);
  assert.deepEqual(calls, [
    [7, { active: true }],
    [4, { focused: true }],
    [7, { pinned: true }],
    { tabId: 7, focused: false, incognito: true },
  ]);
  chrome.windows.create = async () => ({});
  await assert.rejects(WindowsService.createWithTab(page), /window ID/);
  await TabsService.close(7);
  await TabsService.close([]);
  assert.equal(live.size, 0);
  assert.deepEqual(removed, [7]);
  await assert.rejects(TabsService.focus(7), /no longer available/);
});

void test('Vault starts on the bookmark bar and uses the returned IDs and exact URLs', async (t) => {
  const { api: chrome, saved } = extension(t, []);
  const folder = await BookmarkService.createVaultFolder('Tabs');
  const child = await BookmarkService.createFolder(folder.id, 'example.org');
  const url = 'https://example.org/one';
  await BookmarkService.createBookmark(child.id, 'One', url);
  assert.deepEqual(saved, [
    { parentId: '1', title: 'Tabs' },
    { parentId: folder.id, title: 'example.org' },
    { parentId: child.id, title: 'One', url },
  ]);
  chrome.bookmarks.search = async () => saved;
  assert.equal(await BookmarkService.hasUrl(url), true);
  assert.equal(await BookmarkService.hasUrl(url + '/other'), false);
});

void test('without replacement events a cold worker and snapshot still handle creation, updates and removal', async (t) => {
  const { api: chrome, calls, records, live } = extension(t, [tab(1, 'a.test')]);
  delete chrome.tabs.onReplaced;
  const gate = Promise.withResolvers<void>();
  const read = chrome.storage.local.get;
  chrome.storage.local.get = async (keys) => {
    await gate.promise;
    return read(keys);
  };
  await import('@background/index');
  const snapshot = createTabSnapshot({ debounceMs: 0 });
  t.after(() => snapshot.dispose());
  await snapshot.start();
  const page = tab(2, 'a.test');
  live.set(page.id, page);
  const created = chrome.tabs.onCreated.emit(page);
  assert.equal(calls.badges.length, 0);
  assert.deepEqual(await getTabOpeningOrder(), { 2: 1 });
  assert.equal(required(records.session.tabSortOpenedOrder).last, 1);
  gate.resolve();
  await Promise.all(created);
  await delay(10);
  assert.equal(required(snapshot.current).tabs.length, 2);
  assert.equal(calls.badges.at(-1), '1');
  page.url = 'https://b.test/';
  await Promise.all(chrome.tabs.onUpdated.emit(2, { status: 'complete', url: page.url }, page));
  await delay(10);
  assert.equal(required(snapshot.current?.tabs[1]).url, page.url);
  live.delete(2);
  chrome.tabs.onRemoved.emit(2);
  assert.deepEqual(await getTabOpeningOrder(), {});
  await delay(320);
  assert.equal(calls.badges.at(-1), '');
  assert.equal(required(snapshot.current).tabs.length, 1);
});

void test('only same-extension commands get a deferred, single response even if progress has no recipient', async (t) => {
  const listeners = new Set<MessageListener>();
  const sent: unknown[] = [];
  const replies: unknown[] = [];
  installChrome(t, {
    runtime: {
      id: 'suite',
      onMessage: { addListener: (fn) => listeners.add(fn), removeListener: (fn) => listeners.delete(fn) },
      async sendMessage(message) {
        sent.push(message);
        throw Error('Closed view');
      },
    },
  });
  const stop = registerCommands({
    async 'sort-tabs'({ windowId }, report) {
      if (!windowId) throw Error('No window');
      report(50);
      report(50);
      return { moved: 1 };
    },
  });
  const [listener] = listeners;
  assert.ok(listener);
  const send = (data: unknown, id = 'suite') => listener(data, { id }, (value) => replies.push(value));
  const request = { type: 'sort-tabs', windowId: 3, requestId: 'a' };
  assert.equal(send(request, 'other'), undefined);
  assert.equal(send({ type: 'constructor' }), undefined);
  assert.equal(send({ type: ['sort-tabs'] }), undefined);
  assert.equal(send({ type: 'command-progress' }), undefined);
  assert.equal(send(request), true);
  assert.deepEqual(replies, []);
  await settle();
  assert.deepEqual(sent, [{ type: 'command-progress', requestId: 'a', percent: 50 }]);
  assert.deepEqual(replies, [{ result: { moved: 1 } }]);
  assert.equal(send({ type: 'sort-tabs' }), true);
  await settle();
  assert.deepEqual(replies[1], { error: 'No window' });
  stop();
  assert.equal(listeners.size, 0);
});

void test('progress validates sender and request and detaches after success, rejection or a failed send', async (t) => {
  const listeners = new Set<MessageListener>();
  const progress: number[] = [];
  let outcome: unknown;
  installChrome(t, {
    runtime: {
      id: 'suite',
      onMessage: { addListener: (fn) => listeners.add(fn), removeListener: (fn) => listeners.delete(fn) },
      async sendMessage({ requestId }) {
        assert.equal(listeners.size, 1);
        const [receive] = listeners;
        assert.ok(receive);
        const update = { type: 'command-progress', requestId, percent: 30 };
        const replies: unknown[] = [];
        const reply = (value: unknown) => replies.push(value);
        receive(update, { id: 'other' }, reply);
        receive({ ...update, requestId: 'stale' }, { id: 'suite' }, reply);
        receive(update, { id: 'suite' }, reply);
        assert.deepEqual(replies, [null]);
        if (!outcome) throw Error('Disconnected');
        return outcome;
      },
    },
  });
  const run = () => runCommand('sort-tabs', { windowId: 1 }, (percent) => progress.push(percent));
  await assert.rejects(run(), /Disconnected/);
  assert.equal(listeners.size, 0);
  outcome = { error: 'Busy' };
  await assert.rejects(run(), /Busy/);
  assert.equal(listeners.size, 0);
  outcome = { result: { moved: 2 } };
  assert.deepEqual(await run(), { moved: 2 });
  assert.equal(listeners.size, 0);
  assert.deepEqual(progress, [30, 30, 30]);
});

void test('preference defaults, invalid modes and change subscriptions stay scoped to their area', async (t) => {
  const { api: chrome, records } = extension(t, []);
  const expected = {
    uiMode: 'sidepanel',
    theme: 'system',
    managerView: 'list',
    recommendationsView: 'priority',
  };
  assert.deepEqual(await StorageService.getUiPreferences(), expected);
  Object.assign(records.sync, { uiMode: 'invalid', managerView: 'invalid', recommendationsView: 'invalid' });
  assert.deepEqual(await StorageService.getUiPreferences(), expected);
  const changes: string[] = [];
  const stop = StorageService.onRecommendationsViewChanged((view) => changes.push(view));
  await chrome.storage.local.set({ recommendationsView: 'domain' });
  await StorageService.setTheme('dark');
  await StorageService.setRecommendationsView('domain');
  stop();
  await StorageService.setRecommendationsView('priority');
  assert.deepEqual(changes, ['domain']);
});
