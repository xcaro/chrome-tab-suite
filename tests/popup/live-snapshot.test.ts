import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createTabSnapshot, type SnapshotData } from '@popup/state/live-tab-refresh';
import { installGlobal, makeTab, mockEvent, required, type TestTab } from '../helpers/fixtures.ts';

void test('tab and window events coalesce and activation refreshes the latest snapshot', async (t) => {
  const tabs = {
    onCreated: mockEvent(),
    onRemoved: mockEvent(),
    onReplaced: mockEvent(),
    onMoved: mockEvent(),
    onAttached: mockEvent(),
    onDetached: mockEvent(),
    onActivated: mockEvent(),
    onUpdated: mockEvent(),
  };
  const windows = { onCreated: mockEvent(), onRemoved: mockEvent(), onFocusChanged: mockEvent() };
  const bookmarks = {
    onCreated: mockEvent(),
    onRemoved: mockEvent(),
    onChanged: mockEvent(),
    search: async ({ url }: { url: string | undefined }) => {
      searches++;
      return [{ url }];
    },
  };
  installGlobal(t, 'chrome', { tabs, windows, bookmarks });
  installGlobal(t, 'document', new EventTarget());
  installGlobal(t, 'window', new EventTarget());

  let reads = 0;
  let bookmarkRenders = 0;
  let searches = 0;
  const page = makeTab({ id: 1, url: 'https://example.org/' });
  const snapshots: SnapshotData[] = [];
  const snapshot = createTabSnapshot({
    debounceMs: 0,
    readTabs: async () => [{ ...page, lastAccessed: ++reads }],
    readWindows: async () => [{ id: 10, incognito: false }],
    onChange: (current) => snapshots.push(current),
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
  assert.deepEqual(
    snapshots.map((item) => required(item.tabs[0]).lastAccessed),
    [1, 2],
  );
  assert.equal(required(snapshot.current).windowCount, 1);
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

void test('a newer invalidation discards an outdated in-flight snapshot', async () => {
  const firstRead = Promise.withResolvers<TestTab[]>();
  let calls = 0;
  const published: number[] = [];
  const snapshot = createTabSnapshot({
    readTabs: async () => (++calls === 1 ? firstRead.promise : [makeTab({ id: 2 })]),
    readWindows: async () => [],
    onChange: (current) => published.push(required(current.tabs[0]).id),
  });
  const first = snapshot.refresh();
  const second = snapshot.refresh();
  assert.equal(first, second);
  firstRead.resolve([makeTab({ id: 1 })]);
  await first;
  assert.deepEqual(published, [2]);
});
