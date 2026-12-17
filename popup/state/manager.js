import { buildManagerModel } from '../../application/manage-tabs.js';

// Each open view owns its selection. List and Tree share the same action targets.
export function createManagerState(filterState) {
  const selectedWindows = new Set();
  let visibleTabs = [];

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
    toggleWindow(id) {
      if (!selectedWindows.delete(id)) selectedWindows.add(id);
    },
    expandedRoots: new Set(),
    expandedWindows: new Set(),
    collapsedBranches: new Set(),
    arrangingWindows: new Set(),
  };
}
