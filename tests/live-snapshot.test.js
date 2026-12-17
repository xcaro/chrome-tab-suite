import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createTabSnapshot } from '../popup/state/live-tab-refresh.js';

function browserEvent() {
  const listeners = new Set();
  return {
    addListener: listener => listeners.add(listener),
    removeListener: listener => listeners.delete(listener),
    emit: (...args) => listeners.forEach(listener => listener(...args)),
    listeners,
  };
}

test('tab and window events coalesce and activation refreshes the latest snapshot', async t => {
  const tabs = Object.fromEntries(['Created', 'Removed', 'Replaced', 'Moved', 'Attached',
    'Detached', 'Activated', 'Updated'].map(name => ['on' + name, browserEvent()]));
  const windows = Object.fromEntries(['Created', 'Removed', 'FocusChanged'].map(name => ['on' + name, browserEvent()]));
  const bookmarks = Object.fromEntries(['Created', 'Changed', 'Removed'].map(name => ['on' + name, browserEvent()]));
  globalThis.chrome = { tabs, windows, bookmarks };
  globalThis.document = new EventTarget();
  globalThis.window = new EventTarget();
  t.after(() => {
    delete globalThis.chrome;
    delete globalThis.document;
    delete globalThis.window;
  });

  let reads = 0;
  let bookmarkRenders = 0;
  let searches = 0;
  bookmarks.search = async ({ url }) => {
    searches++;
    return [{ url }];
  };
  const page = { id: 1, url: 'https://example.org/' };
  const snapshots = [];
  const snapshot = createTabSnapshot({
    debounceMs: 0,
    readTabs: async () => [{ ...page, lastAccessed: ++reads }],
    readWindows: async () => [{ id: 10 }],
    onChange: current => snapshots.push(current),
    onBookmarksChanged: () => bookmarkRenders++,
  });
  t.after(() => snapshot.dispose());
  await snapshot.start();
  assert.equal(await snapshot.bookmarks.has(page), true);
  tabs.onMoved.emit();
  tabs.onActivated.emit();
  tabs.onUpdated.emit(1, { title: 'New title' });
  windows.onFocusChanged.emit();
  await delay(20);
  assert.equal(reads, 2);
  assert.deepEqual(snapshots.map(item => item.tabs[0].lastAccessed), [1, 2]);
  assert.equal(snapshot.current.windowCount, 1);
  tabs.onUpdated.emit(1, { groupId: 0 });
  await delay(20);
  assert.equal(reads, 3);
  assert.equal(await snapshot.bookmarks.has(page), true);
  assert.equal(searches, 1);
  bookmarks.onChanged.emit('1', { title: 'Renamed' });
  bookmarks.onCreated.emit('2', { url: 'https://elsewhere.test/' });
  assert.equal(await snapshot.bookmarks.has(page), true);
  assert.equal(searches, 1);
  bookmarks.onRemoved.emit('1', { node: { url: page.url } });
  assert.equal(await snapshot.bookmarks.has(page), true);
  bookmarks.onCreated.emit('3', { url: page.url });
  assert.equal(await snapshot.bookmarks.has(page), true);
  bookmarks.onChanged.emit('3', { url: 'https://changed.test/' });
  assert.equal(await snapshot.bookmarks.has(page), true);
  bookmarks.onRemoved.emit('4', { node: { children: [] } });
  assert.equal(await snapshot.bookmarks.has(page), true);
  assert.equal(searches, 5);
  await delay(20);
  assert.equal(reads, 3);
  assert.equal(bookmarkRenders, 1);
  snapshot.dispose();
  assert.equal(bookmarks.onChanged.listeners.size, 0);
  assert.equal(tabs.onActivated.listeners.size, 0);
  assert.equal(windows.onFocusChanged.listeners.size, 0);
});

test('a newer invalidation discards an outdated in-flight snapshot', async () => {
  let finishFirst;
  let calls = 0;
  const published = [];
  const snapshot = createTabSnapshot({
    readTabs: () => ++calls === 1 ? new Promise(resolve => { finishFirst = resolve; }) : [{ id: 2 }],
    readWindows: async () => [],
    onChange: current => published.push(current.tabs[0].id),
  });
  const first = snapshot.refresh();
  const second = snapshot.refresh();
  assert.equal(first, second);
  finishFirst([{ id: 1 }]);
  await first;
  assert.deepEqual(published, [2]);
});
