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

export async function getManagerModel({ tabsPromise, ...options } = {}) {
  return buildManagerModel(await (tabsPromise ?? TabsService.all()), options);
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
