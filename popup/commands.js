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
