import { getRecommendations, matchesRecommendation } from '../../core/recommendations.js';
import { StorageService } from '../../core/storage.js';
import { closeMatchingTabs, hasPendingNavigation } from '../../core/tab-actions.js';
import { TabsService } from '../../core/tabs.js';
import { buildWindowContext } from '../../core/windows.js';
import { saveSelectedVaultTabs } from './save-vault.js';

async function scanAll(snapshotTabs) {
  const [keepNewest, tabs] = await Promise.all([
    StorageService.isEnabled('keepNewest', true),
    snapshotTabs ?? TabsService.all(),
  ]);
  return { tabs, keepNewest, ...getRecommendations(tabs, { keepNewest }) };
}

export async function scanRecommendations(filterState, snapshotTabs) {
  const { tabs, recommendations } = await scanAll(snapshotTabs);
  const visible = filterState.hasFilters() ? filterState.filterTabs(recommendations) : recommendations;
  if (!visible.length) return visible;

  const { windowNames } = buildWindowContext(tabs);
  const tabsById = new Map(tabs.map(tab => [tab.id, tab]));
  return visible.map(item => {
    const { windowId, index } = tabsById.get(item.id);
    return {
      ...item,
      windowLabel: windowNames.get(windowId),
      tabPosition: Number.isInteger(index) && index >= 0 ? index + 1 : null,
    };
  });
}

async function revalidate(confirmed) {
  const { tabs, keepNewest, recommendations, duplicateGroups } = await scanAll();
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

  for (const group of duplicateGroups) {
    if (group.every(tab => eligible.has(tab.id))) {
      eligible.delete(group.at(keepNewest ? -1 : 0).id);
    }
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
