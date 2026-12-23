import type { Tab } from '@core/types';
import type { Tabs, Unsubscribe } from '@platform/contracts';
import { listen } from './events.ts';

// Unlike session restore entries, tabs returned by a live query have IDs.
function isLive(tab: chrome.tabs.Tab): tab is chrome.tabs.Tab & { id: number } {
  return tab?.id !== undefined && tab.windowId !== undefined;
}
async function query(options: chrome.tabs.QueryInfo): Promise<Tab[]> {
  return (await chrome.tabs.query(options)).filter(isLive);
}

function movedTabs(result: chrome.tabs.Tab | chrome.tabs.Tab[]) {
  return Array.isArray(result) ? result : [result];
}

async function moveOne(id: number, options: chrome.tabs.MoveProperties): Promise<Tab> {
  const result = await chrome.tabs.move(id, options);
  const moved = movedTabs(result).find((tab) => tab?.id === id);
  if (!moved || !isLive(moved)) throw new Error('Chrome did not move the tab to the expected position.');
  return moved;
}

export const TabsService: Tabs = {
  all: () => query({}),
  inWindow: (windowId) => query({ windowId }),

  async get(id) {
    const tab = await chrome.tabs.get(id);
    if (!isLive(tab) || tab.id !== id) throw new Error('The tab is no longer available.');
    return tab;
  },

  async pin(id) {
    await chrome.tabs.update(id, { pinned: true });
  },

  moveOneWithinWindow: (id, index) => moveOne(id, { index }),
  appendToWindow: (id, windowId) => moveOne(id, { windowId, index: -1 }),

  async moveWithinWindow(ids, index) {
    const requested = new Set(ids);
    const result = await chrome.tabs.move(ids, { index });
    // Only count a requested ID once, even for a partial result.
    return movedTabs(result)
      .filter(isLive)
      .filter((tab) => requested.delete(tab.id));
  },

  async focus(tabOrId) {
    const tab = typeof tabOrId === 'number' ? await TabsService.get(tabOrId) : tabOrId;
    if (tab.id === undefined) throw new Error('The tab is no longer available.');
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  },

  async close(ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    if (list.length) await chrome.tabs.remove(list);
  },

  watch({ created, removed, replaced, updated, moved, attached, detached, activated }) {
    const tabs = chrome.tabs;
    const off: Unsubscribe[] = [];
    if (created) off.push(listen<typeof created>(tabs.onCreated, created));
    if (removed) off.push(listen(tabs.onRemoved, removed));
    if (replaced && tabs.onReplaced) off.push(listen(tabs.onReplaced, replaced));
    if (updated) off.push(listen<typeof updated>(tabs.onUpdated, updated));
    if (moved) off.push(listen(tabs.onMoved, moved));
    if (attached) off.push(listen(tabs.onAttached, attached));
    if (detached) off.push(listen(tabs.onDetached, detached));
    if (activated) off.push(listen(tabs.onActivated, activated));
    return () => off.forEach((remove) => remove());
  },
};
