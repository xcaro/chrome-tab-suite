import { getDuplicateGroups } from '@core/duplicates';
import type { Tab, WindowInfo } from '@core/types';
import { createBookmarkCache } from '@application/bookmark-cache';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';

export function snapshotOf(tabs: Tab[], windows: WindowInfo[] = []) {
  const current = {
    get tabs() {
      return tabs;
    },
    set tabs(next: Tab[]) {
      tabs = next;
      this.duplicateGroups = getDuplicateGroups(tabs);
    },
    duplicateGroups: getDuplicateGroups(tabs),
    windows,
    windowCount: windows.length,
  };
  return {
    current,
    bookmarks: createBookmarkCache(),
    start: async () => current,
    refresh: async () => current,
    dispose() {},
  } satisfies TabSnapshot;
}
