import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';
import { createBookmarkCache } from '@application/bookmark-cache';
import {
  closeRecommendedTabs,
  saveAndCloseRecommendedTabs,
  scanRecommendations,
} from '@application/recommend-tabs';
import {
  installChrome,
  invalidTab,
  makeTab,
  required,
  type Bookmark,
  type TestTab,
} from '../helpers/fixtures.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = Date.now();
const docs = 'https://docs.example.com/docs/guide';

function tab(id: number, fields: Partial<TestTab> = {}) {
  return makeTab({ id, url: `https://example.com/${id}`, lastAccessed: now - 96 * DAY_MS, ...fields });
}

function mockChrome(
  t: TestContext,
  {
    snapshots = [],
    remove = async () => {},
    create,
    search = async () => [],
    exclusions = [],
  }: {
    snapshots?: (TestTab[] | Error)[];
    remove?: (id: number) => Promise<unknown>;
    create?: (node: Bookmark) => Promise<unknown>;
    search?: (query: { url: string }) => Promise<unknown>;
    exclusions?: string[];
  },
) {
  const removed: number[] = [];
  const queries: (TestTab[] | Error)[] = [];

  installChrome(t, {
    storage: { local: { get: async () => ({ recommendationExcludedDomains: [...exclusions] }) } },
    tabs: {
      query: async (options) => {
        assert.deepEqual(options, {});
        const snapshot = snapshots[queries.length];
        if (snapshot) queries.push(snapshot);
        if (snapshot instanceof Error) throw snapshot;
        assert.ok(snapshot, 'Unexpected tab query');
        return snapshot;
      },
      remove: async (ids) => {
        assert.equal(ids.length, 1);
        removed.push(required(ids[0]));
        return remove(required(ids[0]));
      },
    },
    bookmarks: { create, search },
  });
  return { removed, queries };
}

async function scan(filter = createFilterState()) {
  const { items } = await scanRecommendations(filter);
  return items.map(({ id, url, reasonCode }) => ({ id, url, reasonCode }));
}

void test('bookmark ribbons require an exact public URL and lookup failures leave rows usable', async (t) => {
  const tabs = [
    tab(1, { url: docs }),
    tab(2, { url: docs }),
    tab(3, { url: docs, incognito: true }),
    tab(4, { incognito: true }),
    tab(5),
    tab(6),
  ];
  const searches: string[] = [];
  mockChrome(t, {
    snapshots: [tabs],
    search: async ({ url }) => {
      searches.push(url);
      if (url === required(tabs[5]).url) throw new Error('Lookup failed');
      return [{ url: docs }];
    },
  });
  const { items: rows } = await scanRecommendations(createFilterState());
  assert.deepEqual(searches, [docs, required(tabs[4]).url, required(tabs[5]).url]);
  assert.deepEqual(
    rows.map((item) => item.bookmarked),
    [true, true, false, false, false, false],
  );
});

void test('Manager and Recommendations share exact public lookups, retry failures and forget closed URLs', async (t) => {
  const cache = createBookmarkCache();
  const page = tab(1, { url: docs });
  let calls = 0;
  const { promise, resolve: finish } = Promise.withResolvers<{ url: string }[]>();
  mockChrome(t, {
    search: async () => {
      if (++calls === 1) return promise;
      if (calls === 2) throw new Error('Transient search failure');
      return [{ url: docs }];
    },
  });
  const stale = cache.has(page);
  assert.equal(cache.has(page), stale);
  cache.invalidate(docs);
  assert.equal(await cache.has(page), false);
  assert.equal(await cache.has(page), true);
  finish([{ url: docs }]);
  assert.equal(await stale, false);
  const { items } = await scanRecommendations(
    createFilterState(),
    [page, tab(2, { url: docs, incognito: true })],
    cache,
  );
  assert.deepEqual(
    items.map((item) => item.bookmarked),
    [true, false],
  );
  assert.equal(await cache.has({ incognito: false, url: 'chrome://history/' }), false);
  assert.equal(calls, 3);
  cache.retain([{ ...page, incognito: true }]);
  assert.equal(await cache.has(page), true);
  assert.equal(calls, 4);
});

void test('Manager domain and path filters are applied to recommendations across windows', async (t) => {
  const tabs = [
    invalidTab({ ...tab(1, { url: docs }), index: undefined }),
    tab(2, { url: docs, windowId: 2, index: 3 }),
    tab(3, { url: 'https://docs.example.com/other?path=docs' }),
    tab(4, { url: 'https://unrelated.test/docs/guide' }),
    tab(5, { url: 'https://example.com/docs/unique', windowId: 1, index: 6 }),
  ];
  mockChrome(t, { snapshots: [tabs, tabs] });

  const filter = createFilterState(['example.com', 'docs']);
  const { items: rows } = await scanRecommendations(filter);
  assert.deepEqual(
    rows.map(({ id, reasonCode, windowLabel, tabPosition }) => [id, reasonCode, windowLabel, tabPosition]),
    [
      [1, 'stale', 'WINDOW 1', null],
      [2, 'stale', 'WINDOW 2', 4],
      [5, 'stale', 'WINDOW 1', 7],
    ],
  );
  const selected = rows.map(({ id, url, reasonCode }) => ({ id, url, reasonCode }));

  assert.deepEqual(await closeRecommendedTabs(selected), { closed: 3, skipped: 0, failed: 0 });
});

void test('close revalidates the exact selection and reports closed, skipped, and failed tabs', async (t) => {
  const initial = [
    tab(1, { url: docs, active: true }),
    tab(2, { url: docs }),
    tab(3),
    tab(4),
    tab(5),
    tab(6, { url: 'https://example.com:443/6' }),
    tab(7),
    tab(8),
    tab(9),
    tab(10, { url: 'https://example.com/10', active: true }),
    tab(11, { url: 'https://example.com/10' }),
  ];
  const fresh = [
    required(initial[0]),
    { ...required(initial[1]), pinned: true },
    { ...required(initial[2]), url: 'https://example.com/updated' },
    { ...required(initial[3]), active: true, windowId: 2 },
    tab(6),
    tab(7, { lastAccessed: now - 8 * DAY_MS }),
    tab(8),
    tab(9),
    tab(12, { url: required(initial[7]).url, active: true }),
    required(initial[10]),
    tab(13),
  ];
  const { removed } = mockChrome(t, {
    snapshots: [initial, fresh],
    remove: async (id) => {
      if (id === 9) throw new Error('Chrome refused');
    },
  });
  const confirmed = await scan();
  assert.deepEqual(
    confirmed.map((item) => item.id),
    [2, 3, 4, 5, 6, 7, 8, 9, 11],
  );

  assert.deepEqual(await closeRecommendedTabs(confirmed), { closed: 3, skipped: 5, failed: 1 });
  assert.deepEqual(removed, [7, 8, 9, 11]);
});

void test('close honors every confirmed stale tab even when another copy disappears', async (t) => {
  const initial = [tab(1, { url: docs }), tab(2, { url: docs }), tab(3, { url: docs })];
  const { removed } = mockChrome(t, { snapshots: [initial, initial.slice(1)] });
  const confirmed = await scan();
  assert.deepEqual(
    confirmed.map((item) => item.id),
    [1, 2, 3],
  );

  assert.deepEqual(await closeRecommendedTabs(confirmed), { closed: 2, skipped: 1, failed: 0 });
  assert.deepEqual(removed, [2, 3]);
});

void test('close skips a tab with a pending navigation to a different URL', async (t) => {
  const old = tab(1);
  const { removed } = mockChrome(t, { snapshots: [[old], [{ ...old, pendingUrl: docs }]] });

  assert.deepEqual(await closeRecommendedTabs(await scan()), { closed: 0, skipped: 1, failed: 0 });
  assert.deepEqual(removed, []);
});

void test('search disclosures include only direct open children and never expand the confirmed selection', async (t) => {
  const parent = tab(1, { url: 'https://www.google.com.vn/search?q=side+panel' });
  const tabs = [
    parent,
    tab(2, { openerTabId: 1, lastAccessed: now - DAY_MS, active: true }),
    tab(3, { openerTabId: 1, lastAccessed: now - 2 * DAY_MS }),
    tab(4, { openerTabId: 2 }),
    tab(5, { openerTabId: 1, incognito: true }),
    tab(6, { openerTabId: 1, lastAccessed: undefined }),
  ];
  const { removed } = mockChrome(t, {
    snapshots: [tabs, tabs, tabs, tabs],
    create: async () => ({ id: 'saved' }),
  });
  const {
    items: [row],
  } = await scanRecommendations(createFilterState(['google.com.vn']));
  assert.ok(row);
  assert.deepEqual(
    row.children.map((child) => [child.id, child.active]),
    [
      [2, true],
      [3, false],
      [6, false],
    ],
  );
  assert.equal(required(row.children[0]).host, 'example.com');
  assert.equal(required(row.children[2]).lastAccessed, null);
  assert.equal((await closeRecommendedTabs([row])).closed, 1);
  assert.equal((await saveAndCloseRecommendedTabs([row])).closed, 1);
  assert.deepEqual(removed, [1, 1]);
});

void test('search context requires a recognized results URL and a more recently accessed child', async (t) => {
  const urls = [
    'https://www.bing.com/search?q=tabs',
    'https://duckduckgo.com/?q=tabs',
    'https://www.google.com/search?q=tabs',
    'https://google.com.example.org/search?q=tabs',
    'https://google.com/search',
    'https://bing.com/account?q=tabs',
  ];
  const tabs = urls.flatMap((url, i) => [
    tab(i, { url }),
    tab(i + 10, { openerTabId: i, lastAccessed: i === 2 ? now - 97 * DAY_MS : now }),
  ]);
  mockChrome(t, { snapshots: [tabs] });
  const { items: rows } = await scanRecommendations(createFilterState());
  assert.deepEqual(
    rows.filter((row) => row.children.length).map((row) => row.id),
    [0, 1],
  );
});

void test('Vault closes only successful, still-eligible saves from the confirmed selection', async (t) => {
  const initial = [
    tab(1, { url: docs, active: true }),
    tab(2, { url: docs, title: 'Duplicate A' }),
    tab(3, { url: docs, title: 'Duplicate B' }),
    tab(4),
    tab(5),
    tab(6),
    tab(7),
    tab(8),
  ];
  const beforeSaving = initial.slice(0, -1);
  const afterSaving = beforeSaving.map((item) => (item.id === 5 ? { ...item, pinned: true } : item));
  const created: Bookmark[] = [];
  const { removed, queries } = mockChrome(t, {
    snapshots: [initial, beforeSaving, afterSaving],
    create: async (bookmark) => {
      created.push(bookmark);
      if (!bookmark.url) return { id: 'folder' };
      if (bookmark.url === required(initial[3]).url) throw new Error('Bookmark save failed');
      return { id: `bookmark-${created.length}` };
    },
  });
  const confirmed = (await scan()).filter((item) => item.id !== 7);

  assert.deepEqual(await saveAndCloseRecommendedTabs(confirmed), {
    closed: 2,
    skipped: 2,
    failed: 0,
    saved: 3,
    saveSkipped: 1,
    saveFailed: 1,
    revalidationFailed: false,
  });
  assert.equal(queries.length, 3);
  assert.match(required(created[0]).title, /^Tabs - \d{4}\/\d{2}\/\d{2}$/);
  assert.equal(required(created[0]).parentId, '1');
  assert.equal(required(created[1]).title, 'Duplicate A');
  assert.deepEqual(
    created.slice(1).map((item) => item.url),
    [docs, tab(4).url, tab(5).url, tab(6).url],
  );
  assert.deepEqual(removed, [2, 6]);
});

void test('Vault leaves saved tabs open if the tab query fails after saving', async (t) => {
  const initial = [tab(1)];
  const { removed } = mockChrome(t, {
    snapshots: [initial, initial, new Error('Tab query failed')],
    create: async () => ({ id: 'saved' }),
  });

  assert.deepEqual(await saveAndCloseRecommendedTabs(await scan()), {
    closed: 0,
    skipped: 1,
    failed: 0,
    saved: 1,
    saveSkipped: 0,
    saveFailed: 0,
    revalidationFailed: true,
  });
  assert.deepEqual(removed, []);
});

void test('exclusions count matching stale tabs and remove excluded search children', async (t) => {
  const tabs = [
    tab(1, { url: 'https://www.google.com/search?q=tabs' }),
    tab(2, { url: docs, openerTabId: 1, lastAccessed: now }),
    tab(3, { url: 'https://docs.example.com/old' }),
    tab(4, { url: 'https://example.com./old' }),
    tab(5, { url: 'https://notexample.com/old' }),
  ];
  const exclusions = ['example.com'];
  mockChrome(t, { snapshots: [tabs, tabs], exclusions });
  const result = await scanRecommendations(createFilterState());
  assert.equal(result.hiddenCount, 2);
  assert.deepEqual(
    result.items.map((item) => item.id),
    [1, 5],
  );
  assert.deepEqual(required(result.items[0]).children, []);
  assert.deepEqual(await scanRecommendations(createFilterState(['docs.example.com']), tabs), {
    items: [],
    hiddenCount: 1,
  });
});

void test('path exclusions match whole paths and descendants on the domain and its subdomains', async (t) => {
  const tabs = [
    tab(1, { url: 'https://www.google.com/search?q=tabs#results' }),
    tab(2, { url: 'http://google.com./search/images' }),
    tab(3, { url: 'https://google.com/maps?q=/search' }),
    tab(4, { url: 'https://google.com/searching' }),
    tab(5, { url: 'https://google.com/Search' }),
    tab(6, { url: 'https://notgoogle.com/search' }),
    tab(7, { url: 'https://bing.com/search?q=tabs' }),
    tab(8, { url: 'https://news.google.com/search/', openerTabId: 7, lastAccessed: now }),
    tab(9, { url: 'https://news.google.com/latest', openerTabId: 7, lastAccessed: now }),
  ];
  const searches: string[] = [];
  mockChrome(t, {
    snapshots: [tabs],
    exclusions: ['google.com/search'],
    search: async ({ url }) => {
      searches.push(url);
      return [];
    },
  });
  const { items, hiddenCount } = await scanRecommendations(createFilterState());
  assert.equal(hiddenCount, 2);
  assert.deepEqual(
    items.map((item) => item.id),
    [3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    required(items.at(-1)).children.map((child) => child.id),
    [9],
  );
  assert.deepEqual(
    searches,
    items.map((item) => item.url),
  );
});

void test('path exclusions added after review protect matching tabs during save and close', async (t) => {
  const tabs = [tab(1, { url: docs }), tab(2, { url: 'https://docs.example.com/other' })];
  const exclusions: string[] = [];
  const saved: string[] = [];
  const { removed } = mockChrome(t, {
    snapshots: [tabs, tabs, tabs],
    exclusions,
    create: async (bookmark) => {
      if (bookmark.url) {
        saved.push(bookmark.url);
        exclusions.push('docs.example.com/other');
      }
      return { id: 'saved' };
    },
  });
  const confirmed = await scan();
  exclusions.push('example.com/docs');
  const result = await saveAndCloseRecommendedTabs(confirmed);
  assert.deepEqual(saved, [required(tabs[1]).url]);
  assert.equal(result.skipped, 2);
  assert.deepEqual(removed, []);
});

void test('a newly excluded domain is revalidated before saving and before closing', async (t) => {
  const tabs = [tab(1, { url: docs }), tab(2)];
  const exclusions: string[] = [];
  const saved: string[] = [];
  const { removed } = mockChrome(t, {
    snapshots: [tabs, tabs, tabs, tabs],
    exclusions,
    create: async (bookmark) => {
      if (bookmark.url) {
        saved.push(bookmark.url);
        exclusions.push('example.com');
      }
      return { id: 'saved' };
    },
  });
  const confirmed = await scan();
  exclusions.push('docs.example.com');
  assert.equal((await closeRecommendedTabs([required(confirmed[0])])).skipped, 1);
  const result = await saveAndCloseRecommendedTabs(confirmed);
  assert.deepEqual(saved, [required(tabs[1]).url]);
  assert.equal(result.closed, 0);
  assert.deepEqual(removed, []);
});

void test('cold lookups are bounded, coalesce callers and skip queued URLs removed before dispatch', async (t) => {
  const cache = createBookmarkCache();
  const pages = Array.from({ length: 1000 }, (_, id) => tab(id));
  const gate = Promise.withResolvers<void>();
  const queries: string[] = [];
  let active = 0;
  let peak = 0;
  mockChrome(t, {
    search: async ({ url }) => {
      queries.push(url);
      peak = Math.max(peak, ++active);
      await gate.promise;
      active--;
      return [{ url }];
    },
  });
  const reads = pages.map(cache.has);
  const coldPeak = peak;
  const last = required(pages.at(-1));
  assert.equal(cache.has(last), reads.at(-1));
  cache.retain(pages.slice(0, -1));
  gate.resolve();
  const matches = await Promise.all(reads);
  assert.ok(coldPeak > 0 && coldPeak <= 64, 'too many simultaneous bookmark queries: ' + coldPeak);
  assert.equal(peak, coldPeak);
  assert.equal(queries.length, 999);
  assert.equal(queries.includes(required(last.url)), false);
  assert.equal(matches.at(-1), false);
  assert.ok(matches.slice(0, -1).every(Boolean));
  await Promise.all(pages.map(cache.has));
  assert.equal(queries.length, 1000);
});
