/** @import { Tab, TabTarget, FilterState, Edge } from '../core/types.js' */
/** @typedef {Map<string, Tab[]>} DomainGroups */
/**
 * @typedef {object} ManagerFilters
 * @property {FilterState} [filterState]
 * @property {boolean} [hostOnly]
 * @property {boolean} [blankOnly]
 * @property {Set<number>} [selectedWindowIds]
 * @property {boolean} [groupByDomain]
 */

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

/** @param {Tab} tab */
function managerGroup(tab) {
  if (!tab.url || isBlankTab(tab)) return 'Blank tabs';
  const url = new URL(tab.url);
  if (url.protocol === 'chrome:') return 'chrome://' + url.host;
  return parseDomainLevels(url.hostname).root;
}

/** @param {Tab[]} tabs */
export function groupTabsByDomain(tabs) {
  /** @type {DomainGroups} */
  const tree = new Map();
  for (const tab of tabs) {
    try {
      const root = managerGroup(tab);
      const group = tree.get(root);
      if (group) group.push(tab);
      else tree.set(root, [tab]);
    } catch { /* skip unparseable */ }
  }
  return tree;
}

/** @param {DomainGroups} tree */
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

/** @param {DomainGroups} tree */
export function sortedRoots(tree) {
  /** @type {Map<string, number>} */
  const latestByRoot = new Map();
  for (const [root, tabs] of tree) {
    latestByRoot.set(root, tabs.reduce((latest, tab) => Math.max(latest, tab.lastAccessed || 0), 0));
  }
  return [...tree.keys()].sort((a, b) => (latestByRoot.get(b) ?? 0) - (latestByRoot.get(a) ?? 0) || a.localeCompare(b));
}

/**
 * Compute the shared List and Tree selection. An active domain filter spans all windows.
 * @param {Tab[]} allTabs
 * @param {ManagerFilters} [options]
 */
export function buildManagerModel(allTabs, {
  filterState, hostOnly, blankOnly, selectedWindowIds, groupByDomain = true,
} = {}) {
  const windowContext = buildWindowContext(allTabs);
  const filtered = filterState?.hasFilters();
  const selected = !filtered && windowContext.windowNames.size > 1 && selectedWindowIds?.size
    ? new Set([...selectedWindowIds].filter(id => windowContext.windowNames.has(id)))
    : null;
  const windowTabs = selected?.size ? allTabs.filter(tab => selected.has(tab.windowId)) : allTabs;
  const candidates = filtered && filterState ? filterState.filterTabs(windowTabs) : windowTabs.filter(isManagerTab);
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

/**
 * @param {TabTarget[]} tabs
 * @param {Iterable<number>} selectedWindowIds
 */
export function closeManagerGroup(tabs, selectedWindowIds) {
  // Capture the filter at click time. Refreshes can change it during tabs.query().
  const scope = new Set(selectedWindowIds);
  return closeMatchingTabs(tabs, {
    protect: tab => scope.size > 0 && !scope.has(tab.windowId),
  });
}

/**
 * @param {TabTarget[]} targets
 * @param {number} windowId
 * @param {Edge} edge
 */
export async function moveTabsToWindowEdge(targets, windowId, edge) {
  const liveTabs = await TabsService.inWindow(windowId);
  const { ids, index, skipped } = planTabEdgeMove(targets, liveTabs, edge);
  if (!ids.length) return { moved: 0, skipped, failed: 0 };

  const moved = await TabsService.moveWithinWindow(ids, index);
  const count = [moved].flat().filter(tab => tab?.windowId === windowId).length;
  return { moved: count, skipped, failed: ids.length - count };
}

/**
 * Recheck the reviewed pages and keep private and regular tabs in separate windows.
 * @param {TabTarget[]} tabs
 * @param {(windowId: number) => void} [onWindowCreated]
 */
export async function moveTabsToNewWindow(tabs, onWindowCreated) {
  const current = new Map((await TabsService.all()).map(tab => [tab.id, tab]));
  const matches = tabs.map(tab => {
    const live = current.get(tab.id);
    if (!live || live.url !== tab.url || live.windowId !== tab.windowId || hasPendingNavigation(live)) return null;
    return live;
  }).filter(tab => tab !== null).sort((a, b) => a.windowId - b.windowId || a.index - b.index);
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
    if (target?.id === undefined) throw new Error('Chrome did not return a window ID.');
  } catch {
    result.failed = compatible.length;
    return result;
  }
  result.moved++;
  onWindowCreated?.(target.id);
  await appendTabs(rest, target.id, result, { matchUrl: true });
  return result;
}
