// =============================================================
// popup/usecases/dedupe-tabs.js
// =============================================================

import { getDuplicateGroups, getDuplicateTabIdsToClose } from '../../core/duplicates.js';
import { hasPendingNavigation } from '../../core/tab-actions.js';
import { closeMatchingTabs, TabsService } from '../../platform/chrome/tabs.js';

export function buildDuplicateModel(allTabs, filterState) {
  const duplicateGroups = getDuplicateGroups(allTabs);
  const groups = filterState.hasFilters()
    ? duplicateGroups.filter(tabs => filterState.shouldProcess(tabs[0].url))
    : duplicateGroups;
  return { allTabs, groups };
}

export async function closeDuplicateGroups(groups, { keepNewest }) {
  const selected = groups.flat();
  if (!selected.length) return { closed: 0, skipped: 0, failed: 0 };

  const liveTabs = await TabsService.all();
  const confirmedIds = new Set(getDuplicateTabIdsToClose(groups, { keepNewest }));
  const currentCloseIds = new Set(getDuplicateTabIdsToClose(
    getDuplicateGroups(liveTabs.filter(tab => !hasPendingNavigation(tab))), { keepNewest }
  ));
  const targets = selected.filter(tab => confirmedIds.has(tab.id) && currentCloseIds.has(tab.id));
  const result = await closeMatchingTabs(targets, { liveTabs });
  return { ...result, skipped: result.skipped + confirmedIds.size - targets.length };
}

export function closeEntireDuplicateGroup(tabs) {
  return closeMatchingTabs(tabs);
}
