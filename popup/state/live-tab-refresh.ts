import { getDuplicateGroups, type DuplicateGroup } from '@core/duplicates';
import type { Tab, WindowInfo } from '@core/types';
import type { TabChanges } from '@platform/contracts';
import { BookmarkService, TabsService, WindowsService } from '@platform';
import { createBookmarkCache } from '@application/bookmark-cache';

export type SnapshotData = {
  tabs: Tab[];
  windows: WindowInfo[];
  windowCount: number;
  duplicateGroups: DuplicateGroup[];
};
export type TabSnapshot = ReturnType<typeof createTabSnapshot>;
type SnapshotOptions = {
  readTabs?: () => Promise<Tab[]>;
  readWindows?: () => Promise<WindowInfo[]>;
  onChange?: (data: SnapshotData) => void;
  onBookmarksChanged?: () => void;
  onError?: (error: unknown) => void;
  debounceMs?: number;
};

function relevantUpdate(changes: TabChanges) {
  return [
    'url',
    'pendingUrl',
    'title',
    'favIconUrl',
    'pinned',
    'status',
    'openerTabId',
    'groupId',
    'splitViewId',
  ].some((key) => key in changes);
}

// Coalesce live events and publish only the latest completed read.
export function createTabSnapshot({
  readTabs = () => TabsService.all(),
  readWindows = () => WindowsService.all(),
  onChange,
  onBookmarksChanged,
  onError = (error) => console.warn('Could not refresh tabs', error),
  debounceMs = 80,
}: SnapshotOptions = {}) {
  let current: SnapshotData | undefined;
  let pending: Promise<SnapshotData | undefined> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let bookmarkTimer: ReturnType<typeof setTimeout> | undefined;
  const bookmarks = createBookmarkCache();
  let invalidated = false;
  let disposed = false;
  const cleanups: Array<() => void> = [];

  function refresh() {
    if (disposed) return Promise.resolve(current);
    clearTimeout(timer);
    invalidated = true;
    if (pending) return pending;
    pending = refreshLoop().finally(() => {
      pending = undefined;
      if (invalidated && !disposed) schedule();
    });
    return pending;
  }

  async function refreshLoop() {
    while (invalidated && !disposed) {
      invalidated = false;
      try {
        const [tabs, windows] = await Promise.all([readTabs(), readWindows()]);
        if (!invalidated && !disposed) {
          current = { tabs, windows, windowCount: windows.length, duplicateGroups: getDuplicateGroups(tabs) };
          bookmarks.retain(tabs);
          clearTimeout(bookmarkTimer);
          onChange?.(current);
        }
      } catch (error) {
        onError(error);
      }
    }
    return current;
  }

  function schedule() {
    invalidated = true;
    if (pending || disposed || document.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(refresh, debounceMs);
  }

  function refreshBookmarks(url?: string) {
    if (!bookmarks.invalidate(url) || document.hidden || disposed) return;
    clearTimeout(bookmarkTimer);
    bookmarkTimer = setTimeout(() => onBookmarksChanged?.(), debounceMs);
  }

  function watchElement(element: EventTarget, event: string, handler: EventListener) {
    element.addEventListener(event, handler);
    cleanups.push(() => element.removeEventListener(event, handler));
  }

  return {
    bookmarks,
    get current() {
      return current;
    },
    refresh,
    start() {
      cleanups.push(
        TabsService.watch({
          created: schedule,
          removed: schedule,
          replaced: schedule,
          moved: schedule,
          attached: schedule,
          detached: schedule,
          activated: schedule,
          updated(_id, changes) {
            if (relevantUpdate(changes)) schedule();
          },
        }),
      );
      cleanups.push(BookmarkService.onUrlsChanged(refreshBookmarks));
      cleanups.push(WindowsService.onChanged(schedule));
      watchElement(document, 'visibilitychange', () => {
        if (!document.hidden) schedule();
      });
      watchElement(window, 'focus', schedule);
      return refresh();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(bookmarkTimer);
      bookmarks.invalidate();
      cleanups.forEach((cleanup) => cleanup());
    },
  };
}
