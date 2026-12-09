// =============================================================
// core/duplicates.js — pure duplicate-tab helpers
// =============================================================

import { normalizeUrl, isProcessableUrl } from './urls.js';

export function duplicateKey(tab) {
  const url = isProcessableUrl(tab.url) && normalizeUrl(tab.url);
  return url ? JSON.stringify([Boolean(tab.incognito), url]) : null;
}

function groupTabsByNormalizedUrl(tabs) {
  const groups = new Map();

  for (const tab of tabs) {
    const key = duplicateKey(tab);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tab);
  }

  return groups;
}

export function getDuplicateGroups(tabs) {
  return [...groupTabsByNormalizedUrl(tabs).values()].filter(group => group.length > 1);
}

export function countDuplicateGroups(tabs) {
  return getDuplicateGroups(tabs).length;
}

export function getDuplicateTabsForUrl(tabs, tabId, url, incognito = false) {
  const key = duplicateKey({ url, incognito });
  return key ? tabs.filter(tab => tab.id !== tabId && duplicateKey(tab) === key) : [];
}

export function getDuplicateTabIdsToClose(groups, { keepNewest }) {
  return groups.flatMap(tabs => {
    if (tabs.some(tab => tab.active || tab.pinned)) {
      return tabs.filter(tab => !tab.active && !tab.pinned).map(tab => tab.id);
    }
    const keeper = tabs.at(keepNewest ? -1 : 0);
    return tabs.filter(tab => tab !== keeper).map(tab => tab.id);
  });
}
