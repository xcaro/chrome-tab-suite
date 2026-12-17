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

function keeperByOpeningOrder(tabs, openedOrder, keepNewest) {
  const seen = new Set();
  let keeper;
  for (const tab of tabs) {
    const rank = openedOrder[tab.id];
    // Pre-existing tabs may have no recorded opening order. Never guess from strip position.
    if (!Number.isSafeInteger(rank) || rank < 1 || seen.has(rank)) return null;
    seen.add(rank);
    if (!keeper || (keepNewest ? rank > openedOrder[keeper.id] : rank < openedOrder[keeper.id])) {
      keeper = tab;
    }
  }
  return keeper;
}

export function planDuplicateClosures(groups, { keepNewest, openedOrder = {} }) {
  const ids = [];
  let unknownOrder = 0;
  for (const tabs of groups) {
    if (tabs.length < 2) continue;
    const closable = tabs.filter(tab => !tab.active && !tab.pinned);
    if (closable.length !== tabs.length) {
      for (const tab of closable) ids.push(tab.id);
      continue;
    }
    const keeper = keeperByOpeningOrder(tabs, openedOrder, keepNewest);
    if (!keeper) {
      unknownOrder += tabs.length - 1;
      continue;
    }
    for (const tab of tabs) {
      if (tab !== keeper) ids.push(tab.id);
    }
  }
  return { ids, unknownOrder };
}

export function getDuplicateTabIdsToClose(groups, options) {
  return planDuplicateClosures(groups, options).ids;
}
