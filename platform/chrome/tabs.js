export const TabsService = {
  all() {
    return chrome.tabs.query({});
  },

  get(id) {
    return chrome.tabs.get(id);
  },

  pin(id) {
    return chrome.tabs.update(id, { pinned: true });
  },

  inWindow(windowId) {
    return chrome.tabs.query({ windowId });
  },

  moveWithinWindow(ids, index) {
    return chrome.tabs.move(ids, { index });
  },

  async focus(tabOrId) {
    const tab = typeof tabOrId === 'number'
      ? await chrome.tabs.get(tabOrId)
      : tabOrId;
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  },

  async close(ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    return chrome.tabs.remove(list);
  },

  createWindowWithTab(tab) {
    return chrome.windows.create({ tabId: tab.id, focused: false, incognito: Boolean(tab.incognito) });
  },

  appendToWindow(tabId, windowId) {
    return chrome.tabs.move(tabId, { windowId, index: -1 });
  },
};
