import { moveTabsToNewWindow, moveTabsToWindowEdge } from '@application/manage-tabs';
import { mergeWindowsInto } from '@application/tab-actions';
import { registerCommands } from '@platform/chrome/commands';
import { withWindows } from '@background/operations';

/** Reserve the affected windows before starting a merge or move. */
export function registerWindowActions() {
  let merging = false;
  registerCommands({
    async 'merge-windows'(request) {
      if (merging) throw new Error('Another window merge is in progress.');
      merging = true;
      try {
        const ids = [request.targetWindowId, ...request.sources.map(source => source.id)];
        return await withWindows(ids, () => mergeWindowsInto(request));
      } finally {
        merging = false;
      }
    },
    'move-to-window': ({ tabs }) => withWindows(
      tabs.map(tab => tab.windowId),
      claim => moveTabsToNewWindow(tabs, claim),
    ),
    'move-to-edge': ({ tabs, windowId, edge }) => withWindows(
      [windowId], () => moveTabsToWindowEdge(tabs, windowId, edge),
    ),
  });
}
