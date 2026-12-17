// =============================================================
// application/manage-tabs.js
// =============================================================

import { hasPendingNavigation, planTabEdgeMove } from '../core/tab-actions.js';
import { TabsService } from '../platform/chrome/tabs.js';
import { appendTabs, closeMatchingTabs } from './tab-actions.js';
import {
  isBlankOrChromeTab, isBlankTab, isHostOnlyUrl, isHttpTab, isManagerTab, parseDomainLevels,
} from '../core/urls.js';
import { buildWindowContext, groupTabsByWindow } from '../core/windows.js';

function managerGroup(tab) {
  if (isBlankTab(tab)) return 'Blank tabs';
  const url = new URL(tab.url);
  if (url.protocol === 'chrome:') return 'chrome://' + url.host;
  return parseDomainLevels(url.hostname).root;
}

export function groupTabsByDomain(tabs) {
  const tree = new Map();
  for (const tab of tabs) {
    try {
      const root = managerGroup(tab);
      if (!tree.has(root)) tree.set(root, []);
      tree.get(root).push(tab);
    } catch { /* skip unparseable */ }
  }
  return tree;
}

export function sortGroups(tree) {
  for (const [root, tabs] of tree) {
    const buckets = groupTabsByWindow(tabs);
    for (const bucket of buckets.values()) bucket.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));

    tree.set(root,
      [...buckets.entries()]
        .sort(([, a], [, b]) =>
          (b[0].lastAccessed || 0) - (a[0].lastAccessed || 0)
        )
        .flatMap(([, bucket]) => bucket)
    );
  }
  return tree;
}

export function sortedRoots(tree) {
  const latestByRoot = new Map();
  for (const [root, tabs] of tree) {
    latestByRoot.set(root, tabs.reduce((latest, tab) => Math.max(latest, tab.lastAccessed || 0), 0));
  }
  return [...tree.keys()].sort((a, b) => latestByRoot.get(b) - latestByRoot.get(a) || a.localeCompare(b));
}

export function buildManagerModel(allTabs, {
  filterState, hostOnly, blankOnly, selectedWindowIds, groupByDomain = true,
} = {}) {
  const windowContext = buildWindowContext(allTabs);
  const filtered = filterState?.hasFilters();
  const selected = !filtered && windowContext.windowNames.size > 1 && selectedWindowIds?.size
    ? new Set([...selectedWindowIds].filter(id => windowContext.windowNames.has(id)))
    : null;
  const windowTabs = selected?.size ? allTabs.filter(tab => selected.has(tab.windowId)) : allTabs;
  const candidates = filtered ? filterState.filterTabs(windowTabs) : windowTabs.filter(isManagerTab);
  const visibleTabs = hostOnly || blankOnly ? candidates.filter(tab =>
    (hostOnly && isHttpTab(tab) && isHostOnlyUrl(tab.url)) || (blankOnly && isBlankOrChromeTab(tab))
  ) : candidates;

  return {
    allTabs,
    totalTabs: windowTabs.length,
    visibleTabs,
    windowContext,
    tree: filtered || !groupByDomain ? null : sortGroups(groupTabsByDomain(visibleTabs)),
  };
}

export function closeManagerGroup(tabs, selectedWindowIds) {
  // Capture the filter at click time. Refreshes can change it during tabs.query().
  const scope = new Set(selectedWindowIds);
  return closeMatchingTabs(tabs, {
    protect: tab => scope.size > 0 && !scope.has(tab.windowId),
  });
}

export async function moveTabsToWindowEdge(targets, windowId, edge) {
  const liveTabs = await TabsService.inWindow(windowId);
  const { ids, index, skipped } = planTabEdgeMove(targets, liveTabs, edge);
  if (!ids.length) return { moved: 0, skipped, failed: 0 };

  const moved = await TabsService.moveWithinWindow(ids, index);
  const count = [moved].flat().filter(tab => tab?.windowId === windowId).length;
  return { moved: count, skipped, failed: ids.length - count };
}

export async function moveTabsToNewWindow(tabs, onWindowCreated) {
  const current = new Map((await TabsService.all()).map(tab => [tab.id, tab]));
  const matches = tabs.map(tab => {
    const live = current.get(tab.id);
    if (!live || live.url !== tab.url || live.windowId !== tab.windowId || hasPendingNavigation(live)) return null;
    return live;
  }).filter(Boolean).sort((a, b) => a.windowId - b.windowId || a.index - b.index);
  const result = { moved: 0, skipped: tabs.length - matches.length, failed: 0 };
  if (!matches.length) return result;

  const incognito = Boolean(matches[0].incognito);
  const compatible = matches.filter(tab => Boolean(tab.incognito) === incognito);
  result.skipped += matches.length - compatible.length;
  // Chrome keeps pinned tabs on the left. Sort by recency within each section.
  compatible.sort((a, b) =>
    Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
    (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0)
  );
  const [first, ...rest] = compatible;
  let target;
  try {
    target = await TabsService.createWindowWithTab(first);
  } catch {
    result.failed = compatible.length;
    return result;
  }
  result.moved++;
  onWindowCreated?.(target.id);
  await appendTabs(rest, target.id, result, { matchUrl: true });
  return result;
}
