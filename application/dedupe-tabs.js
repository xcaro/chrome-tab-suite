/** @import { Tab, ReviewedTab, TabTarget, FilterState } from '../core/types.js' */

// =============================================================
// application/dedupe-tabs.js
// =============================================================

import { getDuplicateGroups, getDuplicateTabIdsToClose, planDuplicateClosures } from '../core/duplicates.js';
import { hasPendingNavigation } from '../core/tab-actions.js';
import { getTabOpeningOrder } from '../platform/chrome/tab-opening-order.js';
import { TabsService } from '../platform/chrome/tabs.js';
import { closeMatchingTabs } from './tab-actions.js';

/**
 * @param {Tab[]} allTabs
 * @param {FilterState} filterState
 */
export function buildDuplicateModel(allTabs, filterState) {
  const duplicateGroups = getDuplicateGroups(allTabs);
  const groups = filterState.hasFilters()
    ? duplicateGroups.filter(tabs => filterState.shouldProcess(tabs[0].url))
    : duplicateGroups;
  return { allTabs, groups };
}

/**
 * Close only copies selected by both the reviewed and the live duplicate plans.
 * @param {ReviewedTab[][]} groups
 * @param {{ keepNewest: boolean }} options
 */
export async function closeDuplicateGroups(groups, { keepNewest }) {
  const selected = groups.flat();
  if (!selected.length) return { closed: 0, skipped: 0, failed: 0 };

  const options = { keepNewest, openedOrder: await getTabOpeningOrder() };
  const confirmed = planDuplicateClosures(groups, options);
  const confirmedIds = new Set(confirmed.ids);
  const liveTabs = await TabsService.all();
  const currentCloseIds = new Set(getDuplicateTabIdsToClose(
    getDuplicateGroups(liveTabs.filter(tab => !hasPendingNavigation(tab))), options
  ));
  const targets = selected.filter(tab => confirmedIds.has(tab.id) && currentCloseIds.has(tab.id));
  const result = await closeMatchingTabs(targets, { liveTabs });
  result.skipped += confirmedIds.size - targets.length + confirmed.unknownOrder;
  if (confirmed.unknownOrder) result.unknownOrder = confirmed.unknownOrder;
  return result;
}

/** @param {TabTarget[]} tabs */
export function closeEntireDuplicateGroup(tabs) {
  return closeMatchingTabs(tabs);
}
