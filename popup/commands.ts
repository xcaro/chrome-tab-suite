import type { TabTarget, ReviewedTab, Edge, FilterState, Progress } from '@core/types';
import type { VaultRequest, ReviewRequest } from '@platform/command-types';
import { runCommand } from '@platform';

// Send the reviewed identity, not titles, icons or mutable UI objects.
function target({ id, windowId, url, incognito, cookieStoreId }: TabTarget) {
  return cookieStoreId === undefined
    ? { id, windowId, url, incognito }
    : { id, windowId, url, incognito, cookieStoreId };
}

export function moveTabsToNewWindow(tabs: TabTarget[]) {
  return runCommand('move-to-window', { tabs: tabs.map(target) });
}

export function moveTabsToWindowEdge(tabs: TabTarget[], windowId: number, edge: Edge) {
  return runCommand('move-to-edge', { tabs: tabs.map(target), windowId, edge });
}

// Capture filter tokens synchronously before crossing the worker boundary.
export function saveVault({
  filterState,
  folderName,
  skipDupes,
  skipPinned,
  closeTabs,
  onProgress,
}: Omit<VaultRequest, 'filters'> & { filterState: FilterState; onProgress?: Progress }) {
  return runCommand(
    'save-vault',
    {
      filters: [...filterState.filters],
      folderName,
      skipDupes,
      skipPinned,
      closeTabs,
    },
    onProgress,
  );
}

export function closeManagerTabs(tabs: TabTarget[], selectedWindows: Iterable<number> = []) {
  return runCommand('close-manager-tabs', { tabs: tabs.map(target), windows: [...selectedWindows] });
}

function reviewedTab(tab: ReviewedTab) {
  return { ...target(tab), active: tab.active, pinned: tab.pinned, openerTabId: tab.openerTabId };
}

export function closeDuplicateGroups(groups: ReviewedTab[][], { keepNewest }: { keepNewest: boolean }) {
  return runCommand('close-duplicates', {
    groups: groups.map((group) => group.map(reviewedTab)),
    keepNewest,
  });
}

// The explicit group close includes active and pinned copies selected by the user.
export function closeEntireDuplicateGroup(tabs: TabTarget[]) {
  return runCommand('close-duplicate-group', { tabs: tabs.map(target) });
}

export function closeTabBranch(tabs: ReviewedTab[]) {
  return runCommand('close-branch', { tabs: tabs.map(reviewedTab) });
}

export function saveTabBranch(tabs: ReviewedTab[]) {
  return runCommand('save-branch', { tabs: tabs.map(reviewedTab) });
}

export function reviewTabs({ confirmed, saveFirst }: ReviewRequest) {
  return runCommand('review-tabs', { confirmed, saveFirst });
}
