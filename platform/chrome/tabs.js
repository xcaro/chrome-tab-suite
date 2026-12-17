import { hasPendingNavigation, planTabClosures } from '../../core/tab-actions.js';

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

export async function appendTabs(tabs, targetWindowId, result, { matchUrl = false } = {}) {
  for (const tab of tabs) {
    // An earlier move may have yielded long enough for this tab to leave its source.
    const live = await chrome.tabs.get(tab.id).catch(() => null);
    if (!live || live.windowId !== tab.windowId || Boolean(live.incognito) !== Boolean(tab.incognito)
        || (matchUrl && (live.url !== tab.url || hasPendingNavigation(live)))) {
      result.skipped++;
      continue;
    }
    try {
      const moved = await TabsService.appendToWindow(tab.id, targetWindowId);
      if (moved?.windowId !== targetWindowId) {
        result.failed++;
        continue;
      }
      // Appending after the destination's unpinned tabs can unpin a moved tab.
      if (live.pinned && moved.pinned === false) await chrome.tabs.update(tab.id, { pinned: true });
      result.moved++;
    } catch {
      result.failed++;
    }
  }
}

export async function mergeWindowsInto({ sources, targetWindowId }) {
  const tabs = await TabsService.all();
  const target = tabs.find(tab => tab.windowId === targetWindowId);
  if (!target) throw new Error('The destination window has closed.');
  const expected = new Map();
  for (const source of sources) {
    if (source.id === targetWindowId) continue;
    for (const id of source.tabIds) expected.set(id, source.id);
  }
  const compatible = tabs.filter(tab => expected.get(tab.id) === tab.windowId &&
    Boolean(tab.incognito) === Boolean(target.incognito));
  const result = { moved: 0, skipped: expected.size - compatible.length, failed: 0 };
  await appendTabs(compatible.sort((a, b) => a.windowId - b.windowId || a.index - b.index), targetWindowId, result);
  return result;
}
