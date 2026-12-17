import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '../core/filters.js';
import { createManagerState } from '../popup/state/manager.js';

test('Manager scopes both views to live windows, clears hidden selections and gates bulk actions', () => {
  const filters = createFilterState();
  const state = createManagerState(filters);
  const tabs = [1, 2, 3].map(id => ({ id, windowId: id, url: 'https://one.test/' }));
  state.toggleWindow(2);
  for (const treeView of [false, true]) {
    const model = state.update(tabs, { treeView });
    assert.deepEqual(model.visibleTabs, [tabs[1]]);
    assert.equal(model.allowBulk, false);
    assert.equal(state.visibleTabs, model.visibleTabs);
  }
  state.update([tabs[0], tabs[2]], {});
  assert.equal(state.selectedWindows.size, 0);
  state.toggleWindow(3);
  filters.add('one.test');
  assert.equal(state.update(tabs, {}).allowBulk, true);
  assert.deepEqual(state.visibleTabs, tabs);
  assert.equal(state.selectedWindows.size, 0);
  assert.equal(state.update(tabs, { hostOnly: true }).allowBulk, false);
  assert.equal(state.update(tabs, { blankOnly: true }).visibleTabs.length, 0);
  filters.clear();
  assert.equal(state.update(tabs, {}).visibleTabs.length, 3);
});
