import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countDuplicateGroups,
  getDuplicateGroups,
  getDuplicateTabIdsToClose,
  getDuplicateTabsForUrl,
} from '@core/duplicates';
import { makeTab, required } from '../helpers/fixtures.ts';

const tabs = [
  makeTab({ id: 1, url: 'https://example.com/a', lastAccessed: 10 }),
  makeTab({ id: 2, url: 'https://example.com/a', lastAccessed: 20 }),
  makeTab({ id: 3, url: 'https://example.com/b', lastAccessed: 30 }),
  makeTab({ id: 4, url: 'chrome://extensions', lastAccessed: 40 }),
  makeTab({ id: 5, url: 'https://example.com/a', lastAccessed: 50 }),
];

void test('getDuplicateGroups returns only processable duplicate URL groups', () => {
  const groups = getDuplicateGroups(tabs);
  assert.equal(groups.length, 1);
  assert.deepEqual(
    required(groups[0]).map((tab) => tab.id),
    [1, 2, 5],
  );
  assert.equal(countDuplicateGroups(tabs), 1);
});

void test('getDuplicateTabsForUrl excludes the current tab', () => {
  assert.deepEqual(
    getDuplicateTabsForUrl(tabs, 2, 'https://example.com/a').map((tab) => tab.id),
    [1, 5],
  );
  assert.deepEqual(getDuplicateTabsForUrl(tabs, 4, 'chrome://extensions'), []);
});

void test('keep mode uses opening order across windows, independent of position, ID and last access', () => {
  const groups = getDuplicateGroups(tabs);
  const openedOrder = { 1: 2, 2: 3, 5: 1 };
  const newest = { keepNewest: true, openedOrder };
  const oldest = { keepNewest: false, openedOrder };
  assert.deepEqual(getDuplicateTabIdsToClose(groups, newest), [1, 5]);
  assert.deepEqual(getDuplicateTabIdsToClose(groups, oldest), [1, 2]);
  const reversed = [[...required(groups[0])].reverse().map((tab, i) => ({ ...tab, windowId: i + 1 }))];
  assert.deepEqual(getDuplicateTabIdsToClose(reversed, newest), [5, 1]);
  assert.deepEqual(getDuplicateTabIdsToClose(reversed, oldest), [2, 1]);
});

void test('missing opening history never guesses a keeper, and protection still takes priority', () => {
  const group = [required(tabs[0]), required(tabs[1])];
  for (const keepNewest of [true, false]) {
    for (const openedOrder of [{}, { 1: 1 }, { 1: 1, 2: 1 }]) {
      assert.deepEqual(getDuplicateTabIdsToClose([group], { keepNewest, openedOrder }), []);
    }
    const protectedGroup = [
      { ...required(group[0]), active: true },
      required(group[1]),
      { ...required(tabs[4]), pinned: true },
    ];
    assert.deepEqual(getDuplicateTabIdsToClose([protectedGroup], { keepNewest, openedOrder: {} }), [2]);
  }
});
