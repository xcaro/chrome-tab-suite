/** @import { Tab, ReviewedTab, OpeningOrder } from './types.js' */
/** @typedef {{ keepNewest: boolean, openedOrder?: OpeningOrder }} KeepOptions */

// =============================================================
// core/duplicates.js — pure duplicate-tab helpers
// =============================================================

import { normalizeUrl, isProcessableUrl } from './urls.js';

/** @param {{ url?: string, incognito?: boolean, cookieStoreId?: string | null, loading?: boolean }} tab */
export function duplicateKey(tab) {
  const url = isProcessableUrl(tab.url) && normalizeUrl(tab.url);
  if (!url || tab.loading) return null;
  if (tab.cookieStoreId === undefined) return JSON.stringify([Boolean(tab.incognito), url]);
  if (typeof tab.cookieStoreId !== 'string' || !tab.cookieStoreId.trim()) return null;
  return JSON.stringify([Boolean(tab.incognito), tab.cookieStoreId, url]);
}

/** @param {Tab[]} tabs */
function groupTabsByNormalizedUrl(tabs) {
  /** @type {Map<string, Tab[]>} */
  const groups = new Map();

  for (const tab of tabs) {
    const key = duplicateKey(tab);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(tab);
    else groups.set(key, [tab]);
  }

  return groups;
}

/** @param {Tab[]} tabs */
export function getDuplicateGroups(tabs) {
  return [...groupTabsByNormalizedUrl(tabs).values()].filter(group => group.length > 1);
}

/** @param {Tab[]} tabs */
export function countDuplicateGroups(tabs) {
  return getDuplicateGroups(tabs).length;
}

/**
 * @param {Tab[]} tabs
 * @param {number} tabId
 * @param {string} url
 * @param {boolean} [incognito]
 * @param {string | null} [cookieStoreId]
 */
export function getDuplicateTabsForUrl(tabs, tabId, url, incognito, cookieStoreId) {
  const source = tabs.find(tab => tab.id === tabId);
  if (source && ((cookieStoreId !== undefined && source.cookieStoreId !== cookieStoreId)
      || (incognito !== undefined && Boolean(source.incognito) !== incognito))) return [];
  const key = duplicateKey({
    url, incognito: incognito ?? source?.incognito,
    cookieStoreId: cookieStoreId === undefined ? source?.cookieStoreId : cookieStoreId,
    loading: source?.loading,
  });
  return key ? tabs.filter(tab => tab.id !== tabId && duplicateKey(tab) === key) : [];
}

/**
 * @param {ReviewedTab[]} tabs
 * @param {OpeningOrder} openedOrder
 * @param {boolean} keepNewest
 */
function keeperByOpeningOrder(tabs, openedOrder, keepNewest) {
  /** @type {Set<number>} */
  const seen = new Set();
  let keeper;
  let keeperRank;
  for (const tab of tabs) {
    const rank = openedOrder[tab.id];
    // Pre-existing tabs may have no recorded opening order. Never guess from strip position.
    if (rank === undefined || !Number.isSafeInteger(rank) || rank < 1 || seen.has(rank)) return null;
    seen.add(rank);
    if (keeperRank === undefined || (keepNewest ? rank > keeperRank : rank < keeperRank)) {
      keeper = tab;
      keeperRank = rank;
    }
  }
  return keeper;
}

/**
 * Only choose a keeper when the session order is unambiguous.
 * @param {ReviewedTab[][]} groups
 * @param {KeepOptions} options
 */
export function planDuplicateClosures(groups, { keepNewest, openedOrder = {} }) {
  const ids = [];
  let unknownOrder = 0;
  for (const tabs of groups) {
    if (tabs.length < 2) continue;
    // A stale or malformed reviewed group must never supply a keeper from another store.
    if (tabs.some(tab => tab.cookieStoreId !== undefined)) {
      const key = duplicateKey(tabs[0]);
      if (!key || tabs.some(tab => duplicateKey(tab) !== key)) continue;
    }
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

/**
 * @param {ReviewedTab[][]} groups
 * @param {KeepOptions} options
 */
export function getDuplicateTabIdsToClose(groups, options) {
  return planDuplicateClosures(groups, options).ids;
}
