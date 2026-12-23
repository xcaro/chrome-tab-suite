import { isHttpTab } from '@core/urls';
import type { ReviewedTab } from '@core/types';
import { buildTabTree } from '@core/tab-tree';
import { hasPendingNavigation, sameTabContext } from '@core/tab-actions';
import { TabsService } from '@platform';
import { closeMatchingTabs } from './tab-actions.ts';
import { saveSelectedVaultTabs } from './save-vault.ts';

export function canCloseInBranch(tab: ReviewedTab) {
  return !tab.active && !tab.pinned;
}

// The dialog can outlive the snapshot. Never expand a confirmed selection to
// include a new child, or act on a branch that has split or changed location.
async function readConfirmedBranch(confirmed: ReviewedTab[]) {
  const root = confirmed[0];
  if (!root) throw new Error('Branch changed. Review it again.');
  const live = await TabsService.inWindow(root.windowId);
  const rows = buildTabTree(live).get(root.windowId) ?? [];
  const index = rows.findIndex((row) => row.tab.id === root.id);
  const expected = new Map(confirmed.map((tab) => [tab.id, tab]));
  const start = rows[index];
  const branch = start ? rows.slice(index, index + start.size).map((row) => row.tab) : [];
  if (
    branch.length !== confirmed.length ||
    branch.some((tab) => {
      const before = expected.get(tab.id);
      return (
        !before ||
        before.url !== tab.url ||
        before.openerTabId !== tab.openerTabId ||
        !sameTabContext(before, tab) ||
        hasPendingNavigation(tab) ||
        canCloseInBranch(before) !== canCloseInBranch(tab)
      );
    })
  ) {
    throw new Error('Branch changed. Review it again.');
  }
  return branch;
}

export async function closeTabBranch(confirmed: ReviewedTab[]) {
  const tabs = await readConfirmedBranch(confirmed);
  return closeMatchingTabs(tabs, { liveTabs: tabs, protect: (tab) => !canCloseInBranch(tab) });
}

export async function saveTabBranch(confirmed: ReviewedTab[]) {
  const tabs = await readConfirmedBranch(confirmed);
  // Tree actions are offered only on multi-tab branches. buildTabTree links web tabs only.
  if (!tabs.every(isHttpTab)) throw new Error('Branch changed. Review it again.');
  return saveSelectedVaultTabs(tabs);
}
