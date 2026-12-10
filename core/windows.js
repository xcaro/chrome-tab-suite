// =============================================================
// core/windows.js — window labeling and grouping helpers
// =============================================================

import { isHttpTab } from './urls.js';

export function groupTabsByWindow(tabs) {
  const buckets = new Map();
  for (const tab of tabs) {
    if (!buckets.has(tab.windowId)) buckets.set(tab.windowId, []);
    buckets.get(tab.windowId).push(tab);
  }
  return buckets;
}

export const WINDOW_HUES = [212, 28, 158, 280, 48, 340, 185, 95, 320, 8];

export function windowHueForId(windowNames, windowId) {
  let idx = 0;
  for (const id of windowNames.keys()) {
    if (id === windowId) break;
    idx++;
  }
  return WINDOW_HUES[idx % WINDOW_HUES.length];
}

export function buildWindowContext(tabs) {
  const windowTabCounts = new Map();
  for (const tab of tabs) {
    if (isHttpTab(tab)) windowTabCounts.set(tab.windowId, (windowTabCounts.get(tab.windowId) ?? 0) + 1);
  }
  const allWindowIds = [...windowTabCounts.keys()].sort((a, b) => a - b);
  return {
    windowNames: new Map(allWindowIds.map((id, i) => [id, `WINDOW ${i + 1}`])),
    windowTabCounts,
  };
}
