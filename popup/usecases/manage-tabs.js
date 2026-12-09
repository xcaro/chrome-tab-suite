// =============================================================
// popup/usecases/manage-tabs.js
// =============================================================

import { closeMatchingTabs, hasPendingNavigation } from '../../core/tab-actions.js';
import { TabsService } from '../../core/tabs.js';
import { isHttpTab, isHostOnlyUrl, parseDomainLevels } from '../../core/urls.js';
import { buildWindowContext } from '../../core/windows.js';

export function groupTabsByDomain(tabs) {
  const tree = new Map();
  for (const tab of tabs) {
    try {
      const host = new URL(tab.url).hostname.replace(/^www\./, '');
      const { root } = parseDomainLevels(host);
      if (!tree.has(root)) tree.set(root, []);
      tree.get(root).push(tab);
    } catch { /* skip unparseable */ }
  }
  return tree;
}

export function sortGroups(tree) {
  for (const [root, tabs] of tree) {
    const buckets = new Map();
    for (const tab of tabs) {
      if (!buckets.has(tab.windowId)) buckets.set(tab.windowId, []);
      buckets.get(tab.windowId).push(tab);
    }
    for (const bucket of buckets.values()) bucket.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));

    tree.set(root,
      [...buckets.entries()]
        .sort(([, a], [, b]) =>
          Math.max(...b.map(t => t.lastAccessed || 0)) - Math.max(...a.map(t => t.lastAccessed || 0))
        )
        .flatMap(([, bucket]) => bucket)
    );
  }
  return tree;
}

export function sortedRoots(tree) {
  return [...tree.keys()].sort((a, b) => {
    const latest = g => Math.max(...tree.get(g).map(t => t.lastAccessed || 0));
    return (latest(b) - latest(a)) || a.localeCompare(b);
  });
}

export async function getManagerModel({ filterState, hostOnly, selectedWindowIds, tabsPromise } = {}) {
  const allTabs = await (tabsPromise ?? TabsService.all());
  const windowContext = buildWindowContext(allTabs);
  const baseTabs = filterState.hasFilters()
    ? filterState.filterTabs(allTabs)
    : allTabs.filter(isHttpTab);
  const scopedTabs = baseTabs.filter(t => !hostOnly || isHostOnlyUrl(t.url));
  const visibleTabs = selectedWindowIds?.size
    ? scopedTabs.filter(t => selectedWindowIds.has(t.windowId))
    : scopedTabs;

  return {
    allTabs,
    scopedTabs,
    visibleTabs,
    windowContext,
    tree: sortGroups(groupTabsByDomain(visibleTabs)),
  };
}

export function closeTabsBestEffort(tabs) {
  return closeMatchingTabs(tabs);
}

export function closeTabBestEffort(tab) {
  return closeMatchingTabs([tab]);
}

export function closeDomainGroup(tabs) {
  return closeMatchingTabs(tabs);
}

async function appendTabs(tabs, targetWindowId, result) {
  for (const tab of tabs) {
    try {
      const moved = await chrome.tabs.move(tab.id, { windowId: targetWindowId, index: -1 });
      if (moved?.windowId === targetWindowId) result.moved++;
      else result.failed++;
    } catch {
      result.failed++;
    }
  }
}

export async function moveTabsToNewWindow(tabs) {
  const current = new Map((await TabsService.all()).map(tab => [tab.id, tab]));
  const matches = tabs.map(tab => {
    const live = current.get(tab.id);
    if (live?.url !== tab.url || live.windowId !== tab.windowId || hasPendingNavigation(live)) return null;
    return live;
  }).filter(Boolean).sort((a, b) => a.windowId - b.windowId || a.index - b.index);
  const result = { moved: 0, skipped: tabs.length - matches.length, failed: 0 };
  if (!matches.length) return result;

  const [first, ...rest] = matches;
  const compatible = rest.filter(tab => Boolean(tab.incognito) === Boolean(first.incognito));
  result.skipped += rest.length - compatible.length;
  let target;
  try {
    target = await chrome.windows.create({ tabId: first.id, focused: false, incognito: Boolean(first.incognito) });
  } catch {
    result.failed = compatible.length + 1;
    return result;
  }
  result.moved++;
  await appendTabs(compatible, target.id, result);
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

export function focusTab(tab) {
  return TabsService.focus(tab);
}
