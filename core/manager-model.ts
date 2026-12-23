import type { Tab, FilterState, WindowInfo } from './types.d.ts';
import { isBlankOrInternalTab, isHostOnlyUrl, isHttpTab, isManagerTab, managerGroup } from './urls.ts';
import { buildWindowChoices, buildWindowContext, groupTabsByWindow } from './windows.ts';

type DomainGroups = Map<string, Tab[]>;
type ManagerFilters = {
  windows?: WindowInfo[];
  filterState?: FilterState;
  hostOnly?: boolean;
  blankOnly?: boolean;
  selectedWindowIds?: Set<number>;
  groupByDomain?: boolean;
};

export function groupTabsByDomain(tabs: Tab[]) {
  const tree: DomainGroups = new Map();
  for (const tab of tabs) {
    try {
      const root = managerGroup(tab);
      const group = tree.get(root);
      if (group) group.push(tab);
      else tree.set(root, [tab]);
    } catch {
      /* skip unparseable */
    }
  }
  return tree;
}

export function sortGroups(tree: DomainGroups) {
  for (const [root, tabs] of tree) {
    const buckets = groupTabsByWindow(tabs);
    for (const bucket of buckets.values())
      bucket.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));

    tree.set(
      root,
      [...buckets.entries()]
        .sort(([, a], [, b]) => (b[0]?.lastAccessed || 0) - (a[0]?.lastAccessed || 0))
        .flatMap(([, bucket]) => bucket),
    );
  }
  return tree;
}

export function sortedRoots(tree: DomainGroups) {
  const latestByRoot = new Map<string, number>();
  for (const [root, tabs] of tree) {
    latestByRoot.set(
      root,
      tabs.reduce((latest, tab) => Math.max(latest, tab.lastAccessed || 0), 0),
    );
  }
  return [...tree.keys()].sort(
    (a, b) => (latestByRoot.get(b) ?? 0) - (latestByRoot.get(a) ?? 0) || a.localeCompare(b),
  );
}

// Compute the shared List and Tree selection. An active domain filter spans all windows.
export function buildManagerModel(
  allTabs: Tab[],
  { windows, filterState, hostOnly, blankOnly, selectedWindowIds, groupByDomain = true }: ManagerFilters = {},
) {
  const windowContext = buildWindowContext(allTabs);
  const filtered = filterState?.hasFilters();
  const selected =
    !filtered && windowContext.windowNames.size > 1 && selectedWindowIds?.size
      ? new Set([...selectedWindowIds].filter((id) => windowContext.windowNames.has(id)))
      : null;
  const windowTabs = selected?.size ? allTabs.filter((tab) => selected.has(tab.windowId)) : allTabs;
  const candidates =
    filtered && filterState ? filterState.filterTabs(windowTabs) : windowTabs.filter(isManagerTab);
  const visibleTabs =
    hostOnly || blankOnly
      ? candidates.filter(
          (tab) =>
            (hostOnly && isHttpTab(tab) && isHostOnlyUrl(tab.url)) ||
            (blankOnly && isBlankOrInternalTab(tab)),
        )
      : candidates;

  return {
    allTabs,
    totalTabs: windowTabs.length,
    visibleTabs,
    windowContext,
    windowChoices: windows?.length ? buildWindowChoices(allTabs, windows, windowContext.windowNames) : [],
    tree: filtered || !groupByDomain ? null : sortGroups(groupTabsByDomain(visibleTabs)),
  };
}
