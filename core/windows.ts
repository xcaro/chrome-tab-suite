// =============================================================
// core/windows.ts — window labeling and grouping helpers
// =============================================================

import type { Tab, WindowInfo, WindowChoice, WindowNames } from './types.d.ts';
import { isHttpTab } from './urls.ts';

export function groupTabsByWindow(tabs: Tab[]) {
  const buckets = new Map<number, Tab[]>();
  for (const tab of tabs) {
    const bucket = buckets.get(tab.windowId);
    if (bucket) bucket.push(tab);
    else buckets.set(tab.windowId, [tab]);
  }
  return buckets;
}

export const WINDOW_HUES = [212, 28, 158, 280, 48, 340, 185, 95, 320, 8] as const;

export function windowHueForId(windowNames: WindowNames, windowId: number) {
  let idx = 0;
  for (const id of windowNames.keys()) {
    if (id === windowId) break;
    idx++;
  }
  return WINDOW_HUES[idx % WINDOW_HUES.length] ?? WINDOW_HUES[0];
}

export function buildWindowContext(tabs: Tab[]) {
  const windowTabCounts = new Map<number, number>();
  const webWindows = new Set<number>();
  for (const tab of tabs) {
    windowTabCounts.set(tab.windowId, (windowTabCounts.get(tab.windowId) ?? 0) + 1);
    if (isHttpTab(tab)) webWindows.add(tab.windowId);
  }
  // Keep existing labels and colors by numbering web windows before New Tab-only windows.
  const allWindowIds = [...windowTabCounts.keys()].sort(
    (a, b) => Number(webWindows.has(b)) - Number(webWindows.has(a)) || a - b,
  );
  return {
    windowNames: new Map(allWindowIds.map((id, i) => [id, `WINDOW ${i + 1}`])),
    windowTabCounts,
  };
}

export function buildWindowChoices(
  tabs: Tab[],
  windows: WindowInfo[],
  windowNames: WindowNames = buildWindowContext(tabs).windowNames,
): WindowChoice[] {
  const buckets = groupTabsByWindow(tabs);
  return windows
    .filter((win) => win.type === 'normal' && buckets.has(win.id))
    .sort((a, b) => a.id - b.id)
    .map((win) => {
      const members = buckets.get(win.id) ?? [];
      return {
        id: win.id,
        incognito: Boolean(win.incognito),
        label: windowNames.get(win.id) ?? 'W?',
        hue: windowHueForId(windowNames, win.id),
        title: members.find((tab) => tab.active)?.title ?? '',
        tabIds: members.map((tab) => tab.id),
        hasGroups: members.some((tab) => tab.groupId >= 0),
      };
    });
}

export function buildMergeWindows(tabs: Tab[], windows: WindowInfo[], windowNames?: WindowNames) {
  const choices = buildWindowChoices(tabs, windows, windowNames);
  return choices.filter((win) =>
    choices.some((other) => other.id !== win.id && other.incognito === win.incognito),
  );
}
