/** @import { TabTarget, ReviewedTab, Edge, FilterState, Progress } from '@core/types' */
/** @import { VaultRequest, ReviewRequest } from '@platform/command-types' */

import { runCommand } from '@platform';

// Send the reviewed identity, not titles, icons or mutable UI objects.
/** @param {TabTarget} tab */
function target({ id, windowId, url, incognito, cookieStoreId }) {
  return cookieStoreId === undefined
    ? { id, windowId, url, incognito }
    : { id, windowId, url, incognito, cookieStoreId };
}

/** @param {TabTarget[]} tabs */
export function moveTabsToNewWindow(tabs) {
  return runCommand('move-to-window', { tabs: tabs.map(target) });
}

/**
 * @param {TabTarget[]} tabs
 * @param {number} windowId
 * @param {Edge} edge
 */
export function moveTabsToWindowEdge(tabs, windowId, edge) {
  return runCommand('move-to-edge', { tabs: tabs.map(target), windowId, edge });
}

/**
 * Capture filter tokens synchronously before crossing the worker boundary.
 * @param {Omit<VaultRequest, 'filters'> & { filterState: FilterState, onProgress?: Progress }} options
 */
export function saveVault({ filterState, folderName, skipDupes, skipPinned, closeTabs, onProgress }) {
  return runCommand('save-vault', {
    filters: [...filterState.filters], folderName, skipDupes, skipPinned, closeTabs,
  }, onProgress);
}

/**
 * @param {TabTarget[]} tabs
 * @param {Iterable<number>} [selectedWindows]
 */
export function closeManagerTabs(tabs, selectedWindows = []) {
  return runCommand('close-manager-tabs', { tabs: tabs.map(target), windows: [...selectedWindows] });
}

/** @param {ReviewedTab} tab */
function reviewedTab(tab) {
  return { ...target(tab), active: tab.active, pinned: tab.pinned, openerTabId: tab.openerTabId };
}

/**
 * @param {ReviewedTab[][]} groups
 * @param {{ keepNewest: boolean }} options
 */
export function closeDuplicateGroups(groups, { keepNewest }) {
  return runCommand('close-duplicates', { groups: groups.map(group => group.map(reviewedTab)), keepNewest });
}

/**
 * The explicit group close includes active and pinned copies selected by the user.
 * @param {TabTarget[]} tabs
 */
export function closeEntireDuplicateGroup(tabs) {
  return runCommand('close-duplicate-group', { tabs: tabs.map(target) });
}

/** @param {ReviewedTab[]} tabs */
export function closeTabBranch(tabs) {
  return runCommand('close-branch', { tabs: tabs.map(reviewedTab) });
}

/** @param {ReviewedTab[]} tabs */
export function saveTabBranch(tabs) {
  return runCommand('save-branch', { tabs: tabs.map(reviewedTab) });
}

/** @param {ReviewRequest} review */
export function reviewTabs({ confirmed, saveFirst }) {
  return runCommand('review-tabs', { confirmed, saveFirst });
}
