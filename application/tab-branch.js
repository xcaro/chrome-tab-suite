/** @import { ReviewedTab, WebTab } from '../core/types.js' */

import { buildTabTree } from '../core/tab-tree.js';
import { hasPendingNavigation } from '../core/tab-actions.js';
import { TabsService } from '../platform/chrome/tabs.js';
import { closeMatchingTabs } from './tab-actions.js';
import { saveSelectedVaultTabs } from './save-vault.js';

/** @param {ReviewedTab} tab */
export function canCloseInBranch(tab) {
  return !tab.active && !tab.pinned;
}

// The dialog can outlive the snapshot. Never expand a confirmed selection to
// include a new child, or act on a branch that has split or changed location.
/** @param {ReviewedTab[]} confirmed */
async function readConfirmedBranch(confirmed) {
  const root = confirmed[0];
  const live = await TabsService.inWindow(root.windowId);
  const rows = buildTabTree(live).get(root.windowId) ?? [];
  const index = rows.findIndex(row => row.tab.id === root.id);
  const expected = new Map(confirmed.map(tab => [tab.id, tab]));
  const branch = index < 0 ? [] : rows.slice(index, index + rows[index].size).map(row => row.tab);
  if (branch.length !== confirmed.length || branch.some(tab => {
    const before = expected.get(tab.id);
    return !before || before.url !== tab.url || before.openerTabId !== tab.openerTabId
      || Boolean(before.incognito) !== Boolean(tab.incognito) || hasPendingNavigation(tab)
      || canCloseInBranch(before) !== canCloseInBranch(tab);
  })) {
    throw new Error('Branch changed. Review it again.');
  }
  return branch;
}

/** @param {ReviewedTab[]} confirmed */
export async function closeTabBranch(confirmed) {
  const tabs = await readConfirmedBranch(confirmed);
  return closeMatchingTabs(tabs, { liveTabs: tabs, protect: tab => !canCloseInBranch(tab) });
}

/** @param {ReviewedTab[]} confirmed */
export async function saveTabBranch(confirmed) {
  const tabs = await readConfirmedBranch(confirmed);
  // Tree actions are offered only on multi-tab branches. buildTabTree links web tabs only.
  return saveSelectedVaultTabs(/** @type {WebTab[]} */ (tabs));
}
