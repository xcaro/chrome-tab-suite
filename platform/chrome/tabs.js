/** @import { Tab } from '@core/types' */
/** @import { Tabs, Unsubscribe } from '@platform/contracts' */

import { listen } from './events.js';

// Unlike session restore entries, tabs returned by a live query have IDs.
/** @param {chrome.tabs.QueryInfo} options */
function query(options) {
  return /** @type {Promise<Tab[]>} */ (chrome.tabs.query(options));
}

/** @param {chrome.tabs.Tab | chrome.tabs.Tab[]} result */
function movedTabs(result) {
  return Array.isArray(result) ? result : [result];
}

/**
 * @param {number} id
 * @param {chrome.tabs.MoveProperties} options
 * @returns {Promise<Tab>}
 */
async function moveOne(id, options) {
  const result = await chrome.tabs.move(id, options);
  const moved = movedTabs(result).find(tab => tab?.id === id);
  if (!moved) throw new Error('Chrome did not move the tab to the expected position.');
  return /** @type {Tab} */ (moved);
}

/** @type {Tabs} */
export const TabsService = {
  all: () => query({}),
  inWindow: windowId => query({ windowId }),

  async get(id) {
    const tab = await chrome.tabs.get(id);
    if (tab?.id !== id) throw new Error('The tab is no longer available.');
    return /** @type {Tab} */ (tab);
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
    return /** @type {Tab[]} */ (movedTabs(result).filter(tab => tab?.id !== undefined && requested.delete(tab.id)));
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
    /** @type {Unsubscribe[]} */
    const off = [];
    if (created) off.push(listen(tabs.onCreated, created));
    if (removed) off.push(listen(tabs.onRemoved, removed));
    if (replaced && tabs.onReplaced) off.push(listen(tabs.onReplaced, replaced));
    if (updated) off.push(listen(tabs.onUpdated, updated));
    if (moved) off.push(listen(tabs.onMoved, moved));
    if (attached) off.push(listen(tabs.onAttached, attached));
    if (detached) off.push(listen(tabs.onDetached, detached));
    if (activated) off.push(listen(tabs.onActivated, activated));
    return () => off.forEach(remove => remove());
  },
};
