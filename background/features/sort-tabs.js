/** @import { Tab } from '../../core/types.js' */
/** @import { SortUndo } from '../../platform/chrome/command-types.js' */

import { registerCommands } from '../../platform/chrome/commands.js';
import { withWindows } from '../operations.js';
import { isFixedTab, planTabMoves, planTabOrder } from '../../core/tab-order.js';
import { getTabOpeningOrder } from '../../platform/chrome/tab-opening-order.js';
import { TabsService } from '../../platform/chrome/tabs.js';

/** @param {number} windowId */
function orderedTabs(windowId) {
  return TabsService.inWindow(windowId).then(tabs => tabs.sort((a, b) => a.index - b.index));
}

/** @param {Tab[]} tabs */
function stripState(tabs) {
  return JSON.stringify(tabs.map(tab => [tab.id, Boolean(tab.pinned), tab.groupId, tab.splitViewId]));
}

/**
 * @param {number} windowId
 * @param {Tab[]} tabs
 * @param {number[]} order
 */
async function applyOrder(windowId, tabs, order) {
  const expected = tabs.slice();
  let moved = 0;
  let error;
  for (const { id, from, index } of planTabMoves(tabs, order)) {
    if (stripState(await orderedTabs(windowId)) !== stripState(expected)) {
      error = 'The tab strip changed while arranging tabs.';
      break;
    }

    try {
      const tab = await TabsService.moveOneWithinWindow(id, index);
      if (tab?.id !== id || tab.windowId !== windowId || tab.index !== index || isFixedTab(tab)) {
        throw new Error('Chrome did not move the tab to the expected position.');
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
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

/**
 * @param {number} windowId
 * @param {SortUndo} [undo]
 */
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

export function registerTabSort() {
  registerCommands({
    'sort-tabs': ({ windowId, undo }) => withWindows([windowId], () => arrange(windowId, undo)),
  });
}
