/** @import { TabTarget, Tab } from '../../core/types.js' */

// Unlike session restore entries, tabs returned by a live query have IDs.
/** @param {chrome.tabs.QueryInfo} options */
function query(options) {
  return /** @type {Promise<Tab[]>} */ (chrome.tabs.query(options));
}

export const TabsService = {
  all() {
    return query({});
  },

  /** @param {number} id */
  get(id) {
    return chrome.tabs.get(id);
  },

  /** @param {number} id */
  pin(id) {
    return chrome.tabs.update(id, { pinned: true });
  },

  /** @param {number} windowId */
  inWindow(windowId) {
    return query({ windowId });
  },

  /**
   * @param {number} id
   * @param {number} index
   */
  moveOneWithinWindow(id, index) {
    return chrome.tabs.move(id, { index });
  },

  /**
   * @param {number[]} ids
   * @param {number} index
   */
  moveWithinWindow(ids, index) {
    return chrome.tabs.move(ids, { index });
  },

  /** @param {TabTarget | number} tabOrId */
  async focus(tabOrId) {
    const tab = typeof tabOrId === 'number'
      ? await chrome.tabs.get(tabOrId)
      : tabOrId;
    if (tab.id === undefined) throw new Error('The tab is no longer available.');
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  },

  /** @param {number | number[]} ids */
  async close(ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    return chrome.tabs.remove(list);
  },

  /** @param {TabTarget} tab */
  createWindowWithTab(tab) {
    return chrome.windows.create({ tabId: tab.id, focused: false, incognito: Boolean(tab.incognito) });
  },

  /**
   * @param {number} tabId
   * @param {number} windowId
   */
  appendToWindow(tabId, windowId) {
    return chrome.tabs.move(tabId, { windowId, index: -1 });
  },
};
