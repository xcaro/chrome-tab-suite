import type { Tab, OpeningOrder } from './types.d.ts';
import { isHttpTab, parseDomainLevels } from './urls.ts';

export function isFixedTab(tab: Pick<Tab, 'pinned' | 'groupId' | 'splitViewId'>) {
  return Boolean(tab.pinned || tab.groupId >= 0 || (tab.splitViewId ?? -1) >= 0);
}

function domainKey(tab: Tab) {
  if (isHttpTab(tab)) {
    try {
      return parseDomainLevels(new URL(tab.url).hostname).root;
    } catch {
      /* Treat an invalid URL as its own entry. */
    }
  }
  return tab.id;
}

// Keep pinned tabs, groups and split views fixed while sorting each free segment.
export function planTabOrder(tabs: Tab[], openedOrder: OpeningOrder = {}) {
  const order: number[] = [];
  const domains = new Map<string | number, number[]>();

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
function stationaryTabs(ids: number[], positions: Map<number, number>) {
  const tails: number[] = [];
  const previous = new Map<number, number>();
  for (const id of ids) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const tail = tails[mid];
      if (tail !== undefined && (positions.get(tail) ?? -1) < (positions.get(id) ?? -1)) low = mid + 1;
      else high = mid;
    }
    const predecessor = tails[low - 1];
    if (predecessor !== undefined) previous.set(id, predecessor);
    tails[low] = id;
  }
  const keep = new Set<number>();
  for (let id = tails.at(-1); id !== undefined; id = previous.get(id)) keep.add(id);
  return keep;
}

// Plan single-tab moves in execution order. Each index reflects all prior moves.
export function planTabMoves(tabs: Tab[], target: number[]) {
  const order = tabs.map((tab) => tab.id);
  const positions = new Map(order.map((id, index) => [id, index]));
  if (
    target.length !== order.length ||
    new Set(target).size !== order.length ||
    target.some((id) => !positions.has(id))
  )
    throw new Error('Invalid tab order.');

  const moves = [];
  let start = 0;
  for (let end = 0; end <= tabs.length; end++) {
    const boundary = tabs[end];
    if (boundary && !isFixedTab(boundary)) continue;
    const segment = target.slice(start, end);
    if (
      target[end] !== order[end] ||
      segment.some((id) => (positions.get(id) ?? -1) < start || (positions.get(id) ?? -1) >= end)
    ) {
      throw new Error('Cannot move tabs across a pinned tab, group or split view.');
    }
    const keep = stationaryTabs(segment, positions);
    // Insert immediately before the next tab in the target, from right to left.
    // After removing the moving tab, the last slot is end - 1.
    let next: number | undefined;
    for (const id of segment.reverse()) {
      const successor = next;
      next = id;
      if (keep.has(id)) continue;
      const from = order.indexOf(id, start);
      order.splice(from, 1);
      const index = successor === undefined ? end - 1 : order.indexOf(successor, start);
      order.splice(index, 0, id);
      moves.push({ id, from, index });
    }
    start = end + 1;
  }
  return moves;
}
