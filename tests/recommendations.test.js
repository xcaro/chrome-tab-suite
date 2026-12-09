import assert from 'node:assert/strict';
import test from 'node:test';

import { getRecommendations } from '../core/recommendations.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 0, 1);

function oldTab(id, days, fields = {}) {
  return { id, url: `https://example.com/${id}`, lastAccessed: now - days * DAY_MS, ...fields };
}

test('duplicates reuse full URL normalization and first/last query-order keep mode', () => {
  const tabs = [
    { id: 9, url: 'https://EXAMPLE.com:443/doc?a=1#top' },
    { id: 2, url: 'https://example.com/doc?a=1#top' },
    { id: 3, url: 'https://example.com/doc?a=2#top' },
    { id: 4, url: 'https://example.com/doc?a=1#bottom' },
    { id: 7, url: 'https://example.com/doc?a=1#top' },
  ];

  const newest = getRecommendations(tabs, { now });
  assert.deepEqual(newest.recommendations.map(({ id, reasonCode, copyCount }) => [id, reasonCode, copyCount]), [
    [9, 'duplicate', 3], [2, 'duplicate', 3],
  ]);
  const oldest = getRecommendations(tabs, { keepNewest: false, now });
  assert.deepEqual(oldest.recommendations.map(item => item.id), [2, 7]);
});

test('active and pinned tabs and chosen duplicate keepers are excluded even when very stale', () => {
  const url = 'https://example.com/shared';
  const unprotectedUrl = 'https://example.com/unprotected';
  const tabs = [
    oldTab(1, 96, { url, pinned: true }),
    oldTab(2, 95, { url, active: true, windowId: 2 }),
    oldTab(3, 94, { url, windowId: 1 }),
    oldTab(4, 93, { active: true, windowId: 1 }),
    oldTab(5, 92, { pinned: true }),
    oldTab(6, 91, { url: unprotectedUrl }),
    oldTab(7, 90, { url: unprotectedUrl }),
  ];

  const { recommendations } = getRecommendations(tabs, { now });
  assert.deepEqual(recommendations.map(({ id, reason }) => [id, reason]), [
    [3, 'Duplicate URL · 3 copies'], [6, 'Duplicate URL · 2 copies'],
  ]);
});

test('stale tiers use elapsed whole days and order by exact last access within each tier', () => {
  const tabs = [
    oldTab(1, 7),
    oldTab(2, 30),
    oldTab(3, 90),
    oldTab(4, 97),
    oldTab(5, 7, { lastAccessed: now - 7 * DAY_MS + 1, discarded: true }),
    oldTab(6, 30, { lastAccessed: now - 30 * DAY_MS + 1 }),
    oldTab(7, 90, { lastAccessed: now - 90 * DAY_MS + 1 }),
    oldTab(8, 90, { lastAccessed: now - 90 * DAY_MS - 1, discarded: true }),
    oldTab(9, 90),
    oldTab(10, 120, { url: 'https://example.com/shared' }),
    oldTab(11, 120, { url: 'https://example.com/shared' }),
  ];

  const { recommendations } = getRecommendations(tabs, { now });
  assert.deepEqual(recommendations.map(({ id, tier, ageDays }) => [id, tier, ageDays]), [
    [4, 'Very stale', 97], [8, 'Very stale', 90], [3, 'Very stale', 90], [9, 'Very stale', 90],
    [7, 'Stale', 89], [2, 'Stale', 30], [6, 'Review', 29], [1, 'Review', 7],
    [10, 'Duplicate', undefined],
  ]);
  assert.equal(recommendations[0].reason, 'Not accessed for 97 days');
});

test('unusable timestamps and unsupported URLs do not produce stale recommendations', () => {
  const invalid = [undefined, null, NaN, Infinity, 0, -1, '1000', now + 1];
  const tabs = invalid.map((lastAccessed, id) => ({ id, url: `https://example.com/${id}`, lastAccessed }));
  tabs.push(oldTab(10, 120, { url: 'chrome://extensions' }));
  tabs.push(oldTab(11, 120, { url: 'https://' }));
  tabs.push(oldTab(-1, 120));
  assert.deepEqual(getRecommendations(tabs, { now }).recommendations, []);
});
