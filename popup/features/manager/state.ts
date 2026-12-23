import type { Tab, FilterState, WindowInfo } from '@core/types';
import { buildManagerModel } from '@core/manager-model';

export type ManagerState = ReturnType<typeof createManagerState>;
export type ManagerModel = ReturnType<ManagerState['update']>;

// Each open view owns its selection. List and Tree share the same action targets.
export function createManagerState(filterState: FilterState) {
  const selectedWindows = new Set<number>();
  let visibleTabs: Tab[] = [];

  function update(
    tabs: Tab[],
    {
      windows = [],
      treeView,
      hostOnly,
      blankOnly,
    }: { windows?: WindowInfo[]; treeView: boolean; hostOnly: boolean; blankOnly: boolean },
  ) {
    const model = buildManagerModel(tabs, {
      windows,
      filterState,
      hostOnly,
      blankOnly,
      selectedWindowIds: selectedWindows,
      groupByDomain: !treeView,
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
      ...model,
      treeView,
      hasDomainFilter,
      showWindowTags,
      onlyBlankTabs: blankOnly && !hostOnly,
      filtered: hasDomainFilter || hasTypeFilter,
      allowBulk: hasDomainFilter && !hasTypeFilter && visibleTabs.length > 0,
    };
  }

  return {
    update,
    selectedWindows,
    get visibleTabs() {
      return visibleTabs;
    },
    toggleWindow(id: number) {
      if (!selectedWindows.delete(id)) selectedWindows.add(id);
    },
    expandedRoots: new Set<string>(),
    expandedWindows: new Set<number>(),
    collapsedBranches: new Set<number>(),
    arrangingWindows: new Set<number>(),
  };
}
