import type { Tab, WebTab, FilterState, ConfirmedPage } from '@core/types';
import { createBookmarkCache } from './bookmark-cache.ts';
import { StorageService, TabsService } from '@platform';
import {
  compileRecommendationExclusions,
  getRecommendations,
  matchesRecommendation,
} from '@core/recommendations';
import { getSearchTabChildren } from '@core/search-tabs';
import { isHttpTab } from '@core/urls';
import { hasPendingNavigation } from '@core/tab-actions';
import { closeMatchingTabs } from './tab-actions.ts';
import { buildWindowContext } from '@core/windows';
import { saveSelectedVaultTabs } from './save-vault.ts';

export type Recommendation = Awaited<ReturnType<typeof scanRecommendations>>['items'][number];

// Apply exclusions before looking up bookmarks or displaying search children.
export async function scanRecommendations(
  filterState: FilterState,
  snapshotTabs?: Tab[],
  bookmarks = createBookmarkCache(),
) {
  const [tabs, exclusions] = await Promise.all([
    snapshotTabs ?? TabsService.all(),
    StorageService.getRecommendationExclusions(),
  ]);
  const now = Date.now();
  const recommendations = getRecommendations(tabs, { now });
  const filtered = filterState.hasFilters() ? filterState.filterTabs(recommendations) : recommendations;
  const isExcluded = compileRecommendationExclusions(exclusions);
  const visible = filtered.filter((item) => !isExcluded(item.url));
  const hiddenCount = filtered.length - visible.length;
  if (!visible.length) return { items: [], hiddenCount };

  const { windowNames } = buildWindowContext(tabs);
  const tabsById = new Map(tabs.map((tab) => [tab.id, tab]));
  const children = getSearchTabChildren(tabs, visible, now, (url) => !isExcluded(url));
  const items = await Promise.all(
    visible.map(async (item) => {
      const tab = tabsById.get(item.id);
      if (!tab) throw new Error('Missing tab in recommendation snapshot.');
      const { windowId, index } = tab;
      return {
        ...item,
        children: children.get(item.id) ?? [],
        bookmarked: await bookmarks.has(tab),
        windowLabel: windowNames.get(windowId),
        tabPosition: Number.isInteger(index) && index >= 0 ? index + 1 : null,
      };
    }),
  );
  return { items, hiddenCount };
}

async function revalidate(confirmed: ConfirmedPage[]) {
  const [tabs, exclusions] = await Promise.all([
    TabsService.all(),
    StorageService.getRecommendationExclusions(),
  ]);
  const isExcluded = compileRecommendationExclusions(exclusions);
  const recommendations = getRecommendations(tabs);
  const selection = new Map(confirmed.map((item) => [item.id, item]));
  const candidates = new Map(recommendations.map((item) => [item.id, item]));
  const eligible = new Map<number, WebTab>();

  for (const tab of tabs) {
    const item = selection.get(tab.id);
    const candidate = candidates.get(tab.id);
    if (!item || !candidate || !matchesRecommendation(candidate, item)) continue;
    if (!isHttpTab(tab) || hasPendingNavigation(tab) || isExcluded(candidate.url)) continue;
    // The candidate came from this live tab and passed the URL checks.
    eligible.set(tab.id, tab);
  }

  return eligible;
}

async function closeEligible(eligible: Map<number, WebTab>, confirmedCount: number) {
  const targets = [...eligible.values()];
  const result = await closeMatchingTabs(targets, { liveTabs: targets });
  return { ...result, skipped: result.skipped + confirmedCount - targets.length };
}

export async function closeRecommendedTabs(confirmed: ConfirmedPage[]) {
  const eligible = await revalidate(confirmed);
  return closeEligible(eligible, confirmed.length);
}

// Revalidate the successfully bookmarked pages a second time before closing them.
export async function saveAndCloseRecommendedTabs(confirmed: ConfirmedPage[]) {
  const eligible = await revalidate(confirmed);
  const outcomes = await saveSelectedVaultTabs([...eligible.values()].filter((tab) => !tab.incognito));
  const savedSelection = confirmed.filter((item) => outcomes.get(item.id) === 'saved');
  const saveSkipped = [...outcomes.values()].filter((status) => status === 'duplicate').length;
  const saveFailed = outcomes.size - savedSelection.length - saveSkipped;
  let closable = new Map<number, WebTab>();
  let revalidationFailed = false;

  if (savedSelection.length) {
    try {
      closable = await revalidate(savedSelection);
    } catch {
      revalidationFailed = true;
    }
  }

  return {
    ...(await closeEligible(closable, confirmed.length - saveSkipped - saveFailed)),
    saved: savedSelection.length,
    saveSkipped,
    saveFailed,
    revalidationFailed,
  };
}
