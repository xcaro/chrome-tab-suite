import { runCommand } from '../platform/chrome/commands.js';

// Send the reviewed identity, not titles, icons or mutable UI objects.
function target({ id, windowId, url, incognito }) {
  return { id, windowId, url, incognito };
}

export function moveTabsToNewWindow(tabs) {
  return runCommand('move-to-window', { tabs: tabs.map(target) });
}

export function moveTabsToWindowEdge(tabs, windowId, edge) {
  return runCommand('move-to-edge', { tabs: tabs.map(target), windowId, edge });
}

export function saveVault({ filterState, folderName, skipDupes, skipPinned, closeTabs, onProgress }) {
  return runCommand('save-vault', {
    filters: [...filterState.filters], folderName, skipDupes, skipPinned, closeTabs,
  }, onProgress);
}

export function closeManagerTabs(tabs, selectedWindows = []) {
  return runCommand('close-manager-tabs', { tabs: tabs.map(target), windows: [...selectedWindows] });
}

function reviewedTab(tab) {
  return { ...target(tab), active: tab.active, pinned: tab.pinned, openerTabId: tab.openerTabId };
}

export function closeDuplicateGroups(groups, { keepNewest }) {
  return runCommand('close-duplicates', { groups: groups.map(group => group.map(reviewedTab)), keepNewest });
}

export function closeEntireDuplicateGroup(tabs) {
  return runCommand('close-duplicate-group', { tabs: tabs.map(target) });
}

export function closeTabBranch(tabs) {
  return runCommand('close-branch', { tabs: tabs.map(reviewedTab) });
}

export function saveTabBranch(tabs) {
  return runCommand('save-branch', { tabs: tabs.map(reviewedTab) });
}

export function reviewTabs({ confirmed, saveFirst }) {
  return runCommand('review-tabs', { confirmed, saveFirst });
}
