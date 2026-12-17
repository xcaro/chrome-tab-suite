/** @import { MergeRequest } from '../platform/chrome/command-types.js' */
/** @import { Tab, TabTarget, CloseResult, MoveResult } from '../core/types.js' */

import { hasPendingNavigation, planTabClosures } from '../core/tab-actions.js';
import { TabsService } from '../platform/chrome/tabs.js';

/**
 * Apply live protection rules, then count each removal independently.
 * @param {TabTarget[]} targets
 * @param {{ liveTabs?: Tab[], protect?: (tab: Tab) => boolean }} [options]
 * @returns {Promise<CloseResult>}
 */
export async function closeMatchingTabs(targets, { liveTabs, protect } = {}) {
  if (!targets.length) return { closed: 0, skipped: 0, failed: 0 };

  const { ids, skipped } = planTabClosures(targets, liveTabs ?? await TabsService.all(), protect);
  const outcomes = await Promise.allSettled(ids.map(id => TabsService.close(id)));
  const closed = outcomes.filter(outcome => outcome.status === 'fulfilled').length;
  return { closed, skipped, failed: ids.length - closed };
}

/**
 * Append tabs in order, rechecking each source window and accumulating the result in place.
 * @param {Tab[]} tabs
 * @param {number} targetWindowId
 * @param {MoveResult} result
 * @param {{ matchUrl?: boolean }} [options]
 */
export async function appendTabs(tabs, targetWindowId, result, { matchUrl = false } = {}) {
  for (const tab of tabs) {
    // An earlier move may have yielded long enough for this tab to leave its source.
    const live = await TabsService.get(tab.id).catch(() => null);
    if (!live || live.windowId !== tab.windowId || Boolean(live.incognito) !== Boolean(tab.incognito)
        || (matchUrl && (live.url !== tab.url || hasPendingNavigation(live)))) {
      result.skipped++;
      continue;
    }
    try {
      const moved = await TabsService.appendToWindow(tab.id, targetWindowId);
      if (moved?.windowId !== targetWindowId) {
        result.failed++;
        continue;
      }
      // Appending after the destination's unpinned tabs can unpin a moved tab.
      if (live.pinned && moved.pinned === false) await TabsService.pin(tab.id);
      result.moved++;
    } catch {
      result.failed++;
    }
  }
}

/** @param {MergeRequest} request */
export async function mergeWindowsInto({ sources, targetWindowId }) {
  const tabs = await TabsService.all();
  const target = tabs.find(tab => tab.windowId === targetWindowId);
  if (!target) throw new Error('The destination window has closed.');
  /** @type {Map<number, number>} */
  const expected = new Map();
  for (const source of sources) {
    if (source.id === targetWindowId) continue;
    for (const id of source.tabIds) expected.set(id, source.id);
  }
  const compatible = tabs.filter(tab => expected.get(tab.id) === tab.windowId &&
    Boolean(tab.incognito) === Boolean(target.incognito));
  const result = { moved: 0, skipped: expected.size - compatible.length, failed: 0 };
  await appendTabs(compatible.sort((a, b) => a.windowId - b.windowId || a.index - b.index), targetWindowId, result);
  return result;
}
