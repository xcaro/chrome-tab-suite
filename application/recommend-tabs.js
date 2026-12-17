import { createBookmarkCache } from './bookmark-cache.js';
import { StorageService } from '../platform/chrome/storage.js';
import { getRecommendations, matchesRecommendation } from '../core/recommendations.js';
import { getSearchTabChildren } from '../core/search-tabs.js';
import { hasPendingNavigation } from '../core/tab-actions.js';
import { TabsService } from '../platform/chrome/tabs.js';
import { closeMatchingTabs } from './tab-actions.js';
import { buildWindowContext } from '../core/windows.js';
import { saveSelectedVaultTabs } from './save-vault.js';

function matchesExcludedHost(host, domains) {
  const hostname = host.replace(/\.$/, '');
  return domains.some(domain => hostname === domain || hostname.endsWith('.' + domain));
}

function excludedRecommendation(item, domains) {
  return domains.length > 0 && matchesExcludedHost(new URL(item.url).hostname, domains);
}

export async function scanRecommendations(filterState, snapshotTabs, bookmarks = createBookmarkCache()) {
  const [tabs, domains] = await Promise.all([
    snapshotTabs ?? TabsService.all(), StorageService.getRecommendationExclusions(),
  ]);
  const now = Date.now();
  const recommendations = getRecommendations(tabs, { now });
  const filtered = filterState.hasFilters() ? filterState.filterTabs(recommendations) : recommendations;
  const visible = filtered.filter(item => !excludedRecommendation(item, domains));
  const hiddenCount = filtered.length - visible.length;
  if (!visible.length) return { items: [], hiddenCount };

  const { windowNames } = buildWindowContext(tabs);
  const tabsById = new Map(tabs.map(tab => [tab.id, tab]));
  const children = getSearchTabChildren(tabs, visible, now, host => !matchesExcludedHost(host, domains));
  const items = await Promise.all(visible.map(async item => {
    const tab = tabsById.get(item.id);
    const { windowId, index } = tab;
    return {
      ...item,
      children: children.get(item.id) ?? [],
      bookmarked: await bookmarks.has(tab),
      windowLabel: windowNames.get(windowId),
      tabPosition: Number.isInteger(index) && index >= 0 ? index + 1 : null,
    };
  }));
  return { items, hiddenCount };
}

async function revalidate(confirmed) {
  const [tabs, domains] = await Promise.all([TabsService.all(), StorageService.getRecommendationExclusions()]);
  const recommendations = getRecommendations(tabs);
  const selection = new Map(confirmed.map(item => [item.id, item]));
  const candidates = new Map(recommendations.map(item => [item.id, item]));
  const eligible = new Map();

  for (const tab of tabs) {
    const item = selection.get(tab.id);
    const candidate = candidates.get(tab.id);
    if (!item || !candidate || !matchesRecommendation(candidate, item)) continue;
    if (hasPendingNavigation(tab) || excludedRecommendation(candidate, domains)) continue;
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
