import assert from 'node:assert/strict';
import test from 'node:test';
import { getRecommendations } from '@core/recommendations';
import { invalidTab, makeTab, required, type TestTab } from '../helpers/fixtures.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 0, 1);

function oldTab(id: number, days: number, fields: Partial<TestTab> = {}) {
  return makeTab({ id, url: `https://example.com/${id}`, lastAccessed: now - days * DAY_MS, ...fields });
}

void test('identical URLs are assessed independently and active or pinned tabs are protected', () => {
  const url = 'https://example.com/shared';
  const tabs = [
    oldTab(1, 95, { url }),
    oldTab(2, 10, { url }),
    oldTab(3, 3, { url }),
    oldTab(4, 95, { url, active: true }),
    oldTab(5, 95, { url, pinned: true }),
  ];
  assert.deepEqual(
    getRecommendations(tabs, { now }).map((item) => [item.id, item.tier]),
    [
      [1, 'Very stale'],
      [2, 'Review'],
    ],
  );
});

void test('stale tiers use elapsed whole days and order by exact last access within each tier', () => {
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

  const recommendations = getRecommendations(tabs, { now });
  assert.deepEqual(
    recommendations.map(({ id, tier, ageDays }) => [id, tier, ageDays]),
    [
      [10, 'Very stale', 120],
      [11, 'Very stale', 120],
      [4, 'Very stale', 97],
      [8, 'Very stale', 90],
      [3, 'Very stale', 90],
      [9, 'Very stale', 90],
      [7, 'Stale', 89],
      [2, 'Stale', 30],
      [6, 'Review', 29],
      [1, 'Review', 7],
    ],
  );
  assert.equal(required(recommendations[0]).reason, 'Not accessed for 120 days');
});

void test('unusable timestamps and unsupported URLs do not produce stale recommendations', () => {
  const invalid = [undefined, null, NaN, Infinity, 0, -1, '1000', now + 1];
  const tabs = invalid.map((lastAccessed, id) =>
    invalidTab({ id, url: `https://example.com/${id}`, lastAccessed }),
  );
  tabs.push(oldTab(10, 120, { url: 'chrome://extensions' }));
  tabs.push(oldTab(11, 120, { url: 'https://' }));
  tabs.push(oldTab(-1, 120));
  assert.deepEqual(getRecommendations(tabs, { now }), []);
});
