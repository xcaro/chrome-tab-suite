import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';
import { createManagerState } from '@popup/features/manager/state';
import { makeTab, required, type TestTab } from '../helpers/fixtures.ts';

void test('Manager scopes both views to live windows, clears hidden selections and gates bulk actions', () => {
  const filters = createFilterState();
  const state = createManagerState(filters);
  const update = (items: TestTab[], filters: Partial<Parameters<typeof state.update>[1]>) =>
    state.update(items, { treeView: false, hostOnly: false, blankOnly: false, ...filters });
  const tabs = [1, 2, 3].map((id) => makeTab({ id, windowId: id, url: 'https://one.test/' }));
  state.toggleWindow(2);
  for (const treeView of [false, true]) {
    const model = update(tabs, { treeView });
    assert.deepEqual(model.visibleTabs, [required(tabs[1])]);
    assert.equal(model.allowBulk, false);
    assert.equal(state.visibleTabs, model.visibleTabs);
  }
  update([required(tabs[0]), required(tabs[2])], {});
  assert.equal(state.selectedWindows.size, 0);
  state.toggleWindow(3);
  filters.add('one.test');
  assert.equal(update(tabs, {}).allowBulk, true);
  assert.deepEqual(state.visibleTabs, tabs);
  assert.equal(state.selectedWindows.size, 0);
  assert.equal(update(tabs, { hostOnly: true }).allowBulk, false);
  assert.equal(update(tabs, { blankOnly: true }).visibleTabs.length, 0);
  filters.clear();
  assert.equal(update(tabs, {}).visibleTabs.length, 3);
});
