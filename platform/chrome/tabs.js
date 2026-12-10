import { planTabClosures } from '../../core/tab-actions.js';

export const TabsService = {
  all() {
    return chrome.tabs.query({});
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

export async function closeMatchingTabs(targets, { liveTabs, protect } = {}) {
  if (!targets.length) return { closed: 0, skipped: 0, failed: 0 };

  const { ids, skipped } = planTabClosures(targets, liveTabs ?? await TabsService.all(), protect);
  const outcomes = await Promise.allSettled(ids.map(id => TabsService.close(id)));
  const closed = outcomes.filter(outcome => outcome.status === 'fulfilled').length;
  return { closed, skipped, failed: ids.length - closed };
}
