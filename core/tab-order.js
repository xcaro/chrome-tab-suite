/** @import { Tab, OpeningOrder } from './types.js' */

import { isHttpTab, parseDomainLevels } from './urls.js';

/** @param {Pick<Tab, 'pinned' | 'groupId' | 'splitViewId'>} tab */
export function isFixedTab(tab) {
  return Boolean(tab.pinned || tab.groupId >= 0 || (tab.splitViewId ?? -1) >= 0);
}

/** @param {Tab} tab */
function domainKey(tab) {
  if (isHttpTab(tab)) {
    try {
      return parseDomainLevels(new URL(tab.url).hostname).root;
    } catch { /* Treat an invalid URL as its own entry. */ }
  }
  return tab.id;
}

/**
 * Keep pinned tabs, groups and split views fixed while sorting each free segment.
 * @param {Tab[]} tabs
 * @param {OpeningOrder} [openedOrder]
 */
export function planTabOrder(tabs, openedOrder = {}) {
  /** @type {number[]} */
  const order = [];
  /** @type {Map<string | number, number[]>} */
  const domains = new Map();

  function appendDomains() {
    for (const ids of domains.values()) {
      // Stable sorting keeps tabs with no recorded opening order in their original order.
      ids.sort((a, b) => (openedOrder[a] ?? 0) - (openedOrder[b] ?? 0));
      for (const id of ids) order.push(id);
    }
    domains.clear();
  }

  for (const tab of tabs) {
    if (isFixedTab(tab)) {
      appendDomains();
      order.push(tab.id);
      continue;
    }
    const key = domainKey(tab);
    const ids = domains.get(key);
    if (ids) ids.push(tab.id);
    else domains.set(key, [tab.id]);
  }
  appendDomains();
  return order;
}

// In target order, the longest increasing subsequence of original positions
// is the largest set of tabs whose relative order already matches.
/**
 * @param {number[]} ids
 * @param {Map<number, number>} positions
 */
function stationaryTabs(ids, positions) {
  /** @type {number[]} */
  const tails = [];
  /** @type {Map<number, number>} */
  const previous = new Map();
  for (const id of ids) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((positions.get(tails[mid]) ?? -1) < (positions.get(id) ?? -1)) low = mid + 1;
      else high = mid;
    }
    if (low) previous.set(id, tails[low - 1]);
    tails[low] = id;
  }
  /** @type {Set<number>} */
  const keep = new Set();
  for (let id = tails.at(-1); id !== undefined; id = previous.get(id)) keep.add(id);
  return keep;
}

/**
 * Plan single-tab moves in execution order. Each index reflects all prior moves.
 * @throws {Error} If the target changes the set of tabs or crosses a fixed boundary.
 * @param {Tab[]} tabs
 * @param {number[]} target
 */
export function planTabMoves(tabs, target) {
  const order = tabs.map(tab => tab.id);
  const positions = new Map(order.map((id, index) => [id, index]));
  if (target.length !== order.length || new Set(target).size !== order.length ||
      target.some(id => !positions.has(id))) throw new Error('Invalid tab order.');

  const moves = [];
  let start = 0;
  for (let end = 0; end <= tabs.length; end++) {
    if (end < tabs.length && !isFixedTab(tabs[end])) continue;
    const segment = target.slice(start, end);
    if (target[end] !== order[end] ||
        segment.some(id => (positions.get(id) ?? -1) < start || (positions.get(id) ?? -1) >= end)) {
      throw new Error('Cannot move tabs across a pinned tab, group or split view.');
    }
    const keep = stationaryTabs(segment, positions);
    // Insert immediately before the next tab in the target, from right to left.
    // After removing the moving tab, the last slot is end - 1.
    for (let i = end - 1; i >= start; i--) {
      const id = target[i];
      if (keep.has(id)) continue;
      const from = order.indexOf(id, start);
      order.splice(from, 1);
      const index = i === end - 1 ? end - 1 : order.indexOf(target[i + 1], start);
      order.splice(index, 0, id);
      moves.push({ id, from, index });
    }
    start = end + 1;
  }
  return moves;
}
