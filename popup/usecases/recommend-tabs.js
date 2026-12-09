import { BookmarkService } from '../../platform/chrome/bookmarks.js';
import { getRecommendations, matchesRecommendation } from '../../core/recommendations.js';
import { getSearchTabChildren } from '../../core/search-tabs.js';
import { hasPendingNavigation } from '../../core/tab-actions.js';
import { closeMatchingTabs, TabsService } from '../../platform/chrome/tabs.js';
import { buildWindowContext } from '../../core/windows.js';
import { saveSelectedVaultTabs } from './save-vault.js';

export async function scanRecommendations(filterState, snapshotTabs) {
  const tabs = snapshotTabs ?? await TabsService.all();
  const now = Date.now();
  const recommendations = getRecommendations(tabs, { now });
  const visible = filterState.hasFilters() ? filterState.filterTabs(recommendations) : recommendations;
  if (!visible.length) return visible;

  const { windowNames } = buildWindowContext(tabs);
  const tabsById = new Map(tabs.map(tab => [tab.id, tab]));
  const children = getSearchTabChildren(tabs, visible, now);
  const urls = new Set(visible.filter(item => !tabsById.get(item.id).incognito).map(item => item.url));
  const bookmarked = new Set();
  await Promise.all([...urls].map(async url => {
    try {
      if (await BookmarkService.hasUrl(url)) bookmarked.add(url);
    } catch {
      // A bookmark lookup is optional context for an inactivity recommendation.
    }
  }));
  return visible.map(item => {
    const { windowId, index, incognito } = tabsById.get(item.id);
    return {
      ...item,
      children: children.get(item.id) ?? [],
      bookmarked: !incognito && bookmarked.has(item.url),
      windowLabel: windowNames.get(windowId),
      tabPosition: Number.isInteger(index) && index >= 0 ? index + 1 : null,
    };
  });
}

async function revalidate(confirmed) {
  const tabs = await TabsService.all();
  const recommendations = getRecommendations(tabs);
  const selection = new Map(confirmed.map(item => [item.id, item]));
  const candidates = new Map(recommendations.map(item => [item.id, item]));
  const eligible = new Map();

  for (const tab of tabs) {
    const item = selection.get(tab.id);
    const candidate = candidates.get(tab.id);
    if (!item || !candidate || !matchesRecommendation(candidate, item)) continue;
    if (hasPendingNavigation(tab)) continue;
    eligible.set(tab.id, tab);
  }

  return eligible;
}

async function closeEligible(eligible, confirmedCount) {
  const targets = [...eligible.values()];
  const result = await closeMatchingTabs(targets, { liveTabs: targets });
  return { ...result, skipped: result.skipped + confirmedCount - targets.length };
}

export async function closeRecommendedTabs(confirmed) {
  const eligible = await revalidate(confirmed);
  return closeEligible(eligible, confirmed.length);
}

export async function saveAndCloseRecommendedTabs(confirmed) {
  const eligible = await revalidate(confirmed);
  const outcomes = await saveSelectedVaultTabs([...eligible.values()].filter(tab => !tab.incognito));
  const savedSelection = confirmed.filter(item => outcomes.get(item.id) === 'saved');
  const saveSkipped = [...outcomes.values()].filter(status => status === 'duplicate').length;
  const saveFailed = outcomes.size - savedSelection.length - saveSkipped;
  let closable = new Map();
  let revalidationFailed = false;

  if (savedSelection.length) {
    try {
      closable = await revalidate(savedSelection);
    } catch {
      revalidationFailed = true;
    }
  }

  return {
    ...await closeEligible(closable, confirmed.length - saveSkipped - saveFailed),
    saved: savedSelection.length,
    saveSkipped,
    saveFailed,
    revalidationFailed,
  };
}
