import { isFixedTab, planTabOrder } from '../../core/tab-order.js';
import { TabsService } from '../../platform/chrome/tabs.js';

const OPENED_ORDER_KEY = 'tabSortOpenedOrder';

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
  const { session } = chrome.storage;
  let tracking = Promise.resolve();
  const busyWindows = new Set();

  async function readOrder() {
    const values = await session.get(OPENED_ORDER_KEY);
    return values[OPENED_ORDER_KEY] ?? { last: 0, tabs: {} };
  }

  function track(change) {
    tracking = tracking.then(async () => {
      const order = await readOrder();
      if (change(order)) await session.set({ [OPENED_ORDER_KEY]: order });
    }).catch(error => console.warn('Could not record tab opening order', error));
  }

  chrome.tabs.onCreated.addListener(tab => {
    if (tab.id === undefined) return;
    track(order => {
      order.tabs[tab.id] = ++order.last;
      return true;
    });
  });
  chrome.tabs.onRemoved.addListener(id => track(order => {
    if (!(id in order.tabs)) return false;
    delete order.tabs[id];
    return true;
  }));
  chrome.tabs.onReplaced.addListener((addedId, removedId) => track(order => {
    const previous = order.tabs[removedId];
    delete order.tabs[removedId];
    if (previous === undefined) delete order.tabs[addedId];
    else order.tabs[addedId] = previous;
    return true;
  }));

  async function arrange(windowId, undo) {
    const win = await chrome.windows.get(windowId);
    if (win.type !== 'normal') throw new Error('Open Tab Suite in a Chrome browser window.');
    const tabs = await orderedTabs(windowId);
    await tracking;
    if (undo && (undo.current !== stripState(tabs) || undo.order.length !== tabs.length)) {
      return { error: 'The tab strip changed since sorting. Undo is unavailable.' };
    }

    const original = undo?.order ?? tabs.map(tab => tab.id);
    const target = undo ? original : planTabOrder(tabs, (await readOrder()).tabs);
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
