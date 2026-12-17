import { isFixedTab, planTabOrder } from '../../core/tab-order.js';
import { getTabOpeningOrder } from '../../platform/chrome/tab-opening-order.js';
import { TabsService } from '../../platform/chrome/tabs.js';

function orderedTabs(windowId) {
  return TabsService.inWindow(windowId).then(tabs => tabs.sort((a, b) => a.index - b.index));
}

function stripState(tabs) {
  return JSON.stringify(tabs.map(tab => [tab.id, Boolean(tab.pinned), tab.groupId, tab.splitViewId]));
}

async function applyOrder(windowId, tabs, order) {
  const expected = tabs.slice();
  let moved = 0;
  let error;
  for (const [index, id] of order.entries()) {
    if (expected[index].id === id) continue;

    const from = expected.findIndex(tab => tab.id === id);
    if (from < index || expected.slice(index, from + 1).some(isFixedTab) ||
        stripState(await orderedTabs(windowId)) !== stripState(expected)) {
      error = 'The tab strip changed while arranging tabs.';
      break;
    }

    try {
      const tab = await TabsService.moveWithinWindow(id, index);
      if (tab?.id !== id || tab.windowId !== windowId || isFixedTab(tab)) {
        throw new Error('Chrome did not move the tab to the expected position.');
      }
    } catch (cause) {
      error = cause.message;
      break;
    }

    const [tab] = expected.splice(from, 1);
    expected.splice(index, 0, tab);
    moved++;
  }

  const current = stripState(expected);
  if (stripState(await orderedTabs(windowId)) !== current) {
    return { moved, error: 'The tab strip changed while arranging tabs.' };
  }
  return { moved, error, current };
}

export function registerTabSort() {
  const busyWindows = new Set();

  async function arrange(windowId, undo) {
    const win = await chrome.windows.get(windowId);
    if (win.type !== 'normal') throw new Error('Open Tab Suite in a Chrome browser window.');
    const tabs = await orderedTabs(windowId);
    if (undo && (undo.current !== stripState(tabs) || undo.order.length !== tabs.length)) {
      return { error: 'The tab strip changed since sorting. Undo is unavailable.' };
    }

    const original = undo?.order ?? tabs.map(tab => tab.id);
    const target = undo ? original : planTabOrder(tabs, await getTabOpeningOrder());
    const { moved, error, current } = await applyOrder(windowId, tabs, target);
    const canUndo = current && (undo ? error : moved > 0);
    return { moved, error, undo: canUndo ? { current, order: original } : null };
  }

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type !== 'sort-tabs') return;
    const { windowId, undo } = message;
    if (busyWindows.has(windowId)) {
      reply({ error: 'Tabs are already being arranged in this window.' });
      return;
    }
    busyWindows.add(windowId);
    arrange(windowId, undo)
      .finally(() => { busyWindows.delete(windowId); })
      .then(result => reply({ result }), error => reply({ error: error.message }));
    return true;
  });
}
