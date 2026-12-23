import assert from 'node:assert/strict';
import test from 'node:test';
import type { Recommendation } from '@application/recommend-tabs';
import { getRecommendations } from '@core/recommendations';
import {
  buildConfirmation,
  groupRecommendations,
  reconcileSelection,
} from '@popup/features/recommendations/state';
import { makeTab, required } from '../helpers/fixtures.ts';

function candidate(id: number, host: string, ageDays: number): Recommendation {
  const now = Date.UTC(2026, 0, 1);
  const page = makeTab({ id, url: 'https://' + host + '/', lastAccessed: now - ageDays * 86400000 });
  return {
    ...required(getRecommendations([page], { now })[0]),
    children: [],
    bookmarked: false,
    windowLabel: 'WINDOW 1',
    tabPosition: id,
  };
}

void test('priority and domain groups keep the order of the first match and the scan order within each group', () => {
  const items = [
    candidate(1, 'docs.example.co.uk', 121),
    candidate(2, 'news.test', 110),
    candidate(3, 'www.example.co.uk', 7),
  ];
  const groups = (view: 'priority' | 'domain') =>
    [...groupRecommendations(items, view)].map(([key, group]) => [key, group.map((item) => item.id)]);
  assert.deepEqual(groups('priority'), [
    ['Very stale', [1, 2]],
    ['Review', [3]],
  ]);
  assert.deepEqual(groups('domain'), [
    ['example.co.uk', [1, 3]],
    ['news.test', [2]],
  ]);
  assert.deepEqual([...groupRecommendations([], 'domain')], []);
});

void test('reconciling selections drops hidden, navigated, reclassified and cross-container pages without changing the original selection', () => {
  const kept = candidate(1, 'kept.test', 90);
  const changed = candidate(2, 'old.test', 90);
  const hidden = candidate(3, 'hidden.test', 90);
  const store = { ...candidate(4, 'work.test', 8), cookieStoreId: 'firefox-container-1', incognito: false };
  const reason = candidate(5, 'review.test', 30);
  const selected = new Map([changed, kept, hidden, store, reason].map((item) => [item.id, item]));
  const next = reconcileSelection(selected, [
    { ...kept, bookmarked: true },
    { ...changed, url: 'https://new.test/' },
    { ...store, cookieStoreId: 'firefox-container-2' },
    { ...reason, reasonCode: 'changed' },
  ]);
  assert.deepEqual([...next], [[1, kept]]);
  assert.equal(selected.size, 5);
});

void test('review captures just the confirmed identity, preserves unknown stores and isolates single-tab actions', () => {
  const first = candidate(1, 'example.com', 8);
  const second = { ...candidate(2, 'work.test', 30), cookieStoreId: null, incognito: true };
  const selected = [first, second];
  const bulk = buildConfirmation(selected, true, null);
  const single = buildConfirmation(selected, false, second);
  first.url = 'https://changed.test/';
  selected.length = 0;
  const identity = {
    id: 2,
    url: 'https://work.test/',
    reasonCode: 'stale',
    cookieStoreId: null,
    incognito: true,
  };
  assert.deepEqual(bulk, {
    confirmed: [{ id: 1, url: 'https://example.com/', reasonCode: 'stale' }, identity],
    saveFirst: true,
    singleTab: false,
  });
  assert.deepEqual(single, { confirmed: [identity], saveFirst: false, singleTab: true });
});
