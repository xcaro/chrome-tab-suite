import { getDuplicateGroups, getDuplicateTabIdsToClose } from './duplicates.js';
import { isProcessableUrl, normalizeUrl } from './urls.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_TIERS = [
  { days: 90, tier: 'Very stale', priority: 1 },
  { days: 30, tier: 'Stale', priority: 2 },
  { days: 7, tier: 'Review', priority: 3 },
];

function isProtected(tab) {
  return tab.active || tab.pinned;
}

function hasTabId(tab) {
  return Number.isInteger(tab.id) && tab.id >= 0;
}

export function matchesRecommendation(candidate, confirmed) {
  return candidate.id === confirmed.id && candidate.url === confirmed.url
    && candidate.reasonCode === confirmed.reasonCode;
}

export function getRecommendations(tabs, { keepNewest = true, now = Date.now() } = {}) {
  const duplicateGroups = getDuplicateGroups(tabs.filter(hasTabId));
  const groupedIds = new Set();
  const duplicates = [];

  for (const group of duplicateGroups) {
    group.forEach(tab => groupedIds.add(tab.id));
    const toClose = group.some(isProtected)
      ? group.filter(tab => !isProtected(tab)).map(tab => tab.id)
      : getDuplicateTabIdsToClose([group], { keepNewest });
    const closeIds = new Set(toClose);
    for (const { id, url, title } of group) {
      if (!closeIds.has(id)) continue;
      duplicates.push({
        id, url, title,
        reasonCode: 'duplicate',
        tier: 'Duplicate',
        reason: `Duplicate URL · ${group.length} copies`,
        priority: 0,
        copyCount: group.length,
      });
    }
  }

  const stale = [];
  for (const tab of tabs) {
    const { id, url, title, lastAccessed } = tab;
    if (!hasTabId(tab) || isProtected(tab) || groupedIds.has(id)) continue;
    if (!isProcessableUrl(url) || !normalizeUrl(url)) continue;
    if (!Number.isFinite(lastAccessed) || lastAccessed <= 0 || lastAccessed > now) continue;

    const ageDays = Math.floor((now - lastAccessed) / DAY_MS);
    const ageTier = STALE_TIERS.find(({ days }) => ageDays >= days);
    if (!ageTier) continue;
    stale.push({
      id, url, title, lastAccessed, ageDays,
      reasonCode: 'stale',
      tier: ageTier.tier,
      reason: `Not accessed for ${ageDays} days`,
      priority: ageTier.priority,
    });
  }

  stale.sort((a, b) => a.priority - b.priority || a.lastAccessed - b.lastAccessed || a.id - b.id);
  return { recommendations: [...duplicates, ...stale], duplicateGroups };
}
