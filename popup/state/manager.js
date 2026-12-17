/** @import { Tab, FilterState } from '../../core/types.js' */
/** @typedef {ReturnType<typeof createManagerState>} ManagerState */
/** @typedef {ReturnType<ManagerState['update']>} ManagerModel */

import { buildManagerModel } from '../../application/manage-tabs.js';

// Each open view owns its selection. List and Tree share the same action targets.
/** @param {FilterState} filterState */
export function createManagerState(filterState) {
  /** @type {Set<number>} */
  const selectedWindows = new Set();
  /** @type {Tab[]} */
  let visibleTabs = [];

  /**
   * @param {Tab[]} tabs
   * @param {{ treeView: boolean, hostOnly: boolean, blankOnly: boolean }} options
   */
  function update(tabs, { treeView, hostOnly, blankOnly }) {
    const model = buildManagerModel(tabs, {
      filterState, hostOnly, blankOnly, selectedWindowIds: selectedWindows, groupByDomain: !treeView,
    });
    visibleTabs = model.visibleTabs;
    const { windowNames } = model.windowContext;
    const hasDomainFilter = filterState.hasFilters();
    const showWindowTags = !hasDomainFilter && windowNames.size >= 2;
    for (const id of selectedWindows) {
      if (!showWindowTags || !windowNames.has(id)) selectedWindows.delete(id);
    }
    const hasTypeFilter = hostOnly || blankOnly;
    return {
      ...model, treeView, hasDomainFilter, showWindowTags,
      onlyBlankTabs: blankOnly && !hostOnly,
      filtered: hasDomainFilter || hasTypeFilter,
      allowBulk: hasDomainFilter && !hasTypeFilter && visibleTabs.length > 0,
    };
  }

  return {
    update, selectedWindows,
    get visibleTabs() { return visibleTabs; },
    /** @param {number} id */
    toggleWindow(id) {
      if (!selectedWindows.delete(id)) selectedWindows.add(id);
    },
    /** @type {Set<string>} */
    expandedRoots: new Set(),
    /** @type {Set<number>} */
    expandedWindows: new Set(),
    /** @type {Set<number>} */
    collapsedBranches: new Set(),
    /** @type {Set<number>} */
    arrangingWindows: new Set(),
  };
}
