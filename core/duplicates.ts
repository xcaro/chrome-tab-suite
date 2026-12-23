import { compileDomainFilter } from './domain-filter.ts';
import type { Tab, ReviewedTab, OpeningOrder } from './types.d.ts';
import { normalizeUrl, isProcessableUrl } from './urls.ts';

type KeepOptions = { keepNewest: boolean; openedOrder?: OpeningOrder };

// =============================================================
// core/duplicates.ts — pure duplicate-tab helpers
// =============================================================

type DuplicateContext = { [K in 'url' | 'incognito' | 'cookieStoreId' | 'loading']?: Tab[K] | undefined };

export function duplicateKey(tab: DuplicateContext) {
  const url = isProcessableUrl(tab.url) && normalizeUrl(tab.url);
  if (!url || tab.loading) return null;
  if (tab.cookieStoreId === undefined) return JSON.stringify([Boolean(tab.incognito), url]);
  if (typeof tab.cookieStoreId !== 'string' || !tab.cookieStoreId.trim()) return null;
  return JSON.stringify([Boolean(tab.incognito), tab.cookieStoreId, url]);
}

function groupTabsByNormalizedUrl(tabs: Tab[]) {
  const groups = new Map<string, Tab[]>();

  for (const tab of tabs) {
    const key = duplicateKey(tab);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(tab);
    else groups.set(key, [tab]);
  }

  return groups;
}

export type DuplicateGroup = [Tab, Tab, ...Tab[]];

export function getDuplicateGroups(tabs: Tab[]) {
  return [...groupTabsByNormalizedUrl(tabs).values()].filter(
    (group): group is DuplicateGroup => group.length > 1,
  );
}

// Duplicate keys already exclude unsupported and unparseable URLs.
export function filterDuplicateGroups(groups: DuplicateGroup[], filters: readonly string[]) {
  if (!filters.length) return groups;
  const matches = compileDomainFilter(filters);
  return groups.filter(([first]) => first.url !== undefined && matches(first.url));
}

export function countDuplicateGroups(tabs: Tab[]) {
  return getDuplicateGroups(tabs).length;
}

export function getDuplicateTabsForUrl(
  tabs: Tab[],
  tabId: number,
  url: string,
  incognito?: boolean,
  cookieStoreId?: string | null,
) {
  const source = tabs.find((tab) => tab.id === tabId);
  if (
    source &&
    ((cookieStoreId !== undefined && source.cookieStoreId !== cookieStoreId) ||
      (incognito !== undefined && Boolean(source.incognito) !== incognito))
  )
    return [];
  const key = duplicateKey({
    url,
    incognito: incognito ?? source?.incognito,
    cookieStoreId: cookieStoreId === undefined ? source?.cookieStoreId : cookieStoreId,
    loading: source?.loading,
  });
  return key ? tabs.filter((tab) => tab.id !== tabId && duplicateKey(tab) === key) : [];
}

function keeperByOpeningOrder(tabs: ReviewedTab[], openedOrder: OpeningOrder, keepNewest: boolean) {
  const seen = new Set<number>();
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

// Only choose a keeper when the session order is unambiguous.
export function planDuplicateClosures(
  groups: ReviewedTab[][],
  { keepNewest, openedOrder = {} }: KeepOptions,
) {
  const ids = [];
  let unknownOrder = 0;
  for (const tabs of groups) {
    const [first, second] = tabs;
    if (!first || !second) continue;
    // A stale or malformed reviewed group must never supply a keeper from another store.
    if (tabs.some((tab) => tab.cookieStoreId !== undefined)) {
      const key = duplicateKey(first);
      if (!key || tabs.some((tab) => duplicateKey(tab) !== key)) continue;
    }
    const closable = tabs.filter((tab) => !tab.active && !tab.pinned);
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

export function getDuplicateTabIdsToClose(groups: ReviewedTab[][], options: KeepOptions) {
  return planDuplicateClosures(groups, options).ids;
}
