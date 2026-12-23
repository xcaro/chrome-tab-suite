import type { Tab, TabTarget, FilterState, Edge } from '@core/types';
import { hasPendingNavigation, planTabEdgeMove, sameTabContext } from '@core/tab-actions';
import { TabsService, WindowsService } from '@platform';
import { appendTabs, closeMatchingTabs } from './tab-actions.ts';
import { isBlankOrInternalTab, isHostOnlyUrl, isHttpTab, isManagerTab, managerGroup } from '@core/urls';
import { buildWindowContext, groupTabsByWindow } from '@core/windows';

type DomainGroups = Map<string, Tab[]>;
type ManagerFilters = {
  filterState?: FilterState;
  hostOnly?: boolean;
  blankOnly?: boolean;
  selectedWindowIds?: Set<number>;
  groupByDomain?: boolean;
};

// =============================================================
// application/manage-tabs.ts
// =============================================================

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
  { filterState, hostOnly, blankOnly, selectedWindowIds, groupByDomain = true }: ManagerFilters = {},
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
    tree: filtered || !groupByDomain ? null : sortGroups(groupTabsByDomain(visibleTabs)),
  };
}

export function closeManagerGroup(tabs: TabTarget[], selectedWindowIds: Iterable<number>) {
  // Capture the filter at click time. Refreshes can change it during tabs.query().
  const scope = new Set(selectedWindowIds);
  return closeMatchingTabs(tabs, {
    protect: (tab) => scope.size > 0 && !scope.has(tab.windowId),
  });
}

export async function moveTabsToWindowEdge(targets: TabTarget[], windowId: number, edge: Edge) {
  const liveTabs = await TabsService.inWindow(windowId);
  const { ids, index, skipped } = planTabEdgeMove(targets, liveTabs, edge);
  if (!ids.length) return { moved: 0, skipped, failed: 0 };

  const moved = await TabsService.moveWithinWindow(ids, index);
  // A bulk append can report the last index for each tab as it is moved.
  const start = index === -1 ? liveTabs.length - ids.length : index;
  const count = moved.filter(
    (tab) => tab.windowId === windowId && tab.index >= start && tab.index < start + ids.length,
  ).length;
  return { moved: count, skipped, failed: ids.length - count };
}

// Recheck the reviewed pages and keep private and regular tabs in separate windows.
export async function moveTabsToNewWindow(tabs: TabTarget[], onWindowCreated?: (windowId: number) => void) {
  const current = new Map((await TabsService.all()).map((tab) => [tab.id, tab]));
  const matches = tabs
    .map((tab) => {
      const live = current.get(tab.id);
      if (
        !live ||
        live.canMoveIndividually === false ||
        !sameTabContext(live, tab) ||
        live.url !== tab.url ||
        live.windowId !== tab.windowId ||
        hasPendingNavigation(live)
      )
        return null;
      return live;
    })
    .filter((tab) => tab !== null)
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index);
  const result = { moved: 0, skipped: tabs.length - matches.length, failed: 0 };
  if (!matches[0]) return result;

  const incognito = Boolean(matches[0].incognito);
  const compatible = matches.filter((tab) => Boolean(tab.incognito) === incognito);
  result.skipped += matches.length - compatible.length;
  // Chrome keeps pinned tabs on the left. Sort by recency within each section.
  compatible.sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0),
  );
  const [first, ...rest] = compatible;
  if (!first) return result;
  let targetWindowId;
  try {
    targetWindowId = await WindowsService.createWithTab(first);
  } catch {
    result.failed = compatible.length;
    return result;
  }
  result.moved++;
  onWindowCreated?.(targetWindowId);
  await appendTabs(rest, targetWindowId, result, { matchUrl: true });
  return result;
}
