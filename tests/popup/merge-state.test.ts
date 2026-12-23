import assert from 'node:assert/strict';
import test from 'node:test';
import type { WindowChoice } from '@core/types';
import { selectMergeWindows } from '@popup/features/manager/merge-state';
import { required } from '../helpers/fixtures.ts';

function choice(id: number, tabIds: number[], incognito = false): WindowChoice {
  return { id, tabIds, incognito, label: 'Window ' + id, title: '', hue: 0, hasGroups: false };
}

void test('Merge refresh keeps reviewed survivors, drops changed sources and leaves new windows unchecked', () => {
  const target = choice(1, [1]);
  const origin = [target, choice(2, [2, 3]), choice(3, [4]), choice(4, [5]), choice(5, [6], true)];
  const review = required(selectMergeWindows(origin, 1));
  assert.deepEqual(review.sources, origin.slice(1, 4));
  assert.equal(review.selected.size, 0);
  const selected = new Set([2, 3, 4]);
  const refreshed = required(
    selectMergeWindows([target, choice(2, [3]), choice(3, [4, 7]), choice(6, [8])], 1, {
      ...review,
      selected,
    }),
  );
  assert.deepEqual([...refreshed.selected], [2]);
  assert.equal(refreshed.needsReview, true);
  assert.deepEqual([...selected], [2, 3, 4]);
  assert.equal(selectMergeWindows(origin.slice(1), 1, review), null);
});

void test('Merge auto-selects only one compatible source and keeps a manual deselection on refresh', () => {
  const choices = [choice(1, [1]), choice(2, [2]), choice(3, [3], true)];
  const review = required(selectMergeWindows(choices, 1));
  assert.deepEqual([...review.selected], [2]);
  review.selected.clear();
  const refreshed = required(selectMergeWindows(choices, 1, review));
  assert.equal(refreshed.selected.size, 0);
  assert.equal(refreshed.needsReview, false);
});
