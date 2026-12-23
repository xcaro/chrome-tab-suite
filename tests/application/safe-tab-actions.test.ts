import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';
import { getDuplicateGroups } from '@core/duplicates';
import { registerTabOpeningOrder } from '@platform';
import { closeDuplicateGroups, closeEntireDuplicateGroup } from '@application/dedupe-tabs';
import { saveVault } from '@application/save-vault';
import {
  installChrome,
  makeTab,
  mockEvent,
  required,
  type Changes,
  type TestTab,
  type Values,
} from '../helpers/fixtures.ts';

const url = 'https://example.com/work';

function sessionWithOrder(tabs: Record<number, number> = {}) {
  const data = { tabSortOpenedOrder: { last: Math.max(0, ...Object.values(tabs)), tabs } };
  return {
    get: async () => structuredClone(data),
    set: async (values: Values) => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      Object.assign(data, structuredClone(values));
    },
  };
}

void test('Auto Dedup receives cold-start events, serializes a group, and protects pinned/active copies', async (t) => {
  const { promise: preferences, resolve: completeSettings } = Promise.withResolvers<Values>();
  const updated = mockEvent<[number, Partial<TestTab>, TestTab]>();
  const created = mockEvent<[Partial<TestTab>]>();
  const tabs = [
    makeTab({ id: 1, url }),
    makeTab({ id: 2, url }),
    makeTab({ id: 3, url, active: true }),
    makeTab({ id: 4, url, pinned: true }),
    makeTab({ id: 5, url, incognito: true }),
    makeTab({ id: 6, url: url + '/second' }),
    makeTab({ id: 7, url: url + '/second' }),
    makeTab({ id: 8, url: url + '/untracked' }),
    makeTab({ id: 9, url: url + '/untracked' }),
  ];
  const live = new Map(tabs.map((tab) => [tab.id, tab]));
  const changed = mockEvent<[Changes, string]>();
  installChrome(t, {
    storage: { local: { get: () => preferences }, session: sessionWithOrder(), onChanged: changed },
    tabs: {
      onCreated: created,
      onUpdated: updated,
      onReplaced: mockEvent<[number, number]>(),
      onRemoved: mockEvent<[number]>(),
      query: async () => [...live.values()].reverse(),
      remove: async (ids) => ids.forEach((id) => live.delete(id)),
    },
  });
  const { registerAutoDedup } = await import('@background/features/auto-dedup');
  registerTabOpeningOrder();
  registerAutoDedup();
  await created.dispatch({ id: 6 });
  await created.dispatch({ id: 7 });
  const started = Promise.all(tabs.map((tab) => updated.dispatch(tab.id, { status: 'complete' }, tab)));
  completeSettings({ autoDetect: true, keepNewest: true, enabledFeatures: {} });
  await started;
  assert.deepEqual([...live.keys()], [3, 4, 5, 7, 8, 9]);

  // A new copy at the front of the strip must survive even while its rank is being saved.
  const newest = makeTab({ id: 10, url: url + '/second' });
  live.set(newest.id, newest);
  await created.dispatch(newest);
  assert.deepEqual([...live.keys()], [3, 4, 5, 8, 9, 10]);

  await changed.dispatch({ keepNewest: { newValue: false } }, 'local');
  const next = makeTab({ id: 11, url: newest.url });
  live.set(next.id, next);
  await created.dispatch(next);
  assert.deepEqual([...live.keys()], [3, 4, 5, 8, 9, 10]);
});

void test('manual Dedup ignores navigated tabs and reports a rejected remove', async (t) => {
  const selected = [1, 2, 3, 4].map((id) => makeTab({ id, url }));
  const calls: (number | undefined)[] = [];
  const live = selected.map((tab) => (tab.id === 2 ? { ...tab, pendingUrl: url + '/later' } : tab));
  installChrome(t, {
    storage: { session: sessionWithOrder({ 1: 1, 2: 2, 3: 3, 4: 4 }) },
    tabs: {
      query: async () => [...live].reverse(),
      remove: async ([id]) => {
        calls.push(id);
        if (id === 3) throw new Error('Tab unavailable');
      },
    },
  });
  assert.deepEqual(await closeDuplicateGroups([selected], { keepNewest: true }), {
    closed: 1,
    skipped: 1,
    failed: 1,
  });
  assert.deepEqual(calls, [1, 3]);
  assert.equal(
    getDuplicateGroups([makeTab({ id: 1, url }), makeTab({ id: 5, url, incognito: true })]).length,
    0,
  );
});

void test('manual Dedup keeps the oldest across windows and reports an ambiguous group as skipped', async (t) => {
  const older = makeTab({ id: 12, windowId: 2, url, lastAccessed: 200 });
  const newer = makeTab({ id: 7, windowId: 1, url, lastAccessed: 100 });
  const unknown = [8, 9].map((id) => makeTab({ id, windowId: 1, url: url + '/unknown' }));
  const closed: number[] = [];
  installChrome(t, {
    storage: { session: sessionWithOrder({ 12: 1, 7: 2 }) },
    tabs: {
      query: async () => [older, newer, ...unknown],
      remove: async (ids) => closed.push(...ids),
    },
  });
  const result = await closeDuplicateGroups([[newer, older], unknown], { keepNewest: false });
  assert.deepEqual(closed, [7]);
  assert.deepEqual(result, { closed: 1, skipped: 1, failed: 0, unknownOrder: 1 });
});

void test('closing an entire Dedup group closes active and pinned copies from that group', async (t) => {
  const group = [
    makeTab({ id: 1, url, active: true }),
    makeTab({ id: 2, url, pinned: true }),
    makeTab({ id: 3, url }),
  ];
  const live = new Map(
    [
      ...group.slice(0, 2),
      makeTab({ id: 3, url: url + '/navigated' }),
      makeTab({ id: 4, url: url + '/other' }),
      makeTab({ id: 5, url }),
    ].map((tab) => [tab.id, tab]),
  );
  installChrome(t, {
    tabs: {
      query: async () => [...live.values()],
      remove: async (ids) => ids.forEach((id) => live.delete(id)),
    },
  });

  assert.deepEqual(await closeEntireDuplicateGroup(group), { closed: 2, skipped: 1, failed: 0 });
  assert.deepEqual([...live.keys()], [3, 4, 5]);
});

void test('Vault closes only saved tabs that keep their URL and remain inactive and unpinned', async (t) => {
  const tabs = [1, 2, 3, 4, 5, 6].map((id) =>
    makeTab({
      id,
      url: url + '/' + id,
      incognito: id === 6,
    }),
  );
  const live = tabs.map((tab) => ({ ...tab }));
  const written: string[] = [];
  const removed: number[] = [];
  installChrome(t, {
    bookmarks: {
      create: async (node) => {
        if (node.url === required(tabs[4]).url) throw new Error('Bookmark rejected');
        if (node.url) written.push(node.url);
        if (node.url === required(tabs[0]).url) {
          required(live[0]).url += '/new';
          required(live[2]).active = true;
          required(live[3]).pinned = true;
        }
        return { id: 'bookmarks' };
      },
    },
    tabs: {
      query: async () => live.map((tab) => ({ ...tab })),
      remove: async (ids) => removed.push(...ids),
    },
  });
  const result = await saveVault({ filterState: createFilterState(), folderName: 'Test', closeTabs: true });
  assert.equal(result.savedCount, 4);
  assert.equal(result.saveFailed, 1);
  assert.deepEqual(result.closure, { closed: 1, skipped: 3, failed: 0 });
  assert.deepEqual(
    written,
    tabs.slice(0, 4).map((tab) => tab.url),
  );
  assert.deepEqual(removed, [2]);
});
