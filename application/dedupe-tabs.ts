// =============================================================
// application/dedupe-tabs.ts
// =============================================================

import type { Tab, ReviewedTab, TabTarget, FilterState } from '@core/types';
import {
  duplicateKey,
  getDuplicateGroups,
  getDuplicateTabIdsToClose,
  planDuplicateClosures,
} from '@core/duplicates';
import { hasPendingNavigation } from '@core/tab-actions';
import { getTabOpeningOrder, TabsService } from '@platform';
import { closeMatchingTabs } from './tab-actions.ts';

export function buildDuplicateModel(allTabs: Tab[], filterState: FilterState) {
  const duplicateGroups = getDuplicateGroups(allTabs);
  const groups = filterState.hasFilters()
    ? duplicateGroups.filter((tabs) => filterState.shouldProcess(tabs[0].url))
    : duplicateGroups;
  return { allTabs, groups };
}

// Close only copies selected by both the reviewed and the live duplicate plans.
export async function closeDuplicateGroups(groups: ReviewedTab[][], { keepNewest }: { keepNewest: boolean }) {
  const selected = groups.flat();
  if (!selected.length) return { closed: 0, skipped: 0, failed: 0 };

  const options = { keepNewest, openedOrder: await getTabOpeningOrder() };
  const confirmed = planDuplicateClosures(groups, options);
  const confirmedIds = new Set(confirmed.ids);
  const liveTabs = await TabsService.all();
  const currentCloseIds = new Set(
    getDuplicateTabIdsToClose(
      getDuplicateGroups(liveTabs.filter((tab) => !hasPendingNavigation(tab))),
      options,
    ),
  );
  const targets = selected.filter((tab) => confirmedIds.has(tab.id) && currentCloseIds.has(tab.id));
  const result = await closeMatchingTabs(targets, { liveTabs });
  result.skipped += confirmedIds.size - targets.length + confirmed.unknownOrder;
  if (confirmed.unknownOrder) result.unknownOrder = confirmed.unknownOrder;
  return result;
}

export function closeEntireDuplicateGroup(tabs: TabTarget[]) {
  const key = duplicateKey(tabs[0] ?? {});
  if (!key || tabs.some((tab) => duplicateKey(tab) !== key)) {
    return Promise.resolve({ closed: 0, skipped: tabs.length, failed: 0 });
  }
  return closeMatchingTabs(tabs);
}
