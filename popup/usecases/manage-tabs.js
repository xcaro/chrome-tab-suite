// =============================================================
// popup/usecases/manage-tabs.js
// =============================================================

import { hasPendingNavigation, planTabEdgeMove } from '../../core/tab-actions.js';
import { TabsService } from '../../platform/chrome/tabs.js';
import { isHttpTab, isHostOnlyUrl, parseDomainLevels } from '../../core/urls.js';
import { buildWindowContext, groupTabsByWindow } from '../../core/windows.js';

export function groupTabsByDomain(tabs) {
  const tree = new Map();
  for (const tab of tabs) {
    try {
      const host = new URL(tab.url).hostname;
      const { root } = parseDomainLevels(host);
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

export function buildManagerModel(allTabs, { filterState, hostOnly, selectedWindowIds } = {}) {
  const windowContext = buildWindowContext(allTabs);
  const filtered = filterState?.hasFilters();
  const baseTabs = filtered ? filterState.filterTabs(allTabs) : allTabs.filter(isHttpTab);
  const scopedTabs = hostOnly ? baseTabs.filter(tab => isHostOnlyUrl(tab.url)) : baseTabs;
  const selected = !filtered && windowContext.windowNames.size > 1 && selectedWindowIds?.size
    ? new Set([...selectedWindowIds].filter(id => windowContext.windowNames.has(id)))
    : null;
  const visibleTabs = selected?.size ? scopedTabs.filter(tab => selected.has(tab.windowId)) : scopedTabs;

  return {
    allTabs,
    scopedTabs,
    visibleTabs,
    windowContext,
    tree: filtered ? null : sortGroups(groupTabsByDomain(visibleTabs)),
  };
}

async function appendTabs(tabs, targetWindowId, result) {
  for (const tab of tabs) {
    try {
      const moved = await TabsService.appendToWindow(tab.id, targetWindowId);
      if (moved?.windowId === targetWindowId) result.moved++;
      else result.failed++;
    } catch {
      result.failed++;
    }
  }
}

export async function moveTabsToWindowEdge(targets, windowId, edge) {
  const liveTabs = await TabsService.inWindow(windowId);
  const { ids, index, skipped } = planTabEdgeMove(targets, liveTabs, edge);
  if (!ids.length) return { moved: 0, skipped, failed: 0 };

  const moved = await TabsService.moveWithinWindow(ids, index);
  const count = [moved].flat().filter(tab => tab?.windowId === windowId).length;
  return { moved: count, skipped, failed: ids.length - count };
}

export async function moveTabsToNewWindow(tabs) {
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
  await appendTabs(rest, target.id, result);
  return result;
}

export async function mergeWindowsInto({ sourceWindowIds, targetWindowId }) {
  const tabs = await TabsService.all();
  const selected = tabs.filter(tab => sourceWindowIds.includes(tab.windowId) && tab.windowId !== targetWindowId);
  const target = tabs.find(tab => tab.windowId === targetWindowId);
  const compatible = selected.filter(tab => target && Boolean(tab.incognito) === Boolean(target.incognito));
  const result = { moved: 0, skipped: selected.length - compatible.length, failed: 0 };
  await appendTabs(compatible.sort((a, b) => a.windowId - b.windowId || a.index - b.index), targetWindowId, result);
  return result;
}
